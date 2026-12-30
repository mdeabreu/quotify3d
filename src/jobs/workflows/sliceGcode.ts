import type { Payload, WorkflowHandler } from 'payload'

import {
  calculateGcodePrice,
  cleanSlicingWorkspace,
  resetGcodeSlicingResults,
  updateGcodeFromResults,
} from '@/jobs/workflows/helpers/gcodeHelpers'
import { resolveRelationID } from '@/utilities/resolveRelationID'

let nextRecoveryCheck = 0

// Payload retains processing jobs after an interrupted worker. Don't leave customers waiting.
export const recoverInterruptedSlices = async (payload: Payload) => {
  const now = Date.now()
  if (now < nextRecoveryCheck) return true
  nextRecoveryCheck = now + 60_000
  await payload.update({
    collection: 'gcodes',
    where: {
      status: { in: ['queued', 'collecting-context', 'slicing', 'parsing'] },
      updatedAt: { less_than: new Date(now - 10 * 60_000).toISOString() },
    },
    data: { status: 'failed', error: 'Estimate stalled for over ten minutes.' },
    depth: 0,
  })
  return true
}

export const sliceGcodeWorkflow: WorkflowHandler<'sliceGcode'> = async ({ req, job, tasks }) => {
  const gcodeId = job.input.gcodeId
  if (!gcodeId) {
    throw new Error('sliceGcode: gcodeId is required')
  }

  const updateStatus = async (
    status: 'slicing' | 'parsing' | 'sliced' | 'failed',
    error?: string | null,
  ) => {
    await req.payload.update({
      collection: 'gcodes',
      id: gcodeId,
      data: {
        status,
        error: error ?? null,
      },
      depth: 0,
    })
  }

  // Only the job that claimed this record can use or remove its scratch directory.
  const claimed = await req.payload.db.updateOne({
    collection: 'gcodes',
    options: { atomic: true },
    where: { id: { equals: gcodeId }, status: { equals: 'queued' } },
    data: { status: 'collecting-context', updatedAt: new Date().toISOString() },
  })
  if (!claimed) return

  try {
    const gcode = await req.payload.findByID({ collection: 'gcodes', id: gcodeId, depth: 0 })
    await cleanSlicingWorkspace(gcodeId)
    await resetGcodeSlicingResults({ req, gcodeId })

    const context = await tasks.buildSlicerContextTask('build-slicer-context', {
      input: { gcodeId },
    })

    await updateStatus('slicing')

    const sliced = await tasks.sliceModelTask('slice-model', {
      input: {
        gcodeId,
        ...context,
      },
    })

    await updateStatus('parsing')

    const gcodePaths = Array.isArray(sliced?.gcodePaths)
      ? sliced.gcodePaths.filter((path): path is string => typeof path === 'string')
      : []

    if (gcodePaths.length === 0) {
      throw new Error('sliceGcode: sliceModelTask returned no gcode paths')
    }

    const plates = []
    let totalEstimatedWeight = 0
    let totalEstimatedDuration = 0
    for (const [index, gcodePath] of gcodePaths.entries()) {
      const parsed = await tasks.extractSlicerMetricsTask(`extract-slicer-metrics-${index}`, {
        input: { gcodeId, gcodePath, index },
      })
      const weight = parsed?.filamentUsedGrams
      const duration = parsed?.estimatedDuration
      if (
        !weight ||
        !duration ||
        weight < 0 ||
        duration < 0 ||
        !Number.isFinite(weight + duration)
      ) {
        throw new Error(`Invalid metrics for plate ${index + 1}`)
      }
      totalEstimatedWeight += weight
      totalEstimatedDuration += duration
      plates.push({ estimatedWeight: weight, estimatedDuration: duration, gcode: parsed.gcode })
    }

    const filamentId = resolveRelationID(gcode.filament)
    const machineId = resolveRelationID(gcode.machine)
    const weightOverride =
      typeof gcode.weightOverride === 'number' && gcode.weightOverride > 0
        ? gcode.weightOverride
        : undefined
    const durationOverride =
      typeof gcode.durationOverride === 'number' && gcode.durationOverride > 0
        ? gcode.durationOverride
        : undefined

    const estimatedPrice = await calculateGcodePrice({
      req,
      filamentId,
      machineId,
      totalEstimatedWeight,
      totalEstimatedDuration,
      weightOverride,
      durationOverride,
    })

    await updateGcodeFromResults({
      req,
      gcodeId,
      slicingCommand: sliced?.commandString,
      slicerOutput: sliced?.slicerOutput,
      plates,
      totalEstimatedWeight,
      totalEstimatedDuration,
      estimatedPrice,
    })

    await updateStatus('sliced')
  } catch (error) {
    const message = error instanceof Error ? error.message : 'sliceGcode: unknown error'

    try {
      await updateStatus('failed', message)
    } catch (statusError) {
      req.payload.logger.error(
        { error: statusError },
        'Failed to update gcode status after workflow error',
      )
    }

    throw error
  } finally {
    await cleanSlicingWorkspace(gcodeId).catch((error) =>
      req.payload.logger.warn({ error, gcodeId }, 'Could not clean slicing workspace'),
    )
  }
}
