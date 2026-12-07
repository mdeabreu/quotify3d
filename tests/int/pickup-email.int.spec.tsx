import { render } from '@react-email/components'
import { describe, expect, it } from 'vitest'

import OrderCreatedEmail from '../../emails/order-created'
import OrderReadyForPickupEmail from '../../emails/order-ready-for-pickup'

describe('pickup order email copy', () => {
  it('uses the configured pickup label when an order is placed', async () => {
    const html = await render(
      OrderCreatedEmail({
        orderID: 123,
        orderURL: 'https://example.com/orders/123',
        pickupLabel: 'Studio collection',
      }),
    )

    expect(html).toContain('This order is for studio collection.')
    expect(html).not.toContain('Shipping Address')
  })

  it('omits pickup copy for a legacy shipping order', async () => {
    const html = await render(
      OrderCreatedEmail({
        orderID: 123,
        orderURL: 'https://example.com/orders/123',
      }),
    )

    expect(html).not.toContain('local pickup')
    expect(html).not.toContain('when it is ready')
  })

  it('renders the frozen ready instructions and secure order URL', async () => {
    const html = await render(
      OrderReadyForPickupEmail({
        instructions:
          'Use the side entrance after 10:00.\r\nRing the bell.\n\nBring your order number.',
        orderID: 123,
        orderURL: 'https://example.com/orders/123?email=guest%40example.com&accessToken=secret',
        pickupLabel: 'Studio collection',
      }),
    )

    expect(html).toContain('ready for studio collection')
    expect(html).toContain('Use the side entrance after 10:00.')
    expect(html).toMatch(
      /10:00\.<br\s*\/>Ring the bell\.<br\s*\/><br\s*\/>Bring your order number\./,
    )
    expect(html).toContain('accessToken=secret')
  })
})
