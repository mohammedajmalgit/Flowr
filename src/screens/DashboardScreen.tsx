import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories } from '../db/schema';
import { eq, and, gte, lte, desc } from 'drizzle-orm';

const PERIODS = ['Week', 'Month', 'Year'] as const;
type Period = (typeof PERIODS)[number];

function getPeriodRange(period: Period): { start: Date; end: Date } {
  const now = new Date();
  if (period === 'Week') {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return { start, end: now };
  }
  if (period === 'Month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const start = new Date(now.getFullYear(), 0, 1);
  const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
  return { start, end };
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs.toFixed(0)}`;
}

function fmtDate(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

type RecentTx = {
  id: string;
  type: string;
  amount: number;
  date: Date;
  catName: string | null;
  catEmoji: string | null;
  accName: string | null;
};

type CatItem = { label: string; color: string; amount: number; pct: number };

export default function DashboardScreen() {
  const t = useTheme();
  const [period, setPeriod] = useState<Period>('Month');
  const [showHidden, setShowHidden] = useState(false);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [netWorth, setNetWorth] = useState(0);
  const [assets, setAssets] = useState(0);
  const [liabilities, setLiabilities] = useState(0);
  const [income, setIncome] = useState(0);
  const [expense, setExpense] = useState(0);
  const [recentTx, setRecentTx] = useState<RecentTx[]>([]);
  const [catBreakdown, setCatBreakdown] = useState<CatItem[]>([]);

  const loadData = useCallback(async () => {
    const db = getDb();
    const { start, end } = getPeriodRange(period);

    // Net worth from accounts
    const accs = await db
      .select({ balance: accounts.balance, isExcluded: accounts.isExcluded })
      .from(accounts)
      .where(eq(accounts.isArchived, false));
    const hidden = accs.filter((a) => a.isExcluded).length;
    setHiddenCount(hidden);
    const visibleAccs = showHidden ? accs : accs.filter((a) => !a.isExcluded);
    const totalAssets = visibleAccs.filter((a) => a.balance >= 0).reduce((s, a) => s + a.balance, 0);
    const totalLiab = visibleAccs.filter((a) => a.balance < 0).reduce((s, a) => s + Math.abs(a.balance), 0);
    setAssets(totalAssets);
    setLiabilities(totalLiab);
    setNetWorth(totalAssets - totalLiab);

    // Period income & expense
    const periodTx = await db
      .select({ type: transactions.type, amount: transactions.amount, categoryId: transactions.categoryId })
      .from(transactions)
      .where(and(gte(transactions.date, start), lte(transactions.date, end)));

    setIncome(periodTx.filter((tx) => tx.type === 'income').reduce((s, tx) => s + tx.amount, 0));
    setExpense(periodTx.filter((tx) => tx.type === 'expense').reduce((s, tx) => s + tx.amount, 0));

    // Category breakdown
    const expenseTx = periodTx.filter((tx) => tx.type === 'expense');
    if (expenseTx.length > 0) {
      const catMap = new Map<string, number>();
      for (const tx of expenseTx) {
        const key = tx.categoryId ?? '__other__';
        catMap.set(key, (catMap.get(key) ?? 0) + tx.amount);
      }
      const allCats = await db.select().from(categories);
      const catLookup = new Map(allCats.map((c) => [c.id, c]));
      const sorted = Array.from(catMap.entries())
        .map(([id, amount]) => ({
          label: catLookup.get(id)?.name ?? 'Other',
          color: catLookup.get(id)?.color ?? '#8A8AA0',
          amount,
        }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5);
      const totalExp = sorted.reduce((s, c) => s + c.amount, 0);
      setCatBreakdown(
        sorted.map((c) => ({
          ...c,
          pct: totalExp > 0 ? Math.round((c.amount / totalExp) * 100) : 0,
        })),
      );
    } else {
      setCatBreakdown([]);
    }

    // Recent transactions (with joins)
    const recent = await db
      .select({
        id: transactions.id,
        type: transactions.type,
        amount: transactions.amount,
        date: transactions.date,
        catName: categories.name,
        catEmoji: categories.emoji,
        accName: accounts.name,
      })
      .from(transactions)
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(accounts, eq(transactions.accountId, accounts.id))
      .orderBy(desc(transactions.date))
      .limit(5);
    setRecentTx(recent as RecentTx[]);
  }, [period, showHidden]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <View>
          <Text style={[styles.greeting, { color: t.textSecondary }]}>{getGreeting()}</Text>
          <Text style={[styles.title, { color: t.text }]}>Flowr</Text>
        </View>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
        >
          <Text style={{ fontSize: 18 }}>🔔</Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Net Worth Card */}
        <View style={[styles.netWorthCard, { backgroundColor: Colors.primary }]}>
          <Text style={styles.netWorthLabel}>Net Worth</Text>
          <Text style={styles.netWorthAmount}>{fmt(netWorth)}</Text>
          {hiddenCount > 0 && (
            <TouchableOpacity onPress={() => setShowHidden((v) => !v)} style={styles.hiddenToggle}>
              <Text style={styles.hiddenToggleText}>
                {showHidden ? `Showing all accounts  ▴` : `+${hiddenCount} account${hiddenCount > 1 ? 's' : ''} hidden  ▾`}
              </Text>
            </TouchableOpacity>
          )}
          <View style={styles.netWorthRow}>
            <View style={styles.netWorthItem}>
              <Text style={styles.netWorthItemLabel}>↑ Assets</Text>
              <Text style={styles.netWorthItemValue}>{fmt(assets)}</Text>
            </View>
            <View style={styles.netWorthDivider} />
            <View style={styles.netWorthItem}>
              <Text style={styles.netWorthItemLabel}>↓ Liabilities</Text>
              <Text style={styles.netWorthItemValue}>{fmt(liabilities)}</Text>
            </View>
          </View>
        </View>

        {/* Period Selector */}
        <View style={[styles.periodRow, { backgroundColor: t.surface }]}>
          {PERIODS.map((p) => (
            <TouchableOpacity
              key={p}
              style={[styles.periodBtn, period === p && { backgroundColor: Colors.primary }]}
              onPress={() => setPeriod(p)}
            >
              <Text
                style={[
                  styles.periodLabel,
                  { color: period === p ? '#fff' : t.textSecondary },
                ]}
              >
                {p}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Income / Expense */}
        <View style={styles.incExpRow}>
          <View style={[styles.incExpCard, { backgroundColor: Colors.incomeDim, flex: 1 }]}>
            <Text style={[styles.incExpLabel, { color: Colors.income }]}>Income</Text>
            <Text style={[styles.incExpValue, { color: Colors.income }]}>{fmt(income)}</Text>
          </View>
          <View style={{ width: 12 }} />
          <View style={[styles.incExpCard, { backgroundColor: Colors.expenseDim, flex: 1 }]}>
            <Text style={[styles.incExpLabel, { color: Colors.expense }]}>Expenses</Text>
            <Text style={[styles.incExpValue, { color: Colors.expense }]}>{fmt(expense)}</Text>
          </View>
        </View>

        {/* Category Breakdown */}
        {catBreakdown.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { color: t.text }]}>By Category</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.catScroll}
            >
              {catBreakdown.map((cat) => (
                <View
                  key={cat.label}
                  style={[
                    styles.catCard,
                    { backgroundColor: t.card, borderColor: t.border },
                  ]}
                >
                  <View
                    style={[
                      styles.catBar,
                      {
                        backgroundColor: cat.color,
                        height: `${Math.max(cat.pct * 2, 8)}%` as any,
                      },
                    ]}
                  />
                  <Text style={[styles.catPct, { color: cat.color }]}>{cat.pct}%</Text>
                  <Text style={[styles.catLabel, { color: t.textSecondary }]}>{cat.label}</Text>
                  <Text style={[styles.catAmount, { color: t.text }]}>{fmt(cat.amount)}</Text>
                </View>
              ))}
            </ScrollView>
          </>
        )}

        {/* Recent Transactions */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: t.text }]}>Recent</Text>
        </View>

        {recentTx.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Text style={{ fontSize: 32, marginBottom: 8 }}>💸</Text>
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No transactions yet.{'\n'}Add one to get started.
            </Text>
          </View>
        ) : (
          <View style={[styles.txList, { backgroundColor: t.card, borderColor: t.border }]}>
            {recentTx.map((tx, i) => (
              <View
                key={tx.id}
                style={[
                  styles.txRow,
                  i < recentTx.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: t.border,
                  },
                ]}
              >
                <View style={[styles.txEmoji, { backgroundColor: t.surface }]}>
                  <Text style={{ fontSize: 18 }}>{tx.catEmoji ?? '💰'}</Text>
                </View>
                <View style={styles.txInfo}>
                  <Text style={[styles.txLabel, { color: t.text }]}>
                    {tx.catName ?? (tx.type === 'transfer' ? 'Transfer' : 'Uncategorized')}
                  </Text>
                  <Text style={[styles.txCategory, { color: t.textMuted }]}>
                    {tx.accName ?? '—'} · {fmtDate(tx.date)}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.txAmount,
                    { color: tx.type === 'income' ? Colors.income : Colors.expense },
                  ]}
                >
                  {tx.type === 'income' ? '+' : '−'}
                  {fmt(tx.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  greeting: { fontSize: 13 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  scroll: { paddingHorizontal: 20 },
  netWorthCard: { borderRadius: 20, padding: 24, marginBottom: 16 },
  netWorthLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  netWorthAmount: {
    color: '#fff',
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: -1,
    marginBottom: 20,
  },
  hiddenToggle: { alignSelf: 'flex-start', marginBottom: 12 },
  hiddenToggleText: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '500' },
  netWorthRow: { flexDirection: 'row', alignItems: 'center' },
  netWorthItem: { flex: 1 },
  netWorthItemLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginBottom: 2 },
  netWorthItemValue: { color: '#fff', fontSize: 16, fontWeight: '600' },
  netWorthDivider: {
    width: 1,
    height: 32,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginHorizontal: 16,
  },
  periodRow: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  periodBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  periodLabel: { fontSize: 13, fontWeight: '600' },
  incExpRow: { flexDirection: 'row', marginBottom: 24 },
  incExpCard: { borderRadius: 16, padding: 16 },
  incExpLabel: { fontSize: 12, fontWeight: '500', marginBottom: 4 },
  incExpValue: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  sectionTitle: { fontSize: 16, fontWeight: '600', marginBottom: 12 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  catScroll: { marginHorizontal: -20, paddingHorizontal: 20, marginBottom: 24 },
  catCard: {
    width: 90,
    height: 120,
    borderRadius: 16,
    borderWidth: 1,
    marginRight: 10,
    padding: 10,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  catBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    opacity: 0.25,
  },
  catPct: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  catLabel: { fontSize: 11, marginBottom: 2 },
  catAmount: { fontSize: 12, fontWeight: '600' },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
  },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  txList: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  txRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  txEmoji: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  txInfo: { flex: 1 },
  txLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  txCategory: { fontSize: 12 },
  txAmount: { fontSize: 15, fontWeight: '600' },
});
