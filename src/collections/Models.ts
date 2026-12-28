import {
  APIError,
  type CollectionConfig,
} from 'payload'

import { randomUUID } from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'

import { adminOrCustomerOwner } from '@/access/adminOrCustomerOwner'
import { guardApprovedAssetOperation, guardApprovedModel, guardApprovedModelDelete } from '@/utilities/quotes/approvedOffer'
import { publicAccess } from '@/access/publicAccess'
import {
  analyzeModelFilamentSlotCount,
  ModelArchiveLimitError,
} from '@/lib/modelFilamentSlots'
import { normalizeCustomerOrEmail } from '@/hooks/normalizeCustomerOrEmail'
import { isSupportedModelFilename, MODEL_UPLOAD_FORMAT_LABEL } from '@/lib/modelUploadFormats'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const modelsDir = path.resolve(dirname, '../../data/models')

export const Models: CollectionConfig = {
  slug: 'models',
  labels: {
    plural: 'Models',
    singular: 'Model',
  },
  access: {
    create: publicAccess,
    delete: adminOrCustomerOwner,
    read: adminOrCustomerOwner,
    update: adminOrCustomerOwner,
  },
  admin: {
    defaultColumns: ['originalFilename', 'customer', 'customerEmail', 'createdAt'],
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
        position: 'sidebar',
      },
    },
    {
      name: 'customerEmail',
      type: 'email',
      admin: {
        description: 'Used when the requester is not logged in.',
        position: 'sidebar',
      },
    },
  ],
  hooks: {
    beforeDelete: [guardApprovedModelDelete],
    beforeOperation: [
      ({ args, operation, req }) => {
        if ((operation === 'create' || operation === 'update') && req.file) {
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
      guardApprovedAssetOperation,
    ],
    beforeChange: [guardApprovedModel, normalizeCustomerOrEmail],
  },
  upload: {
    staticDir: modelsDir,
  },
}
