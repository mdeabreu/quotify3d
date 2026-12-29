type SavedState = {
  status?: unknown
  fulfillmentMethod?: unknown
  readyForPickup?: unknown
}

type Action = { label: string; next: string; confirmation?: string }

// The admin form and its save hook use the same persisted eligibility rules.
export function getStatusAction(
  collection: string | undefined,
  doc: SavedState,
): Action | undefined {
  if (collection === 'quotes' && doc.status === 'ready-for-review') {
    return { label: 'Start review', next: 'in-review' }
  }
  if (
    collection === 'orders' &&
    doc.status === 'processing' &&
    doc.fulfillmentMethod === 'pickup' &&
    doc.readyForPickup === true
  ) {
    return {
      label: 'Mark collected',
      next: 'completed',
      confirmation:
        'Has the customer collected this order? This will complete it without sending an email.',
    }
  }
  if (collection === 'prints') {
    switch (doc.status) {
      case 'planning':
        return { label: 'Queue print', next: 'queued' }
      case 'queued':
        return { label: 'Start printing', next: 'printing' }
      case 'printing':
        return { label: 'Mark completed', next: 'completed' }
    }
  }
}
