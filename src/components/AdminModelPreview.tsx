'use client'

import { useDocumentInfo } from '@payloadcms/ui'
import { ModelPreviewer } from '@/components/ModelPreviewer'
import type { Model } from '@/payload-types'
import { QUOTE_PRODUCT_PLACEHOLDER_SRC } from '@/utilities/products'

type Props = {
  model: Pick<Model, 'filename' | 'originalFilename'>
  colors?: string[]
}

export function AdminModelPreview({ model, colors }: Props) {
  if (!model.filename) return <p>Model file unavailable.</p>

  const name = model.originalFilename || model.filename
  const url = `/api/models/file/${encodeURIComponent(model.filename)}`

  return (
    <section className="admin-model-preview" aria-label="Saved model preview">
      <ModelPreviewer
        key={url}
        colors={colors}
        fallbackSrc={QUOTE_PRODUCT_PLACEHOLDER_SRC}
        model={{ name, url }}
      />
      <a href={url} download={name}>
        Download {name}
      </a>
    </section>
  )
}

export function ModelPreviewField() {
  const { id, data } = useDocumentInfo()
  if (!id || !data) return null

  return <AdminModelPreview model={data} />
}
