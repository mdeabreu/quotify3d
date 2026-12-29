import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`orders\` ADD \`gift_quote_id\` integer REFERENCES quotes(id);`)
  await db.run(
    sql`CREATE UNIQUE INDEX \`orders_gift_quote_idx\` ON \`orders\` (\`gift_quote_id\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX orders_gift_quote_idx;`)
  await db.run(sql`ALTER TABLE orders DROP COLUMN gift_quote_id;`)
}
