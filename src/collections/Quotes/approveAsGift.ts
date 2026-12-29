import { APIError, commitTransaction, killTransaction, type PayloadHandler } from 'payload'
import { beginTransaction } from '@payloadcms/drizzle'
import { checkRole } from '@/access/utilities'
import { sendOrderConfirmation } from '@/collections/Orders/hooks/sendOrderCreatedEmail'
import { resolveCustomerRecipient } from '@/utilities/email/resolveCustomerRecipient'
import { isCompletePickupContact, normalizePickupContact } from '@/utilities/fulfillment'
import { resolveRelationID } from '@/utilities/resolveRelationID'

const error = (error: string, status: number) => Response.json({ error }, { status })

export const approveAsGift: PayloadHandler = async (req) => {
  if (!checkRole(['admin'], req.user)) return error('Administrator access required.', 403)
  const id = Number(req.routeParams?.id)
  const body = await req.json?.().catch(() => null)
  if (!Number.isSafeInteger(id) || id < 1 || !body) return error('Invalid request.', 400)

  const existingOrder = async () =>
    (
      await req.payload.find({
        collection: 'orders',
        req,
        depth: 0,
        overrideAccess: true,
        limit: 1,
        where: { giftQuote: { equals: id } },
        select: { status: true },
      })
    ).docs[0]

  try {
    // SQLite defaults to a no-op transaction. Opt in here only, so unrelated
    // hooks that start background jobs do not hold a write lock.
    const transactionID = await beginTransaction.call(req.payload.db, {})
    if (!transactionID) return error('Could not start gift conversion.', 500)
    req.transactionID = transactionID
    const quote = await req.payload.findByID({
      collection: 'quotes',
      req,
      id,
      depth: 0,
      overrideAccess: true,
    })
    if (quote.status === 'gifted') {
      const existing = await existingOrder()
      if (!existing) throw new APIError('The gift order is missing. Please check Orders.', 409)
      await commitTransaction(req)
      return Response.json({ orderID: existing.id })
    }
    if (
      !['ready-for-review', 'in-review'].includes(quote.status) ||
      quote.updatedAt !== body.updatedAt
    )
      throw new APIError('Refresh the quote and review it before approving.', 409)
    if (
      !quote.items.length ||
      quote.items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity < 1)
    )
      throw new APIError('Review the copies on each line.', 400)
    const recipient = await resolveCustomerRecipient({
      customer: quote.customer,
      customerEmail: quote.customerEmail,
      req,
    })
    if (!recipient || recipient.email !== body.recipientEmail)
      throw new APIError('Check the recipient email and refresh the quote.', 409)
    const pickupContact = normalizePickupContact(body)
    if (!isCompletePickupContact(pickupContact))
      throw new APIError('Enter a pickup name and phone number.', 400)

    const context = { giftQuoteID: id }
    const gift = await req.payload.update({
      collection: 'quotes',
      id,
      req,
      context,
      depth: 0,
      overrideAccess: true,
      data: { status: 'gifted' },
    })
    const { docs: products } = await req.payload.find({
      collection: 'products',
      req,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      where: { quote: { equals: id } },
      select: { quoteItemID: true },
    })
    const items = gift.items.map((item) => {
      const product = products.find((p) => p.quoteItemID === item.id)
      if (!product) throw new APIError('Missing gift product.', 409)
      return { product: product.id, quantity: item.quantity }
    })
    const subtotal = gift.subtotal
    if (typeof subtotal !== 'number' || subtotal < 0)
      throw new APIError('Review the quote total.', 409)
    const order = await req.payload.create({
      collection: 'orders',
      req,
      context,
      depth: 0,
      overrideAccess: true,
      data: {
        giftQuote: id,
        items,
        status: 'processing',
        fulfillmentMethod: 'pickup',
        pickupContact,
        customer:
          recipient.source === 'customer' ? Number(resolveRelationID(gift.customer)) : undefined,
        customerEmail: recipient.source === 'guest' ? recipient.email : undefined,
        amount: 0,
        currency: 'CAD',
        summary: {
          total: 0,
          currency: 'CAD',
          lines: [
            { type: 'subtotal', label: 'Subtotal', amount: subtotal },
            { type: 'discount', label: 'Complimentary print', amount: -subtotal },
          ],
        },
      },
    })
    await commitTransaction(req)
    if ((await existingOrder())?.id !== order.id)
      return error('Could not verify the saved gift order.', 500)
    const emailSent = await sendOrderConfirmation(order, req, recipient)
    return Response.json({ orderID: order.id, emailSent })
  } catch (err) {
    await killTransaction(req)
    if (err instanceof APIError && err.status < 500) return error(err.message, err.status)
    req.payload.logger.error({ err, msg: 'Gift conversion failed', quoteID: id })
    return error('Unable to approve this gift. Refresh the quote and retry.', 500)
  }
}
