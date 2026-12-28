import { APIError, type Access, type CollectionConfig } from 'payload'

import { randomUUID } from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'

import { printJoin } from '@/fields/printJoin'
import { checkRole } from '@/access/utilities'
import {
  guardApprovedAssetOperation,
  guardApprovedModel,
  guardApprovedModelDelete,
} from '@/utilities/quotes/approvedOffer'
import { publicAccess } from '@/access/publicAccess'
import { analyzeModelFilamentSlotCount, ModelArchiveLimitError } from '@/lib/modelFilamentSlots'
import { normalizeCustomerOrEmail } from '@/hooks/normalizeCustomerOrEmail'
import { isSupportedModelFilename, MODEL_UPLOAD_FORMAT_LABEL } from '@/lib/modelUploadFormats'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const modelsDir = path.resolve(dirname, '../../data/models')

const modelAccess: Access = ({ req: { user } }) => {
  if (checkRole(['admin'], user)) return true
  if (!user) return false
  return { customer: { equals: user.id }, kind: { equals: 'source' } }
}

export const Models: CollectionConfig = {
  slug: 'models',
  labels: {
    plural: 'Models',
    singular: 'Model',
  },
  access: {
    create: publicAccess,
    delete: modelAccess,
    read: modelAccess,
    update: modelAccess,
  },
  admin: {
    defaultColumns: ['originalFilename', 'kind', 'customer', 'customerEmail', 'createdAt'],
    group: 'Workshop',
    listSearchableFields: [
      'originalFilename',
      'filename',
      'customerEmail',
      'customer.name',
      'customer.email',
    ],
    useAsTitle: 'originalFilename',
  },
  fields: [
    {
      name: 'kind',
      type: 'select',
      defaultValue: 'source',
      options: [
        { label: 'Quote source', value: 'source' },
        { label: 'Personal file', value: 'personal' },
        { label: 'Prepared project (3MF)', value: 'prepared' },
      ],
      admin: {
        position: 'sidebar',
        description:
          'Personal files and prepared projects are private. Upload a new file to change its kind.',
      },
    },
    {
      name: 'modelPreview',
      type: 'ui',
      admin: {
        components: { Field: '@/components/AdminModelPreview#ModelPreviewField' },
        disableListColumn: true,
      },
    },
    {
      name: 'originalFilename',
      type: 'text',
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'filamentSlotCount',
      type: 'number',
      defaultValue: 1,
      min: 1,
      admin: {
        description: 'Detected filament slots. Multi-colour 3MF files may have more than one.',
        readOnly: true,
      },
    },
    {
      name: 'customer',
      type: 'relationship',
      relationTo: 'users',
      admin: {
        condition: (data) => !data.kind || data.kind === 'source',
        position: 'sidebar',
      },
    },
    {
      name: 'customerEmail',
      type: 'email',
      admin: {
        condition: (data) => !data.kind || data.kind === 'source',
        description: 'Used when the requester is not logged in.',
        position: 'sidebar',
      },
    },
    printJoin('sourcePrints', 'sourceModels', 'Prints using this source'),
    printJoin('preparedPrints', 'preparedProject', 'Prints using this prepared project'),
  ],
  hooks: {
    beforeDelete: [guardApprovedModelDelete],
    beforeOperation: [
      guardApprovedAssetOperation,
      async ({ args, operation, req }) => {
        if (
          operation === 'update' &&
          req.file &&
          'id' in args &&
          (typeof args.id === 'number' || typeof args.id === 'string')
        ) {
          const original = await req.payload.findByID({
            collection: 'models',
            id: args.id,
            req,
            depth: 0,
            overrideAccess: false,
            select: { kind: true },
          })
          if (args.data?.kind && args.data.kind !== original.kind) {
            throw new APIError('Upload a separate file to change the model kind.', 400)
          }
          args.data ||= {}
          args.data.kind = original.kind ?? 'source'
        }
        if ((operation === 'create' || operation === 'update') && req.file) {
          if (args.data?.kind === 'prepared' && !req.file.name.toLowerCase().endsWith('.3mf')) {
            throw new APIError('Prepared projects must be 3MF files.', 400)
          }
          if (!isSupportedModelFilename(req.file.name)) {
            throw new APIError(
              `Unsupported model file "${req.file.name}". Accepted formats: ${MODEL_UPLOAD_FORMAT_LABEL}.`,
              400,
            )
          }

          args.data ||= {}

          args.data.originalFilename = req.file.name
          try {
            args.data.filamentSlotCount = analyzeModelFilamentSlotCount(
              req.file.name,
              req.file.data,
            )
          } catch (error) {
            if (error instanceof ModelArchiveLimitError) {
              throw new APIError(error.message, 400)
            }

            if (args.data.kind === 'prepared') {
              throw new APIError('Choose a 3MF project containing a printable model.', 400)
            }
            req.payload.logger.warn({
              err: error,
              msg: `Could not detect filament slots for ${req.file.name}; defaulting to one slot.`,
            })
            args.data.filamentSlotCount = 1
          }

          const parsed = path.parse(req.file.name)
          const safeBase = parsed.name
            .replace(/[^a-z0-9]+/gi, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase()
          const uniqueSuffix = randomUUID()
          const base = safeBase || 'model'
          const extension = parsed.ext || '.stl'
          const uniqueFilename = `${base}-${uniqueSuffix}${extension}`

          req.file.name = uniqueFilename
        }
      },
    ],
    beforeChange: [
      guardApprovedModel,
      (args) => {
        const { data, originalDoc, req } = args
        const kind = data.kind ?? originalDoc?.kind ?? 'source'
        if (originalDoc?.id != null && kind !== (originalDoc.kind ?? 'source')) {
          throw new APIError('Upload a separate file to change the model kind.', 400)
        }
        data.kind = kind
        if (kind === 'source') return normalizeCustomerOrEmail(args)
        if (!checkRole(['admin'], req.user))
          throw new APIError('Private files require an administrator.', 403)
        if (
          kind === 'prepared' &&
          !(data.filename ?? originalDoc?.filename)?.toLowerCase().endsWith('.3mf')
        ) {
          throw new APIError('Prepared projects must be 3MF files.', 400)
        }
        return { ...data, customer: null, customerEmail: null }
      },
    ],
  },
  upload: {
    staticDir: modelsDir,
  },
}
