import { ActionEmail } from './components/action-email'

type OrderCreatedEmailProps = {
  gift?: boolean
  orderID: number
  orderURL: string
  pickupLabel?: string
}

export default function OrderCreatedEmail({
  gift = false,
  orderID,
  orderURL,
  pickupLabel,
}: OrderCreatedEmailProps) {
  return (
    <ActionEmail
      body={[
        gift
          ? `Your order #${orderID} is a gift. There’s nothing to pay and no further action is needed.`
          : `Your order #${orderID} has been placed successfully.`,
        ...(pickupLabel
          ? [`This order is for ${pickupLabel.toLowerCase()}. We will email you when it is ready.`]
          : []),
        'You can use the link below to come back and review your order details at any time.',
      ]}
      cta={{
        label: `View order #${orderID}`,
        url: orderURL,
      }}
      eyebrow={gift ? 'Gift order' : 'Order placed'}
      footer="You received this email because this address is attached to a placed order."
      headline={gift ? 'Your gift order is confirmed' : 'Your order has been placed'}
      preview={
        gift
          ? `Your gift order #${orderID} is confirmed. There’s nothing to pay.`
          : `Your order #${orderID} has been placed.`
      }
    />
  )
}

OrderCreatedEmail.PreviewProps = {
  orderID: 456,
  orderURL: 'http://localhost:3000/orders/456',
  pickupLabel: 'Local pickup',
}
