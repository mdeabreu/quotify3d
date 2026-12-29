import { APIError, type CollectionBeforeChangeHook } from 'payload'

import { toMinorUnitAmount } from '@/utilities/currency'
import { resolveRelationID } from '@/utilities/resolveRelationID'

type PricedGcode = {
  estimatedPrice?: unknown
  priceOverride?: unknown
}

export const getApprovedPrice = (gcode: PricedGcode): number | undefined => {
  const priceOverride = toMinorUnitAmount(gcode.priceOverride)
  if (typeof priceOverride === 'number') {
    return priceOverride
  }

  const estimatedPrice = toMinorUnitAmount(gcode.estimatedPrice)
  if (typeof estimatedPrice === 'number') {
    return estimatedPrice
  }

  return undefined
}

export const ensurePricedItemsBeforeApproval: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (!data || (data.status !== 'approved' && data.status !== 'gifted')) {
    return data
  }

  if (operation === 'update' && originalDoc?.status === data.status) {
    return data
  }

  const items = Array.isArray(data.items)
    ? data.items
    : Array.isArray(originalDoc?.items)
      ? originalDoc.items
      : []

  let subtotal = 0
  const unpricedLineNumbers: number[] = []

  for (const [index, item] of items.entries()) {
    const lineNumber = index + 1
    const gcodeID = resolveRelationID(item?.gcode)

    if (typeof gcodeID !== 'number') {
      unpricedLineNumbers.push(lineNumber)
      continue
    }

    const gcode = await req.payload.findByID({
      collection: 'gcodes',
      id: gcodeID,
      depth: 0,
      req,
      overrideAccess: true,
      select: {
        estimatedPrice: true,
        priceOverride: true,
      },
    })

    const price = getApprovedPrice(gcode)
    if (typeof price === 'number') {
      subtotal += price * (item.quantity ?? 1)
    } else {
      unpricedLineNumbers.push(lineNumber)
    }
  }

  if (unpricedLineNumbers.length > 0) {
    throw new APIError(
      `Cannot approve quote until every item has a price. Missing prices for line ${unpricedLineNumbers.join(', ')}.`,
      400,
    )
  }

  data.subtotal = subtotal
  return data
}
