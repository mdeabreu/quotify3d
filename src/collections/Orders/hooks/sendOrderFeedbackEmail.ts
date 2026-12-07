import type { Order } from '@/payload-types'
import type { CollectionAfterChangeHook } from 'payload'

import { logSentEmail } from '@/utilities/email/logSentEmail'
import { parseFeedbackURL } from '@/utilities/email/parseFeedbackURL'
import { resolveCustomerRecipient } from '@/utilities/email/resolveCustomerRecipient'
import { getServerSideURL } from '@/utilities/getURL'
import { resolveRelationID } from '@/utilities/resolveRelationID'
import { render } from '@react-email/components'
import OrderFeedbackEmail, { ORDER_FEEDBACK_SUBJECT } from 'emails/order-feedback'

import { SKIP_PICKUP_READY_EMAIL_CONTEXT } from './sendOrderReadyForPickupEmail'

// Allow a later save to retry if an earlier process stopped during delivery.
const SEND_LEASE_MS = 30 * 60 * 1000

export const sendOrderFeedbackEmail: CollectionAfterChangeHook<Order> = async ({ doc, req }) => {
  if (
    !doc.sendFeedbackEmail ||
    doc.feedbackEmailSentAt ||
    req.context?.[SKIP_PICKUP_READY_EMAIL_CONTEXT]
  ) {
    return doc
  }

  try {
    const settings = await req.payload.findGlobal({
      slug: 'fulfillmentSettings',
      depth: 0,
      overrideAccess: true,
      req,
    })
    const message = settings.feedbackEmailMessage?.trim()
    const button = settings.feedbackEmailLink
    const buttonLabel = button?.label?.trim()
    let feedbackURL: string | undefined

    if (button?.type === 'custom') {
      feedbackURL = parseFeedbackURL(button.url)
    } else if (button?.type === 'reference') {
      const pageID = resolveRelationID(button.reference?.value)
      if (pageID) {
        const page = await req.payload.findByID({
          collection: 'pages',
          id: pageID,
          depth: 0,
          disableErrors: true,
          draft: false,
          overrideAccess: true,
          req,
          select: { _status: true, slug: true },
        })
        if (page?._status === 'published' && page.slug) {
          const path = page.slug === 'home' ? '/' : `/${encodeURIComponent(page.slug)}`
          feedbackURL = new URL(path, getServerSideURL()).href
        }
      }
    }

    if (!message || !buttonLabel || !feedbackURL) {
      req.payload.logger.warn({
        msg: 'Skipping feedback email because its message or button is missing or invalid',
        orderID: doc.id,
      })
      return doc
    }

    const recipient = await resolveCustomerRecipient({
      customer: doc.customer,
      customerEmail: doc.customerEmail,
      req,
    })
    if (!recipient) {
      req.payload.logger.warn({
        msg: 'Skipping feedback email because no customer email could be resolved',
        orderID: doc.id,
      })
      return doc
    }

    const html = await render(OrderFeedbackEmail({ buttonLabel, feedbackURL, message }))
    const now = Date.now()
    const sendingAt = new Date(now).toISOString()
    // Claim the send in SQLite before calling the mail adapter so concurrent order saves agree.
    const claimed = await req.payload.db.updateOne({
      collection: 'orders',
      data: { feedbackEmailSendingAt: sendingAt },
      options: { atomic: true },
      req,
      where: {
        id: { equals: doc.id },
        sendFeedbackEmail: { equals: true },
        feedbackEmailSentAt: { exists: false },
        or: [
          { feedbackEmailSendingAt: { exists: false } },
          { feedbackEmailSendingAt: { less_than: new Date(now - SEND_LEASE_MS).toISOString() } },
        ],
      },
    })
    if (!claimed) return doc

    const attempt = {
      id: { equals: doc.id },
      feedbackEmailSendingAt: { equals: sendingAt },
    }
    try {
      await req.payload.sendEmail({ to: recipient.email, subject: ORDER_FEEDBACK_SUBJECT, html })
    } catch (error) {
      await req.payload.db.updateOne({
        collection: 'orders',
        data: { feedbackEmailSendingAt: null },
        options: { atomic: true },
        req,
        where: attempt,
      })
      throw error
    }

    const feedbackEmailSentAt = new Date().toISOString()
    const recorded = await req.payload.db.updateOne({
      collection: 'orders',
      data: { feedbackEmailSentAt, feedbackEmailSendingAt: null },
      options: { atomic: true },
      req,
      where: attempt,
    })

    logSentEmail({
      emailType: 'order-feedback',
      logger: req.payload.logger,
      orderID: doc.id,
      to: recipient.email,
      url: feedbackURL,
    })

    return recorded ? { ...doc, feedbackEmailSentAt } : doc
  } catch (err) {
    req.payload.logger.error({ err, msg: 'Failed to send feedback email', orderID: doc.id })
    return doc
  }
}
