import type { CollectionConfig } from 'payload'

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
      name: 'completedAt',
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
    },
    { name: 'notes', type: 'textarea' },
    {
      name: 'order',
      type: 'relationship',
      relationTo: 'orders',
      admin: { allowCreate: false },
    },
  ],
  hooks: {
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
