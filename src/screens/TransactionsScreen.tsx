import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories } from '../db/schema';
import { eq, and, gte, lte, desc } from 'drizzle-orm';

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs.toFixed(0)}`;
}

function fmtGroupDate(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

// Generate last 6 calendar months
function getMonths() {
  const now = new Date();
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    return {
      label: d.toLocaleString('en-IN', { month: 'short' }),
      year: d.getFullYear(),
      month: d.getMonth(),
    };
  });
}

type TxRow = {
  id: string;
  type: string;
  amount: number;
  date: Date;
  notes: string | null;
  catName: string | null;
  catEmoji: string | null;
  accName: string | null;
};

export default function TransactionsScreen() {
  const t = useTheme();
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const months = useMemo(() => getMonths(), []);
  const [selectedIdx, setSelectedIdx] = useState(5); // current month
  const [txList, setTxList] = useState<TxRow[]>([]);
  const [income, setIncome] = useState(0);
  const [expense, setExpense] = useState(0);

  const loadData = useCallback(async () => {
    const db = getDb();
    const sel = months[selectedIdx];
    const start = new Date(sel.year, sel.month, 1);
    const end = new Date(sel.year, sel.month + 1, 0, 23, 59, 59);

    const rows = await db
      .select({
        id: transactions.id,
        type: transactions.type,
        amount: transactions.amount,
        date: transactions.date,
        notes: transactions.notes,
        catName: categories.name,
        catEmoji: categories.emoji,
        accName: accounts.name,
      })
      .from(transactions)
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(and(gte(transactions.date, start), lte(transactions.date, end)))
      .orderBy(desc(transactions.date));

    setTxList(rows as TxRow[]);
    setIncome(rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0));
    setExpense(rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0));
  }, [selectedIdx, months]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  // Filter by search query
  const filtered = search.trim()
    ? txList.filter(
        (tx) =>
          (tx.catName ?? '').toLowerCase().includes(search.toLowerCase()) ||
          (tx.notes ?? '').toLowerCase().includes(search.toLowerCase()) ||
          (tx.accName ?? '').toLowerCase().includes(search.toLowerCase()),
      )
    : txList;

  // Group by date
  const groups = useMemo(() => {
    const map = new Map<string, TxRow[]>();
    for (const tx of filtered) {
      const key = tx.date.toDateString();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(tx);
    }
    return Array.from(map.entries()).map(([key, items]) => ({
      date: new Date(key),
      label: fmtGroupDate(new Date(key)),
      items,
    }));
  }, [filtered]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Transactions</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={() => {
              setShowSearch(!showSearch);
              if (showSearch) setSearch('');
            }}
          >
            <Text style={{ fontSize: 16 }}>🔍</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Search Bar */}
      {showSearch && (
        <View
          style={[styles.searchBar, { backgroundColor: t.card, borderColor: t.border }]}
        >
          <Text style={{ fontSize: 16, marginRight: 8 }}>🔍</Text>
          <TextInput
            style={[styles.searchInput, { color: t.text }]}
            placeholder="Search by category, note, account…"
            placeholderTextColor={t.textMuted}
            value={search}
            onChangeText={setSearch}
            autoFocus
          />
        </View>
      )}

      {/* Month selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.monthScroll}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {months.map((m, i) => (
          <TouchableOpacity
            key={`${m.year}-${m.month}`}
            style={[
              styles.monthChip,
              {
                backgroundColor: i === selectedIdx ? Colors.primary : t.card,
                borderColor: i === selectedIdx ? Colors.primary : t.border,
              },
            ]}
            onPress={() => setSelectedIdx(i)}
          >
            <Text
              style={[
                styles.monthLabel,
                { color: i === selectedIdx ? '#fff' : t.textSecondary },
              ]}
            >
              {m.label} {i === selectedIdx ? m.year : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Summary strip */}
      <View style={[styles.summaryStrip, { backgroundColor: t.surface }]}>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryLabel, { color: t.textMuted }]}>Income</Text>
          <Text style={[styles.summaryValue, { color: Colors.income }]}>+{fmt(income)}</Text>
        </View>
        <View style={[styles.summaryDivider, { backgroundColor: t.border }]} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryLabel, { color: t.textMuted }]}>Expenses</Text>
          <Text style={[styles.summaryValue, { color: Colors.expense }]}>−{fmt(expense)}</Text>
        </View>
        <View style={[styles.summaryDivider, { backgroundColor: t.border }]} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryLabel, { color: t.textMuted }]}>Net</Text>
          <Text
            style={[
              styles.summaryValue,
              { color: income - expense >= 0 ? Colors.income : Colors.expense },
            ]}
          >
            {fmt(income - expense)}
          </Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {groups.length === 0 ? (
          <View style={styles.empty}>
            <Text style={{ fontSize: 40, marginBottom: 12 }}>📭</Text>
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No transactions for this month.
            </Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.date.toDateString()} style={styles.group}>
              <Text style={[styles.groupDate, { color: t.textMuted }]}>{group.label}</Text>
              <View
                style={[styles.groupList, { backgroundColor: t.card, borderColor: t.border }]}
              >
                {group.items.map((tx, i) => (
                  <TouchableOpacity
                    key={tx.id}
                    style={[
                      styles.txRow,
                      i < group.items.length - 1 && {
                        borderBottomWidth: 1,
                        borderBottomColor: t.border,
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.txEmoji, { backgroundColor: t.surface }]}>
                      <Text style={{ fontSize: 18 }}>{tx.catEmoji ?? '💰'}</Text>
                    </View>
                    <View style={styles.txInfo}>
                      <Text style={[styles.txLabel, { color: t.text }]}>
                        {tx.catName ?? (tx.type === 'transfer' ? 'Transfer' : 'Uncategorized')}
                      </Text>
                      <Text style={[styles.txMeta, { color: t.textMuted }]}>
                        {tx.accName ?? '—'}
                        {tx.notes ? '  ·  ' + tx.notes : ''}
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
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))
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
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  headerActions: { flexDirection: 'row' },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 15 },
  monthScroll: { marginBottom: 12 },
  monthChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
    borderWidth: 1,
  },
  monthLabel: { fontSize: 13, fontWeight: '500' },
  summaryStrip: {
    flexDirection: 'row',
    marginHorizontal: 20,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, marginBottom: 3 },
  summaryValue: { fontSize: 15, fontWeight: '700' },
  summaryDivider: { width: 1, marginVertical: 4 },
  scroll: { paddingHorizontal: 20 },
  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyText: { fontSize: 14, textAlign: 'center' },
  group: { marginBottom: 20 },
  groupDate: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  groupList: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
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
  txMeta: { fontSize: 12 },
  txAmount: { fontSize: 15, fontWeight: '600' },
});
