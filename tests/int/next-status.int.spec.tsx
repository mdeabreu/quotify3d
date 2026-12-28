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
  vi.resetAllMocks()
})

const actions = { queued: { label: 'Start printing', next: 'printing' } }

it('submits status through Payload alongside unsaved changes and the saved revision', () => {
  selected.mockReturnValue('queued')
  modified.mockReturnValue(true)
  saved.mockReturnValue({
    id: 42,
    hasSavePermission: true,
    data: { status: 'queued', updatedAt: 'saved' },
  })
  render(<NextStatus actions={actions} />)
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
  saved.mockReturnValue({ id: 42, hasSavePermission: true, data: { status, updatedAt: 'saved' } })
  render(<NextStatus actions={actions} />)
  expect(screen.queryByRole('button')).toBeNull()
})
