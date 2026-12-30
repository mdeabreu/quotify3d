import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { EstimateSummary } from '@/components/QuoteDetailsWorkspace/EstimateSummary'
import { getQuoteItemState } from '@/components/QuoteDetailsWorkspace/QuoteItemList'
import { SubmissionDialog } from '@/components/QuoteDetailsWorkspace/SubmissionDialog'
import type { QuoteWorkspaceItem } from '@/components/QuoteDetailsWorkspace/types'

afterEach(cleanup)

const model: QuoteWorkspaceItem = {
  configurationIssues: [],
  configured: true,
  filamentId: '1',
  filamentLabel: 'PLA',
  filamentSlots: [],
  gcodeDuration: null,
  gcodePrice: null,
  gcodeStatus: 'failed',
  gcodeWeight: null,
  id: 'cube',
  modelLabel: 'Cube',
  modelNote: '',
  modelSlotCount: 1,
  modelURL: '/cube',
  processId: '1',
  processLabel: 'Standard',
  quantity: 1,
}

it('only suggests submission for a failed model while the request can be sent', () => {
  const { rerender } = render(<EstimateSummary item={model} canSubmit slicingDirty={false} />)
  expect(screen.getByText(/Send it for review/)).toBeTruthy()
  expect(screen.queryByText('Pending')).toBeNull()

  rerender(<EstimateSummary item={model} canSubmit={false} slicingDirty={false} />)
  expect(screen.queryByText(/Send it for review/)).toBeNull()

  const approved = { ...model, gcodePrice: 500 }
  rerender(<EstimateSummary item={approved} canSubmit={false} slicingDirty={false} />)
  expect(screen.queryByText(/automatic estimate/)).toBeNull()
  expect(getQuoteItemState(approved).label).toBe('Price available')
})

it('does not substitute a zero amount for a sliced line missing its price', () => {
  render(
    <SubmissionDialog
      accessToken=""
      canSubmit
      email=""
      items={[{ ...model, gcodeStatus: 'sliced' }]}
      quoteID={1}
      submitForReviewAction={async () => {}}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Send for review' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Manual pricing')).toBeTruthy()
  expect(dialog.textContent).not.toContain('0.00')
})

it('announces slicing progress and removes it once manual pricing is available', () => {
  const { rerender } = render(
    <EstimateSummary item={{ ...model, gcodeStatus: 'slicing' }} slicingDirty={false} />,
  )
  expect(screen.getByRole('status').textContent).toContain('Slicing your model')
  rerender(<EstimateSummary item={model} slicingDirty={false} />)
  expect(screen.queryByRole('status')).toBeNull()
})
