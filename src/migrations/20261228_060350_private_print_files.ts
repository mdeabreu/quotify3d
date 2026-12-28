import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`models\` ADD \`kind\` text DEFAULT 'source';`)
  await db.run(
    sql`ALTER TABLE \`prints\` ADD \`prepared_project_id\` integer REFERENCES models(id) ON DELETE SET NULL;`,
  )
  await db.run(sql`ALTER TABLE \`prints\` ADD \`estimated_weight\` numeric;`)
  await db.run(sql`ALTER TABLE \`prints\` ADD \`estimated_duration\` numeric;`)
  await db.run(sql`ALTER TABLE \`prints\` ADD \`estimated_retail_value\` numeric;`)
  await db.run(
    sql`CREATE INDEX \`prints_prepared_project_idx\` ON \`prints\` (\`prepared_project_id\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Removing the discriminator would turn private project files into quote sources.
  const [privateFile] = await db.all(sql`SELECT id FROM models WHERE kind <> 'source' LIMIT 1`)
  if (privateFile) throw new Error('Archive and remove private models before rolling back.')
  await db.run(sql`DROP INDEX prints_prepared_project_idx;`)
  await db.run(sql`ALTER TABLE prints DROP COLUMN prepared_project_id;`)
  await db.run(sql`ALTER TABLE prints DROP COLUMN estimated_weight;`)
  await db.run(sql`ALTER TABLE prints DROP COLUMN estimated_duration;`)
  await db.run(sql`ALTER TABLE prints DROP COLUMN estimated_retail_value;`)
  await db.run(sql`ALTER TABLE models DROP COLUMN kind;`)
}
