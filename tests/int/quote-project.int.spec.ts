// @vitest-environment node
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { findAccessibleQuote } from '@/lib/quotes/findAccessibleQuote'
import { deleteModelIfUnreferenced } from '@/lib/quotes/modelUploads'
import config from '@/payload.config'

describe('quote prepared projects', () => {
  let payload: Payload

  beforeAll(async () => {
    const base = await config
    const db = sqliteAdapter({ client: { url: 'file::memory:' } })
    payload = await getPayload({
      key: 'quote-project-tests',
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

  it('archives one private project for the full quote without changing its price or triggering slicing', async () => {
    const admin = await payload.create({
      collection: 'users',
      data: {
        email: 'owner@example.com',
        password: 'fixture-password',
        roles: ['admin'],
      },
    })
    const customer = await payload.create({
      collection: 'users',
      data: {
        email: 'buyer@example.com',
        password: 'fixture-password',
        roles: ['customer'],
      },
    })
    const source = await payload.db.create({
      collection: 'models',
      data: {
        kind: 'source',
        originalFilename: 'source.stl',
        customer: customer.id,
      },
    })
    const project = await payload.db.create({
      collection: 'models',
      data: {
        kind: 'prepared',
        originalFilename: 'private.3mf',
        filename: 'private.3mf',
      },
    })
    const quote = await payload.db.create({
      collection: 'quotes',
      data: {
        status: 'in-review',
        subtotal: 1234,
        customer: customer.id,
        customerEmail: customer.email,
        accessToken: 'fixture-token',
        items: [
          {
            id: 'line',
            model: source.id,
            quantity: 1,
            filamentSlots: [{ id: 'slot', colour: null }],
          },
          {
            id: 'line2',
            model: source.id,
            quantity: 2,
            filamentSlots: [{ id: 'slot2', colour: null }],
          },
        ],
      },
    })
    const ref = {
      collection: 'quotes',
      id: quote.id,
      overrideAccess: false,
    } as const
    await expect(
      payload.update({
        ...ref,
        user: admin,
        data: { preparedProject: source.id },
      }),
    ).rejects.toMatchObject({ status: 400 })
    await payload.update({
      ...ref,
      user: admin,
      data: { preparedProject: project.id },
    })
    expect(await payload.findByID({ ...ref, user: admin, depth: 0 })).toMatchObject({
      preparedProject: project.id,
      subtotal: 1234,
      status: 'in-review',
    })
    expect((await payload.count({ collection: 'gcodes' })).totalDocs).toBe(0)
    expect(payload.sendEmail).not.toHaveBeenCalled()
    expect(await payload.findByID({ ...ref, user: customer })).not.toHaveProperty('preparedProject')
    const guest = await findAccessibleQuote({
      quoteID: quote.id,
      accessToken: 'fixture-token',
      customerEmail: customer.email,
      user: null,
      payload,
    })
    expect(guest?.id).toBe(quote.id)
    expect(guest).not.toHaveProperty('preparedProject')
    await payload.update({
      ...ref,
      user: customer,
      data: { preparedProject: null },
    })
    expect((await payload.findByID({ ...ref, user: admin, depth: 0 })).preparedProject).toBe(
      project.id,
    )
    expect(await deleteModelIfUnreferenced({ modelID: project.id, payload })).toBe(false)
    await expect(
      payload.delete({ collection: 'models', id: project.id, user: admin }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      payload.update({
        collection: 'models',
        id: project.id,
        user: admin,
        data: {},
        file: {
          name: 'changed.3mf',
          mimetype: 'application/octet-stream',
          data: Buffer.from('test'),
          size: 4,
        },
      }),
    ).rejects.toMatchObject({ status: 409 })
    const saved = await payload.findByID({ ...ref, user: admin, depth: 0 })
    await payload.update({
      ...ref,
      user: customer,
      data: { items: saved.items.map((item) => ({ ...item, quantity: item.quantity + 1 })) },
    })
    expect((await payload.findByID({ ...ref, user: admin, depth: 0 })).preparedProject).toBeNull()
    expect(
      await payload.findByID({ collection: 'models', id: project.id, user: admin }),
    ).toBeTruthy()
    await payload.db.updateOne({
      collection: 'quotes',
      id: quote.id,
      data: { status: 'approved', subtotal: 1234, preparedProject: null },
    })
    await payload.update({
      ...ref,
      user: admin,
      data: { preparedProject: project.id },
    })
    expect(await payload.findByID({ ...ref, user: admin, depth: 0 })).toMatchObject({
      preparedProject: project.id,
      status: 'approved',
      subtotal: 1234,
    })
    expect(payload.sendEmail).not.toHaveBeenCalled()
  })
})
