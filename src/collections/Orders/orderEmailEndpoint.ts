import { APIError, type Endpoint, type CollectionBeforeChangeHook } from 'payload'
import type { Order } from '@/payload-types'

import { checkRole } from '@/access/utilities'
import { resolveCustomerRecipient } from '@/utilities/email/resolveCustomerRecipient'
import { logSentEmail } from '@/utilities/email/logSentEmail'
import { feedbackMessage } from './hooks/sendOrderFeedbackEmail'
import { pickupMessage } from './hooks/sendOrderReadyForPickupEmail'

const SEND_LEASE_MS = 30 * 60 * 1000
const error = (message: string, status = 400) => Response.json({ message }, { status })

const inFlight = (order: Order) =>
  order.feedbackEmailSendingAt &&
  Date.parse(order.feedbackEmailSendingAt) >= Date.now() - SEND_LEASE_MS

// A regular save can otherwise write the pre-delivery state back to the order.
export const protectSendingOrder: CollectionBeforeChangeHook<Order> = ({ data, originalDoc }) => {
  if (originalDoc && inFlight(originalDoc))
    throw new APIError('Email delivery in progress. Reload the order before saving.', 409)
  return data
}

export const orderEmailEndpoint: Endpoint = {
  method: 'post',
  path: '/:id/send-email',
  handler: async (req) => {
    if (!checkRole(['admin'], req.user)) return error('Administrator access required.', 403)
    const id = Number(req.routeParams?.id)
    const body = await req.json?.().catch(() => null)
    const kind = body?.kind
    if (!Number.isSafeInteger(id) || id < 1 || (kind !== 'pickup' && kind !== 'feedback'))
      return error('Choose an order and an email.')
    const order = await req.payload.findByID({
      collection: 'orders',
      id,
      depth: 0,
      overrideAccess: false,
      disableErrors: true,
      req,
    })
    if (!order) return error('Order unavailable.', 404)

    if (inFlight(order)) return error('Email delivery in progress. Reload before retrying.', 409)
    const pickup = kind === 'pickup'
    const firstSent = pickup ? order.readyForPickupEmailSentAt : order.feedbackEmailSentAt
    if (body.updatedAt !== order.updatedAt || body.resend !== Boolean(firstSent))
      return error('Reload the order before sending.', 409)
    if (order.status !== 'processing' && !(order.status === 'completed' && !pickup))
      return error('This order cannot receive this email.')
    if (pickup && order.fulfillmentMethod !== 'pickup')
      return error('Only pickup orders can be marked ready.')

    const recipient = await resolveCustomerRecipient({
      customer: order.customer,
      customerEmail: order.customerEmail,
      req,
    })
    if (!recipient) return error('Provide a customer email before sending.')
    if (pickup && recipient.source === 'guest' && !order.accessToken)
      return error('This guest order has no access link.')
    if (recipient.email !== body.recipient)
      return error('The recipient changed. Reload the order.', 409)

    const settings = await req.payload.findGlobal({
      slug: 'fulfillmentSettings',
      req,
      depth: 0,
      overrideAccess: true,
    })
    const instructions = (
      order.readyForPickup ? order.pickupInstructionsSnapshot : settings.pickupReadyInstructions
    )?.trim()
    if (pickup && !instructions)
      return error(
        order.readyForPickup
          ? 'This order has no saved pickup instructions.'
          : 'Configure pickup instructions before sending.',
      )
    const mail = pickup
      ? await pickupMessage(order, recipient, settings.pickupLabel, instructions!)
      : await feedbackMessage(settings, req)
    if (!mail)
      return error('Configure a feedback message, button and valid destination before sending.')

    // Serialize both actions with the existing lease. Claim before sending, keeping
    // the first readiness timestamp and instructions even when delivery fails.
    const now = Date.now()
    const sendingAt = new Date(Math.max(now, Date.parse(order.updatedAt) + 1)).toISOString()
    const claim = await req.payload.db.updateOne({
      collection: 'orders',
      req,
      options: { atomic: true },
      where: {
        id: { equals: id },
        updatedAt: { equals: order.updatedAt },
        or: [
          { feedbackEmailSendingAt: { exists: false } },
          { feedbackEmailSendingAt: { less_than: new Date(now - SEND_LEASE_MS).toISOString() } },
        ],
      },
      data: {
        updatedAt: sendingAt,
        feedbackEmailSendingAt: sendingAt,
        ...(pickup
          ? {
              readyForPickup: true,
              readyForPickupAt: order.readyForPickupAt ?? sendingAt,
              pickupInstructionsSnapshot: instructions,
            }
          : { sendFeedbackEmail: true }),
      },
    })
    if (!claim)
      return error('The order changed or a send is in progress. Reload before retrying.', 409)
    // Views opened during delivery must become stale even on a fast failure.
    const finishTime = () => new Date(Math.max(Date.now(), Date.parse(sendingAt) + 1)).toISOString()
    const attempt = { id: { equals: id }, feedbackEmailSendingAt: { equals: sendingAt } }
    try {
      await req.payload.sendEmail({ to: recipient.email, subject: mail.subject, html: mail.html })
    } catch (err) {
      const released = await req.payload.db.updateOne({
        collection: 'orders',
        req,
        options: { atomic: true },
        where: attempt,
        data: { feedbackEmailSendingAt: null, updatedAt: finishTime() },
      })
      req.payload.logger.error({ err, orderID: id, msg: 'Order email failed' })
      return Response.json(
        { message: 'Delivery failed. Retry the email.', updatedAt: released?.updatedAt },
        { status: 502 },
      )
    }

    const sentAt = finishTime()
    const recorded = await req.payload.db
      .updateOne({
        collection: 'orders',
        req,
        options: { atomic: true },
        where: attempt,
        data: {
          updatedAt: sentAt,
          feedbackEmailSendingAt: null,
          ...(pickup
            ? {
                readyForPickupEmailSentAt: firstSent ?? sentAt,
                readyForPickupEmailLastSentAt: sentAt,
              }
            : { feedbackEmailSentAt: firstSent ?? sentAt, feedbackEmailLastSentAt: sentAt }),
        },
      })
      .catch((err) => {
        req.payload.logger.error({ err, orderID: id, msg: 'Could not record sent order email' })
        return null
      })
    logSentEmail({
      emailType: pickup ? 'order-ready-for-pickup' : 'order-feedback',
      logger: req.payload.logger,
      orderID: id,
      to: recipient.email,
      url: mail.url,
    })
    if (!recorded)
      return error('Email sent but delivery could not be recorded. Check before resending.', 500)
    return Response.json({ message: 'Email sent.', sentAt, updatedAt: recorded.updatedAt })
  },
}
