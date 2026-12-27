import { createHmac, timingSafeEqual } from 'node:crypto'
import type { PayloadRequest, Where } from 'payload'
import { parseCookies } from 'payload/shared'

import { checkRole } from '@/access/utilities'
import { publicStorefrontProductsWhere } from '@/utilities/products'

const prefix = 'q3d-quote-'
const lifetime = 60 * 60 * 24

const sign = (name: string, expires: string, secret: string) =>
  createHmac('sha256', secret).update(`${name}:${expires}`).digest('base64url')

// Grant product access only. Never send the quote's email or access token with cart requests.
export function guestQuoteCookie(id: number, secret: string) {
  const name = prefix + id
  const expires = String(Date.now() + lifetime * 1000)
  return {
    name,
    value: `${expires}.${sign(name, expires, secret)}`,
    maxAge: lifetime,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  }
}

export function guestQuoteIDs(headers: Headers, secret: string): number[] {
  const ids: number[] = []
  for (const [name, value] of parseCookies(headers)) {
    if (!name.startsWith(prefix)) continue
    const id = Number(name.slice(prefix.length))
    if (!Number.isSafeInteger(id) || id <= 0) continue
    const [expires, signature, extra] = value.split('.')
    if (extra !== undefined || !signature || !(Number(expires) > Date.now())) continue
    const expected = Buffer.from(sign(name, expires, secret))
    const actual = Buffer.from(signature)
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) ids.push(id)
  }
  return ids
}

export function getProductReadWhere({ user, headers, payload }: PayloadRequest): true | Where {
  if (checkRole(['admin'], user)) return true

  const storefront = publicStorefrontProductsWhere()
  const grants = user ? [] : guestQuoteIDs(headers, payload.secret)
  if (!user && !grants.length) return storefront

  return {
    or: [
      storefront,
      {
        and: [
          { _status: { equals: 'published' } },
          { 'quote.status': { equals: 'approved' } },
          ...(user
            ? [{ 'quote.customer': { equals: user.id } }]
            : [{ quote: { in: grants } }, { 'quote.customer': { exists: false } }]),
        ],
      },
    ],
  }
}
