// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_settlement')
  vi.stubEnv('STRIPE_WEBHOOKS_SIGNING_SECRET', 'whsec_settlement')
})

const stripeState = vi.hoisted(() => ({
  constructEvent: vi.fn((body: string) => JSON.parse(body)),
  intents: new Map<string, Record<string, unknown>>(),
}))

vi.mock('stripe', () => ({
  default: class {
    webhooks = { constructEvent: stripeState.constructEvent }
    customers = {
      list: async () => ({ data: [{ id: 'cus-settlement' }] }),
    }
    paymentIntents = {
      create: async (data: Record<string, unknown>) => {
        const intent = {
          ...data,
          id: `pi_${stripeState.intents.size}`,
          status: 'succeeded',
          client_secret: 'test-secret',
        }
        stripeState.intents.set(intent.id, intent)
        return intent
      },
      retrieve: async (id: string) => stripeState.intents.get(id),
    }
  },
}))

import { guestQuoteCookie } from '@/access/quoteProducts'
import config from '@/payload.config'
import { currenciesConfig } from '@/config/currencies'
import { validatePaymentOffers } from '@/utilities/quotes/cartOffers'
import { validatePickupPayment } from '@/utilities/fulfillment'
import { applyCouponDiscount, recordCouponRedemption } from '@/utilities/coupons'
import { stripeAdapter } from '@payloadcms/plugin-ecommerce/payments/stripe'
import { initiatePaymentHandler } from '../../packages/plugin-ecommerce/dist/endpoints/initiatePayment.js'
import { confirmOrderHandler } from '../../packages/plugin-ecommerce/dist/endpoints/confirmOrder.js'

let payload: Payload
let directory: string

const adapter = stripeAdapter({
  secretKey: 'sk_test_settlement',
  publishableKey: 'pk_test_settlement',
})
const initiate = initiatePaymentHandler({
  currenciesConfig,
  hasHooks: true,
  paymentHooks: {
    beforeInitiatePayment: [validatePickupPayment, validatePaymentOffers, applyCouponDiscount],
  },
  paymentMethod: adapter,
})
const confirm = confirmOrderHandler({
  currenciesConfig,
  hasHooks: true,
  paymentHooks: { afterConfirmOrder: [recordCouponRedemption] },
  paymentMethod: adapter,
})

const request = async (data: Record<string, unknown>) => {
  const req = await createLocalReq({ context: { disableRevalidate: true } }, payload)
  req.data = data
  return req
}

describe('vendored ecommerce settlement with the website SQLite schema', () => {
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'quotify3d-settlement-'))
    const db = sqliteAdapter({ client: { url: `file:${directory}/test.db` } })
    payload = await getPayload({
      key: 'ecommerce-settlement-tests',
      config: {
        ...(await config),
        db: {
          ...db,
          name: db.name ?? 'sqlite',
          allowIDOnCreate: db.allowIDOnCreate ?? false,
          defaultIDType: db.defaultIDType ?? 'number',
        },
        jobs: { ...(await config).jobs, autoRun: [] },
      },
    })
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.com', password: 'fixture-password', roles: ['admin'] },
    })
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    if (payload) await payload.destroy()
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  it('keeps approved products private and charges the approved price per copy', async () => {
    const selection = {
      model: (
        await payload.db.create({ collection: 'models', data: { originalFilename: 'cube.stl' } })
      ).id,
      machine: 0,
      process: 0,
      filament: 0,
    }
    for (const kind of ['machine', 'process', 'filament'] as const) {
      const fixture = await payload.db.create({
        collection: `${kind}-configs`,
        data: { name: kind, config: {} },
      })
      selection[kind] = (
        await payload.db.create({
          collection: kind === 'process' ? 'processes' : `${kind}s`,
          data: { name: kind, config: fixture.id },
        })
      ).id
    }
    const colour = (await payload.db.create({ collection: 'colours', data: { name: 'Red' } })).id
    const item = { ...selection, filamentSlots: [{ id: 'qslot', colour }], id: 'line', quantity: 1 }
    const project = await payload.db.create({
      collection: 'models',
      data: { kind: 'prepared', originalFilename: 'prepared.3mf' },
    })
    const quote = await payload.db.create({
      collection: 'quotes',
      data: {
        status: 'in-review',
        preparedProject: project.id,
        customerEmail: 'guest@example.com',
        currency: 'CAD',
        items: [item],
      },
    })
    const slice = await payload.db.create({
      collection: 'gcodes',
      data: {
        ...selection,
        quote: quote.id,
        quoteItemID: item.id,
        filamentSlots: [{ id: 'slot', colour }],
        status: 'sliced',
        estimatedPrice: 500,
        estimatedWeight: 2,
        estimatedDuration: 15,
      },
    })
    await payload.db.updateOne({
      collection: 'quotes',
      id: quote.id,
      data: { items: [{ ...item, gcode: slice.id }] },
    })
    const admin = (await payload.find({ collection: 'users' })).docs[0]
    await payload.update({
      collection: 'quotes',
      id: quote.id,
      user: admin,
      data: { status: 'approved' },
      context: { disableRevalidate: true },
    })
    const where = { quote: { equals: quote.id } }
    const req = await request({})
    const visible = async () =>
      (await payload.find({ collection: 'products', where, req, depth: 0, overrideAccess: false }))
        .docs
    expect(await visible()).toHaveLength(0)
    const { name, value } = guestQuoteCookie(quote.id, payload.secret)
    req.headers.set('cookie', name + '=' + value)
    const [product] = await visible()
    const owner = await payload.create({
      collection: 'users',
      data: { email: 'owner@example.com', password: 'fixture-password', roles: ['customer'] },
    })
    req.user = { ...owner, collection: 'users' }
    expect(await visible()).toHaveLength(0)
    req.user = null
    expect(product?.priceInCAD).toBe(500)
    expect(product.inventory).toBeNull()
    const items = [{ product: product.id, quantity: 101 }]
    const cart = await payload.create({
      collection: 'carts',
      req,
      data: {
        currency: 'CAD',
        fulfillmentMethod: 'pickup',
        pickupContact: { firstName: 'Test', lastName: 'Guest', phone: '555-0100' },
        items,
      },
    })
    expect(cart.subtotal).toBe(50500)
    const pay = async (authorized: boolean) => {
      const paymentReq = await request({
        cartID: cart.id,
        secret: cart.secret,
        customerEmail: 'guest@example.com',
      })
      if (authorized) paymentReq.headers.set('cookie', name + '=' + value)
      return initiate(paymentReq)
    }
    const paid = await pay(true)
    expect(paid.status).toBe(200)
    req.headers.delete('cookie')
    expect((await pay(false)).ok).toBe(false)
    const expired = await request({})
    expired.query = { secret: cart.secret }
    const saved = await payload.findByID({
      collection: 'carts',
      id: cart.id,
      req: expired,
      depth: 2,
      overrideAccess: false,
    })
    expect(saved.items?.[0].product).not.toMatchObject({ slug: product.slug })
    const confirmed = await confirm(
      await request({
        cartID: cart.id,
        secret: cart.secret,
        customerEmail: 'guest@example.com',
        paymentIntentID: (await paid.json()).paymentIntentID,
      }),
    )
    expect(confirmed.status).toBe(200)
    expect((await confirmed.json()).summary.total).toBe(50500)
    const print = (await payload.find({ collection: 'prints', depth: 0 })).docs[0]
    expect(print).toMatchObject({
      status: 'queued',
      purpose: 'customer',
      layoutReviewRequired: true,
      sourceModels: [selection.model],
      reviewedProjects: [project.id],
      preparedProject: null,
      estimatedRetailValue: 50500,
      estimatedWeight: 202,
      estimatedDuration: 1515,
      notes: expect.stringContaining('101 ×'),
    })
    const buy = async (lines: typeof items) => {
      const authorized = await request({})
      authorized.headers.set('cookie', name + '=' + value)
      const next = await payload.create({
        collection: 'carts',
        req: authorized,
        data: {
          currency: 'CAD',
          fulfillmentMethod: 'pickup',
          pickupContact: cart.pickupContact,
          items: lines,
        },
      })
      const data = { cartID: next.id, secret: next.secret, customerEmail: 'guest@example.com' }
      authorized.data = data
      const intent = await initiate(authorized)
      expect(intent.status).toBe(200)
      const result = await confirm(
        await request({ ...data, paymentIntentID: (await intent.json()).paymentIntentID }),
      )
      expect(result.status).toBe(200)
      return (await payload.find({ collection: 'prints', depth: 0, sort: '-id', limit: 1 })).docs[0]
    }
    const exact = await buy([{ product: product.id, quantity: 1 }])
    expect(exact).toMatchObject({
      layoutReviewRequired: false,
      preparedProject: project.id,
      estimatedDuration: 15,
    })
    const shop = await payload.create({
      collection: 'products',
      context: { disableRevalidate: true },
      data: {
        title: 'Shop',
        slug: 'shop-product',
        _status: 'published',
        inventory: 5,
        priceInCADEnabled: true,
        priceInCAD: 200,
      },
    })
    const mixed = await buy([
      { product: product.id, quantity: 1 },
      { product: shop.id, quantity: 2 },
    ])
    expect(mixed).toMatchObject({
      layoutReviewRequired: true,
      reviewedProjects: [project.id],
      preparedProject: null,
      notes: expect.stringContaining('2 × Shop'),
      estimatedWeight: null,
      estimatedDuration: null,
      estimatedRetailValue: 900,
    })
    await expect(payload.delete({ collection: 'models', id: project.id })).rejects.toMatchObject({
      status: 409,
    })
    expect(
      (await payload.findByID({ collection: 'products', id: product.id })).inventory,
    ).toBeNull()
    await expect(payload.delete({ collection: 'models', id: selection.model })).rejects.toThrow(
      /locked/,
    )
    await expect(
      payload.create({
        collection: 'carts',
        req,
        data: { currency: 'CAD', fulfillmentMethod: 'pickup', items },
      }),
    ).rejects.toThrow(/unavailable/)
    await expect(
      payload.update({ collection: 'gcodes', id: slice.id, data: { priceOverride: 700 } }),
    ).rejects.toThrow(/locked/)
    await payload.db.updateOne({
      collection: 'products',
      id: product.id,
      data: { priceInCAD: 700 },
    })
    req.headers.set('cookie', name + '=' + value)
    await expect(
      payload.create({
        collection: 'carts',
        req,
        data: { currency: 'CAD', fulfillmentMethod: 'pickup', items },
      }),
    ).rejects.toThrow(/operator review/)
    await payload.db.updateOne({ collection: 'quotes', id: quote.id, data: { customer: owner.id } })
    expect(await visible()).toHaveLength(0)
    req.user = { ...owner, collection: 'users' }
    expect(await visible()).toHaveLength(1)
  })

  it.each([
    { rows: 1, flow: 'direct' },
    { rows: 9, flow: 'direct' },
    { rows: 2, flow: 'delayed' },
    { rows: 3, flow: 'concurrent' },
  ])('settles and retries pickup ($flow, $rows rows)', async ({ rows, flow }) => {
    const account =
      flow === 'concurrent'
        ? await payload.create({
            collection: 'users',
            data: { email: 'buyer@example.com', password: 'fixture-password', roles: ['customer'] },
          })
        : null
    const buyerRequest = async (data: Record<string, unknown>) => {
      const req = await request(data)
      if (account) req.user = { ...account, collection: 'users' }
      return req
    }
    const product = await payload.create({
      collection: 'products',
      context: { disableRevalidate: true },
      data: {
        title: `Settlement fixture ${rows}`,
        slug: `settlement-fixture-${rows}`,
        _status: 'published',
        inventory: 20,
        priceInCADEnabled: true,
        priceInCAD: 1000,
      },
    })
    const coupon = await payload.create({
      collection: 'coupons',
      data: {
        title: `Test coupon ${rows}`,
        code: `TEST${rows}`,
        appliesTo: 'cart',
        discountType: 'percentage',
        percentOff: 10,
      },
    })
    const pickupContact = { firstName: 'Test', lastName: 'Buyer', phone: '555-0100' }
    const cart = await payload.create({
      collection: 'carts',
      data: {
        ...(account ? { customer: account.id } : {}),
        currency: 'CAD',
        couponCode: coupon.code,
        fulfillmentMethod: 'pickup',
        pickupContact,
        items: Array.from({ length: rows }, () => ({ product: product.id, quantity: 1 })),
      },
    })
    if (flow === 'delayed') {
      const originalCount = stripeState.intents.size
      const updatePrice = (priceInCAD: number) =>
        payload.update({
          collection: 'products',
          id: product.id,
          data: { priceInCAD },
          context: { disableRevalidate: true },
        })
      await updatePrice(1200)
      const stale = await initiate(
        await buyerRequest({
          cartID: cart.id,
          secret: cart.secret,
          customerEmail: 'buyer@example.com',
        }),
      )
      expect(stale.ok).toBe(false)
      expect(stripeState.intents.size).toBe(originalCount)
      await updatePrice(1000)
    }
    const paymentResponse = await initiate(
      await buyerRequest({
        cartID: cart.id,
        secret: cart.secret,
        customerEmail: 'buyer@example.com',
      }),
    )
    expect(paymentResponse.status).toBe(200)
    const payment = await paymentResponse.json()
    const transaction = await payload.findByID({
      collection: 'transactions',
      id: payment.transactionID,
      depth: 0,
    })
    expect(transaction.items?.[0].id).not.toBe(cart.items?.[0].id)
    const intent = stripeState.intents.get(payment.paymentIntentID)!
    const metadata = intent.metadata as Record<string, string>
    expect(Boolean(metadata.cartItemsSnapshot)).toBe(rows !== 9)

    const sendEmail = vi.mocked(payload.sendEmail)
    sendEmail.mockClear()
    const deliver = async (signature = 'fixture', object = intent) => {
      const webhook = payload.config.endpoints.find(({ path }) => path.endsWith('/stripe/webhooks'))
      if (!webhook) throw new Error('Stripe webhook endpoint missing')
      const req = await request({})
      req.headers.set('stripe-signature', signature)
      req.text = async () =>
        JSON.stringify({ id: 'evt_fixture', type: 'payment_intent.succeeded', data: { object } })
      return webhook.handler(req)
    }
    if (flow === 'delayed') {
      expect((await deliver('')).status).toBe(400)
      stripeState.constructEvent.mockImplementationOnce(() => {
        throw new Error('Invalid signature')
      })
      expect((await deliver()).status).toBe(400)
      expect(sendEmail).not.toHaveBeenCalled()
      expect((await deliver('fixture', { id: 'unrelated', metadata: {} })).status).toBe(200)
      const amount = intent.amount
      intent.amount = 0
      expect((await deliver()).status).toBe(500)
      expect(sendEmail).not.toHaveBeenCalled()
      intent.amount = amount
      const secondAttempt = await initiate(
        await buyerRequest({
          cartID: cart.id,
          secret: cart.secret,
          customerEmail: 'buyer@example.com',
        }),
      )
      expect(secondAttempt.status).toBe(200)
      const second = stripeState.intents.get((await secondAttempt.json()).paymentIntentID)!
      expect(await (await deliver()).json()).toEqual({ received: true })
      expect(
        (await payload.findByID({ collection: 'transactions', id: transaction.id })).status,
      ).toBe('succeeded')
      expect(
        (await payload.findByID({ collection: 'carts', id: cart.id })).purchasedAt,
      ).toBeTruthy()
      expect((await deliver('fixture', second)).status).toBe(500)
      expect(sendEmail).toHaveBeenCalledTimes(2)
    }

    const confirmationData = {
      cartID: cart.id,
      secret: cart.secret,
      customerEmail: 'buyer@example.com',
      paymentIntentID: payment.paymentIntentID,
    }
    const browser = await buyerRequest(confirmationData)
    const [firstResponse, ...callbacks] = await Promise.all([
      confirm(browser),
      ...(flow === 'concurrent' ? [deliver(), deliver()] : []),
    ])
    for (const callback of callbacks) expect(callback.status).toBe(200)
    expect(firstResponse.status).toBe(200)
    const first = await firstResponse.json()
    const retryResponse = await confirm(await buyerRequest(confirmationData))
    expect(retryResponse.status).toBe(200)
    expect(await retryResponse.json()).toEqual(first)
    expect(sendEmail.mock.calls.map(([message]) => message.to).sort()).toEqual([
      'admin@example.com',
      'buyer@example.com',
    ])

    const orders = await payload.find({
      collection: 'orders',
      where: { transactions: { equals: transaction.id } },
    })
    expect(orders.totalDocs).toBe(1)
    const prints = await payload.find({
      collection: 'prints',
      where: { order: { equals: orders.docs[0].id } },
      depth: 0,
    })
    expect(prints.totalDocs).toBe(1)
    expect(prints.docs[0]).toMatchObject({
      status: 'queued',
      purpose: 'customer',
      layoutReviewRequired: false,
      estimatedRetailValue: rows * 1000,
      recipient: 'Test Buyer',
      estimatedWeight: null,
      estimatedDuration: null,
    })
    if (account) expect(orders.docs[0].customer).toMatchObject({ id: account.id })
    expect(orders.docs[0]).toMatchObject({
      fulfillmentMethod: 'pickup',
      pickupContact,
      summary: { total: rows * 900, currency: 'CAD' },
    })
    expect(first.summary.total).toBe(rows * 900)
    expect(first.summary.lines).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'discount', amount: -rows * 100 })]),
    )
    const redemptions = await payload.find({
      collection: 'coupon-redemptions',
      where: { transaction: { equals: transaction.id } },
    })
    expect(redemptions.totalDocs).toBe(1)
    expect(redemptions.docs[0].discountAmount).toBe(rows * 100)
    const settled = await payload.findByID({ collection: 'transactions', id: transaction.id })
    expect(settled.status).toBe('succeeded')
    const updatedProduct = await payload.findByID({ collection: 'products', id: product.id })
    expect(updatedProduct.inventory).toBe(20 - rows)
  })
})
