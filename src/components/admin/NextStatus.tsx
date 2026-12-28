'use client'

import {
  FormSubmit,
  useDocumentInfo,
  useForm,
  useFormFields,
  useFormModified,
} from '@payloadcms/ui'

type Props = {
  actions: Record<string, { label: string; next: string }>
}

export function NextStatus({ actions }: Props) {
  const { id, data, hasSavePermission } = useDocumentInfo()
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

  const action = actions[status]
  if (!action) return null
  return (
    <FormSubmit
      type="button"
      size="small"
      margin={false}
      onClick={() =>
        void submit({
          overrides: {
            status: action.next,
            statusAction: { from: status, updatedAt: data.updatedAt },
          },
        })
      }
    >
      {modified ? `Save changes and ${action.label.toLowerCase()}` : action.label}
    </FormSubmit>
  )
}
