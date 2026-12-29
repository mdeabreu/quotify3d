import type { CollectionConfig } from 'payload'

import { amountField } from '@payloadcms/plugin-ecommerce'

import { preparedProjectField } from '@/fields/preparedProject'
import { currenciesConfig } from '@/config/currencies'
import { checkStatusAction } from '@/hooks/checkStatusAction'
import { adminOnly } from '@/access/adminOnly'

export const Prints: CollectionConfig = {
  slug: 'prints',
  access: {
    create: adminOnly,
    delete: adminOnly,
    read: adminOnly,
    update: adminOnly,
  },
  admin: {
    defaultColumns: ['name', 'status', 'purpose', 'recipient', 'completedAt'],
    group: 'Workshop',
    useAsTitle: 'name',
  },
  orderable: true,
  fields: [
    { name: 'name', type: 'text', required: true },
    {
      name: 'sourceURL',
      label: 'Source URL',
      type: 'text',
      validate: (value: string | null | undefined) =>
        !value ||
        (URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol)) ||
        'Enter a web address beginning with https:// or http://.',
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'planning',
      hooks: { beforeDuplicate: [() => 'planning'] },
      required: true,
      options: [
        { label: 'Planning', value: 'planning' },
        { label: 'Queued', value: 'queued' },
        { label: 'Printing', value: 'printing' },
        { label: 'Completed', value: 'completed' },
        { label: 'Cancelled', value: 'cancelled' },
      ],
    },
    {
      name: 'statusAction',
      type: 'ui',
      admin: {
        disableListColumn: true,
        components: {
          Field: {
            path: '@/components/admin/NextStatus#NextStatus',
            clientProps: {
              actions: {
                planning: { label: 'Queue print', next: 'queued' },
                queued: { label: 'Start printing', next: 'printing' },
                printing: { label: 'Mark completed', next: 'completed' },
              },
            },
          },
        },
      },
    },
    {
      name: 'order',
      hooks: { beforeDuplicate: [() => null] },
      type: 'relationship',
      relationTo: 'orders',
      admin: {
        allowCreate: false,
        description: 'Completing a print is silent. Open the order to send pickup instructions.',
      },
    },
    {
      name: 'completedAt',
      hooks: { beforeDuplicate: [() => null] },
      type: 'date',
      admin: {
        condition: (_, siblingData) => siblingData.status === 'completed',
        date: { pickerAppearance: 'dayAndTime' },
        description: 'Leave blank to use the current time.',
      },
    },
    {
      name: 'purpose',
      type: 'select',
      defaultValue: 'personal',
      hooks: { beforeDuplicate: [() => 'personal'] },
      required: true,
      options: [
        { label: 'Personal', value: 'personal' },
        { label: 'Gift', value: 'gift' },
        { label: 'Customer', value: 'customer' },
        { label: 'Other', value: 'other' },
      ],
    },
    {
      name: 'recipient',
      hooks: { beforeDuplicate: [() => null] },
      type: 'text',
      admin: {
        description: 'Optional name or email. Saving a print sends no notifications.',
      },
    },
    {
      name: 'sourceModels',
      type: 'relationship',
      relationTo: 'models',
      hasMany: true,
      filterOptions: { kind: { not_equals: 'prepared' } },
    },
    {
      name: 'layoutReviewRequired',
      type: 'checkbox',
      defaultValue: false,
      admin: { description: 'Check the purchased quantities and plate layout before printing.' },
    },
    {
      name: 'reviewedProjects',
      type: 'relationship',
      relationTo: 'models',
      hasMany: true,
      filterOptions: { kind: { equals: 'prepared' } },
      admin: {
        condition: (_, data) => Boolean(data.reviewedProjects?.length),
        readOnly: true,
        description: 'Original quote layouts for reference. Save the actual project separately.',
      },
    },
    preparedProjectField(),
    {
      type: 'row',
      fields: [
        {
          name: 'estimatedWeight',
          label: 'Estimated weight (g)',
          type: 'number',
          min: 0,
        },
        {
          name: 'estimatedDuration',
          label: 'Estimated duration (seconds)',
          type: 'number',
          min: 0,
        },
        amountField({
          currenciesConfig,
          overrides: {
            name: 'estimatedRetailValue',
            label: 'Estimated retail value (CAD)',
            min: 0,
            admin: {
              description: 'Reference value only. This does not change the amount paid.',
            },
          },
        }),
      ],
    },
    {
      name: 'notes',
      type: 'textarea',
      hooks: { beforeDuplicate: [() => null] },
    },
  ],
  hooks: {
    beforeValidate: [checkStatusAction],
    beforeChange: [
      ({ data, originalDoc }) => {
        const status = data.status ?? originalDoc?.status
        data.completedAt =
          status === 'completed'
            ? (data.completedAt ?? originalDoc?.completedAt ?? new Date().toISOString())
            : null
        return data
      },
    ],
  },
}
