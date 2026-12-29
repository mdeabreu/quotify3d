import { describe, expect, it, vi } from 'vitest'
import { queueOrderPrint } from '@/collections/Orders/hooks/queueOrderPrint'

describe('order production handoff', () => {
  const run = async (transaction?: number, operation = 'create') => {
    const create = vi.fn()
    const quoteProduct = (id: number) => ({
      id,
      title: 'Custom',
      quoteItemID: 'line',
      quote: {
        id,
        preparedProject: id + 10,
        items: [{ id: 'line', model: id + 20, quantity: 1 }],
      },
    })
    const find = vi.fn().mockResolvedValue({
      docs: [quoteProduct(1), quoteProduct(2), { id: 3, title: 'Stand' }],
    })
    await queueOrderPrint({
      operation,
      context: { settlementTransactionID: transaction },
      req: { payload: { create, find } },
      doc: {
        id: 9,
        status: 'processing',
        fulfillmentMethod: 'pickup',
        transactions: [4],
        items: [
          { product: 1, quantity: 1 },
          { product: 2, quantity: 1 },
          { product: 3, quantity: 2, variant: 7 },
          { product: 3, quantity: 3, variant: { id: 8, title: 'Large' } },
        ],
      },
    } as never)
    return create
  }

  it('ignores manual creation, unrelated transactions and later saves', async () => {
    expect(await run()).not.toHaveBeenCalled()
    expect(await run(5)).not.toHaveBeenCalled()
    expect(await run(4, 'update')).not.toHaveBeenCalled()
  })

  it('retains both quote layouts for review and distinguishes purchased variants', async () => {
    const create = await run(4)
    expect(create).toHaveBeenCalledTimes(1)
    const { data } = create.mock.calls[0][0]
    expect(data).toMatchObject({
      layoutReviewRequired: true,
      reviewedProjects: [11, 12],
      sourceModels: [21, 22],
      preparedProject: undefined,
    })
    expect(data.notes).toContain('2 × Stand (Variant #7)')
    expect(data.notes).toContain('3 × Stand (Large)')
  })
})
