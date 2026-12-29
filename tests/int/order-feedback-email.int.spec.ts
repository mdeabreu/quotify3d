// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { orderEmailEndpoint } from '@/collections/Orders/orderEmailEndpoint'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'
import { getServerSideURL } from '@/utilities/getURL'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

let payload: Payload
let directory: string
const sendEmail = vi.fn<Payload['sendEmail']>()
const feedbackSubject = 'How was your order?'

describe('explicit order emails', () => {
  let admin: User
  let customer: User
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'quotify3d-feedback-'))
    const db = sqliteAdapter({ client: { url: `file:${directory}/test.db` } })
    const appConfig = await config
    payload = await getPayload({
      key: 'order-feedback-email-tests',
      config: {
        ...appConfig,
        db: {
          ...db,
          name: db.name ?? 'sqlite',
          allowIDOnCreate: db.allowIDOnCreate ?? false,
          defaultIDType: db.defaultIDType ?? 'number',
        },
        jobs: { ...appConfig.jobs, autoRun: [] },
      },
    })
    vi.spyOn(payload, 'sendEmail').mockImplementation(sendEmail)
    admin = await payload.create({
      collection: 'users',
      data: { email: 'owner@example.com', password: 'fixture-password', roles: ['admin'] },
    })
    customer = await payload.create({
      collection: 'users',
      data: { email: 'account@example.com', password: 'fixture-password', roles: ['customer'] },
    })
  })

  beforeEach(async () => {
    await payload.updateGlobal({
      slug: 'fulfillmentSettings',
      data: {
        pickupReadyInstructions: 'Use the side entrance.',
        feedbackEmailMessage: 'Thanks for your order!\n\nHow did we do?',
        feedbackEmailLink: {
          label: 'Leave a review',
          type: 'custom',
          url: 'https://example.com/review',
        },
      },
    })
    sendEmail.mockReset().mockResolvedValue(undefined)
  })

  afterAll(async () => {
    if (payload) await payload.destroy()
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  async function createOrder(data: Partial<Order> = {}) {
    const order = await payload.create({
      collection: 'orders',
      depth: 0,
      data: {
        customerEmail: 'buyer@example.com',
        fulfillmentMethod: 'pickup',
        status: 'processing',
        ...data,
      },
    })
    // The normal order confirmation is separate from both explicit actions.
    sendEmail.mockClear()
    return order
  }

  const reload = (id: number) => payload.findByID({ collection: 'orders', id, depth: 0 })

  async function send(
    order: Order,
    kind: 'pickup' | 'feedback',
    changes: Record<string, unknown> = {},
    user: User | null = admin,
  ) {
    const req = await createLocalReq(
      { user: user ? { ...user, collection: 'users' } : undefined },
      payload,
    )
    req.routeParams = { id: String(order.id) }
    req.json = async () => ({
      kind,
      recipient: order.customerEmail ?? customer.email,
      updatedAt: order.updatedAt,
      resend: Boolean(
        kind === 'pickup' ? order.readyForPickupEmailSentAt : order.feedbackEmailSentAt,
      ),
      ...changes,
    })
    return orderEmailEndpoint.handler(req)
  }

  const collect = (order: Order, changes: Partial<Order> = {}, user = admin) => {
    const data = {
      status: 'completed' as const,
      statusAction: { from: order.status, updatedAt: order.updatedAt },
      ...changes,
    }
    return payload.update({ collection: 'orders', id: order.id, user, overrideAccess: false, data })
  }

  it('marks a ready pickup collected without retrying a failed pickup email or sending feedback', async () => {
    const order = await createOrder()
    sendEmail.mockRejectedValueOnce(new Error('SMTP unavailable'))
    expect((await send(order, 'pickup')).status).toBe(502)
    const ready = await reload(order.id)
    expect(ready.readyForPickup).toBe(true)
    await expect(collect(ready, {}, customer)).rejects.toMatchObject({ status: 403 })
    await expect(collect(ready, { status: 'refunded' })).rejects.toMatchObject({ status: 409 })
    await expect(collect(order)).rejects.toMatchObject({ status: 409 })
    const completed = await collect(ready)
    expect(completed).toMatchObject({
      status: 'completed',
      readyForPickupAt: ready.readyForPickupAt,
      pickupInstructionsSnapshot: ready.pickupInstructionsSnapshot,
    })
    expect(completed).not.toHaveProperty('statusAction')
    expect(completed.readyForPickupEmailSentAt).toBeFalsy()
    await expect(collect(completed)).rejects.toMatchObject({ status: 409 })
    expect(sendEmail).toHaveBeenCalledOnce()
  })

  it.each([
    { status: 'processing', readyForPickup: false },
    { status: 'processing', fulfillmentMethod: 'shipping', readyForPickup: true },
    { status: 'cancelled', readyForPickup: true },
    { status: 'refunded', readyForPickup: true },
  ] as const)('checks saved pickup eligibility before collection for %o', async (state) => {
    const order = await createOrder(state)
    await expect(
      collect(order, { readyForPickup: true, fulfillmentMethod: 'pickup' }),
    ).rejects.toMatchObject({ status: 409 })
    expect(await reload(order.id)).toMatchObject(state)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('keeps deliberate manual cancellation separate from the collection action', async () => {
    const order = await createOrder()
    const cancelled = await payload.update({
      collection: 'orders',
      id: order.id,
      user: admin,
      overrideAccess: false,
      data: { status: 'cancelled' },
    })
    expect(cancelled.status).toBe('cancelled')
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('requires the administrator, current recipient, order version and explicit send intent', async () => {
    const order = await createOrder()
    for (const user of [null, customer]) {
      expect((await send(order, 'pickup', {}, user)).status).toBe(403)
    }
    for (const changes of [
      { recipient: 'different@example.com' },
      { updatedAt: '2001-01-01T00:00:00.000Z' },
      { resend: true },
    ])
      expect((await send(order, 'feedback', changes)).status).toBe(409)
    expect(sendEmail).not.toHaveBeenCalled()
    const missing = await createOrder({ customerEmail: null })
    for (const kind of ['pickup', 'feedback'] as const) {
      expect((await send(missing, kind)).status).toBe(400)
    }
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it.each(['cancelled', 'refunded', 'completed', 'shipping'] as const)(
    'cannot mark a %s order ready',
    async (state) => {
      const order = await createOrder(
        state === 'shipping' ? { fulfillmentMethod: state } : { status: state },
      )
      expect((await send(order, 'pickup')).status).toBe(400)
      if (state === 'cancelled' || state === 'refunded')
        expect((await send(order, 'feedback')).status).toBe(400)
      expect((await reload(order.id)).readyForPickup).toBeFalsy()
      expect(sendEmail).not.toHaveBeenCalled()
    },
  )

  it('does not claim either action without configured instructions or a feedback message', async () => {
    const order = await createOrder()
    await payload.updateGlobal({
      slug: 'fulfillmentSettings',
      data: { pickupReadyInstructions: ' ', feedbackEmailMessage: ' ' },
    })
    for (const kind of ['pickup', 'feedback'] as const) {
      expect((await send(order, kind)).status).toBe(400)
    }
    expect((await reload(order.id)).readyForPickup).toBeFalsy()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('keeps the order linked and silent on print completion and blocks checkbox edits on save', async () => {
    const order = await createOrder()
    const print = await payload.create({
      collection: 'prints',
      data: { name: 'Print for pickup', purpose: 'customer', status: 'printing', order: order.id },
    })
    const done = await payload.update({
      collection: 'prints',
      id: print.id,
      depth: 0,
      data: { status: 'completed' },
    })
    expect(done.order).toBe(order.id)
    await payload.update({
      collection: 'orders',
      id: order.id,
      user: admin,
      overrideAccess: false,
      data: {
        readyForPickup: true,
        sendFeedbackEmail: true,
        pickupInstructionsSnapshot: 'forged',
        feedbackEmailSentAt: new Date().toISOString(),
      },
    })
    const saved = await reload(order.id)
    expect(saved.readyForPickup).toBeFalsy()
    expect(saved.sendFeedbackEmail).toBeFalsy()
    expect(saved.pickupInstructionsSnapshot).toBeFalsy()
    expect(saved.feedbackEmailSentAt).toBeFalsy()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('keeps the first ready time, instructions and first delivery through explicit retry and resend', async () => {
    const order = await createOrder()
    sendEmail.mockRejectedValueOnce(new Error('SMTP unavailable'))
    expect((await send(order, 'pickup')).status).toBe(502)
    const failed = await reload(order.id)
    expect(failed.readyForPickup).toBe(true)
    expect(failed.readyForPickupAt).toEqual(expect.any(String))
    expect(failed.readyForPickupEmailSentAt).toBeFalsy()
    expect(failed.pickupInstructionsSnapshot).toBe('Use the side entrance.')
    await payload.updateGlobal({
      slug: 'fulfillmentSettings',
      data: { pickupReadyInstructions: 'Use another door.' },
    })
    await payload.update({ collection: 'orders', id: order.id, data: {} })
    expect(sendEmail).toHaveBeenCalledOnce()
    expect((await send(await reload(order.id), 'pickup')).status).toBe(200)
    const first = await reload(order.id)
    expect(first.readyForPickupEmailSentAt).toEqual(expect.any(String))
    expect((await send(first, 'pickup', { resend: false })).status).toBe(409)
    const resend = await send(first, 'pickup')
    expect(resend.status).toBe(200)
    const saved = await reload(order.id)
    expect(saved.readyForPickupAt).toBe(failed.readyForPickupAt)
    expect(saved.readyForPickupEmailSentAt).toBe(first.readyForPickupEmailSentAt)
    expect(saved.readyForPickupEmailLastSentAt).toBe((await resend.json()).sentAt)
    expect(sendEmail).toHaveBeenCalledTimes(3)
    for (const [message] of sendEmail.mock.calls) {
      expect(message.subject).toBe(`Your order #${order.id} is ready for pickup`)
      expect(message.to).toBe(order.customerEmail)
      expect(message.html).toContain('Use the side entrance.')
      expect(message.html).toContain(`/orders/${order.id}?accessToken=${order.accessToken}`)
    }
  })

  it('requires a deliberate retry for failed feedback and preserves legacy first-send timestamps', async () => {
    const order = await createOrder({ fulfillmentMethod: 'shipping', status: 'completed' })
    sendEmail.mockRejectedValueOnce(new Error('SMTP unavailable'))
    expect((await send(order, 'feedback')).status).toBe(502)
    const failed = await reload(order.id)
    expect(failed.sendFeedbackEmail).toBe(true)
    expect(failed.feedbackEmailSentAt).toBeFalsy()
    await payload.update({ collection: 'orders', id: order.id, data: {} })
    expect(sendEmail).toHaveBeenCalledOnce()
    expect((await send(await reload(order.id), 'feedback')).status).toBe(200)
    const sent = await reload(order.id)
    expect(sent.feedbackEmailSentAt).toEqual(expect.any(String))
    expect(sendEmail).toHaveBeenLastCalledWith(
      expect.objectContaining({ subject: feedbackSubject, to: 'buyer@example.com' }),
    )
    const html = String(sendEmail.mock.lastCall?.[0].html)
    expect(html).toMatch(/Thanks for your order!<br\s*\/><br\s*\/>How did we do\?/)
    expect(html).toContain('href="https://example.com/review"')
    expect(html).toContain('Leave a review')

    const previous = '2020-05-01T00:00:00.000Z'
    await payload.db.updateOne({
      collection: 'orders',
      id: order.id,
      data: { feedbackEmailSentAt: previous, feedbackEmailLastSentAt: null },
    })
    const legacy = await reload(order.id)
    expect((await send(legacy, 'feedback', { resend: false })).status).toBe(409)
    const resend = await send(legacy, 'feedback')
    expect(resend.status).toBe(200)
    const saved = await reload(order.id)
    expect(saved.feedbackEmailSentAt).toBe(previous)
    expect(saved.feedbackEmailLastSentAt).toBe((await resend.json()).sentAt)
    expect(sendEmail).toHaveBeenCalledTimes(3)
  })

  it('recovers an expired send claim and rejects simultaneous resends from the same revision', async () => {
    const order = await createOrder()
    await payload.db.updateOne({
      collection: 'orders',
      id: order.id,
      data: { feedbackEmailSendingAt: '2001-01-01T00:00:00.000Z' },
    })
    expect((await send(await reload(order.id), 'pickup')).status).toBe(200)
    const sent = await reload(order.id)
    const results = await Promise.all([send(sent, 'pickup'), send(sent, 'pickup')])
    expect(results.map((result) => result.status).sort()).toEqual([200, 409])
    expect(sendEmail).toHaveBeenCalledTimes(2)
  })

  it('serializes both actions while a feedback message to an account is in flight', async () => {
    const page = await payload.create({
      collection: 'pages',
      data: {
        title: 'Feedback',
        slug: 'feedback',
        _status: 'published',
        hero: { type: 'none' },
        layout: [{ blockType: 'content' }],
      },
    })
    await payload.updateGlobal({
      slug: 'fulfillmentSettings',
      data: {
        feedbackEmailLink: {
          label: 'Share feedback',
          type: 'reference',
          reference: { relationTo: 'pages', value: page.id },
        },
      },
    })
    const order = await createOrder({ customerEmail: null, customer: customer.id })
    let releaseSend: () => void = () => {}
    const ongoingSend = new Promise<void>((resolve) => {
      releaseSend = resolve
    })
    sendEmail.mockImplementationOnce(async () => ongoingSend)
    let duringDelivery: Order | undefined
    const pending = send(order, 'feedback')
    try {
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledOnce())
      const active = await reload(order.id)
      duringDelivery = active
      await expect(
        payload.update({
          collection: 'orders',
          id: order.id,
          data: { status: 'cancelled' },
          user: admin,
          overrideAccess: false,
        }),
      ).rejects.toThrow(/delivery in progress/)
      expect((await send(active, 'feedback')).status).toBe(409)
      expect((await send(active, 'pickup')).status).toBe(409)
    } finally {
      releaseSend()
      expect((await pending).status).toBe(200)
    }
    expect((await send(duringDelivery!, 'pickup')).status).toBe(409)
    expect((await send(order, 'feedback')).status).toBe(409)
    expect(sendEmail).toHaveBeenCalledOnce()
    expect(sendEmail.mock.lastCall?.[0].to).toBe(customer.email)
    expect(sendEmail.mock.lastCall?.[0].html).toContain(
      `href="${new URL('/feedback', getServerSideURL())}"`,
    )
  })
})
