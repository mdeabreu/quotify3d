import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeDeleteHook,
  type PayloadRequest,
} from 'payload'

import { isRetainedByPrint } from './retainedModel'
import { checkRole } from '@/access/utilities'
import { getApprovedPrice } from '@/collections/Quotes/hooks/ensurePricedItemsBeforeApproval'
import { getSlicingSelectionKey } from '@/lib/quotes/quoteItemConfiguration'
import type { Gcode, Product, Quote } from '@/payload-types'
import { resolveRelationID } from '@/utilities/resolveRelationID'

const frozen = () =>
  new APIError('This approved offer is locked. Create a new quote for revised terms.', 409)
const inconsistent = () =>
  new APIError('This quote needs operator review before checkout. Please contact us.', 409)

const linked = (product: Partial<Product>) =>
  Boolean(product.quote || product.quoteItemID || product.gcode)

export const guardApprovedProduct: CollectionBeforeChangeHook<Product> = ({
  data,
  operation,
  originalDoc,
  context,
}) => {
  if (operation === 'create') {
    if (linked(data) && !context.creatingApprovedProduct) throw frozen()
    return data
  }

  if (!originalDoc || (!linked(originalDoc) && !linked(data))) return data
  const next = { ...originalDoc, ...data }
  if (
    resolveRelationID(next.quote) !== resolveRelationID(originalDoc.quote) ||
    resolveRelationID(next.gcode) !== resolveRelationID(originalDoc.gcode) ||
    next.quoteItemID !== originalDoc.quoteItemID ||
    next.enableVariants !== originalDoc.enableVariants ||
    next.priceInCAD !== originalDoc.priceInCAD ||
    next.priceInCADEnabled !== originalDoc.priceInCADEnabled ||
    next.priceInUSD !== originalDoc.priceInUSD ||
    next.priceInUSDEnabled !== originalDoc.priceInUSDEnabled
  )
    throw frozen()
  return data
}

export const guardApprovedProductDelete: CollectionBeforeDeleteHook = async ({ req, id }) => {
  const product = await req.payload.findByID({
    collection: 'products',
    id,
    depth: 0,
    req,
    overrideAccess: true,
  })
  if (linked(product)) throw frozen()
}

export const assertMatchingSlice = (
  quoteID: number,
  item: Quote['items'][number],
  gcode: Gcode,
) => {
  if (
    !item.id ||
    gcode.quoteItemID !== item.id ||
    resolveRelationID(gcode.quote) !== quoteID ||
    resolveRelationID(item.gcode) !== gcode.id ||
    getSlicingSelectionKey(item) !== getSlicingSelectionKey(gcode) ||
    !['sliced', 'failed'].includes(gcode.status)
  )
    throw inconsistent()
}

// Only call after authorizing the products for the requesting buyer.
export const assertConsistentQuoteProducts = async ({
  req,
  products,
}: {
  req: PayloadRequest
  products: readonly Product[]
}) => {
  const quotes = new Map<number, Quote>()
  for (const product of products) {
    if (!linked(product)) continue
    const quoteID = resolveRelationID(product.quote)
    const gcodeID = resolveRelationID(product.gcode)
    if (typeof quoteID !== 'number' || typeof gcodeID !== 'number') throw inconsistent()
    let quote = quotes.get(quoteID)
    if (!quote) {
      quote = await req.payload.findByID({
        collection: 'quotes',
        id: quoteID,
        req,
        depth: 0,
        overrideAccess: true,
      })
      quotes.set(quoteID, quote)
      if (
        quote.status !== 'approved' ||
        (quote.currency && quote.currency !== 'CAD') ||
        quote.items.some((item) => typeof item.gcodePrice !== 'number') ||
        quote.items.reduce((sum, item) => sum + (item.gcodePrice ?? 0) * item.quantity, 0) !==
          quote.subtotal
      )
        throw inconsistent()
    }
    const item = quote.items.find((line) => line.id === product.quoteItemID)
    if (
      !item ||
      product._status !== 'published' ||
      product.enableVariants ||
      !product.priceInCADEnabled ||
      typeof product.priceInCAD !== 'number' ||
      product.priceInCAD !== item.gcodePrice
    )
      throw inconsistent()
    const slice = await req.payload.findByID({
      collection: 'gcodes',
      id: gcodeID,
      req,
      depth: 0,
      overrideAccess: true,
    })
    assertMatchingSlice(quoteID, item, slice)
    if (getApprovedPrice(slice) !== product.priceInCAD) throw inconsistent()
  }
}

export const quoteTerms = (quote: Quote) =>
  JSON.stringify([
    quote.status,
    quote.subtotal,
    quote.currency,
    resolveRelationID(quote.customer),
    quote.customerEmail,
    quote.notes,
    quote.items.map((item) => [
      item.id,
      item.quantity,
      item.notes,
      resolveRelationID(item.gcode),
      resolveRelationID(item.colour),
      resolveRelationID(item.spool),
      getSlicingSelectionKey(item),
      item.filamentSlots?.map((slot) => slot.description || ''),
    ]),
  ])

export const guardApprovedQuote: CollectionBeforeChangeHook<Quote> = ({
  originalDoc,
  data,
  req,
}) => {
  if (
    data.status === 'gifted' &&
    originalDoc?.status !== 'gifted' &&
    (!originalDoc || req.context.giftQuoteID !== originalDoc.id || !checkRole(['admin'], req.user))
  )
    throw new APIError('Use Approve as gift to create a complimentary order.', 403)
  if (data.status === 'approved' && !checkRole(['admin'], req.user))
    throw new APIError('Only an administrator can approve quotes.', 403)
  if (
    (data.status === 'approved' || data.status === 'gifted') &&
    (data.currency ?? originalDoc?.currency ?? 'CAD') !== 'CAD'
  )
    throw inconsistent()
  if (
    (originalDoc?.status === 'approved' || originalDoc?.status === 'gifted') &&
    quoteTerms(originalDoc) !== quoteTerms({ ...originalDoc, ...data })
  )
    throw frozen()
  return data
}

export const guardApprovedQuoteDelete: CollectionBeforeDeleteHook = async ({ req, id }) => {
  const quote = await req.payload.findByID({
    collection: 'quotes',
    id,
    req,
    depth: 0,
    overrideAccess: true,
  })
  if (quote.status === 'approved' || quote.status === 'gifted') throw frozen()
  const products = await req.payload.find({
    collection: 'products',
    req,
    depth: 0,
    overrideAccess: true,
    limit: 1,
    select: { quoteItemID: true },
    where: { quote: { equals: id } },
  })
  if (products.docs.length) throw frozen()
}

const protectReferencedAsset = async (
  req: PayloadRequest,
  field: 'model' | 'gcode',
  id: string | number,
) => {
  const approved = {
    and: [{ status: { in: ['approved', 'gifted'] } }, { [`items.${field}`]: { equals: id } }],
  }
  const result = await req.payload.find({
    collection: 'quotes',
    req,
    depth: 0,
    overrideAccess: true,
    limit: 1,
    select: { status: true },
    where: field === 'model' ? { or: [approved, { preparedProject: { equals: id } }] } : approved,
  })
  if (result.docs[0]?.status === 'approved' || result.docs[0]?.status === 'gifted') throw frozen()
  if (result.docs.length)
    throw new APIError('This project is linked to a quote. Upload a separate project.', 409)
  if (field === 'model' && (await isRetainedByPrint(req.payload, id, req))) {
    throw new APIError('This model is in use. Upload a separate file instead.', 409)
  }
}

export const guardApprovedSlice: CollectionBeforeChangeHook<Gcode> = async ({
  req,
  data,
  originalDoc,
}) => {
  if (originalDoc?.id != null) await protectReferencedAsset(req, 'gcode', originalDoc.id)
  return data
}

export const guardApprovedSliceDelete: CollectionBeforeDeleteHook = ({ req, id }) =>
  protectReferencedAsset(req, 'gcode', id)

// Payload can remove the previous upload before beforeChange runs. Reject replacements
// before any file processing, and keep the per-record hooks for bulk mutations.
export const guardApprovedAssetOperation: CollectionBeforeOperationHook = async ({
  args,
  collection,
  operation,
  req,
}) => {
  if (operation !== 'update' && operation !== 'delete') return
  if ('id' in args && (typeof args.id === 'string' || typeof args.id === 'number')) {
    await protectReferencedAsset(req, collection.slug === 'models' ? 'model' : 'gcode', args.id)
  } else if (operation === 'update' && collection.slug === 'models' && req.file) {
    throw new APIError('Replace one model file at a time.', 400)
  }
}

export const guardApprovedModel: CollectionBeforeChangeHook = async ({
  req,
  originalDoc,
  data,
}) => {
  if (originalDoc?.id != null) await protectReferencedAsset(req, 'model', originalDoc.id)
  return data
}

export const guardApprovedModelDelete: CollectionBeforeDeleteHook = ({ req, id }) =>
  protectReferencedAsset(req, 'model', id)
