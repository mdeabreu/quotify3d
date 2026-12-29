import { APIError, type CollectionBeforeValidateHook } from 'payload'

import { checkRole } from '@/access/utilities'
import { getStatusAction } from '@/utilities/statusAction'

// The quick action travels with the normal Payload save. Manual status changes remain available.
export const checkStatusAction: CollectionBeforeValidateHook = ({
  collection,
  data,
  originalDoc,
  req,
}) => {
  const startsReview =
    collection.slug === 'quotes' &&
    data?.status === 'in-review' &&
    originalDoc?.status !== 'in-review'
  if (
    (startsReview || (data?.statusAction && collection.slug !== 'prints')) &&
    !checkRole(['admin'], req.user)
  ) {
    throw new APIError('Only administrators can perform this action.', 403)
  }
  if (!data?.statusAction) return data
  const { from, updatedAt } = data.statusAction
  if (!originalDoc || from !== originalDoc.status || updatedAt !== originalDoc.updatedAt) {
    throw new APIError('This record changed. Review your edits and reload before continuing.', 409)
  }
  const action = getStatusAction(collection.slug, originalDoc)
  if (!action || action.next !== data.status)
    throw new APIError('This status action is unavailable.', 409)
  delete data.statusAction
  return data
}
