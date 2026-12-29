// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { guestQuoteCookie } from '@/access/quoteProducts'
import { approveAsGift } from '@/collections/Quotes/approveAsGift'
import config from '@/payload.config'
import type { Quote, User } from '@/payload-types'
import { createReviewQuote } from './fixtures/reviewQuote'

const pickup = { firstName: 'Test', lastName: 'Guest', phone: '555-0100' }

describe('complimentary quote orders', () => {
  let payload: Payload
  let directory: string
  let admin: User
  let customer: User

  beforeAll(async () => {
    const base = await config
    directory = await mkdtemp(path.join(tmpdir(), 'quotify3d-gifts-'))
    const db = sqliteAdapter({
      client: { url: `file:${directory}/test.db` },
    })
    payload = await getPayload({
      key: 'gift-order-tests',
      config: {
        ...base,
        db: {
          ...db,
          name: db.name ?? 'sqlite',
          allowIDOnCreate: db.allowIDOnCreate ?? false,
          defaultIDType: db.defaultIDType ?? 'number',
        },
        jobs: { ...base.jobs, autoRun: [] },
      },
    })
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    admin = await payload.create({
      collection: 'users',
      data: { email: 'owner@example.com', password: 'fixture-password', roles: ['admin'] },
    })
    customer = await payload.create({
      collection: 'users',
      data: { email: 'friend@example.com', password: 'fixture-password', roles: ['customer'] },
    })
  })

  beforeEach(() => {
    vi.mocked(payload.sendEmail).mockClear()
  })

  afterAll(async () => {
    if (payload) await payload.destroy()
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  const convert = async (
    quote: Quote,
    changes: Record<string, unknown> = {},
    user: User | null = admin,
  ) => {
    const req = await createLocalReq(
      {
        context: { disableRevalidate: true },
        user: user ? { ...user, collection: 'users' } : undefined,
      },
      payload,
    )
    req.routeParams = { id: String(quote.id) }
    req.json = async () => ({
      ...pickup,
      updatedAt: quote.updatedAt,
      recipientEmail: quote.customerEmail,
      ...changes,
    })
    return approveAsGift(req)
  }

  it('starts review only from a current submission without approving it or notifying anyone', async () => {
    const { quote, selection } = await createReviewQuote(payload)
    await payload.db.updateOne({
      collection: 'models',
      id: selection.model,
      data: { customer: customer.id },
    })
    const collection = 'quotes' as const
    const id = quote.id
    await payload.db.updateOne({
      collection,
      id,
      data: { customer: customer.id, customerEmail: null, status: 'ready-for-review' },
    })
    const submitted = await payload.findByID({ collection, id, depth: 0 })
    const data = {
      status: 'in-review' as const,
      statusAction: { from: submitted.status, updatedAt: submitted.updatedAt },
      adminNotes: 'Check the supports',
    }
    const save = { collection, id, user: admin, overrideAccess: false, depth: 0 } as const
    await expect(
      payload.update({ ...save, user: customer, data: { status: 'in-review' } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(payload.update({ ...save, user: customer, data })).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      payload.update({ ...save, data: { ...data, status: 'approved' } }),
    ).rejects.toMatchObject({ status: 409 })
    const stale = {
      ...data,
      statusAction: { ...data.statusAction, updatedAt: '2000-01-01T00:00:00.000Z' },
    }
    await expect(payload.update({ ...save, data: stale })).rejects.toMatchObject({ status: 409 })
    const reviewing = await payload.update({ ...save, data: { ...data } })
    expect(reviewing).toMatchObject({ status: 'in-review', adminNotes: data.adminNotes })
    expect(reviewing).not.toHaveProperty('statusAction')
    await expect(payload.update({ ...save, data })).rejects.toMatchObject({ status: 409 })
    expect(
      (await payload.count({ collection: 'products', where: { quote: { equals: id } } })).totalDocs,
    ).toBe(0)
    expect(payload.sendEmail).not.toHaveBeenCalled()
  })

  it('requires an administrator, a submitted quote, current recipient and revision, and pickup contact', async () => {
    const { quote } = await createReviewQuote(payload)
    for (const user of [null, customer]) {
      expect([401, 403]).toContain((await convert(quote, {}, user)).status)
    }
    await expect(
      payload.update({
        collection: 'quotes',
        id: quote.id,
        data: { status: 'gifted' },
        user: admin,
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    for (const changes of [
      { phone: '  ' },
      { updatedAt: '2000-01-01T00:00:00.000Z' },
      { recipientEmail: 'other@example.com' },
    ]) {
      expect([400, 409]).toContain((await convert(quote, changes)).status)
    }
    await payload.db.updateOne({ collection: 'quotes', id: quote.id, data: { status: 'new' } })
    const draft = await payload.findByID({ collection: 'quotes', id: quote.id, depth: 0 })
    expect([400, 409]).toContain((await convert(draft)).status)
    expect(
      (await payload.count({ collection: 'orders', where: { giftQuote: { equals: quote.id } } }))
        .totalDocs,
    ).toBe(0)
    expect(payload.sendEmail).not.toHaveBeenCalled()
  })

  it('rolls the entire conversion back if queuing the print fails', async () => {
    const { quote } = await createReviewQuote(payload)
    const hooks = payload.collections.prints.config.hooks.afterChange
    const fail = vi.fn(() => {
      throw new Error('Queue unavailable')
    })
    hooks.push(fail)
    const prints = await payload.count({ collection: 'prints' })
    try {
      expect((await convert(quote)).ok).toBe(false)
    } finally {
      hooks.pop()
    }
    expect(fail).toHaveBeenCalledOnce()
    expect(await payload.findByID({ collection: 'quotes', id: quote.id, depth: 0 })).toMatchObject({
      status: 'in-review',
    })
    expect(
      (await payload.count({ collection: 'orders', where: { giftQuote: { equals: quote.id } } }))
        .totalDocs,
    ).toBe(0)
    expect(
      (await payload.count({ collection: 'products', where: { quote: { equals: quote.id } } }))
        .totalDocs,
    ).toBe(0)
    expect(await payload.count({ collection: 'prints' })).toEqual(prints)
    expect(payload.sendEmail).not.toHaveBeenCalled()
  })

  it('keeps a committed account order when delivery fails and never resends on a conversion retry', async () => {
    const { quote, selection } = await createReviewQuote(payload)
    await payload.db.updateOne({
      collection: 'models',
      id: selection.model,
      data: { customer: customer.id },
    })
    await payload.db.updateOne({
      collection: 'quotes',
      id: quote.id,
      data: { customer: customer.id, customerEmail: null },
    })
    const account = await payload.findByID({ collection: 'quotes', id: quote.id, depth: 0 })
    const confirm = () => convert(account, { recipientEmail: customer.email })
    vi.mocked(payload.sendEmail).mockRejectedValueOnce(new Error('Email unavailable'))
    const result = await confirm()
    const body = await result.json()
    expect(result.ok, JSON.stringify(body)).toBe(true)
    expect(body.emailSent).toBe(false)
    expect(
      await payload.findByID({
        collection: 'orders',
        id: body.orderID,
        user: customer,
        overrideAccess: false,
        depth: 0,
      }),
    ).toMatchObject({ customer: customer.id, amount: 0 })
    expect(await (await confirm()).json()).toMatchObject({ orderID: body.orderID })
    expect(payload.sendEmail).toHaveBeenCalledOnce()
    expect(vi.mocked(payload.sendEmail).mock.calls[0][0].to).toBe(customer.email)
  })

  it('keeps the reviewed value and copies, queues one print and sends one guest confirmation across retries', async () => {
    const { quote, project, selection } = await createReviewQuote(payload, 3)
    const result = await convert(quote)
    const body = await result.json()
    expect(result.ok, JSON.stringify(body)).toBe(true)
    expect(body.emailSent).toBe(true)
    const { orderID } = body
    const replay = await convert(quote)
    expect(replay.ok).toBe(true)
    expect(await replay.json()).toMatchObject({ orderID })
    expect(await payload.findByID({ collection: 'quotes', id: quote.id, depth: 0 })).toMatchObject({
      status: 'gifted',
      subtotal: 1500,
    })
    const { docs: products } = await payload.find({
      collection: 'products',
      where: { quote: { equals: quote.id } },
      depth: 0,
    })
    expect(products).toMatchObject([{ priceInCAD: 500 }])
    const { docs: orders } = await payload.find({
      collection: 'orders',
      where: { giftQuote: { equals: quote.id } },
      depth: 0,
    })
    expect(orders).toMatchObject([
      {
        id: orderID,
        amount: 0,
        summary: {
          total: 0,
          lines: [
            { type: 'subtotal', amount: 1500 },
            { type: 'discount', amount: -1500 },
          ],
        },
        status: 'processing',
        fulfillmentMethod: 'pickup',
        pickupContact: pickup,
        customerEmail: quote.customerEmail,
        items: [{ product: products[0].id, quantity: 3 }],
      },
    ])
    expect((await payload.count({ collection: 'transactions' })).totalDocs).toBe(0)
    const { docs: prints } = await payload.find({
      collection: 'prints',
      where: { order: { equals: orderID } },
      depth: 0,
    })
    expect(prints).toMatchObject([
      {
        purpose: 'gift',
        status: 'queued',
        estimatedRetailValue: 1500,
        sourceModels: [selection.model],
        preparedProject: project.id,
      },
    ])
    expect(payload.sendEmail).toHaveBeenCalledOnce()
    const email = vi.mocked(payload.sendEmail).mock.calls[0][0]
    expect(email).toMatchObject({
      to: quote.customerEmail,
      html: expect.stringMatching(/nothing to pay/i),
    })
    expect(orders[0].accessToken).toBeTruthy()
    expect(email.html).toContain(`/orders/${orderID}?accessToken=${orders[0].accessToken}`)
    const req = await createLocalReq({}, payload)
    const { name, value } = guestQuoteCookie(quote.id, payload.secret)
    req.headers.set('cookie', name + '=' + value)
    await expect(
      payload.create({
        collection: 'carts',
        req,
        data: {
          currency: 'CAD',
          fulfillmentMethod: 'pickup',
          pickupContact: pickup,
          items: [{ product: products[0].id, quantity: 1 }],
        },
      }),
    ).rejects.toThrow(/unavailable|review/)
  })
})
