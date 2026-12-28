import type { JoinField } from 'payload'
import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'

export const printJoin = (
  name: string,
  on: 'order' | 'sourceModels' | 'preparedProject',
  label: string,
): JoinField => ({
  name,
  label,
  type: 'join',
  collection: 'prints',
  on,
  access: { read: adminOnlyFieldAccess },
  defaultLimit: 5,
  defaultSort: '-createdAt',
  maxDepth: 0,
  admin: {
    allowCreate: false,
    defaultColumns: ['name', 'status', 'completedAt'],
  },
})
