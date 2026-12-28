// @vitest-environment node
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, type Payload, type RequiredDataFromCollectionSlug } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import config from '@/payload.config'

describe('workshop prints', () => {
  let payload: Payload

  beforeAll(async () => {
    const base = await config
    const db = sqliteAdapter({ client: { url: 'file::memory:' } })
    payload = await getPayload({
      key: 'prints-tests',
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
  })

  afterAll(async () => {
    if (payload) await payload.destroy()
  })

  it('allows a name alone, records past work and keeps the queue private and silent', async () => {
    const admin = await payload.create({
      collection: 'users',
      data: {
        email: 'admin@example.com',
        password: 'fixture-password',
        roles: ['admin'],
      },
    })
    const customer = await payload.create({
      collection: 'users',
      data: {
        email: 'customer@example.com',
        password: 'fixture-password',
        roles: ['customer'],
      },
    })
    const prints = {
      collection: 'prints',
      overrideAccess: false,
      user: admin,
    } as const
    // Omit both required selects to exercise the defaults Payload applies on creation.
    const data = {
      name: 'Bracket',
    } as RequiredDataFromCollectionSlug<'prints'>
    const plan = await payload.create({ ...prints, data })
    expect(plan).toMatchObject({
      purpose: 'personal',
      status: 'planning',
      _order: expect.any(String),
    })
    const model = await payload.db.create({
      collection: 'models',
      data: { originalFilename: 'cube.stl' },
    })
    const second = await payload.db.create({
      collection: 'models',
      data: { originalFilename: 'support.stl' },
    })
    const completedAt = '2025-02-03T12:00:00.000Z'
    const gift = await payload.create({
      ...prints,
      depth: 0,
      data: {
        name: 'Gift',
        sourceURL: 'https://example.com/model',
        purpose: 'gift',
        sourceModels: [model.id, second.id],
        recipient: customer.email,
        status: 'completed',
        completedAt,
      },
    })
    expect(gift.completedAt).toBe(completedAt)
    expect(gift.sourceModels).toEqual([model.id, second.id])
    const edited = await payload.update({
      ...prints,
      id: gift.id,
      data: { notes: 'Kept in the library' },
    })
    expect(edited.completedAt).toBe(completedAt)
    await expect(
      payload.update({ ...prints, id: plan.id, data: { sourceURL: 'javascript:alert(1)' } }),
    ).rejects.toMatchObject({ status: 400 })
    const reopened = await payload.update({
      ...prints,
      id: gift.id,
      data: { status: 'queued' },
    })
    expect(reopened.completedAt).toBeNull()
    const done = await payload.update({
      ...prints,
      id: gift.id,
      data: { status: 'completed' },
    })
    expect(done.completedAt).toBeTruthy()
    expect(payload.sendEmail).not.toHaveBeenCalled()

    for (const user of [null, customer]) {
      const denied = { ...prints, user }
      await expect(payload.find(denied)).rejects.toMatchObject({ status: 403 })
      await expect(payload.create({ ...denied, data })).rejects.toMatchObject({
        status: 403,
      })
      await expect(
        payload.update({
          ...denied,
          id: plan.id,
          data: { status: 'printing' },
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(payload.delete({ ...denied, id: plan.id })).rejects.toMatchObject({
        status: 403,
      })
    }
  })

  it('keeps files linked to prints through quote deletion without exposing print history', async () => {
    const admin = await payload.create({
      collection: 'users',
      data: { email: 'owner@example.com', password: 'fixture-password', roles: ['admin'] },
    })
    const customer = await payload.create({
      collection: 'users',
      data: { email: 'buyer@example.com', password: 'fixture-password', roles: ['customer'] },
    })
    const source = await payload.db.create({
      collection: 'models',
      data: { kind: 'source', originalFilename: 'source.stl', customer: customer.id },
    })
    const project = await payload.db.create({
      collection: 'models',
      data: { kind: 'prepared', originalFilename: 'print.3mf' },
    })
    const unused = await payload.db.create({
      collection: 'models',
      data: { kind: 'source', originalFilename: 'unused.stl', customer: customer.id },
    })
    const quote = await payload.db.create({
      collection: 'quotes',
      data: {
        customer: customer.id,
        items: [
          { id: 'line', model: source.id, quantity: 1 },
          { id: 'unused', model: unused.id, quantity: 1 },
        ],
      },
    })
    const order = await payload.db.create({
      collection: 'orders',
      data: { customer: customer.id, currency: 'CAD', amount: 500, status: 'processing' },
    })
    const asAdmin = { user: admin, overrideAccess: false, depth: 2 }
    const asBuyer = { ...asAdmin, user: customer }
    const print = await payload.create({
      collection: 'prints',
      ...asAdmin,
      data: {
        name: 'Retained',
        purpose: 'customer',
        status: 'completed',
        sourceModels: [source.id],
        preparedProject: project.id,
        order: order.id,
      },
    })
    const orderRef = { collection: 'orders', id: order.id } as const
    const sourceRef = { collection: 'models', id: source.id } as const
    expect(await payload.findByID({ ...orderRef, ...asAdmin })).toMatchObject({
      prints: { docs: [print.id] },
    })
    expect(await payload.findByID({ ...sourceRef, ...asAdmin })).toMatchObject({
      sourcePrints: { docs: [print.id] },
      preparedPrints: { docs: [] },
    })
    expect(await payload.findByID({ ...sourceRef, ...asAdmin, id: project.id })).toMatchObject({
      sourcePrints: { docs: [] },
      preparedPrints: { docs: [print.id] },
    })
    expect(await payload.findByID({ ...orderRef, ...asBuyer })).not.toHaveProperty('prints')
    const visible = await payload.findByID({ ...sourceRef, ...asBuyer })
    expect(visible).not.toHaveProperty('sourcePrints')
    expect(visible).not.toHaveProperty('preparedPrints')
    await payload.delete({ collection: 'quotes', id: quote.id, ...asBuyer })
    expect(
      await payload.count({ collection: 'models', where: { id: { equals: unused.id } } }),
    ).toMatchObject({ totalDocs: 0 })
    expect(
      await payload.findByID({ collection: 'prints', id: print.id, ...asAdmin }),
    ).toMatchObject({
      sourceModels: [{ id: source.id }],
      preparedProject: { id: project.id },
    })
    for (const ref of [
      { ...sourceRef, ...asBuyer },
      { ...sourceRef, id: project.id, ...asAdmin },
    ]) {
      await expect(payload.delete(ref)).rejects.toMatchObject({ status: 409 })
      await expect(
        payload.update({
          ...ref,
          data: {},
          file: {
            name: 'replacement.stl',
            data: Buffer.from('test'),
            size: 4,
            mimetype: 'model/stl',
          },
        }),
      ).rejects.toMatchObject({ status: 409 })
    }
    await expect(
      payload.update({
        collection: 'prints',
        id: print.id,
        ...asAdmin,
        data: { preparedProject: source.id },
      }),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('duplicates files and estimates without carrying over private details or completion', async () => {
    const source = await payload.db.create({
      collection: 'models',
      data: { kind: 'personal', originalFilename: 'part.stl' },
    })
    const project = await payload.db.create({
      collection: 'models',
      data: { kind: 'prepared', originalFilename: 'layout.3mf' },
    })
    const order = await payload.db.create({
      collection: 'orders',
      data: { amount: 0 },
    })
    const prints = { collection: 'prints', depth: 0 } as const
    const setup = {
      name: 'Reprint',
      sourceURL: 'https://example.com/layout',
      sourceModels: [source.id],
      preparedProject: project.id,
      estimatedRetailValue: 2500,
      estimatedWeight: 24.5,
    }
    const original = await payload.create({
      ...prints,
      data: {
        ...setup,
        order: order.id,
        status: 'completed',
        purpose: 'customer',
        recipient: 'Pat',
        notes: 'Contact Pat',
      },
    })
    const copy = await payload.create({
      ...prints,
      duplicateFromID: original.id,
      data: {} as RequiredDataFromCollectionSlug<'prints'>,
    })
    expect(copy).toMatchObject({
      ...setup,
      status: 'planning',
      purpose: 'personal',
      completedAt: null,
      order: null,
      recipient: null,
      notes: null,
    })
    expect(copy.estimatedDuration == null).toBe(true)
    expect(copy._order).not.toBe(original._order)
    const edited = await payload.update({
      ...prints,
      id: copy.id,
      data: {
        estimatedWeight: 12,
        estimatedDuration: 1800,
        estimatedRetailValue: 0,
      },
    })
    expect(edited).toMatchObject({
      estimatedWeight: 12,
      estimatedDuration: 1800,
      estimatedRetailValue: 0,
    })
    expect(await payload.findByID({ ...prints, id: original.id })).toMatchObject({
      ...setup,
      status: 'completed',
      purpose: 'customer',
      completedAt: original.completedAt,
      order: order.id,
      recipient: 'Pat',
      notes: 'Contact Pat',
    })
    expect(payload.sendEmail).not.toHaveBeenCalled()
  })

  it('saves edits with a quick action and rejects stale actions without overwriting changes', async () => {
    const collection = 'prints' as const
    const print = await payload.create({
      collection,
      data: { name: 'Test queue', status: 'planning', purpose: 'personal' },
    })
    const advance = (from: string, updatedAt: string) => {
      const data = {
        status: 'queued' as const,
        notes: 'Keep these edits',
        statusAction: { from, updatedAt },
      }
      return payload.update({ collection, id: print.id, data })
    }
    const queued = await advance(print.status, print.updatedAt)
    expect(queued).toMatchObject({ status: 'queued', notes: 'Keep these edits' })
    expect(queued).not.toHaveProperty('statusAction')
    const changed = await payload.update({
      collection,
      id: print.id,
      data: { status: 'cancelled', notes: 'Later edit' },
    })
    await expect(advance(print.status, changed.updatedAt)).rejects.toMatchObject({ status: 409 })
    await expect(advance(changed.status, print.updatedAt)).rejects.toMatchObject({ status: 409 })
    expect(await payload.findByID({ collection, id: print.id })).toMatchObject({
      status: 'cancelled',
      notes: 'Later edit',
    })
  })
})
