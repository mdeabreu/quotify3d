import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`orders\` ADD \`ready_for_pickup_email_last_sent_at\` text;`)
  await db.run(sql`ALTER TABLE \`orders\` ADD \`feedback_email_last_sent_at\` text;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`orders\` DROP COLUMN \`ready_for_pickup_email_last_sent_at\`;`)
  await db.run(sql`ALTER TABLE \`orders\` DROP COLUMN \`feedback_email_last_sent_at\`;`)
}
