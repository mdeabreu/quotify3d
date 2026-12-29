'use client'

import { useConfig, useDocumentInfo, usePayloadAPI } from '@payloadcms/ui'
import { useState } from 'react'

import { ApproveAsGift } from './ApproveAsGift'
import { AdminModelPreview } from '@/components/AdminModelPreview'
import { extractColourSwatches } from '@/lib/colourSwatches'
import type { Product, Quote } from '@/payload-types'
import { resolveRelationID } from '@/utilities/resolveRelationID'

export function QuoteReview() {
  const { data, id } = useDocumentInfo()
  // Re-read persisted metadata after a save. Only the selected preview fetches a model file.
  return id ? <SavedReview key={`${id}-${data?.updatedAt}`} id={id} /> : null
}

function SavedReview({ id }: { id: number | string }) {
  const {
    config: {
      routes: { api, admin },
    },
  } = useConfig()
  const [selected, setSelected] = useState(0)
  const [{ data, isError, isLoading }] = usePayloadAPI(`${api}/quotes/${id}`, {
    initialParams: {
      depth: 1,
      select: {
        items: true,
        status: true,
        currency: true,
        updatedAt: true,
        customer: true,
        customerEmail: true,
      },
      populate: {
        users: { email: true },
        models: { filename: true, originalFilename: true },
        colours: { swatches: true },
        gcodes: { estimatedPrice: true, priceOverride: true },
      },
    },
  })
  if (isLoading) return <p>Loading saved items…</p>
  if (isError) return <p>Could not load saved items.</p>
  const quote = data as Quote
  const item = quote.items?.[selected]
  if (!item) return null
  const model = typeof item.model === 'object' ? item.model : null
  const slots = item.filamentSlots?.length ? item.filamentSlots : [{ colour: item.colour }]
  const colors = slots.map(({ colour }) =>
    typeof colour === 'object' && colour
      ? (extractColourSwatches(colour.swatches)[0] ?? '#808080')
      : '#808080',
  )
  const gcodeID = resolveRelationID(item.gcode)
  return (
    <section aria-label="Saved item review" style={{ marginBottom: '1.5rem' }}>
      <ApproveAsGift quote={quote} />
      <label>
        Saved item
        <select
          style={{
            display: 'block',
            width: '100%',
            padding: '0.5rem',
            marginBlock: '0.5rem',
          }}
          value={selected}
          onChange={(e) => setSelected(Number(e.target.value))}
        >
          {quote.items.map((line, index) => (
            <option key={line.id ?? index} value={index}>
              {index + 1}.{' '}
              {(typeof line.model === 'object' && line.model?.originalFilename) ||
                'Model unavailable'}
            </option>
          ))}
        </select>
      </label>
      {model ? <AdminModelPreview model={model} colors={colors} /> : <p>Model unavailable</p>}
      <LinePricing key={selected} quote={quote} item={item} />
      {gcodeID && (
        <div>
          <a
            href={`${admin}/collections/gcodes/${gcodeID}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open G-code #{gcodeID} ↗
          </a>
          {quote.status !== 'approved' && quote.status !== 'gifted' && (
            <p>
              After editing G-code, save any changes here or reload the quote to see updated prices.
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function LinePricing({ quote, item }: { quote: Quote; item: Quote['items'][number] }) {
  const {
    config: {
      routes: { api },
    },
  } = useConfig()
  const approved = quote.status === 'approved'
  const [offer] = usePayloadAPI(approved ? `${api}/products` : '', {
    initialParams: {
      depth: 0,
      limit: 1,
      select: { priceInCAD: true },
      where: { quote: { equals: quote.id }, quoteItemID: { equals: item.id } },
    },
  })
  const product: Product | undefined = offer.data?.docs?.[0]
  const gcode = typeof item.gcode === 'object' ? item.gcode : null
  const unit = approved ? product?.priceInCAD : item.gcodePrice
  const formatter = new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: quote.currency || 'CAD',
    currencyDisplay: 'code',
  })
  const money = (value?: number | null) =>
    typeof value === 'number' ? formatter.format(value / 100) : '—'
  return (
    <>
      <dl style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        {Object.entries({
          Quantity: item.quantity,
          'Estimate each': money(gcode?.estimatedPrice),
          'Override each': money(gcode?.priceOverride),
          [approved ? 'Approved total' : 'Line total']:
            typeof unit === 'number' ? money(unit * item.quantity) : '—',
        }).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd style={{ margin: 0, fontWeight: 600 }}>{value}</dd>
          </div>
        ))}
      </dl>
      {approved && !offer.isLoading && (typeof unit !== 'number' || unit !== item.gcodePrice) && (
        <p role="alert">Check the approved product and G-code prices before checkout.</p>
      )}
    </>
  )
}
