import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories } from '../db/schema';
import { eq, and, gte, lte, desc } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { TabParamList } from '../navigation/types';

type Nav = BottomTabNavigationProp<TabParamList>;
type FilterType = 'all' | 'income' | 'expense' | 'transfer';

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
  tags: string | null;
  catName: string | null;
  catEmoji: string | null;
  accName: string | null;
  accountId: string;
  categoryId: string | null;
  toAccountId: string | null;
};

export default function TransactionsScreen() {
  const t = useTheme();
  const navigation = useNavigation<Nav>();
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [filterType, setFilterType] = useState<FilterType>('all');
  const months = useMemo(() => getMonths(), []);
  const [selectedIdx, setSelectedIdx] = useState(5);
  const [txList, setTxList] = useState<TxRow[]>([]);
  const [income, setIncome] = useState(0);
  const [expense, setExpense] = useState(0);
  // Map of toAccountId → account name for transfer display
  const [accNameMap, setAccNameMap] = useState<Map<string, string>>(new Map());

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
        tags: transactions.tags,
        catName: categories.name,
        catEmoji: categories.emoji,
        accName: accounts.name,
        accountId: transactions.accountId,
        categoryId: transactions.categoryId,
        toAccountId: transactions.toAccountId,
      })
      .from(transactions)
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(and(gte(transactions.date, start), lte(transactions.date, end)))
      .orderBy(desc(transactions.date));

    setTxList(rows as TxRow[]);
    setIncome(rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0));
    setExpense(rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0));

    // Build a map of accountId → name for toAccountId lookups
    const allAccs = await db.select({ id: accounts.id, name: accounts.name }).from(accounts);
    setAccNameMap(new Map(allAccs.map((a) => [a.id, a.name])));
  }, [selectedIdx, months]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const deleteTx = useCallback(async (tx: TxRow) => {
    Alert.alert('Delete Transaction', 'Delete this transaction? The account balance will be reversed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const db = getDb();
          const now = new Date();
          // Reverse balance
          if (tx.type === 'expense') {
            await db
              .update(accounts)
              .set({ balance: sql`balance + ${tx.amount}`, updatedAt: now })
              .where(eq(accounts.id, tx.accountId));
          } else if (tx.type === 'income') {
            await db
              .update(accounts)
              .set({ balance: sql`balance - ${tx.amount}`, updatedAt: now })
              .where(eq(accounts.id, tx.accountId));
          } else if (tx.type === 'transfer' && tx.toAccountId) {
            await db
              .update(accounts)
              .set({ balance: sql`balance + ${tx.amount}`, updatedAt: now })
              .where(eq(accounts.id, tx.accountId));
            await db
              .update(accounts)
              .set({ balance: sql`balance - ${tx.amount}`, updatedAt: now })
              .where(eq(accounts.id, tx.toAccountId));
          }
          await db.delete(transactions).where(eq(transactions.id, tx.id));
          loadData();
        },
      },
    ]);
  }, [loadData]);

  const openEdit = useCallback((tx: TxRow) => {
    navigation.navigate('AddTransaction', {
      edit: {
        id: tx.id,
        type: tx.type,
        amount: tx.amount,
        accountId: tx.accountId,
        toAccountId: tx.toAccountId,
        categoryId: tx.categoryId,
        date: tx.date.getTime(),
        notes: tx.notes,
        tags: tx.tags,
      },
    });
  }, [navigation]);

  const filtered = useMemo(() => {
    let list = txList;
    if (filterType !== 'all') {
      list = list.filter((tx) => tx.type === filterType);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (tx) =>
          (tx.catName ?? '').toLowerCase().includes(q) ||
          (tx.notes ?? '').toLowerCase().includes(q) ||
          (tx.accName ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [txList, filterType, search]);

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

  const FILTERS: { key: FilterType; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'income', label: 'Income' },
    { key: 'expense', label: 'Expense' },
    { key: 'transfer', label: 'Transfer' },
  ];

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
        <View style={[styles.searchBar, { backgroundColor: t.card, borderColor: t.border }]}>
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

      {/* Filter bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[
              styles.filterChip,
              {
                backgroundColor: filterType === f.key ? Colors.primary : t.card,
                borderColor: filterType === f.key ? Colors.primary : t.border,
              },
            ]}
            onPress={() => setFilterType(f.key)}
          >
            <Text
              style={[
                styles.filterLabel,
                { color: filterType === f.key ? '#fff' : t.textSecondary },
              ]}
            >
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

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
                {group.items.map((tx, i) => {
                  const isTransfer = tx.type === 'transfer';
                  const amountColor = isTransfer
                    ? Colors.primary
                    : tx.type === 'income'
                    ? Colors.income
                    : Colors.expense;
                  const toAccName = tx.toAccountId ? accNameMap.get(tx.toAccountId) : null;
                  const label = isTransfer
                    ? 'Transfer'
                    : tx.catName ?? (tx.type === 'income' ? 'Income' : 'Uncategorized');
                  const emoji = isTransfer ? '⇄' : tx.catEmoji ?? '💰';
                  const metaLine = isTransfer
                    ? `${tx.accName ?? '—'} → ${toAccName ?? '—'}`
                    : `${tx.accName ?? '—'}${tx.notes ? '  ·  ' + tx.notes : ''}`;

                  return (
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
                      onPress={() => openEdit(tx)}
                      onLongPress={() => deleteTx(tx)}
                    >
                      <View style={[styles.txEmoji, { backgroundColor: t.surface }]}>
                        <Text style={{ fontSize: 18 }}>{emoji}</Text>
                      </View>
                      <View style={styles.txInfo}>
                        <Text style={[styles.txLabel, { color: t.text }]}>{label}</Text>
                        <Text style={[styles.txMeta, { color: t.textMuted }]}>{metaLine}</Text>
                      </View>
                      <Text style={[styles.txAmount, { color: amountColor }]}>
                        {isTransfer ? '⇄ ' : tx.type === 'income' ? '+' : '−'}
                        {fmt(tx.amount)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))
        )}
        <Text style={[styles.hint, { color: t.textMuted }]}>Tap to edit · Hold to delete</Text>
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
    marginBottom: 12,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, marginBottom: 3 },
  summaryValue: { fontSize: 15, fontWeight: '700' },
  summaryDivider: { width: 1, marginVertical: 4 },
  filterScroll: { marginBottom: 14 },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    marginRight: 8,
    borderWidth: 1,
  },
  filterLabel: { fontSize: 13, fontWeight: '500' },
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
  hint: { fontSize: 11, textAlign: 'center', marginBottom: 12 },
});
