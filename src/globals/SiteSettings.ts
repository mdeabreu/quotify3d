import type { GlobalConfig, TextFieldSingleValidation } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import { revalidateGlobal } from '@/globals/hooks/revalidateGlobal'
import { isGoogleTagManagerContainerId } from '@/utilities/googleAnalytics'

const validateContainerId: TextFieldSingleValidation = (value, { siblingData }) => {
  const containerId = value?.trim()
  const enabled = 'enabled' in siblingData && siblingData.enabled === true
  if (!containerId && !enabled) return true

  return (
    isGoogleTagManagerContainerId(containerId) ||
    'Enter a Google Tag Manager container ID beginning with GTM- followed by letters or numbers.'
  )
}

export const SiteSettings: GlobalConfig = {
  slug: 'siteSettings',
  access: {
    read: () => true,
    update: adminOnly,
  },
  admin: {
    group: 'Settings',
  },
  hooks: {
    afterChange: [revalidateGlobal('siteSettings', { expire: 0 })],
  },
  fields: [
    {
      name: 'siteName',
      type: 'text',
      defaultValue: 'Quotify3D',
      admin: {
        description: 'Used for public logo text, accessibility labels, and default metadata.',
      },
    },
    {
      name: 'companyName',
      type: 'text',
      defaultValue: 'Quotify3D',
      admin: {
        description: 'Used for copyright text. Falls back to the site name when empty.',
      },
    },
    {
      name: 'logo',
      type: 'upload',
      filterOptions: {
        mimeType: { contains: 'image' },
      },
      relationTo: 'media',
    },
    {
      name: 'defaultOpenGraph',
      type: 'group',
      admin: {
        description: 'Used when a page or product does not provide its own share metadata.',
      },
      fields: [
        {
          name: 'title',
          type: 'text',
          defaultValue: 'Quotify3D',
        },
        {
          name: 'description',
          type: 'textarea',
          defaultValue:
            'Upload a 3D model, compare material and finish options, and request a print quote online.',
        },
        {
          name: 'image',
          type: 'upload',
          filterOptions: {
            mimeType: { contains: 'image' },
          },
          relationTo: 'media',
        },
      ],
    },
    {
      name: 'quoteProductPlaceholder',
      type: 'upload',
      admin: {
        description: 'Shown for quote-created products that do not have a gallery image.',
      },
      filterOptions: {
        mimeType: { contains: 'image' },
      },
      relationTo: 'media',
    },
    {
      name: 'googleAnalytics',
      type: 'group',
      label: 'Google Analytics',
      fields: [
        {
          name: 'enabled',
          type: 'checkbox',
          label: 'Enable Google Analytics',
          defaultValue: false,
          admin: {
            description:
              'Before enabling, turn on email redaction in your GA4 web stream and redact these URL parameters: email, accessToken, paymentId, payment_intent, payment_intent_client_secret.',
          },
        },
        {
          name: 'containerId',
          type: 'text',
          label: 'Google Tag Manager Container ID',
          admin: {
            description: 'Copy the GTM-… ID from your Google tagging instructions.',
          },
          hooks: {
            beforeValidate: [({ value }) => value?.trim()],
          },
          validate: validateContainerId,
        },
      ],
    },
  ],
}
