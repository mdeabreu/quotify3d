// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import config from '@/payload.config'
import { getServerSideURL } from '@/utilities/getURL'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

let payload: Payload
let directory: string
const sendEmail = vi.fn<Payload['sendEmail']>()
const feedbackSubject = 'How was your order?'

describe('order feedback emails', () => {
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
  })

  beforeEach(() => {
    sendEmail.mockReset().mockResolvedValue(undefined)
  })

  afterAll(async () => {
    if (payload) await payload.destroy()
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  it('sends only after an explicit check and retries a failed external-link email', async () => {
    await payload.updateGlobal({
      slug: 'fulfillmentSettings',
      data: {
        feedbackEmailMessage: 'Thanks for your order!\n\nHow did we do?',
        feedbackEmailLink: {
          label: 'Leave a review',
          type: 'custom',
          url: 'https://example.com/review',
        },
      },
    })
    const order = await payload.create({
      collection: 'orders',
      data: { customerEmail: 'buyer@example.com', fulfillmentMethod: 'shipping' },
    })
    sendEmail.mockClear()

    await payload.update({ collection: 'orders', id: order.id, data: { status: 'completed' } })
    expect(sendEmail).not.toHaveBeenCalled()

    sendEmail.mockRejectedValueOnce(new Error('SMTP unavailable'))
    const failed = await payload.update({
      collection: 'orders',
      id: order.id,
      data: { sendFeedbackEmail: true },
    })
    expect(failed.feedbackEmailSentAt).toBeFalsy()

    const sent = await payload.update({ collection: 'orders', id: order.id, data: {} })
    expect(sent.feedbackEmailSentAt).toEqual(expect.any(String))
    await payload.update({ collection: 'orders', id: order.id, data: { sendFeedbackEmail: true } })
    expect(sendEmail).toHaveBeenCalledTimes(2)
    expect(sendEmail).toHaveBeenLastCalledWith(
      expect.objectContaining({ subject: feedbackSubject, to: 'buyer@example.com' }),
    )
    const html = String(sendEmail.mock.lastCall?.[0].html)
    expect(html).toMatch(/Thanks for your order!<br\s*\/><br\s*\/>How did we do\?/)
    expect(html).toContain('href="https://example.com/review"')
    expect(html).toContain('Leave a review')
  })

  it('sends one feedback email for overlapping saves, including a pickup-ready save', async () => {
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
        pickupReadyInstructions: 'Use the side entrance.',
        feedbackEmailMessage: 'Please tell us about your order.',
        feedbackEmailLink: {
          label: 'Share feedback',
          type: 'reference',
          reference: { relationTo: 'pages', value: page.id },
        },
      },
    })
    const customer = await payload.create({
      collection: 'users',
      data: { email: 'account@example.com', password: 'fixture-password', roles: ['customer'] },
    })
    const order = await payload.create({
      collection: 'orders',
      data: { customer: customer.id, fulfillmentMethod: 'pickup' },
    })
    sendEmail.mockClear()

    let releaseSend: () => void = () => {}
    const ongoingSend = new Promise<void>((resolve) => {
      releaseSend = resolve
    })
    let firstFeedback = true
    sendEmail.mockImplementation(async ({ subject }) => {
      if (subject === feedbackSubject && firstFeedback) {
        firstFeedback = false
        await ongoingSend
      }
    })
    const update = payload.update({
      collection: 'orders',
      id: order.id,
      data: { readyForPickup: true, sendFeedbackEmail: true },
    })

    try {
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(2))
      await payload.update({
        collection: 'orders',
        id: order.id,
        data: { sendFeedbackEmail: true },
      })
    } finally {
      releaseSend()
      await update
    }

    expect(sendEmail.mock.calls.map(([email]) => email.subject)).toEqual([
      `Your order #${order.id} is ready for pickup`,
      feedbackSubject,
    ])
    expect(sendEmail.mock.lastCall?.[0].to).toBe('account@example.com')
    expect(sendEmail.mock.lastCall?.[0].html).toContain(
      `href="${new URL('/feedback', getServerSideURL())}"`,
    )
  })
})
