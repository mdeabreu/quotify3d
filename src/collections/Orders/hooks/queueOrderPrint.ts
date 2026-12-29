import type { CollectionAfterChangeHook } from 'payload'
import type { Order } from '@/payload-types'
import { resolveRelationID } from '@/utilities/resolveRelationID'

// The settlement claim creates one canonical order. Join its transaction so an
// interrupted checkout cannot commit the order without its print or vice versa.
export const queueOrderPrint: CollectionAfterChangeHook<Order> = async ({
  context,
  doc,
  operation,
  req,
}) => {
  const gift = Boolean(doc.giftQuote && resolveRelationID(doc.giftQuote) === context.giftQuoteID)
  if (
    operation !== 'create' ||
    doc.status !== 'processing' ||
    doc.fulfillmentMethod !== 'pickup' ||
    (!gift &&
      (!context.settlementTransactionID ||
        !doc.transactions?.some(
          (transaction) => resolveRelationID(transaction) === context.settlementTransactionID,
        ))) ||
    !doc.items?.length
  )
    return doc

  const { docs: products } = await req.payload.find({
    collection: 'products',
    req,
    overrideAccess: true,
    pagination: false,
    depth: 1,
    where: { id: { in: doc.items.map((item) => resolveRelationID(item.product)) } },
    select: { title: true, quote: true, quoteItemID: true },
    populate: { quotes: { items: true, preparedProject: true } },
  })

  const lines = doc.items.map(({ product, quantity, variant }) => {
    const purchased = products.find((p) => p.id === resolveRelationID(product))
    const quote = typeof purchased?.quote === 'object' ? purchased.quote : null
    const item = quote?.items.find((line) => line.id === purchased?.quoteItemID)
    const title = purchased?.title ?? 'Unavailable item'
    const variantID = resolveRelationID(variant)
    const option =
      (typeof variant === 'object' && variant?.title) || (variantID ? 'Variant #' + variantID : '')
    return { quantity, title: option ? title + ' (' + option + ')' : title, quote, item }
  })
  const first = lines[0].quote
  const exact =
    first &&
    lines.length === first.items.length &&
    lines.every(
      ({ quote, item, quantity }) => quote?.id === first.id && item?.quantity === quantity,
    ) &&
    new Set(lines.map((line) => line.item?.id)).size === lines.length
  const projects = new Set<number>()
  const sources = new Set<number>()
  for (const { quote, item } of lines) {
    const project = resolveRelationID(quote?.preparedProject)
    const source = resolveRelationID(item?.model)
    if (typeof project === 'number') projects.add(project)
    if (typeof source === 'number') sources.add(source)
  }
  // Unknown estimates on even one item make the total unknown.
  const total = (field: 'gcodeWeight' | 'gcodeDuration') => {
    let sum = 0
    for (const { item, quantity } of lines) {
      const unit = item?.[field]
      if (typeof unit !== 'number' || unit < 0) return undefined
      sum += unit * quantity
    }
    return sum
  }

  const contact = doc.pickupContact
  await req.payload.create({
    collection: 'prints',
    req,
    overrideAccess: true,
    depth: 0,
    data: {
      name: `Order #${doc.id}`,
      order: doc.id,
      purpose: gift ? 'gift' : 'customer',
      status: 'queued',
      recipient:
        [contact?.firstName, contact?.lastName].filter(Boolean).join(' ') || doc.customerEmail,
      notes: lines.map((line) => `${line.quantity} × ${line.title}`).join('\n'),
      sourceModels: [...sources],
      layoutReviewRequired: !exact && lines.some((line) => line.quote),
      preparedProject: exact ? projects.values().next().value : undefined,
      reviewedProjects: exact ? [] : [...projects],
      estimatedRetailValue:
        doc.summary?.currency === 'CAD'
          ? doc.summary.lines?.find((line) => line.type === 'subtotal')?.amount
          : undefined,
      estimatedWeight: total('gcodeWeight'),
      estimatedDuration: total('gcodeDuration'),
    },
  })
  return doc
}
