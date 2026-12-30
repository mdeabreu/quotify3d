import { expect, it, vi } from 'vitest'

import { queueSliceWorkflow } from '@/collections/Gcodes/hooks/queueSliceWorkflow'
import { sliceGcodeWorkflow } from '@/jobs/workflows/sliceGcode'
import { cleanSlicingWorkspace } from '@/jobs/workflows/helpers/gcodeHelpers'

vi.mock('@/jobs/workflows/helpers/gcodeHelpers', () => ({
  cleanSlicingWorkspace: vi.fn(),
}))

it('queues in the same transaction and leaves dispatch to the worker', async () => {
  const queue = vi.fn().mockResolvedValue({ id: 5 })
  const runByID = vi.fn()
  const req = { payload: { jobs: { queue, runByID } } }
  const doc = { id: 7, status: 'queued' }
  await queueSliceWorkflow({ operation: 'create', doc, req } as never)
  await queueSliceWorkflow({ operation: 'update', doc, previousDoc: doc, req } as never)
  expect(queue).toHaveBeenCalledExactlyOnceWith({
    req,
    workflow: 'sliceGcode',
    queue: 'slicing',
    input: { gcodeId: 7 },
  })
  expect(runByID).not.toHaveBeenCalled()
})

it('allows manual pricing if queuing fails', async () => {
  const update = vi.fn().mockResolvedValue({ id: 7, status: 'failed' })
  const req = {
    payload: {
      update,
      logger: { error: vi.fn() },
      jobs: { queue: vi.fn().mockRejectedValue(new Error('queue failed')) },
    },
  }
  const doc = { id: 7, status: 'queued' }
  await expect(
    queueSliceWorkflow({ operation: 'create', doc, req } as never),
  ).resolves.toMatchObject({ status: 'failed' })
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ id: 7, req, data: expect.objectContaining({ status: 'failed' }) }),
  )
})

it('does not touch a workspace when another job claimed the record', async () => {
  const updateOne = vi.fn().mockResolvedValue(null)
  const req = { payload: { db: { updateOne } } }
  await sliceGcodeWorkflow({ req, job: { input: { gcodeId: 7 } } } as never)
  expect(updateOne).toHaveBeenCalledWith(
    expect.objectContaining({
      options: { atomic: true },
      where: { id: { equals: 7 }, status: { equals: 'queued' } },
    }),
  )
  expect(cleanSlicingWorkspace).not.toHaveBeenCalled()
})
