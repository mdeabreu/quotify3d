import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { QuoteReview } from '@/components/admin/QuoteReview'

const { read, documentInfo } = vi.hoisted(() => ({
  read: vi.fn(),
  documentInfo: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }))
vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ user: null }),
  useFormModified: () => false,
  useFormProcessing: () => false,
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' } } }),
  useDocumentInfo: documentInfo,
  usePayloadAPI: read,
}))
vi.mock('@/components/AdminModelPreview', () => ({
  AdminModelPreview: ({ model, colors }: { model: { filename: string }; colors: string[] }) => (
    <span>
      {model.filename} {colors.join(',')}
    </span>
  ),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const first = {
  id: 'line',
  quantity: 2,
  model: { filename: 'cube.stl', originalFilename: 'Cube.stl' },
  filamentSlots: [{ colour: { swatches: [{ hexcode: '#abcdef' }] } }, { colour: null }],
  gcode: { id: 8, estimatedPrice: 525, priceOverride: 455 },
  gcodePrice: 455,
}

it('switches the single preview, slot colours, quantity, effective total and G-code link together', () => {
  documentInfo.mockReturnValue({ id: 1 })
  read.mockImplementation((url: string) => [
    {
      data: url
        ? {
            id: 1,
            items: [
              first,
              {
                id: 'other',
                quantity: 1,
                model: { filename: 'plate.3mf' },
                colour: { swatches: [{ hexcode: '#123456' }] },
              },
            ],
          }
        : {},
    },
  ])
  render(<QuoteReview />)
  expect(screen.getByText('cube.stl #abcdef,#808080')).toBeTruthy()
  expect(screen.getByText('2')).toBeTruthy()
  for (const value of ['CAD 5.25', 'CAD 4.55', 'CAD 9.10'])
    expect(screen.getByText(value)).toBeTruthy()
  expect(screen.getByRole('link').getAttribute('href')).toBe('/admin/collections/gcodes/8')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '1' } })
  expect(screen.getByText('plate.3mf #123456')).toBeTruthy()
  expect(screen.queryByText('cube.stl #abcdef,#808080')).toBeNull()
  expect(screen.queryByText('CAD 9.10')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
})

it('shows the approved product total even for a conflicting zero price and flags the mismatch', () => {
  documentInfo.mockReturnValue({ id: 1 })
  read.mockImplementation((url: string) => [
    {
      data:
        url === '/api/quotes/1'
          ? { id: 1, items: [first], status: 'approved' }
          : { docs: [{ priceInCAD: 0 }] },
    },
  ])
  render(<QuoteReview />)
  expect(screen.getByText('CAD 0.00')).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(read).toHaveBeenCalledWith(
    '/api/products',
    expect.objectContaining({
      initialParams: expect.objectContaining({
        where: { quote: { equals: 1 }, quoteItemID: { equals: 'line' } },
      }),
    }),
  )
})

it('does not request a preview for an unsaved quote', () => {
  documentInfo.mockReturnValue({})
  render(<QuoteReview />)
  expect(read).not.toHaveBeenCalled()
})
