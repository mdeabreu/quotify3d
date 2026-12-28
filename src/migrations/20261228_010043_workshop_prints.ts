import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`prints\` (
    \`id\` integer PRIMARY KEY NOT NULL,
    \`_order\` text,
    \`name\` text NOT NULL,
    \`source_u_r_l\` text,
    \`status\` text DEFAULT 'planning' NOT NULL,
    \`completed_at\` text,
    \`purpose\` text DEFAULT 'personal' NOT NULL,
    \`recipient\` text,
    \`notes\` text,
    \`order_id\` integer,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`order_id\`) REFERENCES \`orders\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`prints__order_idx\` ON \`prints\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`prints_order_idx\` ON \`prints\` (\`order_id\`);`)
  await db.run(sql`CREATE INDEX \`prints_updated_at_idx\` ON \`prints\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`prints_created_at_idx\` ON \`prints\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`prints_rels\` (
    \`id\` integer PRIMARY KEY NOT NULL,
    \`order\` integer,
    \`parent_id\` integer NOT NULL,
    \`path\` text NOT NULL,
    \`models_id\` integer,
    FOREIGN KEY (\`parent_id\`) REFERENCES \`prints\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    FOREIGN KEY (\`models_id\`) REFERENCES \`models\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`prints_rels_order_idx\` ON \`prints_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`prints_rels_parent_idx\` ON \`prints_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`prints_rels_path_idx\` ON \`prints_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`prints_rels_models_id_idx\` ON \`prints_rels\` (\`models_id\`);`)
  await db.run(
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`prints_id\` integer REFERENCES prints(id) ON DELETE CASCADE;`,
  )
  await db.run(
    sql`CREATE INDEX \`payload_locked_documents_rels_prints_id_idx\` ON \`payload_locked_documents_rels\` (\`prints_id\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DELETE FROM payload_locked_documents WHERE id IN (
    SELECT parent_id FROM payload_locked_documents_rels WHERE prints_id IS NOT NULL
  );`)
  await db.run(sql`DROP INDEX payload_locked_documents_rels_prints_id_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN prints_id;`)
  await db.run(sql`DROP TABLE prints_rels;`)
  await db.run(sql`DROP TABLE prints;`)
}
