import type { CollectionConfig, FieldAccess } from 'payload'

import { approveAsGift } from './Quotes/approveAsGift'
import { preparedProjectField } from '@/fields/preparedProject'
import { amountField, currencyField } from '@payloadcms/plugin-ecommerce'

import { statusActionField } from '@/fields/statusAction'
import { checkStatusAction } from '@/hooks/checkStatusAction'
import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'
import { adminOrCustomerOwner } from '@/access/adminOrCustomerOwner'
import { publicAccess } from '@/access/publicAccess'
import { guardApprovedQuote, guardApprovedQuoteDelete } from '@/utilities/quotes/approvedOffer'
import { checkRole } from '@/access/utilities'
import { quoteItemsField } from '@/collections/Quotes/fields/quoteItemsField'
import { applyDefaultMachine } from '@/collections/Quotes/hooks/applyDefaultMachine'
import { deleteQuoteGcodes, deleteQuoteModels } from '@/collections/Quotes/hooks/cleanupQuoteAssets'
import { createProductsOnApproval } from '@/collections/Quotes/hooks/createProductsOnApproval'
import { ensurePricedItemsBeforeApproval } from '@/collections/Quotes/hooks/ensurePricedItemsBeforeApproval'
import { ensureQuoteReadyForReview } from '@/collections/Quotes/hooks/ensureQuoteReadyForReview'
import { normalizeQuoteItemSpools } from '@/collections/Quotes/hooks/normalizeQuoteItemSpools'
import { resetStatusWhenSlicedQuoteChanges } from '@/collections/Quotes/hooks/resetStatusWhenSlicedQuoteChanges'
import { sendQuoteApprovedEmail } from '@/collections/Quotes/hooks/sendQuoteApprovedEmail'
import { sendQuoteCreatedEmail } from '@/collections/Quotes/hooks/sendQuoteCreatedEmail'
import { sendQuoteReadyForReviewAdminEmail } from '@/collections/Quotes/hooks/sendQuoteReadyForReviewAdminEmail'
import { syncOwnedGcodesForQuote } from '@/collections/Quotes/hooks/syncOwnedGcodesForQuote'
import { currenciesConfig } from '@/config/currencies'
import { normalizeCustomerOrEmail } from '@/hooks/normalizeCustomerOrEmail'

export const adminNotesReadAccess: FieldAccess = ({ doc, req: { user } }) => {
  if (checkRole(['admin'], user)) return true

  return doc?.status === 'approved' || doc?.status === 'rejected'
}

export const Quotes: CollectionConfig = {
  slug: 'quotes',
  endpoints: [{ path: '/:id/gift', method: 'post', handler: approveAsGift }],
  labels: {
    plural: 'Quotes',
    singular: 'Quote',
  },
  access: {
    create: publicAccess,
    delete: adminOrCustomerOwner,
    read: adminOrCustomerOwner,
    update: adminOrCustomerOwner,
  },
  admin: {
    defaultColumns: ['id', 'status', 'customer', 'customerEmail', 'subtotal', 'updatedAt'],
    group: 'Workshop',
    listSearchableFields: ['id', 'customerEmail', 'customer.name', 'customer.email', 'notes'],
  },
  fields: [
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
    {
      name: 'accessToken',
      type: 'text',
      unique: true,
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
      hooks: {
        beforeValidate: [
          ({ operation, value }) => {
            if (operation === 'create' || !value) {
              return crypto.randomUUID()
            }

            return value
          },
        ],
      },
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'new',
      interfaceName: 'QuoteStatus',
      // Only the gift action should offer this transition.
      filterOptions: ({ data, options }) =>
        options.filter((option) => {
          const value = typeof option === 'string' ? option : option.value
          return data.status === 'gifted' ? value === 'gifted' : value !== 'gifted'
        }),
      options: [
        { label: 'New', value: 'new' },
        { label: 'Queued', value: 'queued' },
        { label: 'Sliced', value: 'sliced' },
        { label: 'Ready for Review', value: 'ready-for-review' },
        { label: 'In Review', value: 'in-review' },
        { label: 'Approved', value: 'approved' },
        { label: 'Gifted', value: 'gifted' },
        { label: 'Rejected', value: 'rejected' },
      ],
      required: true,
      admin: {
        position: 'sidebar',
      },
    },
    statusActionField('sidebar'),
    {
      type: 'row',
      admin: {
        position: 'sidebar',
      },
      fields: [
        amountField({
          currenciesConfig: currenciesConfig,
          overrides: {
            name: 'subtotal',
            label: 'Subtotal',
          },
        }),
        currencyField({
          currenciesConfig: currenciesConfig,
        }),
      ],
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Request details',
          fields: [
            {
              name: 'savedItemReview',
              type: 'ui',
              admin: {
                disableListColumn: true,
                components: { Field: '@/components/admin/QuoteReview#QuoteReview' },
              },
            },
            preparedProjectField(),
            quoteItemsField(),
            {
              name: 'notes',
              type: 'textarea',
              admin: {
                description:
                  'Optional requirements, deadlines, or context provided by the requester.',
              },
            },
          ],
        },
        {
          label: 'Admin response',
          fields: [
            {
              name: 'adminNotes',
              type: 'textarea',
              access: {
                create: adminOnlyFieldAccess,
                read: adminNotesReadAccess,
                update: adminOnlyFieldAccess,
              },
              admin: {
                description:
                  'Optional customer-facing notes shown on approved or rejected quotes, such as pricing changes, printability context, or why a request could not be quoted.',
              },
            },
          ],
        },
        {
          label: 'Products',
          fields: [
            {
              name: 'products',
              label: 'Generated products',
              type: 'join',
              collection: 'products',
              on: 'quote',
              access: { read: adminOnlyFieldAccess },
              defaultLimit: 5,
              maxDepth: 0,
              admin: {
                allowCreate: false,
                defaultColumns: ['title', 'priceInCAD', '_status'],
              },
            },
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeDelete: [guardApprovedQuoteDelete, deleteQuoteGcodes],
    beforeValidate: [checkStatusAction, normalizeQuoteItemSpools, applyDefaultMachine],
    beforeChange: [
      guardApprovedQuote,
      normalizeCustomerOrEmail,
      resetStatusWhenSlicedQuoteChanges,
      ensureQuoteReadyForReview,
      ensurePricedItemsBeforeApproval,
    ],
    afterChange: [
      syncOwnedGcodesForQuote,
      createProductsOnApproval,
      sendQuoteCreatedEmail,
      sendQuoteApprovedEmail,
      sendQuoteReadyForReviewAdminEmail,
    ],
    afterDelete: [deleteQuoteModels],
  },
}
