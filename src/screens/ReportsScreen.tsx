import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  StatusBar,
  Share,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { CategoryIcon } from '../components/CategoryIcon';
import { BarChart2, Download } from 'lucide-react-native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { transactions, categories, accounts } from '../db/schema';
import { eq, and, gte, lte, isNull } from 'drizzle-orm';

type ReportRange = 'Monthly' | 'Yearly';

type MonthSummary = {
  label: string;
  income: number;
  expense: number;
  net: number;
};

type CatSummary = {
  name: string;
  emoji: string;
  color: string;
  amount: number;
};

function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

export default function ReportsScreen() {
  const t = useTheme();
  const [range, setRange] = useState<ReportRange>('Monthly');
  const [loading, setLoading] = useState(true);

  const [allMonthlySummaries, setAllMonthlySummaries] = useState<MonthSummary[]>([]);
  const [topCategories, setTopCategories] = useState<CatSummary[]>([]);
  const [ytdIncome, setYtdIncome] = useState(0);
  const [ytdExpense, setYtdExpense] = useState(0);
  const [isExporting, setIsExporting] = useState(false);

  // ---------------------------------------------------------------------------
  // Load
  // ---------------------------------------------------------------------------
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const db = getDb();
      const now = new Date();

      // Fetch all transactions for the current calendar year
      const yearStart = new Date(now.getFullYear(), 0, 1);
      const yearEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

      const txRows = await db
        .select({
          type: transactions.type,
          amount: transactions.amount,
          date: transactions.date,
          categoryId: transactions.categoryId,
          catName: categories.name,
          catEmoji: categories.emoji,
          catColor: categories.color,
        })
        .from(transactions)
        .leftJoin(categories, eq(transactions.categoryId, categories.id))
        .where(and(
          gte(transactions.date, yearStart),
          lte(transactions.date, yearEnd),
          isNull(transactions.custodyPersonId),
          isNull(transactions.tripId),
        ));

      // Build one bucket per month (0 = Jan, up to current month)
      const currentMonth = now.getMonth();
      const incomeBuckets = new Array(currentMonth + 1).fill(0);
      const expenseBuckets = new Array(currentMonth + 1).fill(0);
      const catMap = new Map<string, CatSummary>();

      for (const tx of txRows) {
        if (tx.type === 'transfer') continue;
        const txDate = tx.date instanceof Date ? tx.date : new Date(tx.date as any);
        const m = txDate.getMonth();
        if (m < 0 || m > currentMonth) continue;

        if (tx.type === 'income') {
          incomeBuckets[m] += tx.amount;
        } else if (tx.type === 'expense') {
          expenseBuckets[m] += tx.amount;

          // Accumulate category totals for full year
          const key = tx.categoryId ?? '__none__';
          const prev = catMap.get(key);
          if (prev) {
            prev.amount += tx.amount;
          } else {
            catMap.set(key, {
              name: tx.catName ?? 'Uncategorized',
              emoji: tx.catEmoji ?? '✦',
              color: tx.catColor ?? Colors.primary,
              amount: tx.amount,
            });
          }
        }
      }

      // Build month summary array
      const summaries: MonthSummary[] = [];
      for (let m = 0; m <= currentMonth; m++) {
        const d = new Date(now.getFullYear(), m, 1);
        const label = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
        summaries.push({
          label,
          income: incomeBuckets[m],
          expense: expenseBuckets[m],
          net: incomeBuckets[m] - expenseBuckets[m],
        });
      }

      const ytdIn = summaries.reduce((s, r) => s + r.income, 0);
      const ytdEx = summaries.reduce((s, r) => s + r.expense, 0);

      const topCats = Array.from(catMap.values())
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5);

      setAllMonthlySummaries(summaries);
      setTopCategories(topCats);
      setYtdIncome(ytdIn);
      setYtdExpense(ytdEx);
    } catch (_e) {
      // silently fail — screen shows empty state
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  async function exportCsv() {
    setIsExporting(true);
    try {
      const db = getDb();
      const now = new Date();
      const yearStart = new Date(now.getFullYear(), 0, 1);
      const rows = await db
        .select({
          date: transactions.date,
          type: transactions.type,
          amount: transactions.amount,
          notes: transactions.notes,
          tags: transactions.tags,
          catName: categories.name,
          accName: accounts.name,
        })
        .from(transactions)
        .leftJoin(categories, eq(transactions.categoryId, categories.id))
        .leftJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(and(
          gte(transactions.date, yearStart),
          lte(transactions.date, now),
          isNull(transactions.custodyPersonId),
          isNull(transactions.tripId),
        ));

      const escape = (v: string | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = 'Date,Type,Amount,Category,Account,Notes,Tags';
      const lines = rows.map(r => {
        const d = r.date instanceof Date ? r.date : new Date(r.date as any);
        return [
          escape(d.toLocaleDateString('en-IN')),
          escape(r.type),
          String(r.amount),
          escape(r.catName),
          escape(r.accName),
          escape(r.notes),
          escape(r.tags),
        ].join(',');
      });

      await Share.share({
        title: `Flowr Transactions ${now.getFullYear()}.csv`,
        message: [header, ...lines].join('\n'),
      });
    } catch (e: any) {
      Alert.alert('Export failed', e?.message ?? 'Could not export CSV.');
    } finally {
      setIsExporting(false);
    }
  }

  // Slice summaries based on selected range
  const displaySummaries =
    range === 'Monthly'
      ? allMonthlySummaries.slice(-6)
      : allMonthlySummaries;

  const maxCat = topCategories.length > 0 ? topCategories[0].amount : 1;
  const ytdSaved = ytdIncome - ytdExpense;
  const currentYear = new Date().getFullYear();

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Reports</Text>
        <TouchableOpacity
          style={[styles.exportBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={exportCsv}
          disabled={isExporting}
        >
          <Download color={Colors.primary} size={16} strokeWidth={2.5} />
          <Text style={[styles.exportBtnTxt, { color: Colors.primary }]}>
            {isExporting ? 'Exporting…' : 'Export CSV'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
      {/* Range Selector */}
      <View style={[styles.rangeRow, { backgroundColor: t.surface }]}>
        {(['Monthly', 'Yearly'] as ReportRange[]).map((r) => (
          <TouchableOpacity
            key={r}
            style={[styles.rangeBtn, range === r && { backgroundColor: Colors.primary }]}
            onPress={() => setRange(r)}
          >
            <Text style={[styles.rangeLabel, { color: range === r ? '#fff' : t.textSecondary }]}>
              {r === 'Monthly' ? 'Last 6 Months' : 'This Year'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={{ alignItems: 'center', paddingVertical: 60 }}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : (
        <>
          {/* YTD Summary */}
          <View style={[styles.ytdCard, { backgroundColor: Colors.primary }]}>
            <Text style={styles.ytdTitle}>{currentYear} Year-to-Date</Text>
            <View style={styles.ytdRow}>
              <View style={styles.ytdItem}>
                <Text style={styles.ytdLabel}>Income</Text>
                <Text style={styles.ytdValue}>{fmt(ytdIncome)}</Text>
              </View>
              <View style={styles.ytdDivider} />
              <View style={styles.ytdItem}>
                <Text style={styles.ytdLabel}>Expenses</Text>
                <Text style={styles.ytdValue}>{fmt(ytdExpense)}</Text>
              </View>
              <View style={styles.ytdDivider} />
              <View style={styles.ytdItem}>
                <Text style={styles.ytdLabel}>Saved</Text>
                <Text style={[styles.ytdValue, { fontWeight: '800' }]}>
                  {ytdSaved >= 0 ? fmt(ytdSaved) : `-${fmt(Math.abs(ytdSaved))}`}
                </Text>
              </View>
            </View>
          </View>

          {/* Monthly Summary Table */}
          <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>
            {range === 'Monthly' ? 'Last 6 Months' : `${currentYear} Monthly Breakdown`}
          </Text>

          {displaySummaries.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <BarChart2 color={t.textMuted} size={32} style={{ marginBottom: 10 }} />
              <Text style={[styles.emptyText, { color: t.textMuted }]}>
                No transaction data yet.{'\n'}Add some transactions to see your report.
              </Text>
            </View>
          ) : (
            <View style={[styles.tableCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <View style={[styles.tableHeader, { borderBottomColor: t.border }]}>
                <Text style={[styles.thCell, { color: t.textMuted, flex: 1.4 }]}>Month</Text>
                <Text style={[styles.thCell, { color: t.textMuted }]}>Income</Text>
                <Text style={[styles.thCell, { color: t.textMuted }]}>Expense</Text>
                <Text style={[styles.thCell, { color: t.textMuted, textAlign: 'right' }]}>Net</Text>
              </View>
              {displaySummaries.map((row, i) => (
                <View
                  key={row.label}
                  style={[
                    styles.tableRow,
                    i < displaySummaries.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
                  ]}
                >
                  <Text style={[styles.tdCell, { color: t.textSecondary, flex: 1.4 }]}>{row.label}</Text>
                  <Text style={[styles.tdCell, { color: Colors.income }]}>
                    {row.income > 0 ? fmt(row.income) : '—'}
                  </Text>
                  <Text style={[styles.tdCell, { color: Colors.expense }]}>
                    {row.expense > 0 ? fmt(row.expense) : '—'}
                  </Text>
                  <Text
                    style={[
                      styles.tdCell,
                      {
                        color: row.net >= 0 ? Colors.income : Colors.expense,
                        textAlign: 'right',
                        fontWeight: '600',
                      },
                    ]}
                  >
                    {row.income === 0 && row.expense === 0
                      ? '—'
                      : row.net >= 0
                      ? fmt(row.net)
                      : `-${fmt(Math.abs(row.net))}`}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* Top Spend Categories */}
          <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>
            Top Expense Categories ({currentYear})
          </Text>

          {topCategories.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <Text style={[styles.emptyText, { color: t.textMuted }]}>No expense data yet.</Text>
            </View>
          ) : (
            <View style={[styles.catCard, { backgroundColor: t.card, borderColor: t.border }]}>
              {topCategories.map((cat, i) => {
                const barPct = maxCat > 0 ? (cat.amount / maxCat) * 100 : 0;
                return (
                  <View
                    key={cat.name + i}
                    style={[
                      styles.catRow,
                      i < topCategories.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
                    ]}
                  >
                    <CategoryIcon name={cat.emoji} size={20} color={Colors.primary} style={{ marginRight: 12 }} />
                    <View style={{ flex: 1 }}>
                      <View style={styles.catLabelRow}>
                        <Text style={[styles.catLabel, { color: t.text }]}>{cat.name}</Text>
                        <Text style={[styles.catAmount, { color: t.textSecondary }]}>{fmt(cat.amount)}</Text>
                      </View>
                      <View style={[styles.barBg, { backgroundColor: t.surface }]}>
                        <View
                          style={[
                            styles.barFill,
                            { width: `${barPct}%`, backgroundColor: cat.color || Colors.primary },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </>
      )}

      <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  exportBtnTxt: { fontSize: 13, fontWeight: '600' },
  scroll: { padding: 20 },
  rangeRow: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 20 },
  rangeBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  rangeLabel: { fontSize: 13, fontWeight: '600' },
  ytdCard: { borderRadius: 20, padding: 20, marginBottom: 24 },
  ytdTitle: { color: 'rgba(255,255,255,0.7)', fontSize: 12, marginBottom: 12 },
  ytdRow: { flexDirection: 'row', alignItems: 'center' },
  ytdItem: { flex: 1, alignItems: 'center' },
  ytdLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, marginBottom: 4 },
  ytdValue: { color: '#fff', fontSize: 18, fontWeight: '700' },
  ytdDivider: { width: 1, height: 40, backgroundColor: 'rgba(255,255,255,0.2)' },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    marginBottom: 24,
  },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  tableCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 24 },
  tableHeader: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  thCell: { flex: 1, fontSize: 11, fontWeight: '600' },
  tableRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 12 },
  tdCell: { flex: 1, fontSize: 13 },
  catCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 20 },
  catRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  catLabelRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  catLabel: { fontSize: 13, fontWeight: '500' },
  catAmount: { fontSize: 13 },
  barBg: { height: 4, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 2 },
});
