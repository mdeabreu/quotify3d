import type { Order } from '@/payload-types'

import { DEFAULT_PICKUP_LABEL } from '@/utilities/fulfillment'
import { getOrderURL, toOptionalString } from '@/utilities/orders/getOrderURL'
import { render } from '@react-email/components'
import OrderReadyForPickupEmail from 'emails/order-ready-for-pickup'

export async function pickupMessage(
  order: Order,
  recipient: { email: string; source: 'customer' | 'guest' },
  pickupLabel: string,
  instructions: string,
) {
  const orderURL = getOrderURL({
    accessToken: toOptionalString(order.accessToken),
    customerEmail: recipient.source === 'guest' ? recipient.email : undefined,
    orderID: order.id,
    recipientSource: recipient.source,
  })

  return {
    subject: `Your order #${order.id} is ready for pickup`,
    html: await render(
      OrderReadyForPickupEmail({
        instructions,
        orderID: order.id,
        orderURL,
        pickupLabel: toOptionalString(pickupLabel) || DEFAULT_PICKUP_LABEL,
      }),
    ),
    url: orderURL,
  }
}
