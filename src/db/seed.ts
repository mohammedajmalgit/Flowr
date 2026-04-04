import { getDb } from './client';
import { categories } from './schema';
import { eq } from 'drizzle-orm';

const DEFAULT_EXPENSE_CATEGORIES = [
  { icon: 'utensils', name: 'Food & Dining', color: '#34D399' },
  { icon: 'car', name: 'Transport', color: '#FBBF24' },
  { icon: 'shopping-bag', name: 'Shopping', color: '#818CF8' },
  { icon: 'film', name: 'Entertainment', color: '#F472B6' },
  { icon: 'activity', name: 'Health', color: '#60A5FA' },
  { icon: 'file-text', name: 'Bills & Utilities', color: '#FB7185' },
  { icon: 'book-open', name: 'Education', color: '#A78BFA' },
  { icon: 'plane', name: 'Travel', color: '#34D399' },
  { icon: 'home', name: 'Rent & Housing', color: '#F59E0B' },
  { icon: 'circle-dollar-sign', name: 'Other', color: '#8A8AA0' },
];

const DEFAULT_INCOME_CATEGORIES = [
  { icon: 'briefcase', name: 'Salary', color: '#22C55E' },
  { icon: 'laptop', name: 'Freelance', color: '#10B981' },
  { icon: 'trending-up', name: 'Investments', color: '#60A5FA' },
  { icon: 'gift', name: 'Gift', color: '#F472B6' },
  { icon: 'circle-dollar-sign', name: 'Other Income', color: '#8A8AA0' },
];

export async function seedDefaultCategories(force = false): Promise<void> {
  const db = getDb();

  // Only check default categories (user-created ones should be left alone)
  const existing = await db.select().from(categories).where(eq(categories.isDefault, true));
  if (!force && existing.length > 0) return;

  const now = new Date();
  const rows = [
    ...DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({
      id: `expense_${i}`,
      name: c.name,
      type: 'expense' as const,
      emoji: c.icon, // emoji column repurposed to store Lucide icon name
      color: c.color,
      sortOrder: i,
      isDefault: true,
      createdAt: now,
    })),
    ...DEFAULT_INCOME_CATEGORIES.map((c, i) => ({
      id: `income_${i}`,
      name: c.name,
      type: 'income' as const,
      emoji: c.icon,
      color: c.color,
      sortOrder: i,
      isDefault: true,
      createdAt: now,
    })),
  ];

  await db.insert(categories).values(rows);
}
