import { describe, expect, it, vi } from 'vitest'

import type { PayloadRequest } from 'payload'
import { getProductReadWhere, guestQuoteCookie, guestQuoteIDs } from '@/access/quoteProducts'
import { ProductsCollection } from '@/collections/Products'
import {
  QUOTE_PRODUCT_PLACEHOLDER_SRC,
  getProductFallbackImage,
  isPublicStorefrontProduct,
  publicStorefrontProductsWhere,
} from '@/utilities/products'
import type { Product } from '@/payload-types'

describe('product storefront visibility', () => {
  it('populates quote source data for relationship-rendered product cards', async () => {
    const collection = await ProductsCollection({
      defaultCollection: {
        slug: 'products',
        fields: [],
        defaultPopulate: {},
      },
    })

    expect(collection.defaultPopulate).toMatchObject({
      quote: true,
    })
  })

  it('filters public storefront queries to published products without a quote source', () => {
    expect(publicStorefrontProductsWhere()).toEqual({
      and: [
        {
          _status: {
            equals: 'published',
          },
        },
        {
          or: [
            {
              quote: {
                exists: false,
              },
            },
            {
              quote: {
                equals: null,
              },
            },
          ],
        },
        { quoteItemID: { exists: false } },
        { gcode: { exists: false } },
      ],
    })
  })

  it('keeps quote-source filtering when storefront search and category filters are present', () => {
    expect(publicStorefrontProductsWhere({ category: 'materials', searchValue: 'pla' })).toEqual({
      and: [
        {
          _status: {
            equals: 'published',
          },
        },
        {
          or: [
            {
              quote: {
                exists: false,
              },
            },
            {
              quote: {
                equals: null,
              },
            },
          ],
        },
        { quoteItemID: { exists: false } },
        { gcode: { exists: false } },
        {
          or: [
            {
              title: {
                like: 'pla',
              },
            },
            {
              description: {
                like: 'pla',
              },
            },
          ],
        },
        {
          categories: {
            contains: 'materials',
          },
        },
      ],
    })
  })

  it('treats products with a quote relationship as hidden from storefront discovery', () => {
    expect(isPublicStorefrontProduct({ id: 1, title: 'PLA spool' } as Product)).toBe(true)
    expect(isPublicStorefrontProduct({ id: 2, quote: 42, title: 'Custom print' } as Product)).toBe(
      false,
    )
  })

  it('uses the quote placeholder as the fallback image for quote-sourced products only', () => {
    expect(getProductFallbackImage({ id: 1, title: 'PLA spool' } as Product)).toBeNull()
    expect(getProductFallbackImage({ id: 2, quote: 42, title: 'Custom print' } as Product)).toBe(
      QUOTE_PRODUCT_PLACEHOLDER_SRC,
    )
  })
})

describe('quote product access', () => {
  const secret = 'test-secret'
  const request = (cookie = '', user?: { id: number; roles: string[] }) =>
    ({
      headers: new Headers({ cookie }),
      user,
      payload: { secret },
    }) as PayloadRequest

  it('applies public-only collection access to visitors even on direct reads', async () => {
    const collection = await ProductsCollection({
      defaultCollection: { slug: 'products', fields: [] },
    })
    expect(await collection.access?.read?.({ req: request(), id: 42 })).toEqual(
      publicStorefrontProductsWhere(),
    )
    expect(isPublicStorefrontProduct({ quoteItemID: 'orphan' } as Product)).toBe(false)
    expect(isPublicStorefrontProduct({ gcode: 19 } as Product)).toBe(false)
  })

  it('limits private products to a published offer on the approved guest quote', () => {
    const grant = guestQuoteCookie(42, secret)
    expect(grant).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
    const req = request(`${grant.name}=${grant.value}`)
    expect(getProductReadWhere(req)).toEqual({
      or: [
        publicStorefrontProductsWhere(),
        {
          and: [
            { _status: { equals: 'published' } },
            { 'quote.status': { equals: 'approved' } },
            { quote: { in: [42] } },
            { 'quote.customer': { exists: false } },
          ],
        },
      ],
    })
  })

  it('keeps different guest quotes separate and rejects changed, expired or invalid grants', () => {
    const a = guestQuoteCookie(42, secret)
    const b = guestQuoteCookie(73, secret)
    const req = request(`${a.name}=${a.value}; ${b.name}=${b.value}`)
    expect(guestQuoteIDs(req.headers, secret)).toEqual([42, 73])
    expect(guestQuoteIDs(req.headers, 'other-secret')).toEqual([])
    expect(getProductReadWhere(request(`${b.name}=${a.value}`))).toEqual(
      publicStorefrontProductsWhere(),
    )
    expect(getProductReadWhere(request(`${a.name}=invalid`))).toEqual(
      publicStorefrontProductsWhere(),
    )
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + a.maxAge * 1000 + 1)
    try {
      expect(getProductReadWhere(req)).toEqual(publicStorefrontProductsWhere())
    } finally {
      now.mockRestore()
    }
  })

  it('uses account ownership instead of guest cookies for signed-in buyers and allows admins', () => {
    const grant = guestQuoteCookie(42, secret)
    const cookie = `${grant.name}=${grant.value}`
    expect(getProductReadWhere(request(cookie, { id: 12, roles: ['customer'] }))).toEqual({
      or: [
        publicStorefrontProductsWhere(),
        {
          and: [
            { _status: { equals: 'published' } },
            { 'quote.status': { equals: 'approved' } },
            { 'quote.customer': { equals: 12 } },
          ],
        },
      ],
    })
    expect(getProductReadWhere(request('', { id: 1, roles: ['admin'] }))).toBe(true)
  })
})
