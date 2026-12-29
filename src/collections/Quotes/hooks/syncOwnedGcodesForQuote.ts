import type { CollectionAfterChangeHook } from 'payload'

import { quoteTerms } from '@/utilities/quotes/approvedOffer'
import { resolveRelationID } from '@/utilities/resolveRelationID'
import { recomputeQuoteFromOwnedGcodes } from '@/collections/Quotes/hooks/recomputeQuoteFromOwnedGcodes'

export const syncOwnedGcodesForQuote: CollectionAfterChangeHook = async ({
  context,
  doc,
  previousDoc,
  req,
}) => {
  if (!doc || context?.skipOwnedGcodeSync) {
    return doc
  }

  // Archiving a project must not re-slice or re-price a saved configuration.
  if (
    previousDoc?.id &&
    resolveRelationID(previousDoc.preparedProject) !== resolveRelationID(doc.preparedProject) &&
    quoteTerms(previousDoc) === quoteTerms(doc)
  )
    return doc

  await recomputeQuoteFromOwnedGcodes({
    quote: doc,
    reconcileOwnedGcodes: true,
    req,
  })

  return doc
}
