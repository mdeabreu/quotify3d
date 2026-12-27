import type { Media, Product, Variant } from '@/payload-types'

import { RenderBlocks } from '@/blocks/RenderBlocks'
import { GridTileImage } from '@/components/Grid/tile'
import { Gallery } from '@/components/product/Gallery'
import { ProductDescription } from '@/components/product/ProductDescription'
import { getDefaultCurrencyCode, getDefaultPriceField } from '@/utilities/currency'
import { getOpenGraphImageURL } from '@/utilities/branding'
import { getProductFallbackImage, isPublicStorefrontProduct } from '@/utilities/products'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { draftMode, headers } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import React, { Suspense } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeftIcon } from 'lucide-react'
import { Metadata } from 'next'
import { getMergedOpenGraph } from '@/utilities/mergeOpenGraph'

type Args = {
  params: Promise<{
    slug: string
  }>
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug } = await params
  const product = await queryProductBySlug({ slug })

  if (!product) return notFound()

  const gallery = product.gallery?.filter((item) => typeof item.image === 'object') || []

  const metaImage = typeof product.meta?.image === 'object' ? product.meta?.image : undefined
  const canIndex = product._status === 'published' && isPublicStorefrontProduct(product)

  const seoImage = metaImage || (gallery.length ? (gallery[0]?.image as Media) : undefined)
  const ogImageURL = getOpenGraphImageURL(seoImage)

  return {
    description: product.meta?.description || '',
    openGraph: await getMergedOpenGraph(
      ogImageURL
        ? {
            images: [
              {
                alt: seoImage?.alt,
                height: seoImage?.sizes?.og?.height ?? seoImage?.height ?? undefined,
                url: ogImageURL,
                width: seoImage?.sizes?.og?.width ?? seoImage?.width ?? undefined,
              },
            ],
          }
        : undefined,
    ),
    robots: {
      follow: canIndex,
      googleBot: {
        follow: canIndex,
        index: canIndex,
      },
      index: canIndex,
    },
    title: product.meta?.title || product.title,
  }
}

export default async function ProductPage({ params }: Args) {
  const { slug } = await params
  const product = await queryProductBySlug({ slug })
  const defaultCurrencyCode = getDefaultCurrencyCode()
  const productPriceField = getDefaultPriceField() as keyof Product
  const variantPriceField = getDefaultPriceField() as keyof Variant

  if (!product) return notFound()

  const gallery =
    product.gallery
      ?.filter((item) => typeof item.image === 'object')
      .map((item) => ({
        ...item,
        image: item.image as Media,
      })) || []

  const metaImage = typeof product.meta?.image === 'object' ? product.meta?.image : undefined
  const hasStock = product.enableVariants
    ? product?.variants?.docs?.some((variant) => {
        if (typeof variant !== 'object') return false
        return variant.inventory && variant?.inventory > 0
      })
    : product.inventory === null || (product.inventory ?? 0) > 0

  const baseProductPrice = product[productPriceField]
  let price = typeof baseProductPrice === 'number' ? baseProductPrice : undefined

  if (product.enableVariants && product?.variants?.docs?.length) {
    for (const variant of product.variants.docs) {
      if (typeof variant !== 'object') continue
      const variantPrice = variant[variantPriceField]
      if (typeof variantPrice !== 'number') continue

      if (typeof price !== 'number' || variantPrice > price) {
        price = variantPrice
      }
    }
  }

  const productJsonLd = {
    name: product.title,
    '@context': 'https://schema.org',
    '@type': 'Product',
    description: product.description,
    image: metaImage?.url,
    offers: {
      '@type': 'AggregateOffer',
      availability: hasStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      price: price,
      priceCurrency: defaultCurrencyCode,
    },
  }

  const relatedProducts =
    product.relatedProducts?.filter(
      (relatedProduct): relatedProduct is Product =>
        typeof relatedProduct === 'object' && isPublicStorefrontProduct(relatedProduct),
    ) ?? []
  const fallbackImage = getProductFallbackImage(product)

  return (
    <React.Fragment>
      <script
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(productJsonLd),
        }}
        type="application/ld+json"
      />
      <div className="container pt-8 pb-8">
        <Button asChild variant="ghost" className="mb-4">
          <Link href="/shop">
            <ChevronLeftIcon />
            All products
          </Link>
        </Button>
        <div className="flex flex-col gap-12 rounded-lg border p-8 md:py-12 lg:flex-row lg:gap-8 bg-primary-foreground">
          <div className="h-full w-full basis-full lg:basis-1/2">
            <Suspense
              fallback={
                <div className="relative aspect-square h-full max-h-[550px] w-full overflow-hidden" />
              }
            >
              {gallery?.length ? (
                <Gallery gallery={gallery} />
              ) : fallbackImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  alt={product.title}
                  className="aspect-square h-full max-h-[550px] w-full rounded-lg border bg-background object-cover"
                  src={fallbackImage}
                />
              ) : (
                <div className="relative aspect-square h-full max-h-[550px] w-full overflow-hidden rounded-lg border bg-background" />
              )}
            </Suspense>
          </div>

          <div className="basis-full lg:basis-1/2">
            <ProductDescription product={product} />
          </div>
        </div>
      </div>

      {product.layout?.length ? <RenderBlocks blocks={product.layout} /> : <></>}

      {relatedProducts.length ? (
        <div className="container">
          <RelatedProducts products={relatedProducts as Product[]} />
        </div>
      ) : (
        <></>
      )}
    </React.Fragment>
  )
}

function RelatedProducts({ products }: { products: Product[] }) {
  if (!products.length) return null

  const productPriceField = getDefaultPriceField() as keyof Product

  return (
    <div className="py-8">
      <h2 className="mb-4 text-2xl font-bold">Related Products</h2>
      <ul className="flex w-full gap-4 overflow-x-auto pt-1">
        {products.map((product) =>
          (() => {
            const productPrice = product[productPriceField]
            if (typeof productPrice !== 'number') return null

            return (
              <li
                className="aspect-square w-full flex-none min-[475px]:w-1/2 sm:w-1/3 md:w-1/4 lg:w-1/5"
                key={product.id}
              >
                <Link className="relative h-full w-full" href={`/products/${product.slug}`}>
                  <GridTileImage
                    label={{
                      amount: productPrice,
                      title: product.title,
                    }}
                    media={product.meta?.image as Media}
                  />
                </Link>
              </li>
            )
          })(),
        )}
      </ul>
    </div>
  )
}

const queryProductBySlug = async ({ slug }: { slug: string }) => {
  const { isEnabled: draft } = await draftMode()

  const payload = await getPayload({ config: configPromise })

  const variantPriceField = getDefaultPriceField()

  const requestHeaders = await headers()
  const { user } = await payload.auth({ headers: requestHeaders })
  const result = await payload.find({
    collection: 'products',
    depth: 3,
    draft,
    limit: 1,
    overrideAccess: false,
    user,
    req: { headers: requestHeaders },
    pagination: false,
    where: {
      and: [
        {
          slug: {
            equals: slug,
          },
        },
        ...(draft ? [] : [{ _status: { equals: 'published' } }]),
      ],
    },
    populate: {
      variants: {
        title: true,
        [variantPriceField]: true,
        inventory: true,
        options: true,
      },
    },
  })

  return result.docs?.[0] || null
}
