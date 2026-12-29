import type { Order } from '@/payload-types'
import type { Metadata } from 'next'

import { Price } from '@/components/Price'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/utilities/formatDateTime'
import { getMergedOpenGraph } from '@/utilities/mergeOpenGraph'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ChevronLeftIcon } from 'lucide-react'
import { ProductItem } from '@/components/ProductItem'
import { headers as getHeaders } from 'next/headers.js'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { OrderStatus } from '@/components/OrderStatus'
import { OrderSummaryLines } from '@/components/OrderSummaryLines'
import { AddressItem } from '@/components/addresses/AddressItem'
import { getFulfillmentStatusLabel, resolvePublicPickupSettings } from '@/utilities/fulfillment'

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ email?: string; accessToken?: string }>
}

export default async function Order({ params, searchParams }: PageProps) {
  const headers = await getHeaders()
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers })

  const { id } = await params
  const { email = '', accessToken = '' } = await searchParams

  if (!user && !email && !accessToken)
    redirect(`/login?redirect=${encodeURIComponent(`/orders/${id}`)}`)

  let order: Order | null = null

  try {
    const {
      docs: [orderResult],
    } = await payload.find({
      collection: 'orders',
      user,
      overrideAccess: !Boolean(user),
      depth: 2,
      where: {
        and: [
          {
            id: {
              equals: id,
            },
          },
          ...(user
            ? [
                {
                  customer: {
                    equals: user.id,
                  },
                },
              ]
            : [
                {
                  accessToken: {
                    equals: accessToken,
                  },
                },
                ...(email
                  ? [
                      {
                        customerEmail: {
                          equals: email,
                        },
                      },
                    ]
                  : []),
              ]),
        ],
      },
      select: {
        amount: true,
        giftQuote: true,
        currency: true,
        items: true,
        customerEmail: true,
        customer: true,
        status: true,
        summary: true,
        createdAt: true,
        updatedAt: true,
        shippingAddress: true,
        fulfillmentMethod: true,
        pickupContact: true,
        readyForPickup: true,
        readyForPickupAt: true,
        pickupInstructionsSnapshot: true,
      },
    })

    const canAccessAsGuest =
      !user &&
      email &&
      accessToken &&
      orderResult &&
      orderResult.customerEmail &&
      orderResult.customerEmail === email
    const canAccessAsUser =
      user &&
      orderResult &&
      orderResult.customer &&
      (typeof orderResult.customer === 'object'
        ? orderResult.customer.id
        : orderResult.customer) === user.id

    if (orderResult && (canAccessAsGuest || canAccessAsUser)) {
      order = orderResult
    }
  } catch (error) {
    console.error(error)
  }

  if (!order) {
    notFound()
  }

  const pickupSettings = resolvePublicPickupSettings(
    await payload.findGlobal({
      slug: 'fulfillmentSettings',
      depth: 0,
      overrideAccess: true,
    }),
  )
  const pickupStatusLabel = getFulfillmentStatusLabel(order)

  return (
    <div className="">
      <div className="flex gap-8 justify-between items-center mb-6">
        {user ? (
          <div className="flex gap-4">
            <Button asChild variant="ghost">
              <Link href="/orders">
                <ChevronLeftIcon />
                All orders
              </Link>
            </Button>
          </div>
        ) : (
          <div></div>
        )}

        <h1 className="text-sm uppercase font-mono px-2 bg-primary/10 rounded tracking-[0.07em]">
          <span className="">{`Order #${order.id}`}</span>
        </h1>
      </div>

      <div className="bg-card border rounded-lg px-6 py-4 flex flex-col gap-12">
        <div className="flex flex-col gap-6 lg:flex-row lg:justify-between">
          <div className="">
            <p className="font-mono uppercase text-primary/50 mb-1 text-sm">Order Date</p>
            <p className="text-lg">
              <time dateTime={order.createdAt}>
                {formatDateTime({ date: order.createdAt, format: 'MMMM dd, yyyy' })}
              </time>
            </p>
          </div>

          <div className="">
            <p className="font-mono uppercase text-primary/50 mb-1 text-sm">Total</p>
            {typeof order.amount === 'number' && (
              <Price
                className="text-lg"
                amount={order.amount}
                currencyCode={order.currency ?? undefined}
              />
            )}
          </div>

          {order.status && (
            <div className="grow max-w-1/3">
              <p className="font-mono uppercase text-primary/50 mb-1 text-sm">Status</p>
              <OrderStatus className="text-sm" status={order.status} label={pickupStatusLabel} />
            </div>
          )}
        </div>

        {order.giftQuote && (
          <p className="rounded-md border bg-primary/5 p-4">
            This order is a gift. There’s nothing to pay.
          </p>
        )}

        {order.items && (
          <div>
            <h2 className="font-mono text-primary/50 mb-4 uppercase text-sm">Items</h2>
            <ul className="flex flex-col gap-6">
              {order.items?.map((item, index) => {
                if (order.giftQuote) {
                  // Gift products are private and aren't storefront links.
                  const title = typeof item.product === 'object' && item.product?.title
                  return (
                    <li key={item.id}>
                      {item.quantity} × {title || `Model ${index + 1}`}
                    </li>
                  )
                }
                if (typeof item.product === 'string') {
                  return null
                }

                if (!item.product || typeof item.product !== 'object') {
                  return <div key={index}>This item is no longer available.</div>
                }

                const variant =
                  item.variant && typeof item.variant === 'object' ? item.variant : undefined

                return (
                  <li key={item.id}>
                    <ProductItem
                      currencyCode={order.currency ?? undefined}
                      product={item.product}
                      quantity={item.quantity}
                      variant={variant}
                    />
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <OrderSummaryLines currencyCode={order.currency} summary={order.summary} />

        {order.fulfillmentMethod === 'pickup' && (
          <div>
            <h2 className="font-mono text-primary/50 mb-4 uppercase text-sm">
              {pickupSettings.pickupLabel}
            </h2>
            <p>
              {[order.pickupContact?.firstName, order.pickupContact?.lastName]
                .filter(Boolean)
                .join(' ')}
            </p>
            {order.pickupContact?.phone && <p>{order.pickupContact.phone}</p>}

            {order.readyForPickup && order.pickupInstructionsSnapshot && (
              <div className="mt-6 rounded-md border bg-primary/5 p-4">
                <p className="font-mono uppercase text-primary/50 mb-2 text-sm">
                  Pickup instructions
                </p>
                <p className="whitespace-pre-wrap">{order.pickupInstructionsSnapshot}</p>
              </div>
            )}
          </div>
        )}

        {order.fulfillmentMethod !== 'pickup' && order.shippingAddress && (
          <div>
            <h2 className="font-mono text-primary/50 mb-4 uppercase text-sm">Shipping Address</h2>

            {/* @ts-expect-error - some kind of type hell */}
            <AddressItem address={order.shippingAddress} hideActions />
          </div>
        )}
      </div>
    </div>
  )
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params

  return {
    description: `Order details for order ${id}.`,
    openGraph: await getMergedOpenGraph({
      title: `Order ${id}`,
      url: `/orders/${id}`,
    }),
    title: `Order ${id}`,
  }
}
