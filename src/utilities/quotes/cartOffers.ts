import type { BeforeInitiatePaymentHook } from '@payloadcms/plugin-ecommerce/types'
import { APIError, type CollectionBeforeValidateHook, type PayloadRequest } from 'payload'

import type { Cart } from '@/payload-types'
import { resolveRelationID } from '@/utilities/resolveRelationID'
import { assertConsistentQuoteProducts } from './approvedOffer'

type Line = { product?: unknown; variant?: unknown; quantity: number }

const unavailable = () =>
  new APIError(
    'An item is unavailable. Reopen the approved quote or remove the item to continue.',
    400,
  )

// The cart calculator uses privileged reads, so check the buyer's access separately.
// Repeat at payment time because an older cart can outlive a guest grant or a price.
async function checkLines(req: PayloadRequest, items: Line[], currency: string, subtotal?: number) {
  const ids = new Set(items.map((item) => Number(resolveRelationID(item.product))))
  if (!items.length || [...ids].some((id) => !Number.isSafeInteger(id) || id <= 0))
    throw unavailable()
  const { docs: products } = await req.payload.find({
    collection: 'products',
    where: { id: { in: [...ids] } },
    depth: 0,
    pagination: false,
    overrideAccess: false,
    req,
  })
  if (products.length !== ids.size) throw unavailable()

  const byID = new Map(products.map((product) => [product.id, product]))
  const priceField = currency === 'CAD' ? 'priceInCAD' : 'priceInUSD'
  let currentTotal = 0
  for (const item of items) {
    const product = byID.get(Number(resolveRelationID(item.product)))
    if (!product || !Number.isSafeInteger(item.quantity) || item.quantity < 1) throw unavailable()
    if (product.quote && (item.variant || currency !== 'CAD')) throw unavailable()
    if (subtotal === undefined) continue

    let price = product[priceField]
    if (item.variant) {
      const variant = await req.payload.findByID({
        collection: 'variants',
        id: Number(resolveRelationID(item.variant)),
        depth: 0,
        req,
        overrideAccess: false,
      })
      if (resolveRelationID(variant.product) !== product.id) throw unavailable()
      price = variant[priceField]
    }
    if (typeof price !== 'number') throw unavailable()
    currentTotal += price * item.quantity
  }
  await assertConsistentQuoteProducts({ req, products })
  if (subtotal !== undefined && currentTotal !== subtotal) {
    throw new APIError('Cart prices have changed. Refresh the cart before paying.', 409)
  }
}

export const validateCartOffers: CollectionBeforeValidateHook<Cart> = async ({
  data,
  originalDoc,
  req,
}) => {
  // Keep unchanged lines during settlement without browser cookies, and allow removals.
  // Payment initiation always rechecks every line.
  const previous = originalDoc?.items
  if (previous && data?.items && data.items.length <= previous.length) {
    const remaining = new Map(previous.map((line) => [line.id, line]))
    if (
      data.items.every((line) => {
        const before = remaining.get(line.id)
        return (
          before &&
          remaining.delete(line.id) &&
          before.quantity === line.quantity &&
          resolveRelationID(before.product) === resolveRelationID(line.product) &&
          resolveRelationID(before.variant) === resolveRelationID(line.variant)
        )
      })
    )
      return data
  }
  if (data?.items?.length)
    await checkLines(req, data.items, data.currency ?? originalDoc?.currency ?? 'CAD')
  return data
}

export const validatePaymentOffers: BeforeInitiatePaymentHook = async ({
  cart,
  currency,
  req,
  summary,
}) => {
  await checkLines(req, cart.items, currency, summary.total)
  return summary
}
