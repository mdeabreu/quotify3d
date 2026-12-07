import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`fulfillment_settings_rels\` (
    \`id\` integer PRIMARY KEY NOT NULL,
    \`order\` integer,
    \`parent_id\` integer NOT NULL,
    \`path\` text NOT NULL,
    \`pages_id\` integer,
    FOREIGN KEY (\`parent_id\`) REFERENCES \`fulfillment_settings\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    FOREIGN KEY (\`pages_id\`) REFERENCES \`pages\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`fulfillment_settings_rels_order_idx\` ON \`fulfillment_settings_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`fulfillment_settings_rels_parent_idx\` ON \`fulfillment_settings_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`fulfillment_settings_rels_path_idx\` ON \`fulfillment_settings_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`fulfillment_settings_rels_pages_id_idx\` ON \`fulfillment_settings_rels\` (\`pages_id\`);`)
  await db.run(sql`ALTER TABLE \`orders\` ADD \`send_feedback_email\` integer;`)
  await db.run(sql`ALTER TABLE \`orders\` ADD \`feedback_email_sent_at\` text;`)
  await db.run(sql`ALTER TABLE \`orders\` ADD \`feedback_email_sending_at\` text;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` ADD \`feedback_email_message\` text;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` ADD \`feedback_email_link_type\` text DEFAULT 'reference';`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` ADD \`feedback_email_link_url\` text;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` ADD \`feedback_email_link_label\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`fulfillment_settings_rels\`;`)
  await db.run(sql`ALTER TABLE \`orders\` DROP COLUMN \`send_feedback_email\`;`)
  await db.run(sql`ALTER TABLE \`orders\` DROP COLUMN \`feedback_email_sent_at\`;`)
  await db.run(sql`ALTER TABLE \`orders\` DROP COLUMN \`feedback_email_sending_at\`;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` DROP COLUMN \`feedback_email_message\`;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` DROP COLUMN \`feedback_email_link_type\`;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` DROP COLUMN \`feedback_email_link_url\`;`)
  await db.run(sql`ALTER TABLE \`fulfillment_settings\` DROP COLUMN \`feedback_email_link_label\`;`)
}
