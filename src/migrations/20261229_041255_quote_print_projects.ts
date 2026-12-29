import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(
    sql`ALTER TABLE \`quotes\` ADD \`prepared_project_id\` integer REFERENCES models(id) ON DELETE SET NULL;`,
  )
  await db.run(
    sql`CREATE INDEX \`quotes_prepared_project_idx\` ON \`quotes\` (\`prepared_project_id\`);`,
  )
  await db.run(sql`ALTER TABLE \`prints\` ADD \`layout_review_required\` integer DEFAULT false;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DELETE FROM prints_rels WHERE path = 'reviewedProjects';`)
  await db.run(sql`DROP INDEX quotes_prepared_project_idx;`)
  await db.run(sql`ALTER TABLE quotes DROP COLUMN prepared_project_id;`)
  await db.run(sql`ALTER TABLE prints DROP COLUMN layout_review_required;`)
}
