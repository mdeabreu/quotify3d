import type { FulfillmentSetting } from '@/payload-types'
import type { PayloadRequest } from 'payload'

import { parseFeedbackURL } from '@/utilities/email/parseFeedbackURL'
import { getServerSideURL } from '@/utilities/getURL'
import { resolveRelationID } from '@/utilities/resolveRelationID'
import { render } from '@react-email/components'
import OrderFeedbackEmail, { ORDER_FEEDBACK_SUBJECT } from 'emails/order-feedback'

export async function feedbackMessage(settings: FulfillmentSetting, req: PayloadRequest) {
  const message = settings.feedbackEmailMessage?.trim()
  const button = settings.feedbackEmailLink
  const buttonLabel = button?.label?.trim()
  if (!message || !button || !buttonLabel) return null

  let feedbackURL: string | undefined
  if (button.type === 'custom') {
    feedbackURL = parseFeedbackURL(button.url)
  } else if (button.type === 'reference') {
    const pageID = resolveRelationID(button.reference?.value)
    if (!pageID) return null
    const page = await req.payload.findByID({
      collection: 'pages',
      id: pageID,
      depth: 0,
      disableErrors: true,
      draft: false,
      overrideAccess: true,
      req,
      select: { _status: true, slug: true },
    })
    if (page?._status !== 'published' || !page.slug) return null
    const path = page.slug === 'home' ? '/' : `/${encodeURIComponent(page.slug)}`
    feedbackURL = new URL(path, getServerSideURL()).href
  }

  if (!feedbackURL) return null
  return {
    subject: ORDER_FEEDBACK_SUBJECT,
    html: await render(OrderFeedbackEmail({ buttonLabel, feedbackURL, message })),
    url: feedbackURL,
  }
}
