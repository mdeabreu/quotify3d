import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { ModelPreviewer } from '@/components/ModelPreviewer'

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three')>()),
  WebGLRenderer: class {
    constructor() {
      throw new Error('WebGL disabled')
    }
  },
}))

afterEach(cleanup)

it('replaces the loading indicator with the fallback when WebGL is unavailable', async () => {
  render(
    <ModelPreviewer fallbackSrc="/fallback.png" model={{ name: 'cube.stl', url: '/cube.stl' }} />,
  )
  const image = await screen.findByAltText('Model preview unavailable')
  expect(image.getAttribute('src')).toBe('/fallback.png')
  expect(screen.queryByText('Preparing preview...')).toBeNull()
})
