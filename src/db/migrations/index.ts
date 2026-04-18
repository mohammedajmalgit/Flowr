// Auto-generated — do not edit by hand.
// Re-run `npx drizzle-kit generate` then paste new SQL below as the next entry.

export const MIGRATIONS: string[] = [
  // 0000_blushing_sersi — initial schema
  `CREATE TABLE \`accounts\` (
\`id\` text PRIMARY KEY NOT NULL,
\`name\` text NOT NULL,
\`type\` text NOT NULL,
\`balance\` real DEFAULT 0 NOT NULL,
\`opening_balance\` real DEFAULT 0 NOT NULL,
\`currency\` text DEFAULT 'INR' NOT NULL,
\`color\` text DEFAULT '#4F6EF7' NOT NULL,
\`icon\` text DEFAULT '🏦' NOT NULL,
\`statement_day\` integer,
\`due_date_day\` integer,
\`credit_limit\` real,
\`is_archived\` integer DEFAULT false NOT NULL,
\`created_at\` integer NOT NULL,
\`updated_at\` integer NOT NULL
);
CREATE TABLE \`categories\` (
\`id\` text PRIMARY KEY NOT NULL,
\`name\` text NOT NULL,
\`type\` text NOT NULL,
\`emoji\` text DEFAULT '✦' NOT NULL,
\`color\` text DEFAULT '#8A8AA0' NOT NULL,
\`sort_order\` integer DEFAULT 0 NOT NULL,
\`is_default\` integer DEFAULT false NOT NULL,
\`created_at\` integer NOT NULL
);
CREATE TABLE \`emis\` (
\`id\` text PRIMARY KEY NOT NULL,
\`label\` text NOT NULL,
\`amount\` real NOT NULL,
\`total_installments\` integer NOT NULL,
\`paid_installments\` integer DEFAULT 0 NOT NULL,
\`start_date\` integer NOT NULL,
\`end_date\` integer NOT NULL,
\`account_id\` text NOT NULL,
\`category_id\` text,
\`is_settled\` integer DEFAULT false NOT NULL,
\`created_at\` integer NOT NULL,
FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`category_id\`) REFERENCES \`categories\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`payments\` (
\`id\` text PRIMARY KEY NOT NULL,
\`split_id\` text NOT NULL,
\`amount\` real NOT NULL,
\`date\` integer NOT NULL,
\`notes\` text,
\`created_at\` integer NOT NULL,
FOREIGN KEY (\`split_id\`) REFERENCES \`splits\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`people\` (
\`id\` text PRIMARY KEY NOT NULL,
\`name\` text NOT NULL,
\`phone\` text,
\`created_at\` integer NOT NULL
);
CREATE TABLE \`recurring\` (
\`id\` text PRIMARY KEY NOT NULL,
\`label\` text NOT NULL,
\`type\` text NOT NULL,
\`amount\` real NOT NULL,
\`category_id\` text,
\`account_id\` text NOT NULL,
\`frequency\` text NOT NULL,
\`interval_days\` integer,
\`start_date\` integer NOT NULL,
\`end_date\` integer,
\`next_due\` integer NOT NULL,
\`is_active\` integer DEFAULT true NOT NULL,
\`created_at\` integer NOT NULL,
FOREIGN KEY (\`category_id\`) REFERENCES \`categories\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`splits\` (
\`id\` text PRIMARY KEY NOT NULL,
\`transaction_id\` text NOT NULL,
\`person_id\` text NOT NULL,
\`total_amount\` real NOT NULL,
\`your_share\` real NOT NULL,
\`their_share\` real NOT NULL,
\`is_settled\` integer DEFAULT false NOT NULL,
\`created_at\` integer NOT NULL,
FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`person_id\`) REFERENCES \`people\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`transactions\` (
\`id\` text PRIMARY KEY NOT NULL,
\`type\` text NOT NULL,
\`amount\` real NOT NULL,
\`category_id\` text,
\`account_id\` text NOT NULL,
\`to_account_id\` text,
\`date\` integer NOT NULL,
\`notes\` text,
\`tags\` text,
\`receipt_uri\` text,
\`recurring_id\` text,
\`created_at\` integer NOT NULL,
\`updated_at\` integer NOT NULL,
FOREIGN KEY (\`category_id\`) REFERENCES \`categories\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`to_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`recurring_id\`) REFERENCES \`recurring\`(\`id\`) ON UPDATE no action ON DELETE no action
);`,

  // 0001 — add account_number column to accounts
  `ALTER TABLE \`accounts\` ADD COLUMN \`account_number\` text`,

  // 0002 — custody ledger table
  `CREATE TABLE \`custody_entries\` (
\`id\` text PRIMARY KEY NOT NULL,
\`person_id\` text NOT NULL,
\`account_id\` text NOT NULL,
\`amount\` real NOT NULL,
\`date\` integer NOT NULL,
\`notes\` text,
\`created_at\` integer NOT NULL,
FOREIGN KEY (\`person_id\`) REFERENCES \`people\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE no action
)`,

  // 0003 — exclude account from dashboard total
  `ALTER TABLE \`accounts\` ADD COLUMN \`is_excluded\` integer DEFAULT false NOT NULL`,

  // 0004 — budgets table
  `CREATE TABLE \`budgets\` (
\`id\` text PRIMARY KEY NOT NULL,
\`category_id\` text NOT NULL,
\`period\` text DEFAULT 'monthly' NOT NULL,
\`amount\` real NOT NULL,
\`created_at\` integer NOT NULL,
\`updated_at\` integer NOT NULL,
FOREIGN KEY (\`category_id\`) REFERENCES \`categories\`(\`id\`) ON UPDATE no action ON DELETE no action
)`,

  // 0005 — custody_person_id on transactions
  `ALTER TABLE \`transactions\` ADD COLUMN \`custody_person_id\` text`,

  // 0006 — debit_day on emis (which day of month payment is debited)
  `ALTER TABLE \`emis\` ADD COLUMN \`debit_day\` integer`,

  // 0007 — delete default categories so they get re-seeded with icon names
  // First NULL-out nullable FKs, then delete budgets (non-nullable FK), then delete the rows
  [
    `UPDATE \`transactions\` SET \`category_id\` = NULL WHERE \`category_id\` IN (SELECT \`id\` FROM \`categories\` WHERE \`is_default\` = 1)`,
    `UPDATE \`recurring\` SET \`category_id\` = NULL WHERE \`category_id\` IN (SELECT \`id\` FROM \`categories\` WHERE \`is_default\` = 1)`,
    `UPDATE \`emis\` SET \`category_id\` = NULL WHERE \`category_id\` IN (SELECT \`id\` FROM \`categories\` WHERE \`is_default\` = 1)`,
    `DELETE FROM \`budgets\` WHERE \`category_id\` IN (SELECT \`id\` FROM \`categories\` WHERE \`is_default\` = 1)`,
    `DELETE FROM \`categories\` WHERE \`is_default\` = 1`,
  ].join(';'),

  // 0008 — update existing account icons to Lucide icon names
  `UPDATE \`accounts\` SET \`icon\` = 'landmark' WHERE \`type\` = 'savings'`,
  `UPDATE \`accounts\` SET \`icon\` = 'banknote' WHERE \`type\` = 'cash'`,
  `UPDATE \`accounts\` SET \`icon\` = 'smartphone' WHERE \`type\` = 'wallet'`,
  `UPDATE \`accounts\` SET \`icon\` = 'credit-card' WHERE \`type\` = 'credit'`,

  // 0009 — app settings key-value table
  `CREATE TABLE \`settings\` (\`key\` text PRIMARY KEY NOT NULL, \`value\` text NOT NULL)`,

  // 0010 — trips + trip_participants tables + tripId on transactions
  `CREATE TABLE \`trips\` (
\`id\` text PRIMARY KEY NOT NULL,
\`name\` text NOT NULL,
\`description\` text,
\`start_date\` integer NOT NULL,
\`end_date\` integer,
\`is_active\` integer DEFAULT true NOT NULL,
\`created_at\` integer NOT NULL
)`,
  `CREATE TABLE \`trip_participants\` (
\`id\` text PRIMARY KEY NOT NULL,
\`trip_id\` text NOT NULL,
\`person_id\` text NOT NULL,
FOREIGN KEY (\`trip_id\`) REFERENCES \`trips\`(\`id\`) ON UPDATE no action ON DELETE no action,
FOREIGN KEY (\`person_id\`) REFERENCES \`people\`(\`id\`) ON UPDATE no action ON DELETE no action
)`,
  `ALTER TABLE \`transactions\` ADD COLUMN \`trip_id\` text`,

  // 0011 — sort_order on accounts for manual reordering
  `ALTER TABLE \`accounts\` ADD COLUMN \`sort_order\` integer DEFAULT 0 NOT NULL`,

  // 0012 — normalise credit card balances to always be negative (debt = negative)
  // Earlier builds may have stored outstanding as a positive number.
  // ABS(balance) is always correct; for credit accounts it must be negative so that
  // "balance + payment" reduces the debt correctly.
  `UPDATE \`accounts\` SET \`balance\` = -ABS(\`balance\`) WHERE \`type\` = 'credit' AND \`balance\` > 0`,

  // 0013 — custom_splits JSON column on trips (per-member custom share amounts)
  `ALTER TABLE \`trips\` ADD COLUMN \`custom_splits\` text`,
];
