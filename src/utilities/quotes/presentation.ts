import type { QuoteStatus } from '@/payload-types'

const CUSTOMER_STATUS_LABELS: Record<QuoteStatus, string> = {
  approved: 'Approved',
  gifted: 'Gift order',
  'in-review': 'In review',
  new: 'Draft',
  queued: 'Creating estimate',
  'ready-for-review': 'Submitted',
  rejected: 'Unable to quote',
  sliced: 'Estimate ready',
}

export type EstimateItem = {
  gcodePrice?: number | null
  gcodeStatus?: string | null
  quantity?: number | null
}

export type QuoteEstimateDisplay = {
  amount: number | null
  label:
    | 'Estimate pending'
    | 'Estimated total'
    | 'Manual pricing required'
    | 'Partial estimate'
    | 'Total'
}

const processing = new Set(['queued', 'collecting-context', 'slicing', 'parsing'])

export const requiresManualPrice = (item: EstimateItem) =>
  (item.gcodeStatus === 'failed' || item.gcodeStatus === 'sliced') &&
  typeof item.gcodePrice !== 'number'

export const isEstimateProcessing = (item: EstimateItem) => processing.has(item.gcodeStatus ?? '')

export const getCustomerQuoteStatusLabel = (status: QuoteStatus, items: EstimateItem[] = []) => {
  if (status === 'new' || status === 'queued' || status === 'sliced') {
    if (items.some(isEstimateProcessing)) return CUSTOMER_STATUS_LABELS.queued
    if (items.some(requiresManualPrice)) return 'Manual pricing required'
    if (items.length && items.every((item) => typeof item.gcodePrice === 'number')) {
      return CUSTOMER_STATUS_LABELS.sliced
    }
  }
  return CUSTOMER_STATUS_LABELS[status]
}

export const getQuoteListActionLabel = (status: QuoteStatus) => {
  if (status === 'new' || status === 'queued' || status === 'sliced') return 'Continue quote'
  if (status === 'approved') return 'View quote'
  if (status === 'rejected' || status === 'gifted') return 'View details'
  return 'View request'
}

export const getQuoteEstimateDisplay = ({
  items,
  status,
}: {
  items: EstimateItem[]
  status: QuoteStatus
}): QuoteEstimateDisplay => {
  if (status === 'gifted') return { amount: 0, label: 'Total' }
  const pricedItems = items.filter((item) => typeof item.gcodePrice === 'number')

  if (pricedItems.length === 0) {
    return {
      amount: null,
      label:
        !items.some(isEstimateProcessing) && items.some(requiresManualPrice)
          ? 'Manual pricing required'
          : 'Estimate pending',
    }
  }

  const amount = pricedItems.reduce(
    (total, item) => total + (item.gcodePrice ?? 0) * Math.max(1, item.quantity ?? 1),
    0,
  )

  if (pricedItems.length < items.length) return { amount, label: 'Partial estimate' }
  return { amount, label: status === 'approved' ? 'Total' : 'Estimated total' }
}
