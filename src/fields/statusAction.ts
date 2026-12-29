import type { UIField } from 'payload'

export const statusActionField = (position?: 'sidebar'): UIField => ({
  name: 'statusAction',
  type: 'ui',
  admin: {
    position,
    disableListColumn: true,
    components: { Field: '@/components/admin/NextStatus#NextStatus' },
  },
})
