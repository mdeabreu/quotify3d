import type { CollectionAfterChangeHook } from 'payload'

export const queueSliceWorkflow: CollectionAfterChangeHook = async ({
  doc,
  operation,
  previousDoc,
  req,
  context,
}) => {
  if (!doc || context?.skipWorkflowQueue) {
    return doc
  }

  const shouldQueue =
    doc.status === 'queued' &&
    (operation === 'create' || (operation === 'update' && previousDoc?.status !== 'queued'))
  if (!shouldQueue) {
    return doc
  }

  try {
    // Let the bounded worker pick this up after the surrounding transaction commits.
    await req.payload.jobs.queue({
      req,
      workflow: 'sliceGcode',
      input: {
        gcodeId: doc.id,
      },
      queue: 'slicing',
    })
  } catch (error) {
    req.payload.logger.error({ error }, 'Failed to queue slicing workflow')
    return req.payload.update({
      collection: 'gcodes',
      id: doc.id,
      req,
      depth: 0,
      data: { status: 'failed', error: 'Could not queue the estimate for slicing.' },
    })
  }

  return doc
}
