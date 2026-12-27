import type { Endpoint } from 'payload'

import Stripe from 'stripe'

import type { PaymentAdapter } from '../../../../types/index.js'
import { findTransaction } from '../confirmOrder.js'
import type { StripeAdapterArgs } from '../index.js'

type Props = Parameters<NonNullable<PaymentAdapter['settlementEndpoint']>>[0] & {
  apiVersion?: Stripe.StripeConfig['apiVersion']
  appInfo?: Stripe.StripeConfig['appInfo']
  secretKey: StripeAdapterArgs['secretKey']
  webhooks?: StripeAdapterArgs['webhooks']
  webhookSecret: StripeAdapterArgs['webhookSecret']
}

export const webhooksEndpoint: (props: Props) => Endpoint = (props) => {
  const { apiVersion, appInfo, secretKey, webhooks, webhookSecret } = props || {}

  const handler: Endpoint['handler'] = async (req) => {
    if (!webhookSecret || !secretKey || !req.text) return new Response(null, { status: 503 })
    const signature = req.headers.get('stripe-signature')
    if (!signature) return new Response(null, { status: 400 })

    const stripe = new Stripe(secretKey, {
      // API version can only be the latest, stripe recommends ts ignoring it
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore - ignoring since possible versions are not type safe, only the latest version is recognised
      apiVersion: apiVersion || '2025-03-31.basil',
      appInfo: appInfo || {
        name: 'Stripe Payload Plugin',
        url: 'https://payloadcms.com',
      },
    })

    let event: Stripe.Event
    try {
      event = stripe.webhooks.constructEvent(await req.text(), signature, webhookSecret)
    } catch {
      return new Response(null, { status: 400 })
    }

    try {
      if (event.type === 'payment_intent.succeeded' && event.data.object.metadata?.cartID) {
        const paymentIntentID = event.data.object.id
        if (!paymentIntentID) throw new Error('Missing PaymentIntent ID')
        const transaction = await findTransaction({
          paymentIntentID,
          req,
          transactionsSlug: props.transactionsSlug,
        })
        const { cart, customer, customerEmail } = transaction
        if (
          (typeof cart !== 'number' && typeof cart !== 'string') ||
          transaction.paymentMethod !== 'stripe'
        ) {
          throw new Error('Invalid Stripe transaction')
        }
        const response = await props.confirm(req, {
          cartID: cart,
          customerID:
            typeof customer === 'number' || typeof customer === 'string' ? customer : undefined,
          customerEmail: typeof customerEmail === 'string' ? customerEmail : undefined,
          data: { paymentIntentID },
        })
        if (!response.ok) throw new Error('Could not settle Stripe payment')
      }
      await webhooks?.[event.type]?.({ event, req, stripe })
      return Response.json({ received: true })
    } catch {
      req.payload.logger.error({ eventID: event.id, msg: 'Stripe webhook failed' })
      return new Response(null, { status: 500 })
    }
  }

  return {
    handler,
    method: 'post',
    path: '/webhooks',
  }
}
