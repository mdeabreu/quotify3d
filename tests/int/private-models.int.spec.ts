// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { strToU8, zipSync } from 'fflate'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@/payload.config'
import type { User } from '@/payload-types'

const cacheKey = 'private-models-tests'
const password = 'fixture-password'
const project = Buffer.from(zipSync({ '3D/3dmodel.model': strToU8('<model/>') }))
const file = (name = 'project.3mf', data = project) => ({
  name,
  data,
  size: data.length,
  mimetype: 'application/octet-stream',
})
const stl = () => file('part.stl', Buffer.from('solid part\nendsolid part'))
const collection = 'models' as const

describe('private workshop models', () => {
  let payload: Payload
  let directory: string
  let admin: User
  let customer: User

  beforeAll(async () => {
    const base = await config
    const db = sqliteAdapter({ client: { url: 'file::memory:' } })
    directory = await mkdtemp(path.join(tmpdir(), 'private-models-'))
    payload = await getPayload({
      key: cacheKey,
      config: {
        ...base,
        collections: base.collections.map((entry) =>
          entry.slug === collection && entry.upload
            ? { ...entry, upload: { ...entry.upload, staticDir: directory } }
            : entry,
        ),
        db: {
          ...db,
          name: db.name ?? 'sqlite',
          allowIDOnCreate: db.allowIDOnCreate ?? false,
          defaultIDType: db.defaultIDType ?? 'number',
        },
        jobs: { ...base.jobs, autoRun: [] },
      },
    })
    admin = await payload.create({
      collection: 'users',
      data: { email: 'admin@example.com', password, roles: ['admin'] },
    })
    customer = await payload.create({
      collection: 'users',
      data: { email: 'customer@example.com', password, roles: ['customer'] },
    })
  })

  afterAll(async () => {
    if (payload) await payload.destroy()
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  const download = async (filename: string, user: User | null) => {
    const auth =
      user && (await payload.login({ collection: 'users', data: { email: user.email, password } }))
    return handleEndpoints({
      config: payload.config,
      payloadInstanceCacheKey: cacheKey,
      request: new Request('http://localhost:3000/api/models/file/' + filename, {
        headers: auth ? { Authorization: 'JWT ' + auth.token } : {},
      }),
    })
  }

  it('preserves guest and account uploads and rejects attempts to relabel them', async () => {
    const guest = await payload.create({
      collection,
      overrideAccess: false,
      data: { customerEmail: 'guest@example.com' },
      file: stl(),
    })
    expect(guest.kind).toBe('source')
    const owner = { collection, user: customer, overrideAccess: false, depth: 0 }
    const source = await payload.create({ ...owner, data: {}, file: stl() })
    expect(source.customer).toBe(customer.id)
    expect((await download(source.filename!, customer)).status).toBe(200)
    await expect(
      payload.update({ ...owner, id: source.id, data: { kind: 'personal' } }),
    ).rejects.toThrow()
    expect((await payload.findByID({ ...owner, id: source.id })).kind).toBe('source')
  })

  it.each(['personal', 'prepared'] as const)(
    'keeps %s uploads private through metadata, files and quote items',
    async (kind) => {
      const options = { collection, overrideAccess: false, depth: 0 }
      const model = await payload.create({
        ...options,
        user: admin,
        data: { kind, customer: customer.id, customerEmail: customer.email },
        file: file(),
      })
      expect(model.customer).toBeFalsy()
      expect(model.customerEmail).toBeFalsy()
      expect(model.kind).toBe(kind)
      for (const user of [null, customer]) {
        await expect(
          payload.create({
            ...options,
            user,
            data: { kind, customerEmail: customer.email },
            file: file(),
          }),
        ).rejects.toMatchObject({ status: 403 })
        await expect(payload.findByID({ ...options, user, id: model.id })).rejects.toThrow()
        expect([403, 404]).toContain((await download(model.filename!, user)).status)
        await expect(
          payload.create({
            collection: 'quotes',
            user,
            overrideAccess: false,
            data: {
              status: 'new',
              customerEmail: customer.email,
              items: [{ quantity: 1, model: model.id }],
            },
          }),
        ).rejects.toThrow(/quote source/)
      }
      const response = await download(model.filename!, admin)
      expect(response.status).toBe(200)
      expect(Buffer.from(await response.arrayBuffer())).toEqual(project)
    },
  )

  it('rejects non-project files and preserves the saved project on a failed replacement', async () => {
    const options = { collection, user: admin, overrideAccess: false }
    const invalid = () => [stl(), file('invalid.3mf', Buffer.from('invalid archive'))]
    for (const upload of invalid()) {
      await expect(
        payload.create({ ...options, data: { kind: 'prepared' }, file: upload }),
      ).rejects.toMatchObject({ status: 400 })
    }
    const model = await payload.create({ ...options, data: { kind: 'prepared' }, file: file() })
    for (const upload of invalid()) {
      await expect(
        payload.update({ ...options, id: model.id, data: {}, file: upload }),
      ).rejects.toMatchObject({ status: 400 })
    }
    const response = await download(model.filename!, admin)
    expect(response.status).toBe(200)
    expect(Buffer.from(await response.arrayBuffer())).toEqual(project)
  })
})
