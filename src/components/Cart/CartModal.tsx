'use client'

import { Price } from '@/components/Price'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useCart, useCurrency } from '@payloadcms/plugin-ecommerce/client/react'
import { ShoppingCart } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import React, { useMemo, useState } from 'react'

import { DeleteItemButton } from './DeleteItemButton'
import { EditItemQuantityButton } from './EditItemQuantityButton'
import { OpenCartButton } from './OpenCart'
import { Button } from '@/components/ui/button'
import { Product, Variant } from '@/payload-types'
import { getProductFallbackImage } from '@/utilities/products'
import { useBranding } from '@/providers/Branding'

export function CartModal() {
  const { quoteProductPlaceholder } = useBranding()
  const { cart } = useCart()
  const { currency } = useCurrency()
  const pathname = usePathname()
  const routeKey = pathname || ''
  const [sheetState, setSheetState] = useState({ open: false, routeKey })
  const open = sheetState.routeKey === routeKey ? sheetState.open : false

  const hasUnavailable = cart?.items?.some(
    ({ product }) => !product || typeof product !== 'object' || !product.slug,
  )
  const totalQuantity = useMemo(() => {
    if (!cart || !cart.items || !cart.items.length) return undefined
    return cart.items.reduce((quantity, item) => (item.quantity || 0) + quantity, 0)
  }, [cart])

  return (
    <Sheet
      onOpenChange={(nextOpen) => {
        setSheetState({ open: nextOpen, routeKey })
      }}
      open={open}
    >
      <SheetTrigger asChild>
        <OpenCartButton quantity={totalQuantity} />
      </SheetTrigger>

      <SheetContent className="flex flex-col">
        <SheetHeader>
          <SheetTitle>My Cart</SheetTitle>

          <SheetDescription>Manage your cart here, add items to view the total.</SheetDescription>
        </SheetHeader>

        {!cart || cart?.items?.length === 0 ? (
          <div className="text-center flex flex-col items-center gap-2">
            <ShoppingCart className="h-16" />
            <p className="text-center text-2xl font-bold">Your cart is empty.</p>
          </div>
        ) : (
          <div className="flex min-h-0 grow px-4">
            <div className="flex min-h-0 w-full flex-col justify-between">
              <ul className="min-h-0 flex-1 overflow-y-auto py-4" data-testid="cart-items">
                {cart?.items?.map((item, i) => {
                  const product = item.product
                  const variant = item.variant

                  if (typeof product !== 'object' || !product || !product.slug)
                    return (
                      <li
                        key={item.id ?? i}
                        className="flex items-center justify-between gap-4 py-4"
                      >
                        <div>
                          <p className="font-medium">Item unavailable · Qty {item.quantity}</p>
                          <p className="text-sm">
                            Reopen your approval email link to restore access, or remove this item
                            to continue.
                          </p>
                        </div>
                        <DeleteItemButton item={item} />
                      </li>
                    )

                  const productDoc = product as Product
                  const metaImage =
                    productDoc.meta?.image && typeof productDoc.meta?.image === 'object'
                      ? productDoc.meta.image
                      : undefined

                  const firstGalleryImage =
                    typeof productDoc.gallery?.[0]?.image === 'object'
                      ? productDoc.gallery?.[0]?.image
                      : undefined

                  let image = firstGalleryImage || metaImage
                  const productPriceField = `priceIn${currency.code}` as keyof Product
                  let price =
                    typeof productDoc[productPriceField] === 'number'
                      ? productDoc[productPriceField]
                      : null

                  const variantDoc =
                    variant && typeof variant === 'object' ? (variant as Variant) : null

                  if (variantDoc) {
                    const variantPriceField = `priceIn${currency.code}` as keyof Variant
                    price =
                      typeof variantDoc[variantPriceField] === 'number'
                        ? variantDoc[variantPriceField]
                        : null

                    const imageVariant = productDoc.gallery?.find((item) => {
                      if (!item.variantOption) return false
                      const variantOptionID =
                        typeof item.variantOption === 'object'
                          ? item.variantOption.id
                          : item.variantOption

                      const hasMatch = variantDoc.options?.some((option) => {
                        if (typeof option === 'object') return option.id === variantOptionID
                        else return option === variantOptionID
                      })

                      return hasMatch
                    })

                    if (imageVariant && typeof imageVariant.image === 'object') {
                      image = imageVariant.image
                    }
                  }
                  const fallbackImage = getProductFallbackImage(productDoc, quoteProductPlaceholder)

                  return (
                    <li className="flex w-full flex-col" key={i}>
                      <div className="relative flex w-full flex-row justify-between px-1 py-4">
                        <div className="absolute z-40 -mt-2 ml-[55px]">
                          <DeleteItemButton item={item} />
                        </div>
                        <Link
                          className="z-30 flex flex-row space-x-4"
                          href={`/products/${productDoc.slug}`}
                        >
                          <div className="relative h-16 w-16 cursor-pointer overflow-hidden rounded-md border border-neutral-300 bg-neutral-300 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800">
                            {image?.url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                alt={image.alt || productDoc.title || ''}
                                className="h-full w-full object-cover"
                                src={image.url}
                              />
                            ) : fallbackImage ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                alt={productDoc.title || ''}
                                className="h-full w-full object-cover"
                                src={fallbackImage}
                              />
                            ) : null}
                          </div>

                          <div className="flex flex-1 flex-col text-base">
                            <span className="leading-tight">{productDoc?.title}</span>
                            {variantDoc && (
                              <p className="text-sm text-neutral-500 dark:text-neutral-400 capitalize">
                                {variantDoc.options
                                  ?.map((option) => {
                                    if (typeof option === 'object') return option.label
                                    return null
                                  })
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        </Link>
                        <div className="flex h-16 flex-col justify-between">
                          {typeof price === 'number' && (
                            <Price
                              amount={price}
                              className="flex justify-end space-y-2 text-right text-sm"
                            />
                          )}
                          <div className="ml-auto flex h-9 flex-row items-center rounded-lg border">
                            <EditItemQuantityButton item={item} type="minus" />
                            <p className="w-6 text-center">
                              <span className="w-full text-sm">{item.quantity}</span>
                            </p>
                            <EditItemQuantityButton item={item} type="plus" />
                          </div>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>

              <div className="shrink-0 px-4">
                <div className="py-4 text-sm text-neutral-500 dark:text-neutral-400">
                  {!hasUnavailable && typeof cart?.subtotal === 'number' && (
                    <div className="mb-3 flex items-center justify-between border-b border-neutral-200 pb-1 pt-1 dark:border-neutral-700">
                      <p>Total</p>
                      <Price
                        amount={cart?.subtotal}
                        className="text-right text-base text-black dark:text-white"
                      />
                    </div>
                  )}

                  {!hasUnavailable && (
                    <Button asChild>
                      <Link className="w-full" href="/checkout">
                        Proceed to Checkout
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
