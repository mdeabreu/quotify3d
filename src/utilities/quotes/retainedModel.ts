import type { Payload, PayloadRequest } from 'payload'

// Cleanup and file mutation must see private prints even for a customer request.
export const isRetainedByPrint = async (
  payload: Payload,
  id: number | string,
  req?: PayloadRequest,
) => {
  const { totalDocs } = await payload.find({
    collection: 'prints',
    req,
    depth: 0,
    overrideAccess: true,
    limit: 1,
    select: { name: true },
    where: {
      or: [
        { sourceModels: { equals: id } },
        { preparedProject: { equals: id } },
        { reviewedProjects: { equals: id } },
      ],
    },
  })
  return totalDocs > 0
}
