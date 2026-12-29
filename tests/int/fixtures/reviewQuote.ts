import type { Payload } from 'payload'

export async function createReviewQuote(payload: Payload, quantity = 1) {
  const selection = {
    model: (
      await payload.db.create({ collection: 'models', data: { originalFilename: 'cube.stl' } })
    ).id,
    machine: 0,
    process: 0,
    filament: 0,
  }
  for (const kind of ['machine', 'process', 'filament'] as const) {
    const fixture = await payload.db.create({
      collection: `${kind}-configs`,
      data: { name: kind, config: {} },
    })
    selection[kind] = (
      await payload.db.create({
        collection: kind === 'process' ? 'processes' : `${kind}s`,
        data: { name: kind, config: fixture.id },
      })
    ).id
  }
  const colour = (await payload.db.create({ collection: 'colours', data: { name: 'Red' } })).id
  const item = {
    ...selection,
    filamentSlots: [{ id: `qslot-${selection.model}`, colour }],
    id: `line-${selection.model}`,
    quantity,
  }
  const project = await payload.db.create({
    collection: 'models',
    data: { kind: 'prepared', originalFilename: 'prepared.3mf' },
  })
  const quote = await payload.db.create({
    collection: 'quotes',
    data: {
      status: 'in-review',
      preparedProject: project.id,
      customerEmail: 'guest@example.com',
      currency: 'CAD',
      items: [item],
    },
  })
  const slice = await payload.db.create({
    collection: 'gcodes',
    data: {
      ...selection,
      quote: quote.id,
      quoteItemID: item.id,
      filamentSlots: [{ id: `slot-${selection.model}`, colour }],
      status: 'sliced',
      estimatedPrice: 500,
      estimatedWeight: 2,
      estimatedDuration: 15,
    },
  })
  await payload.db.updateOne({
    collection: 'quotes',
    id: quote.id,
    data: { items: [{ ...item, gcode: slice.id }] },
  })

  return {
    selection,
    project,
    slice,
    quote: await payload.findByID({ collection: 'quotes', id: quote.id, depth: 0 }),
  }
}
