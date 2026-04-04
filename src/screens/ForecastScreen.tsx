import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { TrendingUp, TrendingDown, FileText } from 'lucide-react-native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { recurring, emis, accounts } from '../db/schema';
import type { Recurring, Emi } from '../db/schema';
import { eq } from 'drizzle-orm';

type Period = 'Monthly' | 'Yearly';

type MonthRow = {
  label: string; // e.g. "Apr 2026"
  year: number;
  month: number; // 0-11
  inflow: number;
  outflow: number;
  netChange: number;
  balance: number;
  emiItems: string[];
  recurItems: string[];
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs.toFixed(0)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(year: number, month: number): string {
  return `${MONTHS[month]} ${year}`;
}

// Returns the number of times a recurring rule fires within a given month.
// daily  → every active day in the month
// weekly → every occurrence of the rule's start day-of-week in the month
// monthly → exactly 1
// custom → floor(days_in_active_range / intervalDays), min 1
function recurringFireCountInMonth(rule: Recurring, year: number, month: number): number {
  if (!rule.isActive) return 0;

  const startDate = rule.startDate instanceof Date ? rule.startDate : new Date(rule.startDate as any);
  const endDate = rule.endDate
    ? (rule.endDate instanceof Date ? rule.endDate : new Date(rule.endDate as any))
    : null;

  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);

  if (startDate > monthEnd) return 0;
  if (endDate && endDate < monthStart) return 0;

  // Clamp to the active window inside this month
  const effectiveStart = startDate > monthStart ? startDate : monthStart;
  const effectiveEnd   = endDate && endDate < monthEnd ? endDate : monthEnd;

  const msPerDay = 86_400_000;
  const daysInRange = Math.floor((effectiveEnd.getTime() - effectiveStart.getTime()) / msPerDay) + 1;

  switch (rule.frequency) {
    case 'daily':
      return daysInRange;

    case 'weekly': {
      // Count occurrences of the same day-of-week as startDate within the effective range
      const targetDow = startDate.getDay();
      const cursor = new Date(effectiveStart);
      const daysUntilFirst = (targetDow - cursor.getDay() + 7) % 7;
      cursor.setDate(cursor.getDate() + daysUntilFirst);
      let count = 0;
      while (cursor <= effectiveEnd) {
        count++;
        cursor.setDate(cursor.getDate() + 7);
      }
      return count;
    }

    case 'monthly':
      return 1;

    case 'custom': {
      const interval = rule.intervalDays ?? 30;
      return interval > 0 ? Math.max(1, Math.floor(daysInRange / interval)) : 1;
    }
  }

  return 1;
}

// Is this EMI active in this month?
function emiActiveInMonth(emi: Emi, year: number, month: number, paidSoFar: number): boolean {
  if (emi.isSettled) return false;
  const startDate = new Date(emi.startDate);
  const endDate = new Date(emi.endDate);
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);

  if (startDate > monthEnd) return false;
  if (endDate < monthStart) return false;

  // Count how many months from start to this month
  const monthsFromStart =
    (year - startDate.getFullYear()) * 12 + (month - startDate.getMonth());
  return monthsFromStart >= 0 && monthsFromStart < emi.totalInstallments;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export default function ForecastScreen() {
  const t = useTheme();
  const [period, setPeriod] = useState<Period>('Monthly');
  const [recurringList, setRecurringList] = useState<Recurring[]>([]);
  const [emiList, setEmiList] = useState<Emi[]>([]);
  const [currentBalance, setCurrentBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Load
  // ---------------------------------------------------------------------------
  const loadData = useCallback(async () => {
    setLoading(true);
    const db = getDb();
    const [rList, eList, accs] = await Promise.all([
      db.select().from(recurring),
      db.select().from(emis),
      db.select({ balance: accounts.balance, isExcluded: accounts.isExcluded, isArchived: accounts.isArchived }).from(accounts),
    ]);
    setRecurringList(rList);
    setEmiList(eList);

    // Current balance = sum of non-excluded, non-archived accounts
    const balance = accs
      .filter((a) => !a.isArchived && !a.isExcluded)
      .reduce((s, a) => s + a.balance, 0);
    setCurrentBalance(balance);
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  // ---------------------------------------------------------------------------
  // Generate forecast
  // ---------------------------------------------------------------------------
  const now = new Date();
  const forecastMonths = 24;

  const activeRecurring = recurringList.filter((r) => r.isActive);
  const activeEmis = emiList.filter((e) => !e.isSettled);

  // Estimate for this current month (used in summary header)
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth();
  const monthlyRecurringInflow = activeRecurring
    .filter((r) => r.type === 'income')
    .reduce((s, r) => s + r.amount * recurringFireCountInMonth(r, thisYear, thisMonth), 0);

  const monthlyRecurringOutflow = activeRecurring
    .filter((r) => r.type === 'expense')
    .reduce((s, r) => s + r.amount * recurringFireCountInMonth(r, thisYear, thisMonth), 0);

  // Generate month rows
  let runningBalance = currentBalance;
  const monthRows: MonthRow[] = [];

  // Track EMI paid installments as we simulate forward
  const emiPaidMap: Record<string, number> = {};
  emiList.forEach((e) => { emiPaidMap[e.id] = e.paidInstallments; });

  for (let i = 0; i < forecastMonths; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const year = d.getFullYear();
    const month = d.getMonth();

    let inflow = 0;
    let outflow = 0;
    const recurItems: string[] = [];
    const emiItems: string[] = [];

    // Recurring — multiply amount by actual fire count for this month
    for (const rule of activeRecurring) {
      const count = recurringFireCountInMonth(rule, year, month);
      if (count > 0) {
        const totalAmount = rule.amount * count;
        if (rule.type === 'income') {
          inflow += totalAmount;
        } else {
          outflow += totalAmount;
        }
        const suffix = count > 1 ? ` ×${count}` : '';
        recurItems.push(`${rule.label} (${fmt(totalAmount)}${suffix})`);
      }
    }

    // EMIs
    for (const emi of activeEmis) {
      const paid = emiPaidMap[emi.id] ?? emi.paidInstallments;
      if (paid < emi.totalInstallments && emiActiveInMonth(emi, year, month, paid)) {
        outflow += emi.amount;
        emiItems.push(`${emi.label} (${fmt(emi.amount)})`);
        emiPaidMap[emi.id] = paid + 1;
      }
    }

    const netChange = inflow - outflow;
    runningBalance += netChange;

    monthRows.push({
      label: monthLabel(year, month),
      year,
      month,
      inflow,
      outflow,
      netChange,
      balance: runningBalance,
      emiItems,
      recurItems,
    });
  }

  // Yearly rollup
  const yearMap: Record<string, { inflow: number; outflow: number; balance: number }> = {};
  for (const row of monthRows) {
    const key = String(row.year);
    if (!yearMap[key]) yearMap[key] = { inflow: 0, outflow: 0, balance: 0 };
    yearMap[key].inflow += row.inflow;
    yearMap[key].outflow += row.outflow;
    yearMap[key].balance = row.balance; // end-of-year balance
  }
  const yearRows = Object.entries(yearMap).map(([year, v]) => ({ year, ...v }));

  // Summary for current month recurring
  const totalMonthlyCommitted = monthlyRecurringOutflow + activeEmis.reduce((s, e) => s + e.amount, 0);
  const totalMonthlyInflow = monthlyRecurringInflow;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (loading) {
    return (
      <View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg }]}>
        <ActivityIndicator color={Colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView style={[{ flex: 1, backgroundColor: t.bg }]} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      {/* Summary Banner */}
      <View style={[styles.summaryCard, { backgroundColor: Colors.primary }]}>
        <Text style={styles.summaryLabel}>Monthly Committed Outflows</Text>
        <Text style={styles.summaryAmount}>{fmt(totalMonthlyCommitted)}</Text>
        <View style={styles.summaryRow}>
          {totalMonthlyInflow > 0 && (
            <Text style={styles.summaryIncome}>Recurring income {fmt(totalMonthlyInflow)}/mo</Text>
          )}
          <Text style={styles.summaryBalance}>Current balance {fmt(currentBalance)}</Text>
        </View>
      </View>

      {/* Committed breakdown */}
      <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Committed This Month</Text>
      {activeRecurring.length === 0 && activeEmis.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[{ color: t.textMuted, fontSize: 14 }]}>
            No active recurring rules or EMIs. Add them in Recurring & EMIs.
          </Text>
        </View>
      ) : (
        <View style={[styles.committedList, { backgroundColor: t.card, borderColor: t.border }]}>
          {activeRecurring.map((r, i) => (
            <View
              key={r.id}
              style={[styles.committedRow, i < activeRecurring.length + activeEmis.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
            >
              {r.type === 'income'
                ? <TrendingUp color={Colors.income} size={16} style={{ marginRight: 10 }} />
                : <TrendingDown color={Colors.expense} size={16} style={{ marginRight: 10 }} />
              }
              <Text style={[styles.committedLabel, { color: t.text, flex: 1 }]}>{r.label}</Text>
              <Text style={[styles.committedAmount, { color: r.type === 'income' ? Colors.income : Colors.expense }]}>
                {r.type === 'income' ? '+' : '−'}{fmt(r.amount)}/mo
              </Text>
            </View>
          ))}
          {activeEmis.map((e, i) => {
            const remaining = e.totalInstallments - e.paidInstallments;
            return (
              <View
                key={e.id}
                style={[styles.committedRow, i < activeEmis.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
              >
                <FileText color={Colors.expense} size={16} style={{ marginRight: 10 }} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.committedLabel, { color: t.text }]}>{e.label}</Text>
                  <Text style={[styles.committedSub, { color: t.textMuted }]}>{remaining} installments left</Text>
                </View>
                <Text style={[styles.committedAmount, { color: Colors.expense }]}>−{fmt(e.amount)}/mo</Text>
              </View>
            );
          })}
        </View>
      )}

      {/* View toggle */}
      <View style={styles.periodRow}>
        {(['Monthly', 'Yearly'] as Period[]).map((p) => (
          <TouchableOpacity
            key={p}
            style={[styles.periodBtn, { backgroundColor: period === p ? Colors.primary : t.surface }]}
            onPress={() => setPeriod(p)}
          >
            <Text style={[styles.periodLabel, { color: period === p ? '#fff' : t.textSecondary }]}>{p}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Forecast Table */}
      <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Projected Balance (24 months)</Text>
      <View style={[styles.forecastTable, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={[styles.forecastHeader, { borderBottomColor: t.border }]}>
          <Text style={[styles.fhCell, { color: t.textMuted, flex: 1.4 }]}>Period</Text>
          <Text style={[styles.fhCell, { color: t.textMuted }]}>In</Text>
          <Text style={[styles.fhCell, { color: t.textMuted }]}>Out</Text>
          <Text style={[styles.fhCell, { color: t.textMuted, textAlign: 'right' }]}>Balance</Text>
        </View>

        {period === 'Monthly' && monthRows.map((row, i) => {
          const isExpanded = expandedMonth === row.label;
          const hasDetail = row.emiItems.length > 0 || row.recurItems.length > 0;
          return (
            <View key={row.label}>
              <TouchableOpacity
                style={[styles.forecastRow, i < monthRows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
                onPress={() => hasDetail && setExpandedMonth(isExpanded ? null : row.label)}
              >
                <Text style={[styles.fcCell, { color: t.textSecondary, flex: 1.4 }]}>{row.label}</Text>
                <Text style={[styles.fcCell, { color: Colors.income }]}>{row.inflow > 0 ? fmt(row.inflow) : '—'}</Text>
                <Text style={[styles.fcCell, { color: Colors.expense }]}>{row.outflow > 0 ? fmt(row.outflow) : '—'}</Text>
                <Text style={[styles.fcCell, { color: row.balance >= 0 ? Colors.primary : Colors.expense, textAlign: 'right', fontWeight: '600' }]}>
                  {fmt(row.balance)}
                </Text>
              </TouchableOpacity>
              {isExpanded && hasDetail && (
                <View style={[styles.expandedDetail, { backgroundColor: t.surface }]}>
                  {row.recurItems.map((item, j) => (
                    <Text key={j} style={[styles.detailItem, { color: t.textMuted }]}>• {item}</Text>
                  ))}
                  {row.emiItems.map((item, j) => (
                    <Text key={`e${j}`} style={[styles.detailItem, { color: t.textMuted }]}>📋 {item}</Text>
                  ))}
                </View>
              )}
            </View>
          );
        })}

        {period === 'Yearly' && yearRows.map((row, i) => (
          <View
            key={row.year}
            style={[styles.forecastRow, i < yearRows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
          >
            <Text style={[styles.fcCell, { color: t.textSecondary, flex: 1.4, fontWeight: '600' }]}>{row.year}</Text>
            <Text style={[styles.fcCell, { color: Colors.income }]}>{fmt(row.inflow)}</Text>
            <Text style={[styles.fcCell, { color: Colors.expense }]}>{fmt(row.outflow)}</Text>
            <Text style={[styles.fcCell, { color: row.balance >= 0 ? Colors.primary : Colors.expense, textAlign: 'right', fontWeight: '700' }]}>
              {fmt(row.balance)}
            </Text>
          </View>
        ))}
      </View>

      <Text style={[styles.disclaimer, { color: t.textMuted }]}>
        * Forecast based on active recurring rules and EMIs. Actual amounts may vary.
      </Text>

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 20 },
  summaryCard: { borderRadius: 20, padding: 24, marginBottom: 24 },
  summaryLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  summaryAmount: { color: '#fff', fontSize: 34, fontWeight: '700', letterSpacing: -1, marginBottom: 12 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 },
  summaryIncome: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
  summaryBalance: { color: '#fff', fontSize: 13, fontWeight: '600' },
  sectionTitle: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 10 },
  emptyCard: { borderRadius: 16, borderWidth: 1, padding: 20, marginBottom: 20 },
  committedList: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 24 },
  committedRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  committedLabel: { fontSize: 14, fontWeight: '500' },
  committedSub: { fontSize: 11, marginTop: 2 },
  committedAmount: { fontSize: 14, fontWeight: '600' },
  periodRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  periodBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 10 },
  periodLabel: { fontSize: 13, fontWeight: '600' },
  forecastTable: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 12 },
  forecastHeader: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  fhCell: { flex: 1, fontSize: 11, fontWeight: '700' },
  forecastRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 12 },
  fcCell: { flex: 1, fontSize: 12 },
  expandedDetail: { paddingHorizontal: 14, paddingBottom: 10 },
  detailItem: { fontSize: 12, lineHeight: 20 },
  disclaimer: { fontSize: 11, textAlign: 'center', marginBottom: 8 },
});
