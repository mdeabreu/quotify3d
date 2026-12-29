import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { NextStatus } from '@/components/admin/NextStatus'

const { saved, selected, submit, modified } = vi.hoisted(() => ({
  saved: vi.fn(),
  selected: vi.fn(),
  submit: vi.fn(),
  modified: vi.fn(),
}))

vi.mock('@payloadcms/ui', () => ({
  FormSubmit: ({ children, onClick, type }: ComponentProps<'button'>) => (
    <button type={type} onClick={onClick}>
      {children}
    </button>
  ),
  useDocumentInfo: saved,
  useForm: () => ({ submit }),
  useFormFields: selected,
  useFormModified: modified,
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it('submits status through Payload alongside unsaved changes and the saved revision', () => {
  selected.mockReturnValue('queued')
  modified.mockReturnValue(true)
  saved.mockReturnValue({
    collectionSlug: 'prints',
    id: 42,
    hasSavePermission: true,
    data: { status: 'queued', updatedAt: 'saved' },
  })
  render(<NextStatus />)
  fireEvent.click(screen.getByRole('button', { name: 'Save changes and start printing' }))
  expect(submit).toHaveBeenCalledWith({
    overrides: { status: 'printing', statusAction: { from: 'queued', updatedAt: 'saved' } },
  })
})

it.each([
  ['queued', 'printing'],
  ['completed', 'completed'],
  ['cancelled', 'cancelled'],
])('hides actions for saved %s and selected %s', (status, value) => {
  selected.mockReturnValue(value)
  saved.mockReturnValue({
    collectionSlug: 'prints',
    id: 42,
    hasSavePermission: true,
    data: { status, updatedAt: 'saved' },
  })
  render(<NextStatus />)
  expect(screen.queryByRole('button')).toBeNull()
})

function show(collectionSlug: string, status: string, fields: Record<string, unknown> = {}) {
  selected.mockReturnValue(status)
  saved.mockReturnValue({
    collectionSlug,
    id: 42,
    hasSavePermission: true,
    data: { status, updatedAt: 'saved', ...fields },
  })
  render(<NextStatus />)
}

it('starts review without approving a submitted quote', () => {
  show('quotes', 'ready-for-review')
  fireEvent.click(screen.getByRole('button', { name: 'Start review' }))
  expect(submit).toHaveBeenCalledWith({
    overrides: {
      status: 'in-review',
      statusAction: { from: 'ready-for-review', updatedAt: 'saved' },
    },
  })
})

it('requires confirmation before completing a ready pickup', () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  show('orders', 'processing', { fulfillmentMethod: 'pickup', readyForPickup: true })
  const button = screen.getByRole('button', { name: 'Mark collected' })
  fireEvent.click(button)
  expect(submit).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenCalledWith({
    overrides: { status: 'completed', statusAction: { from: 'processing', updatedAt: 'saved' } },
  })
})

it.each([
  ['quotes', 'in-review', 'pickup', true],
  ['quotes', 'queued', 'pickup', true],
  ['orders', 'processing', 'pickup', false],
  ['orders', 'processing', 'shipping', true],
  ['orders', 'cancelled', 'pickup', true],
  ['orders', 'refunded', 'pickup', true],
  ['orders', 'completed', 'pickup', true],
  ['transactions', 'processing', 'pickup', true],
] as const)(
  'offers no shortcut for %s %s %s ready=%s',
  (slug, status, fulfillmentMethod, readyForPickup) => {
    show(slug, status, { fulfillmentMethod, readyForPickup })
    expect(screen.queryByRole('button')).toBeNull()
  },
)
