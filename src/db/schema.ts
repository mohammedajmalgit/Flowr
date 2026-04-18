import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// ---------------------------------------------------------------------------
// accounts
// ---------------------------------------------------------------------------
export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type', { enum: ['savings', 'cash', 'wallet', 'credit'] }).notNull(),
  balance: real('balance').notNull().default(0),
  openingBalance: real('opening_balance').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  color: text('color').notNull().default('#4F6EF7'),
  icon: text('icon').notNull().default('🏦'),
  // last 4 digits of account/card number for display (e.g. "4242")
  accountNumber: text('account_number'),
  // credit-card fields
  statementDay: integer('statement_day'),   // day-of-month billing cycle closes
  dueDateDay: integer('due_date_day'),      // day-of-month payment due
  creditLimit: real('credit_limit'),
  isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
  isExcluded: integer('is_excluded', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// categories
// ---------------------------------------------------------------------------
export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type', { enum: ['income', 'expense'] }).notNull(),
  emoji: text('emoji').notNull().default('✦'),
  color: text('color').notNull().default('#8A8AA0'),
  sortOrder: integer('sort_order').notNull().default(0),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// transactions
// ---------------------------------------------------------------------------
export const transactions = sqliteTable('transactions', {
  id: text('id').primaryKey(),
  type: text('type', { enum: ['income', 'expense', 'transfer'] }).notNull(),
  amount: real('amount').notNull(),
  categoryId: text('category_id').references(() => categories.id),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  // for transfers: destination account
  toAccountId: text('to_account_id').references(() => accounts.id),
  date: integer('date', { mode: 'timestamp' }).notNull(),
  notes: text('notes'),
  // stored as JSON: string[]
  tags: text('tags'),
  receiptUri: text('receipt_uri'),
  recurringId: text('recurring_id').references(() => recurring.id),
  // set when this transaction was created as part of a custody receipt/return
  custodyPersonId: text('custody_person_id').references(() => people.id),
  tripId: text('trip_id').references(() => trips.id),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// recurring
// ---------------------------------------------------------------------------
export const recurring = sqliteTable('recurring', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  type: text('type', { enum: ['income', 'expense'] }).notNull(),
  amount: real('amount').notNull(),
  categoryId: text('category_id').references(() => categories.id),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  frequency: text('frequency', {
    enum: ['daily', 'weekly', 'monthly', 'custom'],
  }).notNull(),
  intervalDays: integer('interval_days'), // used when frequency = 'custom'
  startDate: integer('start_date', { mode: 'timestamp' }).notNull(),
  endDate: integer('end_date', { mode: 'timestamp' }),
  nextDue: integer('next_due', { mode: 'timestamp' }).notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// emis
// ---------------------------------------------------------------------------
export const emis = sqliteTable('emis', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  amount: real('amount').notNull(), // monthly installment
  totalInstallments: integer('total_installments').notNull(),
  paidInstallments: integer('paid_installments').notNull().default(0),
  startDate: integer('start_date', { mode: 'timestamp' }).notNull(),
  endDate: integer('end_date', { mode: 'timestamp' }).notNull(),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  categoryId: text('category_id').references(() => categories.id),
  debitDay: integer('debit_day'), // day-of-month the EMI is typically debited
  isSettled: integer('is_settled', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// people
// ---------------------------------------------------------------------------
export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// splits
// ---------------------------------------------------------------------------
export const splits = sqliteTable('splits', {
  id: text('id').primaryKey(),
  transactionId: text('transaction_id')
    .notNull()
    .references(() => transactions.id),
  personId: text('person_id')
    .notNull()
    .references(() => people.id),
  totalAmount: real('total_amount').notNull(),
  yourShare: real('your_share').notNull(),
  theirShare: real('their_share').notNull(),
  isSettled: integer('is_settled', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// payments  (payback instalments for a split)
// ---------------------------------------------------------------------------
export const payments = sqliteTable('payments', {
  id: text('id').primaryKey(),
  splitId: text('split_id')
    .notNull()
    .references(() => splits.id),
  amount: real('amount').notNull(),
  date: integer('date', { mode: 'timestamp' }).notNull(),
  notes: text('notes'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// custody_entries
// ---------------------------------------------------------------------------
export const custodyEntries = sqliteTable('custody_entries', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => people.id),
  accountId: text('account_id').notNull().references(() => accounts.id),
  // positive = user received money from person, negative = returned
  amount: real('amount').notNull(),
  date: integer('date', { mode: 'timestamp' }).notNull(),
  notes: text('notes'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// budgets
// ---------------------------------------------------------------------------
export const budgets = sqliteTable('budgets', {
  id: text('id').primaryKey(),
  categoryId: text('category_id').notNull().references(() => categories.id),
  period: text('period', { enum: ['monthly', 'weekly'] }).notNull().default('monthly'),
  amount: real('amount').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

// ---------------------------------------------------------------------------
// trips
// ---------------------------------------------------------------------------
export const trips = sqliteTable('trips', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  startDate: integer('start_date', { mode: 'timestamp' }).notNull(),
  endDate: integer('end_date', { mode: 'timestamp' }),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  // JSON: { [personId]: amount } for custom per-member shares; null = equal split
  customSplits: text('custom_splits'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// Many-to-many: which people participate in a trip
export const tripParticipants = sqliteTable('trip_participants', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull().references(() => trips.id),
  personId: text('person_id').notNull().references(() => people.id),
});

// ---------------------------------------------------------------------------
// settings  (key-value store for app preferences)
// ---------------------------------------------------------------------------
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// ---------------------------------------------------------------------------
// TypeScript inferred types
// ---------------------------------------------------------------------------
export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;

export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;

export type Recurring = typeof recurring.$inferSelect;
export type NewRecurring = typeof recurring.$inferInsert;

export type Emi = typeof emis.$inferSelect;
export type NewEmi = typeof emis.$inferInsert;

export type Person = typeof people.$inferSelect;
export type NewPerson = typeof people.$inferInsert;

export type Split = typeof splits.$inferSelect;
export type NewSplit = typeof splits.$inferInsert;

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;

export type CustodyEntry = typeof custodyEntries.$inferSelect;
export type NewCustodyEntry = typeof custodyEntries.$inferInsert;

export type Budget = typeof budgets.$inferSelect;
export type NewBudget = typeof budgets.$inferInsert;

export type Trip = typeof trips.$inferSelect;
export type NewTrip = typeof trips.$inferInsert;

export type TripParticipant = typeof tripParticipants.$inferSelect;
export type NewTripParticipant = typeof tripParticipants.$inferInsert;
