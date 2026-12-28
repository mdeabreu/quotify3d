import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AdminModelPreview, ModelPreviewField } from '@/components/AdminModelPreview'

const documentInfo = vi.hoisted(() => vi.fn())
vi.mock('@payloadcms/ui', () => ({ useDocumentInfo: documentInfo }))
vi.mock('@/components/ModelPreviewer', () => ({
  ModelPreviewer: ({
    model,
    colors,
  }: {
    model: { name: string; url: string }
    colors?: string[]
  }) => (
    <div aria-label={model.name} data-url={model.url}>
      {colors?.join(',')}
    </div>
  ),
}))

afterEach(cleanup)

describe('saved model preview', () => {
  it('skips creation and displays a saved upload immediately using its protected file URL', () => {
    const data = { filename: 'part 1.stl', originalFilename: 'Cube.STL' }
    documentInfo.mockReturnValue({ data })
    const { rerender, container } = render(<ModelPreviewField />)
    expect(container.childElementCount).toBe(0)

    documentInfo.mockReturnValue({ id: 4, data })
    rerender(<ModelPreviewField />)
    const url = '/api/models/file/part%201.stl'
    expect(screen.getByLabelText('Cube.STL').getAttribute('data-url')).toBe(url)
    const download = screen.getByRole('link', { name: 'Download Cube.STL' })
    expect(download.getAttribute('href')).toBe(url)
    expect(download.getAttribute('download')).toBe('Cube.STL')
  })

  it('passes the saved colours to the shared viewer and removes the previous file if unavailable', () => {
    const { rerender } = render(
      <AdminModelPreview model={{ filename: 'plates.3mf' }} colors={['#123456', '#abcdef']} />,
    )
    expect(screen.getByLabelText('plates.3mf').textContent).toBe('#123456,#abcdef')
    rerender(<AdminModelPreview model={{ filename: null }} />)
    expect(screen.getByText('Model file unavailable.')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByLabelText('plates.3mf')).toBeNull()
  })
})
