import type { GlobalAfterChangeHook } from 'payload'

import { revalidateTag } from 'next/cache'

export const revalidateGlobal =
  (slug: string, profile: 'max' | { expire: number } = 'max'): GlobalAfterChangeHook =>
  async () => {
    revalidateTag(`global_${slug}`, profile)
  }
