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
})
