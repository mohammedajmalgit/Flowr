import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
  Alert,
  Modal,
  Platform,
  ActivityIndicator,
} from 'react-native';
import DateTimePicker, { DateTimePickerChangeEvent } from '@react-native-community/datetimepicker';
import { Search, ArrowLeftRight, Check } from 'lucide-react-native';
import { CategoryIcon } from '../components/CategoryIcon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories, splits, payments } from '../db/schema';
import { eq, and, gte, lte, desc, isNull } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { TabParamList } from '../navigation/types';

type Nav = BottomTabNavigationProp<TabParamList>;
type Tab = 'day' | 'week' | 'month' | 'year' | 'period';
type FilterType = 'all' | 'income' | 'expense' | 'transfer';
type SortOrder = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

const SORT_LABELS: Record<SortOrder, string> = {
  'date-desc': 'Date ↓', 'date-asc': 'Date ↑',
  'amount-desc': 'Amt ↓', 'amount-asc': 'Amt ↑',
};
const SORT_OPTIONS: { key: SortOrder; label: string; desc: string }[] = [
  { key: 'date-desc', label: 'Date ↓', desc: 'Newest first' },
  { key: 'date-asc', label: 'Date ↑', desc: 'Oldest first' },
  { key: 'amount-desc', label: 'Amt ↓', desc: 'Highest first' },
  { key: 'amount-asc', label: 'Amt ↑', desc: 'Lowest first' },
];
const TABS: { key: Tab; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'year', label: 'Year' },
  { key: 'period', label: 'Period' },
];
const TYPE_FILTERS: { key: FilterType; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'income', label: 'Income' },
  { key: 'expense', label: 'Expense' },
  { key: 'transfer', label: 'Transfer' },
];

// ── helpers ────────────────────────────────────────────────────────────────

function startOf(d: Date): Date {
  const n = new Date(d); n.setHours(0, 0, 0, 0); return n;
}
function endOf(d: Date): Date {
  const n = new Date(d); n.setHours(23, 59, 59, 999); return n;
}
function shiftDate(d: Date, days: number): Date {
  const n = new Date(d); n.setDate(n.getDate() + days); return n;
}
function weekBounds(d: Date): { mon: Date; sun: Date } {
  const dow = d.getDay(); // 0=Sun
  const mon = new Date(d);
  mon.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1));
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return { mon, sun };
}
function getRange(tab: Tab, cursor: Date, pFrom: Date, pTo: Date): { start: Date; end: Date } | null {
  switch (tab) {
    case 'day':
      return { start: startOf(cursor), end: endOf(cursor) };
    case 'week': {
      const { mon, sun } = weekBounds(cursor);
      return { start: startOf(mon), end: endOf(sun) };
    }
    case 'month':
      return {
        start: new Date(cursor.getFullYear(), cursor.getMonth(), 1),
        end: new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59),
      };
    case 'year':
      return {
        start: new Date(cursor.getFullYear(), 0, 1),
        end: new Date(cursor.getFullYear(), 11, 31, 23, 59, 59),
      };
    case 'period': {
      const s = startOf(pFrom), e = endOf(pTo);
      return s <= e ? { start: s, end: e } : null;
    }
  }
}
function getNavLabel(tab: Tab, cursor: Date): string {
  const today = new Date();
  switch (tab) {
    case 'day': {
      if (cursor.toDateString() === today.toDateString()) return 'Today';
      const yest = shiftDate(today, -1);
      if (cursor.toDateString() === yest.toDateString()) return 'Yesterday';
      return cursor.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    }
    case 'week': {
      const { mon, sun } = weekBounds(cursor);
      const { mon: thisMon } = weekBounds(today);
      if (mon.toDateString() === thisMon.toDateString()) return 'This Week';
      const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
      return `${mon.toLocaleDateString('en-IN', opts)} – ${sun.toLocaleDateString('en-IN', opts)}`;
    }
    case 'month':
      return cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    case 'year':
      return String(cursor.getFullYear());
    case 'period':
      return '';
  }
}
function fmtShort(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}
function fmtGroupDate(date: Date): string {
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yest = shiftDate(today, -1);
  if (date.toDateString() === yest.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ── types ──────────────────────────────────────────────────────────────────

type TxRow = {
  id: string; type: string; amount: number; date: Date;
  notes: string | null; tags: string | null; receiptUri: string | null;
  catName: string | null; catEmoji: string | null; accName: string | null;
  accountId: string; categoryId: string | null; toAccountId: string | null;
};

// ── component ──────────────────────────────────────────────────────────────

export default function TransactionsScreen() {
  const t = useTheme();
  const navigation = useNavigation<Nav>();

  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('date-desc');

  const [activeTab, setActiveTab] = useState<Tab>('month');
  const [cursor, setCursor] = useState(() => new Date()); // reference date for day/week/month/year
  const [periodFrom, setPeriodFrom] = useState(() => {
    const d = new Date(); d.setDate(1); return d; // start of current month
  });
  const [periodTo, setPeriodTo] = useState(() => new Date());

  const [txList, setTxList] = useState<TxRow[]>([]);
  const [income, setIncome] = useState(0);
  const [expense, setExpense] = useState(0);
  const [accNameMap, setAccNameMap] = useState<Map<string, string>>(new Map());

  const [showSortModal, setShowSortModal] = useState(false);
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);
  const [iosPeriodTemp, setIosPeriodTemp] = useState<Date>(new Date());
  const [iosPeriodField, setIosPeriodField] = useState<'from' | 'to'>('from');

  const dateRange = useMemo(
    () => getRange(activeTab, cursor, periodFrom, periodTo),
    [activeTab, cursor, periodFrom, periodTo],
  );

  const [loadError, setLoadError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!dateRange) return;
    setLoadError(false);
    setIsLoading(true);
    try {
      const db = getDb();
      const rows = await db
        .select({
          id: transactions.id, type: transactions.type, amount: transactions.amount,
          date: transactions.date, notes: transactions.notes, tags: transactions.tags,
          receiptUri: transactions.receiptUri,
          catName: categories.name, catEmoji: categories.emoji, accName: accounts.name,
          accountId: transactions.accountId, categoryId: transactions.categoryId,
          toAccountId: transactions.toAccountId,
        })
        .from(transactions)
        .leftJoin(categories, eq(transactions.categoryId, categories.id))
        .leftJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(and(
          gte(transactions.date, dateRange.start),
          lte(transactions.date, dateRange.end),
          isNull(transactions.custodyPersonId),
          isNull(transactions.tripId),
        ))
        .orderBy(desc(transactions.date));

      setTxList(rows as TxRow[]);
      setIncome(rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0));
      setExpense(rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0));

      const allAccs = await db.select({ id: accounts.id, name: accounts.name }).from(accounts);
      setAccNameMap(new Map(allAccs.map((a) => [a.id, a.name])));
    } catch (_e) {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [dateRange]);

  // Reload when date range changes OR when screen regains focus
  useEffect(() => { loadData(); }, [loadData]);
  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  function navigate(dir: -1 | 1) {
    setCursor((prev) => {
      const d = new Date(prev);
      switch (activeTab) {
        case 'day': d.setDate(d.getDate() + dir); break;
        case 'week': d.setDate(d.getDate() + dir * 7); break;
        case 'month': d.setMonth(d.getMonth() + dir); break;
        case 'year': d.setFullYear(d.getFullYear() + dir); break;
      }
      return d;
    });
  }

  function applyPreset(months: number) {
    const to = new Date();
    const from = new Date();
    from.setMonth(from.getMonth() - months);
    setPeriodFrom(from);
    setPeriodTo(to);
  }

  function openPeriodPicker(field: 'from' | 'to') {
    if (Platform.OS === 'ios') {
      setIosPeriodField(field);
      setIosPeriodTemp(field === 'from' ? periodFrom : periodTo);
      if (field === 'from') setShowFromPicker(true);
      else setShowToPicker(true);
    } else {
      if (field === 'from') setShowFromPicker(true);
      else setShowToPicker(true);
    }
  }

  const deleteTx = useCallback(async (tx: TxRow) => {
    const db = getDb();
    // Fetch full split details to build an informative warning
    const txSplits = await db
      .select({ id: splits.id, theirShare: splits.theirShare, isSettled: splits.isSettled })
      .from(splits)
      .where(eq(splits.transactionId, tx.id));
    const splitIds = txSplits.map(s => s.id);

    let hasPayments = false;
    let totalPaid = 0;
    for (const sid of splitIds) {
      const pmts = await db.select({ amount: payments.amount }).from(payments).where(eq(payments.splitId, sid));
      if (pmts.length > 0) { hasPayments = true; }
      totalPaid += pmts.reduce((s, p) => s + p.amount, 0);
    }

    const totalOwed = txSplits.reduce((s, sp) => s + sp.theirShare, 0);
    const outstanding = Math.max(0, totalOwed - totalPaid);
    const unsettledCount = txSplits.filter(sp => !sp.isSettled).length;

    const title = 'Delete Transaction';
    let message: string;
    if (hasPayments) {
      message = `This transaction has recorded paybacks from a split. Deleting it will permanently erase that settlement history. Delete anyway?`;
    } else if (unsettledCount > 0) {
      message = `This transaction has ${unsettledCount} unsettled split${unsettledCount > 1 ? 's' : ''} with ${fmt(outstanding)} still owed. Deleting it will write off that amount. Continue?`;
    } else if (splitIds.length > 0) {
      message = 'This transaction has a split attached. Deleting it will also remove the split record. Continue?';
    } else {
      message = 'Delete this transaction? The account balance will be reversed.';
    }

    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const now = new Date();
          if (tx.type === 'expense') {
            await db.update(accounts).set({ balance: sql`balance + ${tx.amount}`, updatedAt: now }).where(eq(accounts.id, tx.accountId));
          } else if (tx.type === 'income') {
            await db.update(accounts).set({ balance: sql`balance - ${tx.amount}`, updatedAt: now }).where(eq(accounts.id, tx.accountId));
          } else if (tx.type === 'transfer' && tx.toAccountId) {
            await db.update(accounts).set({ balance: sql`balance + ${tx.amount}`, updatedAt: now }).where(eq(accounts.id, tx.accountId));
            await db.update(accounts).set({ balance: sql`balance - ${tx.amount}`, updatedAt: now }).where(eq(accounts.id, tx.toAccountId));
          }
          // Cascade: payments → splits → transaction (FK-safe order)
          for (const sid of splitIds) {
            await db.delete(payments).where(eq(payments.splitId, sid));
          }
          if (splitIds.length > 0) await db.delete(splits).where(eq(splits.transactionId, tx.id));
          await db.delete(transactions).where(eq(transactions.id, tx.id));
          loadData();
        },
      },
    ]);
  }, [loadData]);

  const openEdit = useCallback((tx: TxRow) => {
    navigation.navigate('AddTransaction', {
      edit: {
        id: tx.id, type: tx.type, amount: tx.amount,
        accountId: tx.accountId, toAccountId: tx.toAccountId,
        categoryId: tx.categoryId, date: tx.date.getTime(),
        notes: tx.notes, tags: tx.tags, receiptUri: tx.receiptUri ?? null,
      },
    });
  }, [navigation]);

  const filtered = useMemo(() => {
    let list = txList;
    if (filterType !== 'all') list = list.filter((tx) => tx.type === filterType);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (tx) =>
          (tx.catName ?? '').toLowerCase().includes(q) ||
          (tx.notes ?? '').toLowerCase().includes(q) ||
          (tx.accName ?? '').toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      switch (sortOrder) {
        case 'date-desc': return b.date.getTime() - a.date.getTime();
        case 'date-asc': return a.date.getTime() - b.date.getTime();
        case 'amount-desc': return b.amount - a.amount;
        case 'amount-asc': return a.amount - b.amount;
      }
    });
  }, [txList, filterType, search, sortOrder]);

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

  // ── render ──────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Transactions</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.neuBg, borderColor: t.border, shadowColor: t.neuShadowColor }]}
            onPress={() => setShowSortModal(true)}
          >
            <Text style={[styles.sortLabel, { color: t.textSecondary }]}>{SORT_LABELS[sortOrder]}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.neuBg, borderColor: t.border, shadowColor: t.neuShadowColor }]}
            onPress={() => { setShowSearch(!showSearch); if (showSearch) setSearch(''); }}
          >
            <Search color={t.text} size={18} strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>

      {loadError && (
        <TouchableOpacity
          style={[styles.errorBanner, { backgroundColor: Colors.expenseDim, borderColor: Colors.expense }]}
          onPress={loadData}
        >
          <Text style={{ color: Colors.expense, fontSize: 13, fontWeight: '600' }}>
            Failed to load transactions — tap to retry
          </Text>
        </TouchableOpacity>
      )}

      {/* Search bar */}
      {showSearch && (
        <View style={[styles.searchBar, { backgroundColor: t.neuBg, borderColor: t.border, shadowColor: t.neuShadowColor }]}>
          <Search color={t.textMuted} size={16} strokeWidth={2} style={{ marginRight: 8 }} />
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

      {/* Tab row */}
      <View style={[styles.tabRow, { backgroundColor: t.neuBg, borderColor: t.border, shadowColor: t.neuShadowColor }]}>
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabItem, active && { backgroundColor: Colors.primary, borderRadius: 10 }]}
              onPress={() => setActiveTab(tab.key)}
              disabled={isLoading}
            >
              <Text style={[styles.tabLabel, { color: active ? '#fff' : t.textSecondary }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Nav row (Day / Week / Month / Year) */}
      {activeTab !== 'period' ? (
        <View style={styles.navRow}>
          <TouchableOpacity style={styles.navArrow} onPress={() => navigate(-1)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} disabled={isLoading}>
            <Text style={[styles.navArrowText, { color: t.text }]}>‹</Text>
          </TouchableOpacity>
          <Text style={[styles.navLabel, { color: t.text }]} numberOfLines={1}>
            {getNavLabel(activeTab, cursor)}
          </Text>
          <TouchableOpacity style={styles.navArrow} onPress={() => navigate(1)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} disabled={isLoading}>
            <Text style={[styles.navArrowText, { color: t.text }]}>›</Text>
          </TouchableOpacity>
        </View>
      ) : (
        /* Period picker */
        <View style={[styles.periodPicker, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}>
          <View style={styles.periodDateRow}>
            {(['from', 'to'] as const).map((field, fi) => {
              const date = field === 'from' ? periodFrom : periodTo;
              const setDate = field === 'from' ? setPeriodFrom : setPeriodTo;
              return (
                <React.Fragment key={field}>
                  {fi === 1 && <Text style={[styles.periodSep, { color: t.textMuted }]}>–</Text>}
                  <View style={styles.periodDateBox}>
                    <Text style={[styles.periodDateLabel, { color: t.textMuted }]}>
                      {field === 'from' ? 'From' : 'To'}
                    </Text>
                    <View style={styles.periodDateControl}>
                      <TouchableOpacity onPress={() => setDate(shiftDate(date, -1))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} disabled={isLoading}>
                        <Text style={[styles.periodArrow, { color: t.text }]}>‹</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={{ flex: 1 }} onPress={() => openPeriodPicker(field)} disabled={isLoading}>
                        <Text style={[styles.periodDateValue, { color: t.text }]} numberOfLines={1}>
                          {fmtShort(date)}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setDate(shiftDate(date, 1))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} disabled={isLoading}>
                        <Text style={[styles.periodArrow, { color: t.text }]}>›</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </React.Fragment>
              );
            })}
          </View>

          {/* Presets */}
          <View style={styles.presetRow}>
            {([{ label: 'Last 3 Months', months: 3 }, { label: 'Last 6 Months', months: 6 }, { label: 'Last 1 Year', months: 12 }] as const).map((p) => (
              <TouchableOpacity
                key={p.months}
                style={[styles.presetChip, { borderColor: t.border, backgroundColor: t.surface }]}
                onPress={() => applyPreset(p.months)}
                disabled={isLoading}
              >
                <Text style={[styles.presetLabel, { color: t.textSecondary }]}>{p.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {/* Summary strip */}
      <View style={[styles.summaryStrip, { backgroundColor: t.neuBg, borderWidth: 1, borderColor: t.border, borderTopColor: t.neuHighlightColor }]}>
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
          <Text style={[styles.summaryValue, { color: income - expense >= 0 ? Colors.income : Colors.expense }]}>
            {fmt(income - expense)}
          </Text>
        </View>
      </View>

      {/* Type filter row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {TYPE_FILTERS.map((f) => (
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
            <Text style={[styles.filterLabel, { color: filterType === f.key ? '#fff' : t.textSecondary }]}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Transaction list */}
      <ScrollView style={styles.mainScroll} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {isLoading ? (
          <View style={styles.empty}>
            <ActivityIndicator color={Colors.primary} size="large" />
          </View>
        ) : groups.length === 0 ? (
          <View style={styles.empty}>
            <Text style={{ fontSize: 40, marginBottom: 12 }}>📭</Text>
            <Text style={[styles.emptyText, { color: t.textMuted }]}>No transactions for this period.</Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.date.toDateString()} style={styles.group}>
              <Text style={[styles.groupDate, { color: t.textMuted }]}>{group.label}</Text>
              <View style={[styles.groupList, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}>
                {group.items.map((tx, i) => {
                  const isTransfer = tx.type === 'transfer';
                  const amountColor = isTransfer ? Colors.primary : tx.type === 'income' ? Colors.income : Colors.expense;
                  const toAccName = tx.toAccountId ? accNameMap.get(tx.toAccountId) : null;
                  const label = isTransfer ? 'Transfer' : tx.catName ?? (tx.type === 'income' ? 'Income' : 'Uncategorized');
                  const emoji = isTransfer ? null : tx.catEmoji ?? 'circle-dollar-sign';
                  const metaLine = isTransfer
                    ? `${tx.accName ?? '—'} → ${toAccName ?? '—'}`
                    : `${tx.accName ?? '—'}${tx.notes ? '  ·  ' + tx.notes : ''}`;

                  return (
                    <TouchableOpacity
                      key={tx.id}
                      style={[styles.txRow, i < group.items.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border }]}
                      activeOpacity={0.7}
                      onPress={() => openEdit(tx)}
                      onLongPress={() => deleteTx(tx)}
                    >
                      <View style={[styles.txEmoji, { backgroundColor: t.neuBg, shadowColor: t.neuShadowColor }]}>
                        {isTransfer
                          ? <ArrowLeftRight color={Colors.primary} size={18} strokeWidth={2} />
                          : <CategoryIcon name={emoji!} size={18} color={Colors.primary} />
                        }
                      </View>
                      <View style={styles.txInfo}>
                        <Text style={[styles.txLabel, { color: t.text }]}>{label}</Text>
                        <Text style={[styles.txMeta, { color: t.textMuted }]}>{metaLine}</Text>
                      </View>
                      <Text style={[styles.txAmount, { color: amountColor }]}>
                        {tx.type === 'income' ? '+' : tx.type !== 'transfer' ? '−' : ''}{fmt(tx.amount)}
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

      {/* Period — From picker (Android) */}
      {Platform.OS === 'android' && showFromPicker && (
        <DateTimePicker
          value={periodFrom}
          mode="date"
          display="default"
          onValueChange={(_e: DateTimePickerChangeEvent, d: Date) => { setShowFromPicker(false); setPeriodFrom(d); }}
          onDismiss={() => setShowFromPicker(false)}
        />
      )}

      {/* Period — To picker (Android) */}
      {Platform.OS === 'android' && showToPicker && (
        <DateTimePicker
          value={periodTo}
          mode="date"
          display="default"
          onValueChange={(_e: DateTimePickerChangeEvent, d: Date) => { setShowToPicker(false); setPeriodTo(d); }}
          onDismiss={() => setShowToPicker(false)}
        />
      )}

      {/* Period — iOS modal picker (From) */}
      {Platform.OS === 'ios' && (
        <Modal visible={showFromPicker} transparent animationType="fade" onRequestClose={() => setShowFromPicker(false)}>
          <TouchableOpacity
            style={{ ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' } as any}
            activeOpacity={1}
            onPress={() => setShowFromPicker(false)}
          />
          <View style={[styles.iosDateSheet, { backgroundColor: t.card }]}>
            <View style={[styles.iosDateHeader, { borderBottomColor: t.border }]}>
              <View style={{ width: 60 }} />
              <Text style={{ fontSize: 16, fontWeight: '600', color: t.text }}>From Date</Text>
              <TouchableOpacity onPress={() => { setPeriodFrom(iosPeriodTemp); setShowFromPicker(false); }}>
                <Text style={{ fontSize: 15, fontWeight: '500', color: Colors.primary }}>Done</Text>
              </TouchableOpacity>
            </View>
            <DateTimePicker
              value={iosPeriodTemp}
              mode="date"
              display="spinner"
              onValueChange={(_e: DateTimePickerChangeEvent, d: Date) => { setIosPeriodTemp(d); }}
              style={{ height: 216 }}
            />
          </View>
        </Modal>
      )}

      {/* Period — iOS modal picker (To) */}
      {Platform.OS === 'ios' && (
        <Modal visible={showToPicker} transparent animationType="fade" onRequestClose={() => setShowToPicker(false)}>
          <TouchableOpacity
            style={{ ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' } as any}
            activeOpacity={1}
            onPress={() => setShowToPicker(false)}
          />
          <View style={[styles.iosDateSheet, { backgroundColor: t.card }]}>
            <View style={[styles.iosDateHeader, { borderBottomColor: t.border }]}>
              <View style={{ width: 60 }} />
              <Text style={{ fontSize: 16, fontWeight: '600', color: t.text }}>To Date</Text>
              <TouchableOpacity onPress={() => { setPeriodTo(iosPeriodTemp); setShowToPicker(false); }}>
                <Text style={{ fontSize: 15, fontWeight: '500', color: Colors.primary }}>Done</Text>
              </TouchableOpacity>
            </View>
            <DateTimePicker
              value={iosPeriodTemp}
              mode="date"
              display="spinner"
              onValueChange={(_e: DateTimePickerChangeEvent, d: Date) => { setIosPeriodTemp(d); }}
              style={{ height: 216 }}
            />
          </View>
        </Modal>
      )}

      {/* Sort Modal */}
      <Modal visible={showSortModal} transparent animationType="slide" onRequestClose={() => setShowSortModal(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowSortModal(false)}>
          <View style={[styles.sortSheet, { backgroundColor: t.card }]}>
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: t.text }]}>Sort By</Text>
            {SORT_OPTIONS.map((opt) => {
              const active = sortOrder === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.sortOptionRow, { borderBottomColor: t.border }]}
                  onPress={() => { setSortOrder(opt.key); setShowSortModal(false); }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.sortOptionLabel, { color: t.text }]}>{opt.label}</Text>
                    <Text style={[styles.sortOptionDesc, { color: t.textMuted }]}>{opt.desc}</Text>
                  </View>
                  {active && <Check color={Colors.primary} size={18} strokeWidth={2.5} />}
                </TouchableOpacity>
              );
            })}
            <View style={{ height: 20 }} />
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  errorBanner: { marginHorizontal: 20, marginBottom: 6, borderRadius: 10, borderWidth: 1, padding: 12, alignItems: 'center' },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 12,
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  headerActions: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 70, height: 30, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    shadowOffset: { width: 1, height: 1 }, shadowOpacity: 0.7, shadowRadius: 3, elevation: 2,
  },
  searchBar: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 20, marginBottom: 12,
    paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 14, borderWidth: 1,
    shadowOffset: { width: 1, height: 1 }, shadowOpacity: 0.7, shadowRadius: 3, elevation: 2,
  },
  searchInput: { flex: 1, fontSize: 15 },
  // Tabs
  tabRow: {
    flexDirection: 'row', marginHorizontal: 20, marginBottom: 10,
    borderRadius: 14, borderWidth: 1, padding: 4,
    flexShrink: 0, flexGrow: 0,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.7, shadowRadius: 4, elevation: 2,
  },
  tabItem: { flex: 1, paddingVertical: 7, alignItems: 'center' },
  tabLabel: { fontSize: 13, fontWeight: '600' },
  // Nav row
  navRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, marginBottom: 10, flexShrink: 0, flexGrow: 0,
  },
  navArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  navArrowText: { fontSize: 28, fontWeight: '300', lineHeight: 34 },
  navLabel: { fontSize: 16, fontWeight: '600', flex: 1, textAlign: 'center' },
  // Period picker
  periodPicker: {
    marginHorizontal: 20, marginBottom: 10,
    borderRadius: 16, borderWidth: 1, padding: 14,
    flexShrink: 0, flexGrow: 0,
  },
  periodDateRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  periodDateBox: { flex: 1 },
  periodDateLabel: { fontSize: 11, marginBottom: 4 },
  periodDateControl: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  periodArrow: { fontSize: 22, fontWeight: '300', lineHeight: 26, paddingHorizontal: 2 },
  periodDateValue: { flex: 1, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  periodSep: { fontSize: 18, marginHorizontal: 10, marginTop: 14 },
  iosDateSheet: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: 34,
  },
  iosDateHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  presetRow: { flexDirection: 'row', gap: 8 },
  presetChip: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: 10, borderWidth: 1 },
  presetLabel: { fontSize: 11, fontWeight: '500' },
  // Summary
  summaryStrip: {
    flexDirection: 'row', marginHorizontal: 20, borderRadius: 14,
    padding: 14, marginBottom: 10, flexShrink: 0, flexGrow: 0,
    borderTopWidth: 1.5,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, marginBottom: 3 },
  summaryValue: { fontSize: 15, fontWeight: '700' },
  summaryDivider: { width: 1, marginVertical: 4 },
  // Filter
  filterScroll: { marginBottom: 12, flexShrink: 0, flexGrow: 0 },
  filterChip: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 20, marginRight: 8, borderWidth: 1 },
  filterLabel: { fontSize: 13, fontWeight: '500' },
  sortLabel: { fontSize: 11, fontWeight: '700' },
  // List
  mainScroll: { flex: 1 },
  scroll: { paddingHorizontal: 20 },
  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyText: { fontSize: 14, textAlign: 'center' },
  group: { marginBottom: 20 },
  groupDate: { fontSize: 12, fontWeight: '500', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  groupList: {
    borderRadius: 18, borderWidth: 1, borderTopWidth: 1.5, overflow: 'hidden',
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.75, shadowRadius: 6, elevation: 3,
  },
  txRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  txEmoji: {
    width: 42, height: 42, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center', marginRight: 12,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 4, elevation: 3,
  },
  txInfo: { flex: 1 },
  txLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  txMeta: { fontSize: 12 },
  txAmount: { fontSize: 15, fontWeight: '600' },
  hint: { fontSize: 11, textAlign: 'center', marginBottom: 12 },
  // Sort modal
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sortSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 12, paddingHorizontal: 20 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#8A8AA044', alignSelf: 'center', marginBottom: 18 },
  sheetTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  sortOptionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  sortOptionLabel: { fontSize: 14, fontWeight: '600', marginBottom: 2 },
  sortOptionDesc: { fontSize: 12 },
});
