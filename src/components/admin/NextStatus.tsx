'use client'

import {
  FormSubmit,
  useDocumentInfo,
  useForm,
  useFormFields,
  useFormModified,
} from '@payloadcms/ui'

import { getStatusAction } from '@/utilities/statusAction'

export function NextStatus() {
  const { collectionSlug, id, data, hasSavePermission } = useDocumentInfo()
  const { submit } = useForm()
  const modified = useFormModified()
  const status = useFormFields(([fields]) => fields.status?.value)
  if (
    !id ||
    !hasSavePermission ||
    !data?.updatedAt ||
    typeof status !== 'string' ||
    status !== data.status
  )
    return null

  const action = getStatusAction(collectionSlug, data)
  if (!action) return null
  return (
    <FormSubmit
      type="button"
      size="small"
      margin={false}
      onClick={() => {
        if (action.confirmation && !window.confirm(action.confirmation)) return
        void submit({
          overrides: {
            status: action.next,
            statusAction: { from: status, updatedAt: data.updatedAt },
          },
        })
      }}
    >
      {modified ? `Save changes and ${action.label.toLowerCase()}` : action.label}
    </FormSubmit>
  )
}
