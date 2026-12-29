import type { Payload, PayloadRequest } from 'payload'
import { isRetainedByPrint } from '@/utilities/quotes/retainedModel'

import type { Model, User } from '@/payload-types'

type UploadFile = {
  data: Buffer
  mimetype: string
  name: string
  size: number
}

const deleteModels = async (payload: Payload, modelIDs: number[]) => {
  await Promise.all(
    modelIDs.map(async (id) => {
      try {
        await payload.delete({ collection: 'models', id, overrideAccess: true })
      } catch (error) {
        payload.logger.warn({ err: error, modelID: id }, 'Could not clean up uploaded model')
      }
    }),
  )
}

export const uploadQuoteModels = async ({
  customerEmail,
  files,
  payload,
  user,
}: {
  customerEmail: string
  files: File[]
  payload: Payload
  user: User | null
}): Promise<Model[]> => {
  const created: Model[] = []

  try {
    for (const file of files) {
      const uploadFile: UploadFile = {
        name: file.name,
        data: Buffer.from(await file.arrayBuffer()),
        mimetype: file.type || 'application/octet-stream',
        size: file.size,
      }
      created.push(
        await payload.create({
          collection: 'models',
          file: uploadFile,
          user,
          overrideAccess: !Boolean(user),
          data: user ? {} : { customerEmail },
        }),
      )
    }

    return created
  } catch (error) {
    await deleteModels(
      payload,
      created.map((model) => model.id),
    )
    throw error
  }
}

export const cleanupUploadedModels = async (payload: Payload, models: Model[]) =>
  deleteModels(
    payload,
    models.map((model) => model.id),
  )

export const deleteModelIfUnreferenced = async ({
  modelID,
  payload,
  req,
}: {
  req?: PayloadRequest
  modelID: number
  payload: Payload
}) => {
  try {
    const [retained, quotes, gcodes] = await Promise.all([
      isRetainedByPrint(payload, modelID, req),
      payload.find({
        collection: 'quotes',
        req,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: {
          or: [{ 'items.model': { equals: modelID } }, { preparedProject: { equals: modelID } }],
        },
      }),
      payload.find({
        collection: 'gcodes',
        req,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { model: { equals: modelID } },
      }),
    ])

    if (retained || quotes.totalDocs > 0 || gcodes.totalDocs > 0) return false

    await payload.delete({ collection: 'models', id: modelID, req, overrideAccess: true })
    return true
  } catch (error) {
    payload.logger.warn({ err: error, modelID }, 'Could not delete unreferenced quote model')
    return false
  }
}
