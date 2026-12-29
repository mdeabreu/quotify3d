import { type RelationshipField, validations } from 'payload'

import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'

export const preparedProjectField = (): RelationshipField => ({
  name: 'preparedProject',
  type: 'relationship',
  relationTo: 'models',
  filterOptions: { kind: { equals: 'prepared' } },
  // Buyers cannot read the existing project to validate it when updating other fields.
  validate: (value, options) =>
    value === options.previousValue || validations.relationship(value, options),
  access: {
    create: adminOnlyFieldAccess,
    read: adminOnlyFieldAccess,
    update: adminOnlyFieldAccess,
  },
  admin: {
    description:
      'Choose one project for all plates. When uploading, select Prepared project (3MF) as the file kind.',
  },
})
