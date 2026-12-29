import { amountField, ecommercePlugin } from '@payloadcms/plugin-ecommerce'
import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { CollectionBeforeValidateHook, Plugin } from 'payload'

import { statusActionField } from '@/fields/statusAction'
import { checkStatusAction } from '@/hooks/checkStatusAction'
import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'
import { adminOrPublishedStatus } from '@/access/adminOrPublishedStatus'
import { customerOnlyFieldAccess } from '@/access/customerOnlyFieldAccess'
import { isAdmin } from '@/access/isAdmin'
import { isDocumentOwner } from '@/access/isDocumentOwner'
import { publicAccess } from '@/access/publicAccess'
import { queueOrderPrint } from '@/collections/Orders/hooks/queueOrderPrint'
import { sendOrderCreatedAdminEmail } from '@/collections/Orders/hooks/sendOrderCreatedAdminEmail'
import { sendOrderCreatedEmail } from '@/collections/Orders/hooks/sendOrderCreatedEmail'
import { orderEmailEndpoint, protectSendingOrder } from '@/collections/Orders/orderEmailEndpoint'
import { ProductsCollection } from '@/collections/Products'
import { currenciesConfig } from '@/config/currencies'
import { printJoin } from '@/fields/printJoin'
import { fulfillmentFields } from '@/fields/fulfillment'
import { Page, Product, Transaction } from '@/payload-types'
import {
  applyCouponDiscount,
  applyCouponPreviewBeforeChange,
  recordCouponRedemption,
  resolveCouponCodeBeforeValidate,
} from '@/utilities/coupons'
import { getServerSideURL } from '@/utilities/getURL'
import { validateCartOffers, validatePaymentOffers } from '@/utilities/quotes/cartOffers'
import { resolveBranding } from '@/utilities/branding'
import {
  snapshotCartFulfillment,
  snapshotTransactionFulfillment,
  validatePickupPayment,
} from '@/utilities/fulfillment'
import { stripeAdapter } from '@payloadcms/plugin-ecommerce/payments/stripe'

// Only explicit order actions should write delivery state.
const emailStateAccess = { create: () => false, update: () => false }

export const generateTitle: GenerateTitle<Product | Page> = async ({ doc, req }) => {
  const siteSettings = await req.payload.findGlobal({
    slug: 'siteSettings',
  })
  const { siteName } = resolveBranding(siteSettings)

  return doc?.title ? `${doc.title} | ${siteName}` : siteName
}

const generateURL: GenerateURL<Product | Page> = ({ doc }) => {
  const url = getServerSideURL()

  return doc?.slug ? `${url}/${doc.slug}` : url
}

const regenerateTransactionItemIDs: CollectionBeforeValidateHook<Transaction> = ({
  data,
  operation,
}) => {
  if (operation !== 'create' || !Array.isArray(data?.items)) {
    return data
  }

  return {
    ...data,
    items: data.items.map((item) => {
      const { id: _id, ...itemWithoutID } = item

      return itemWithoutID
    }),
  }
}

export const plugins: Plugin[] = [
  seoPlugin({
    generateTitle,
    generateURL,
  }),
  formBuilderPlugin({
    fields: {
      payment: false,
    },
    formSubmissionOverrides: {
      access: {
        delete: isAdmin,
        read: isAdmin,
        update: isAdmin,
      },
      admin: {
        group: 'Content',
      },
    },
    formOverrides: {
      access: {
        delete: isAdmin,
        read: publicAccess,
        update: isAdmin,
        create: isAdmin,
      },
      admin: {
        group: 'Content',
      },
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'confirmationMessage') {
            return {
              ...field,
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    FixedToolbarFeature(),
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                  ]
                },
              }),
            }
          }
          return field
        })
      },
    },
  }),
  ecommercePlugin({
    access: {
      adminOnlyFieldAccess,
      adminOrPublishedStatus,
      customerOnlyFieldAccess,
      isAdmin,
      isDocumentOwner,
    },
    currencies: currenciesConfig,
    customers: {
      slug: 'users',
    },
    carts: {
      cartsCollectionOverride: ({ defaultCollection }) => ({
        ...defaultCollection,
        admin: {
          ...defaultCollection.admin,
          group: 'System',
          useAsTitle: 'id',
          defaultColumns: ['id', 'status', 'customer', 'subtotal', 'updatedAt'],
        },
        hooks: {
          ...defaultCollection.hooks,
          beforeValidate: [
            ...(defaultCollection.hooks?.beforeValidate || []),
            validateCartOffers,
            resolveCouponCodeBeforeValidate,
          ],
          beforeChange: [
            ...(defaultCollection.hooks?.beforeChange || []),
            applyCouponPreviewBeforeChange,
          ],
        },
        fields: [
          ...defaultCollection.fields,
          ...fulfillmentFields(),
          {
            name: 'appliedCoupon',
            type: 'relationship',
            admin: {
              position: 'sidebar',
              readOnly: true,
            },
            label: 'Applied coupon',
            relationTo: 'coupons',
          },
          {
            name: 'couponCode',
            type: 'text',
            admin: {
              position: 'sidebar',
            },
            label: 'Coupon code',
          },
          amountField({
            currenciesConfig,
            overrides: {
              name: 'couponDiscountAmount',
              admin: {
                position: 'sidebar',
                readOnly: true,
              },
              label: 'Coupon discount',
            },
          }),
          amountField({
            currenciesConfig,
            overrides: {
              name: 'couponTotal',
              admin: {
                position: 'sidebar',
                readOnly: true,
              },
              label: 'Total after coupon',
            },
          }),
        ],
      }),
    },
    orders: {
      ordersCollectionOverride: ({ defaultCollection }) => ({
        ...defaultCollection,
        admin: {
          ...defaultCollection.admin,
          group: 'Workshop',
          useAsTitle: 'id',
          defaultColumns: [
            'id',
            'status',
            'readyForPickup',
            'customer',
            'customerEmail',
            'amount',
            'createdAt',
          ],
          listSearchableFields: [
            'id',
            'customerEmail',
            'customer.name',
            'customer.email',
            'pickupContact.firstName',
            'pickupContact.lastName',
            'pickupContact.phone',
          ],
        },
        endpoints: [...(defaultCollection.endpoints || []), orderEmailEndpoint],
        hooks: {
          ...defaultCollection.hooks,
          beforeValidate: [
            ...(defaultCollection.hooks?.beforeValidate || []),
            checkStatusAction,
            snapshotTransactionFulfillment,
          ],
          beforeChange: [...(defaultCollection.hooks?.beforeChange || []), protectSendingOrder],
          afterChange: [
            ...(defaultCollection.hooks?.afterChange || []),
            queueOrderPrint,
            sendOrderCreatedEmail,
            sendOrderCreatedAdminEmail,
          ],
        },
        fields: [
          ...defaultCollection.fields,
          statusActionField('sidebar'),
          {
            name: 'giftQuote',
            type: 'relationship',
            relationTo: 'quotes',
            unique: true,
            maxDepth: 0,
            access: { create: () => false, update: () => false },
            admin: { readOnly: true, position: 'sidebar', disableBulkEdit: true },
          },
          ...fulfillmentFields({ includeLegacyShipping: true, readOnly: true }),
          printJoin('prints', 'order', 'Prints'),
          {
            name: 'orderEmailActions',
            type: 'ui',
            admin: {
              position: 'sidebar',
              disableListColumn: true,
              components: { Field: '@/components/admin/OrderEmailActions#OrderEmailActions' },
            },
          },
          {
            name: 'readyForPickup',
            type: 'checkbox',
            access: emailStateAccess,
            admin: { hidden: true },
            defaultValue: false,
            label: 'Ready for pickup',
          },
          {
            name: 'pickupInstructionsSnapshot',
            type: 'textarea',
            access: emailStateAccess,
            admin: {
              readOnly: true,
              condition: (data) => Boolean(data?.pickupInstructionsSnapshot),
            },
            label: 'Saved pickup instructions',
          },
          {
            name: 'sendFeedbackEmail',
            type: 'checkbox',
            access: emailStateAccess,
            admin: { hidden: true },
          },
          ...[
            'readyForPickupAt',
            'readyForPickupEmailSentAt',
            'readyForPickupEmailLastSentAt',
            'feedbackEmailSentAt',
            'feedbackEmailLastSentAt',
            'feedbackEmailSendingAt',
          ].map((name) => ({
            name,
            type: 'date' as const,
            access: emailStateAccess,
            admin: { hidden: true },
          })),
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
                ({ value, operation }) => {
                  if (operation === 'create' || !value) {
                    return crypto.randomUUID()
                  }
                  return value
                },
              ],
            },
          },
        ],
      }),
    },
    payments: {
      hooks: {
        afterConfirmOrder: [recordCouponRedemption],
        beforeInitiatePayment: [validatePickupPayment, validatePaymentOffers, applyCouponDiscount],
      },
      paymentMethods: [
        stripeAdapter({
          secretKey: process.env.STRIPE_SECRET_KEY!,
          publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!,
          webhookSecret: process.env.STRIPE_WEBHOOKS_SIGNING_SECRET!,
        }),
      ],
    },
    products: {
      productsCollectionOverride: ProductsCollection,
    },
    transactions: {
      transactionsCollectionOverride: ({ defaultCollection }) => ({
        ...defaultCollection,
        admin: {
          ...defaultCollection.admin,
          group: 'System',
          defaultColumns: [
            'id',
            'status',
            'order',
            'customer',
            'customerEmail',
            'amount',
            'createdAt',
          ],
          listSearchableFields: ['id', 'customerEmail', 'stripe.paymentIntentID'],
        },
        fields: [
          ...defaultCollection.fields,
          ...fulfillmentFields({ includeLegacyShipping: true, readOnly: true }),
        ],
        hooks: {
          ...defaultCollection.hooks,
          beforeValidate: [
            snapshotCartFulfillment,
            regenerateTransactionItemIDs,
            ...(defaultCollection.hooks?.beforeValidate ?? []),
          ],
        },
      }),
    },
  }),
]
