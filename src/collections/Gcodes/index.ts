import type { CollectionConfig } from 'payload'

import { amountField } from '@payloadcms/plugin-ecommerce'

import {
  guardApprovedAssetOperation,
  guardApprovedSlice,
  guardApprovedSliceDelete,
} from '@/utilities/quotes/approvedOffer'
import { adminOnly } from '@/access/adminOnly'
import { gcodeStatusOptions } from '@/collections/constants/gcodeStatusOptions'
import { queueSliceWorkflow } from '@/collections/Gcodes/hooks/queueSliceWorkflow'
import { sendGcodeSlicingFailedAdminEmail } from '@/collections/Gcodes/hooks/sendGcodeSlicingFailedAdminEmail'
import { recalculatePriceOverrideFromMetricOverrides } from '@/collections/Gcodes/hooks/recalculatePriceOverrideFromMetricOverrides'
import { syncOwningQuote } from '@/collections/Gcodes/hooks/syncOwningQuote'
import { currenciesConfig } from '@/config/currencies'

const slicerFieldAccess = {
  create: () => false,
  update: () => false,
}

export const Gcodes: CollectionConfig = {
  slug: 'gcodes',
  labels: {
    plural: 'Gcodes',
    singular: 'Gcode',
  },
  access: {
    create: adminOnly,
    delete: adminOnly,
    read: adminOnly,
    update: adminOnly,
  },
  admin: {
    group: 'System',
    defaultColumns: ['id', 'status', 'quote', 'model', 'machine', 'updatedAt'],
    listSearchableFields: ['id', 'quoteItemID', 'model.originalFilename'],
  },
  fields: [
    {
      name: 'quote',
      type: 'relationship',
      relationTo: 'quotes',
      required: true,
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'quoteItemID',
      type: 'text',
      required: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'new',
      options: gcodeStatusOptions,
      admin: {
        position: 'sidebar',
      },
    },
    amountField({
      currenciesConfig,
      overrides: {
        name: 'estimatedPrice',
        label: 'Estimated price',
        access: slicerFieldAccess,
        admin: {
          position: 'sidebar',
          description: 'Estimated price based on slicer output.',
        },
      },
    }),
    {
      type: 'row',
      fields: [
        {
          name: 'model',
          type: 'relationship',
          relationTo: 'models',
          required: true,
          access: {
            update: () => false,
          },
          admin: {
            width: '100%',
          },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'filament',
          type: 'relationship',
          relationTo: 'filaments',
          required: true,
          access: {
            update: () => false,
          },
          admin: {},
        },
        {
          name: 'process',
          type: 'relationship',
          relationTo: 'processes',
          required: true,
          access: {
            update: () => false,
          },
          admin: {},
        },
        {
          name: 'machine',
          type: 'relationship',
          relationTo: 'machines',
          required: true,
          access: {
            update: () => false,
          },
          admin: {},
        },
      ],
    },
    {
      name: 'filamentSlots',
      label: 'Filament slots',
      type: 'array',
      access: {
        update: () => false,
      },
      admin: {
        description: 'Colour assignments in model slot order used for this slice.',
        initCollapsed: true,
      },
      fields: [
        {
          name: 'colour',
          type: 'relationship',
          relationTo: 'colours',
          required: true,
        },
      ],
    },
    {
      name: 'weightOverride',
      type: 'number',
      min: 0,
      admin: {
        position: 'sidebar',
        description: 'Optional override for total weight (grams).',
      },
    },
    {
      name: 'durationOverride',
      type: 'number',
      min: 0,
      admin: {
        position: 'sidebar',
        description: 'Optional override for total duration (seconds).',
      },
    },
    amountField({
      currenciesConfig,
      overrides: {
        name: 'priceOverride',
        label: 'Price override',
        admin: {
          position: 'sidebar',
          description: 'Optional override for pricing calculations.',
        },
      },
    }),
    {
      type: 'collapsible',
      label: 'Slicer',
      admin: {
        initCollapsed: true,
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'estimatedWeight',
              type: 'number',
              min: 0,
              access: slicerFieldAccess,
              admin: {
                description: 'Total across plates (grams).',
                width: '50%',
              },
            },
            {
              name: 'estimatedDuration',
              type: 'number',
              min: 0,
              access: slicerFieldAccess,
              admin: {
                description: 'Total across plates (seconds).',
                width: '50%',
              },
            },
          ],
        },
        {
          name: 'slicingCommand',
          type: 'textarea',
          access: slicerFieldAccess,
          admin: {},
        },
        {
          name: 'slicerOutput',
          type: 'textarea',
          access: slicerFieldAccess,
          admin: {
            description: 'Stdout/stderr emitted by the slicer.',
          },
        },
        {
          name: 'error',
          label: 'Error details',
          type: 'textarea',
          access: slicerFieldAccess,
          admin: {
            description: 'Set when the slicing workflow fails.',
          },
        },
        {
          name: 'plates',
          label: 'Plates',
          type: 'array',
          access: slicerFieldAccess,
          admin: {
            initCollapsed: true,
          },
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'estimatedWeight',
                  type: 'number',
                  min: 0,
                  access: slicerFieldAccess,
                  admin: {
                    description: 'Per-plate filament estimate (grams).',
                    width: '50%',
                  },
                },
                {
                  name: 'estimatedDuration',
                  type: 'number',
                  min: 0,
                  access: slicerFieldAccess,
                  admin: {
                    description: 'Per-plate time estimate (seconds).',
                    width: '50%',
                  },
                },
              ],
            },
            {
              name: 'gcode',
              label: 'G-code',
              type: 'code',
              access: slicerFieldAccess,
              admin: {
                language: 'gcode',
              },
            },
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeOperation: [guardApprovedAssetOperation],
    beforeDelete: [guardApprovedSliceDelete],
    beforeChange: [guardApprovedSlice, recalculatePriceOverrideFromMetricOverrides],
    afterChange: [sendGcodeSlicingFailedAdminEmail, syncOwningQuote, queueSliceWorkflow],
  },
}
