import { APIError, type CollectionBeforeValidateHook } from 'payload'

// The quick action travels with the normal Payload save. Manual status changes remain available.
export const checkStatusAction: CollectionBeforeValidateHook = ({ data, originalDoc }) => {
  if (!data?.statusAction) return data
  const { from, updatedAt } = data.statusAction
  if (!originalDoc || from !== originalDoc.status || updatedAt !== originalDoc.updatedAt) {
    throw new APIError('This record changed. Review your edits and reload before continuing.', 409)
  }
  delete data.statusAction
  return data
}
