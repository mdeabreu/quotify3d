import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CartModal } from '@/components/Cart/CartModal'
import { CheckoutPage } from '@/components/checkout/CheckoutPage'

const { removeItem } = vi.hoisted(() => ({ removeItem: vi.fn() }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({
    cart: { id: 1, items: [{ id: 'expired', product: null, quantity: 2 }], subtotal: 999 },
    removeItem,
  }),
  useCurrency: () => ({ currency: { code: 'CAD' } }),
  usePayments: () => ({}),
  useAddresses: () => ({}),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }))
vi.mock('@stripe/stripe-js', () => ({ loadStripe: () => null }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({}) }))
vi.mock('@/providers/Theme', () => ({ useTheme: () => ({}) }))
vi.mock('@/providers/Branding', () => ({ useBranding: () => ({}) }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('offers removal instead of showing a private subtotal and link', () => {
  render(<CartModal />)
  fireEvent.click(screen.getByRole('button', { name: /Cart/ }))
  expect(screen.getByText(/Item unavailable/)).toBeTruthy()
  expect(screen.queryByText('Total')).toBeNull()
  expect(screen.queryByText('Proceed to Checkout')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Remove cart item' }))
  expect(removeItem).toHaveBeenCalledWith('expired')
})

it('allows removal directly from checkout before asking for payment', () => {
  render(
    <CheckoutPage
      pickupSettings={{ pickupCheckoutDescription: '', pickupEnabled: true, pickupLabel: 'Pickup' }}
    />,
  )
  expect(screen.getByText(/approval email/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Remove unavailable item/ }))
  expect(removeItem).toHaveBeenCalledWith('expired')
})
