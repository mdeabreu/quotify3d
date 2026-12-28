// @vitest-environment node
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@/payload.config'

describe('workshop admin joins', () => {
  let payload: Payload

  beforeAll(async () => {
    const base = await config
    const db = sqliteAdapter({ client: { url: 'file::memory:' } })
    payload = await getPayload({
      key: 'workshop-joins-tests',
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
  })

  afterAll(async () => {
    if (payload) await payload.destroy()
  })

  it('links by customer and quote IDs only and hides joins from customers', async () => {
    const admin = await payload.create({
      collection: 'users',
      data: { email: 'admin@example.com', password: 'fixture-password', roles: ['admin'] },
    })
    const customer = await payload.create({
      collection: 'users',
      data: { email: 'buyer@example.com', password: 'fixture-password', roles: ['customer'] },
    })
    const asAdmin = { user: admin, overrideAccess: false, depth: 2 }
    const asCustomer = { ...asAdmin, user: customer }
    const guest = { customerEmail: customer.email }
    await payload.db.create({ collection: 'quotes', data: guest })
    await payload.db.create({ collection: 'models', data: guest })

    const user = { collection: 'users', id: customer.id } as const
    expect(await payload.findByID({ ...user, ...asAdmin })).toMatchObject({
      quotes: { docs: [] },
      models: { docs: [] },
    })

    const quote = await payload.db.create({ collection: 'quotes', data: { customer: customer.id } })
    const model = await payload.db.create({ collection: 'models', data: { customer: customer.id } })
    const product = await payload.db.create({
      collection: 'products',
      data: { title: 'Fixture product', slug: 'fixture-product', quote: quote.id },
    })

    expect(await payload.findByID({ ...user, ...asAdmin })).toMatchObject({
      quotes: { docs: [quote.id] },
      models: { docs: [model.id] },
    })
    const source = { collection: 'quotes', id: quote.id } as const
    expect(await payload.findByID({ ...source, ...asAdmin })).toMatchObject({
      products: { docs: [product.id] },
    })
    const profile = await payload.findByID({ ...user, ...asCustomer })
    expect(profile).not.toHaveProperty('quotes')
    expect(profile).not.toHaveProperty('models')
    expect(await payload.findByID({ ...source, ...asCustomer })).not.toHaveProperty('products')

    for (let i = 0; i < 5; i++) {
      await payload.db.create({ collection: 'quotes', data: { customer: customer.id } })
    }
    const page = await payload.findByID({ ...user, ...asAdmin })
    expect(page.quotes?.docs).toHaveLength(5)
    expect(page.quotes?.hasNextPage).toBe(true)
  })
})
