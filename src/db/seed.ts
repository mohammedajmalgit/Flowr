import { getDb } from './client';
import { categories } from './schema';

const DEFAULT_EXPENSE_CATEGORIES = [
  { emoji: '🍔', name: 'Food & Dining', color: '#34D399' },
  { emoji: '🚗', name: 'Transport', color: '#FBBF24' },
  { emoji: '🛍️', name: 'Shopping', color: '#818CF8' },
  { emoji: '🎬', name: 'Entertainment', color: '#F472B6' },
  { emoji: '💊', name: 'Health', color: '#60A5FA' },
  { emoji: '📄', name: 'Bills & Utilities', color: '#FB7185' },
  { emoji: '📚', name: 'Education', color: '#A78BFA' },
  { emoji: '✈️', name: 'Travel', color: '#34D399' },
  { emoji: '🏠', name: 'Rent & Housing', color: '#F59E0B' },
  { emoji: '✦', name: 'Other', color: '#8A8AA0' },
];

const DEFAULT_INCOME_CATEGORIES = [
  { emoji: '💼', name: 'Salary', color: '#22C55E' },
  { emoji: '💻', name: 'Freelance', color: '#10B981' },
  { emoji: '📈', name: 'Investments', color: '#60A5FA' },
  { emoji: '🎁', name: 'Gift', color: '#F472B6' },
  { emoji: '✦', name: 'Other Income', color: '#8A8AA0' },
];

export async function seedDefaultCategories(force = false): Promise<void> {
  const db = getDb();

  const existing = await db.select().from(categories);
  if (!force && existing.length > 0) return; // already seeded

  const now = new Date();
  const rows = [
    ...DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({
      id: `expense_${i}`,
      name: c.name,
      type: 'expense' as const,
      emoji: c.emoji,
      color: c.color,
      sortOrder: i,
      isDefault: true,
      createdAt: now,
    })),
    ...DEFAULT_INCOME_CATEGORIES.map((c, i) => ({
      id: `income_${i}`,
      name: c.name,
      type: 'income' as const,
      emoji: c.emoji,
      color: c.color,
      sortOrder: i,
      isDefault: true,
      createdAt: now,
    })),
  ];

  await db.insert(categories).values(rows);
}
