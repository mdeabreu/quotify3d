import { amountField, ecommercePlugin } from '@payloadcms/plugin-ecommerce'
import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { CollectionBeforeValidateHook, Plugin } from 'payload'

import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'
import { adminOrPublishedStatus } from '@/access/adminOrPublishedStatus'
import { customerOnlyFieldAccess } from '@/access/customerOnlyFieldAccess'
import { isAdmin } from '@/access/isAdmin'
import { isDocumentOwner } from '@/access/isDocumentOwner'
import { publicAccess } from '@/access/publicAccess'
import { queueOrderPrint } from '@/collections/Orders/hooks/queueOrderPrint'
import { sendOrderCreatedAdminEmail } from '@/collections/Orders/hooks/sendOrderCreatedAdminEmail'
import { sendOrderCreatedEmail } from '@/collections/Orders/hooks/sendOrderCreatedEmail'
import { sendOrderFeedbackEmail } from '@/collections/Orders/hooks/sendOrderFeedbackEmail'
import { sendOrderReadyForPickupEmail } from '@/collections/Orders/hooks/sendOrderReadyForPickupEmail'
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
  prepareReadyForPickup,
  snapshotCartFulfillment,
  snapshotTransactionFulfillment,
  validatePickupPayment,
} from '@/utilities/fulfillment'
import { stripeAdapter } from '@payloadcms/plugin-ecommerce/payments/stripe'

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
        hooks: {
          ...defaultCollection.hooks,
          beforeValidate: [
            ...(defaultCollection.hooks?.beforeValidate || []),
            snapshotTransactionFulfillment,
          ],
          beforeChange: [...(defaultCollection.hooks?.beforeChange || []), prepareReadyForPickup],
          afterChange: [
            ...(defaultCollection.hooks?.afterChange || []),
            queueOrderPrint,
            sendOrderCreatedEmail,
            sendOrderCreatedAdminEmail,
            sendOrderReadyForPickupEmail,
            sendOrderFeedbackEmail,
          ],
        },
        fields: [
          ...defaultCollection.fields,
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
            name: 'readyForPickup',
            type: 'checkbox',
            admin: {
              condition: (data) => data?.fulfillmentMethod === 'pickup',
              description:
                'Checking this sends pickup instructions to the customer and cannot be undone.',
              position: 'sidebar',
            },
            defaultValue: false,
            label: 'Ready for pickup',
          },
          {
            name: 'readyForPickupAt',
            type: 'date',
            admin: {
              position: 'sidebar',
              readOnly: true,
            },
            label: 'Ready for pickup at',
          },
          {
            name: 'readyForPickupEmailSentAt',
            type: 'date',
            admin: {
              description:
                'If empty after the order is ready, saving the order retries the notification.',
              position: 'sidebar',
              readOnly: true,
            },
            label: 'Pickup-ready email sent at',
          },
          {
            name: 'pickupInstructionsSnapshot',
            type: 'textarea',
            admin: {
              readOnly: true,
            },
            label: 'Pickup instructions sent to customer',
          },
          {
            name: 'sendFeedbackEmail',
            type: 'checkbox',
            admin: {
              condition: (_data, siblingData) => !siblingData.feedbackEmailSentAt,
              description:
                'Check and save to email the customer using the message and button in Fulfillment Settings.',
              position: 'sidebar',
            },
            label: 'Send feedback email',
          },
          {
            name: 'feedbackEmailSentAt',
            type: 'date',
            access: {
              create: () => false,
              update: () => false,
            },
            admin: {
              description: 'If checked and this is empty, saving the order retries the email.',
              position: 'sidebar',
              readOnly: true,
            },
            label: 'Feedback email sent at',
          },
          {
            name: 'feedbackEmailSendingAt',
            type: 'date',
            access: {
              create: () => false,
              update: () => false,
            },
            admin: { hidden: true },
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
