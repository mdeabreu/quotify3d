import { describe, expect, it, vi } from 'vitest'
import type { PayloadRequest } from 'payload'
import type { Product, Quote } from '@/payload-types'
import {
  assertConsistentQuoteProducts,
  guardApprovedAssetOperation,
  guardApprovedModelDelete,
  guardApprovedModel,
  guardApprovedProduct,
  guardApprovedProductDelete,
  guardApprovedQuote,
  guardApprovedQuoteDelete,
  guardApprovedSlice,
  guardApprovedSliceDelete,
} from '@/utilities/quotes/approvedOffer'
import { ensurePricedItemsBeforeApproval } from '@/collections/Quotes/hooks/ensurePricedItemsBeforeApproval'
import { recomputeQuoteFromOwnedGcodes } from '@/collections/Quotes/hooks/recomputeQuoteFromOwnedGcodes'

const config = { machine: 1, model: 2, process: 3, filament: 4, filamentSlots: [{ colour: 5 }] }
const line = { ...config, id: 'line', quantity: 2, gcode: 6, gcodePrice: 500 }
const quote = { id: 7, status: 'approved', items: [line], subtotal: 1000, customer: 9 } as Quote
const slice = {
  ...config,
  quote: 7,
  quoteItemID: 'line',
  id: 6,
  status: 'failed',
  priceOverride: 500,
}
const product = {
  id: 8,
  quote: 7,
  quoteItemID: 'line',
  gcode: 6,
  _status: 'published',
  priceInCADEnabled: true,
  priceInCAD: 500,
} as Product

const request = (docs: Record<string, unknown> = {}, roles = ['admin']) =>
  ({
    user: { roles },
    payload: {
      find: vi.fn(async () => ({ docs: [quote] })),
      findByID: vi.fn(
        async ({ collection }: { collection: string }) =>
          (
            ({ quotes: quote, gcodes: slice, products: product, ...docs }) as Record<
              string,
              unknown
            >
          )[collection],
      ),
    },
  }) as unknown as PayloadRequest

describe('approved quote terms', () => {
  it('computes the approved subtotal from unit prices and requested quantities', async () => {
    const data = { status: 'approved', items: [line], subtotal: 300 }
    await ensurePricedItemsBeforeApproval({ data, operation: 'update', req: request() } as never)
    expect(data.subtotal).toBe(1000)
  })
  it('prevents direct customer approval and owner changes', () => {
    expect(() =>
      guardApprovedQuote({ req: request({}, ['customer']), data: { status: 'approved' } } as never),
    ).toThrow(/administrator/)
    expect(() =>
      guardApprovedQuote({
        req: request({}, ['customer']),
        originalDoc: quote,
        data: { customer: 8 },
      } as never),
    ).toThrow(/locked/)
  })
  it.each([
    { status: 'new' },
    { subtotal: 200 },
    { items: [{ ...line, process: 55 }] },
    { items: [{ ...line, filamentSlots: [{ colour: 4 }] }] },
  ])('locks approved quote edits %o', (data) => {
    expect(() => guardApprovedQuote({ req: request(), originalDoc: quote, data } as never)).toThrow(
      /locked/,
    )
  })
  it('blocks B8 override edits, deletion and recalculation', async () => {
    const req = request()
    await expect(
      guardApprovedSlice({ req, originalDoc: slice, data: { priceOverride: 700 } } as never),
    ).rejects.toThrow(/locked/)
    await expect(guardApprovedSliceDelete({ req, id: 6 } as never)).rejects.toThrow(/locked/)
    await expect(guardApprovedQuoteDelete({ req, id: 7 } as never)).rejects.toThrow(/locked/)
    await expect(guardApprovedProductDelete({ req, id: 8 } as never)).rejects.toThrow(/locked/)
    expect(await recomputeQuoteFromOwnedGcodes({ quote, req, reconcileOwnedGcodes: true })).toBe(
      false,
    )
  })
  it('allows inventory changes and ordinary product edits but prevents relinking and repricing', () => {
    const update = (data: Partial<Product>, originalDoc = product) =>
      guardApprovedProduct({ originalDoc, operation: 'update', data } as never)
    expect(update({ inventory: 90 })).toEqual({ inventory: 90 })
    expect(update({ priceInCAD: 700 }, { id: 9 } as Product)).toEqual({ priceInCAD: 700 })
    expect(() => update({ priceInCAD: 700 })).toThrow(/locked/)
    expect(() => update({ quote: null })).toThrow(/locked/)
    expect(() =>
      guardApprovedProduct({ operation: 'create', data: product, context: {} } as never),
    ).toThrow(/locked/)
  })
  it('checks the unit price independently of cart quantity, including failed slices with manual pricing', async () => {
    await expect(
      assertConsistentQuoteProducts({
        req: request(),
        products: [product, product, { id: 12 } as Product],
      }),
    ).resolves.toBeUndefined()
  })
  it.each([
    {
      quotes: { ...quote, items: [{ ...line, gcodePrice: 700 }], subtotal: 1400 },
      gcodes: { ...slice, priceOverride: 700 },
    },
    { quotes: { ...quote, subtotal: 700 } },
    { quotes: { ...quote, status: 'rejected' } },
    { gcodes: { ...slice, priceOverride: 700 } },
    { gcodes: { ...slice, process: 12 } },
    { gcodes: { ...slice, quoteItemID: 'other' } },
  ])('blocks inconsistent legacy terms %o', async (docs) => {
    await expect(
      assertConsistentQuoteProducts({ req: request(docs), products: [product] }),
    ).rejects.toThrow(/operator review/)
  })
})

describe('approved production files', () => {
  it.each([
    ['models', 'model', 2],
    ['gcodes', 'gcode', 6],
  ] as const)('checks %s before update or delete', async (slug, field, id) => {
    const req = request()
    for (const operation of ['update', 'delete']) {
      await expect(
        guardApprovedAssetOperation({
          req,
          operation,
          collection: { slug },
          args: { id },
        } as never),
      ).rejects.toThrow(/locked/)
    }
    const approved = {
      and: [{ status: { equals: 'approved' } }, { [`items.${field}`]: { equals: id } }],
    }
    expect(req.payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: field === 'model'
          ? { or: [approved, { preparedProject: { equals: id } }] }
          : approved,
      }),
    )
  })
  it('protects approved models during per-record bulk hooks', async () => {
    const req = request()
    await expect(guardApprovedModelDelete({ req, id: 2 } as never)).rejects.toThrow(/locked/)
    await expect(
      guardApprovedModel({ req, originalDoc: { id: 2 }, data: { filename: 'other.stl' } } as never),
    ).rejects.toThrow(/locked/)
  })
  it('allows replacement on a model with no approved references', async () => {
    const req = request()
    req.payload.find = vi.fn(async () => ({ docs: [] })) as never
    await expect(
      guardApprovedAssetOperation({
        req,
        operation: 'update',
        collection: { slug: 'models' },
        args: { id: 2 },
      } as never),
    ).resolves.toBeUndefined()
  })
})
