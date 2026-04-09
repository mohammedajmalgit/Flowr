import React, { useState, useCallback, useRef } from 'react';
import { View, Text, ScrollView, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, Dimensions, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { TrendingUp, TrendingDown, FileText, ChevronLeft, ChevronRight, CreditCard } from 'lucide-react-native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { recurring, emis, accounts } from '../db/schema';
import type { Recurring, Emi } from '../db/schema';
import { eq } from 'drizzle-orm';

const CARD_WIDTH = Dimensions.get('window').width - 80;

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
  ccItems: string[]; // credit card bill reminders
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 10000) return `₹${Math.round(abs / 1000)}K`;
  return `₹${Math.round(abs).toLocaleString('en-IN')}`;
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
type CcAccount = {
  id: string;
  name: string;
  balance: number; // negative = outstanding
  statementDay: number | null;
  dueDateDay: number | null;
};

export default function ForecastScreen() {
  const t = useTheme();
  const [recurringList, setRecurringList] = useState<Recurring[]>([]);
  const [emiList, setEmiList] = useState<Emi[]>([]);
  const [currentBalance, setCurrentBalance] = useState(0);
  const [ccAccounts, setCcAccounts] = useState<CcAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [cardIndex, setCardIndex] = useState(0);
  const flatRef = useRef<FlatList<MonthRow>>(null);

  // ---------------------------------------------------------------------------
  // Load
  // ---------------------------------------------------------------------------
  const loadData = useCallback(async () => {
    setLoading(true);
    const db = getDb();
    const [rList, eList, accs] = await Promise.all([
      db.select().from(recurring),
      db.select().from(emis),
      db.select({
        balance: accounts.balance,
        isExcluded: accounts.isExcluded,
        isArchived: accounts.isArchived,
        type: accounts.type,
        id: accounts.id,
        name: accounts.name,
        statementDay: accounts.statementDay,
        dueDateDay: accounts.dueDateDay,
      }).from(accounts),
    ]);
    setRecurringList(rList);
    setEmiList(eList);

    // Current balance = sum of non-excluded, non-archived accounts
    const balance = accs
      .filter((a) => !a.isArchived && !a.isExcluded)
      .reduce((s, a) => s + a.balance, 0);
    setCurrentBalance(balance);

    // Credit accounts with billing cycle info
    setCcAccounts(
      accs
        .filter((a) => !a.isArchived && a.type === 'credit' && a.balance < 0 && a.statementDay && a.dueDateDay)
        .map((a) => ({
          id: a.id,
          name: a.name,
          balance: a.balance,
          statementDay: a.statementDay,
          dueDateDay: a.dueDateDay,
        })),
    );
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  // ---------------------------------------------------------------------------
  // Generate forecast
  // ---------------------------------------------------------------------------
  const now = new Date();
  const forecastMonths = 12;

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
    const ccItems: string[] = [];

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

    // Credit card bills — reminder only (payment is a transfer, net = 0)
    for (const cc of ccAccounts) {
      if (!cc.statementDay || !cc.dueDateDay) continue;
      const outstanding = Math.abs(cc.balance);
      // The bill for a given statement close is due dueDateDay of the NEXT month
      // Statement closes on statementDay of `month`, due on dueDateDay of `month+1`
      // So the due date falls in the month AFTER statementDay
      // Check: does the due date land in this forecast month?
      // Due date month = month of (year, month, statementDay) + 1 month, on dueDateDay
      const stmtCloseDate = new Date(year, month, cc.statementDay);
      const dueDate = new Date(stmtCloseDate.getFullYear(), stmtCloseDate.getMonth() + 1, cc.dueDateDay);
      if (dueDate.getFullYear() === year && dueDate.getMonth() === month) {
        ccItems.push(`${cc.name} due ${dueDate.getDate()} ${MONTHS[dueDate.getMonth()]} (${fmt(outstanding)})`);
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
      ccItems,
    });
  }

  const totalMonthlyCommitted = monthlyRecurringOutflow + activeEmis.reduce((s, e) => s + e.amount, 0);
  const totalMonthlyInflow = monthlyRecurringInflow;

  function navigateCard(dir: -1 | 1) {
    const next = Math.max(0, Math.min(monthRows.length - 1, cardIndex + dir));
    setCardIndex(next);
    flatRef.current?.scrollToIndex({ index: next, animated: true });
  }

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
    <SafeAreaView style={[{ flex: 1, backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />
      <View style={styles.screenHeader}>
        <Text style={[styles.screenTitle, { color: t.text }]}>Forecast</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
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
      {activeRecurring.length === 0 && activeEmis.length === 0 && ccAccounts.length === 0 ? (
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
                style={[styles.committedRow, (i < activeEmis.length - 1 || ccAccounts.length > 0) && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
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
          {ccAccounts.map((cc, i) => (
            <View
              key={cc.id}
              style={[styles.committedRow, i < ccAccounts.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
            >
              <CreditCard color={Colors.warning} size={16} style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.committedLabel, { color: t.text }]}>{cc.name}</Text>
                <Text style={[styles.committedSub, { color: t.textMuted }]}>
                  {cc.statementDay ? `Statement closes day ${cc.statementDay} · Due day ${cc.dueDateDay}` : 'Set billing dates in Accounts'}
                </Text>
              </View>
              <Text style={[styles.committedAmount, { color: Colors.warning }]}>{fmt(Math.abs(cc.balance))}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Monthly forecast cards */}
      <View style={styles.cardNavHeader}>
        <Text style={[styles.sectionTitle, { color: t.textSecondary, marginBottom: 0 }]}>
          Projected Balance — Next 12 Months
        </Text>
        <View style={styles.cardNavBtns}>
          <TouchableOpacity
            style={[styles.cardNavBtn, { backgroundColor: t.surface, opacity: cardIndex === 0 ? 0.35 : 1 }]}
            onPress={() => navigateCard(-1)}
            disabled={cardIndex === 0}
          >
            <ChevronLeft color={t.text} size={18} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={[styles.cardNavCounter, { color: t.textMuted }]}>{cardIndex + 1}/{monthRows.length}</Text>
          <TouchableOpacity
            style={[styles.cardNavBtn, { backgroundColor: t.surface, opacity: cardIndex === monthRows.length - 1 ? 0.35 : 1 }]}
            onPress={() => navigateCard(1)}
            disabled={cardIndex === monthRows.length - 1}
          >
            <ChevronRight color={t.text} size={18} strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        ref={flatRef}
        data={monthRows}
        horizontal
        pagingEnabled={false}
        showsHorizontalScrollIndicator={false}
        snapToInterval={CARD_WIDTH + 12}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 2, gap: 12 }}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + 12));
          setCardIndex(Math.max(0, Math.min(monthRows.length - 1, idx)));
        }}
        keyExtractor={(row) => row.label}
        renderItem={({ item: row, index }) => {
          const isActive = index === cardIndex;
          const isCurrentMonth = row.year === now.getFullYear() && row.month === now.getMonth();
          return (
            <View style={[
              styles.forecastCard,
              {
                width: CARD_WIDTH,
                backgroundColor: isActive ? Colors.primary : t.card,
                borderColor: isActive ? Colors.primary : t.border,
                opacity: isActive ? 1 : 0.8,
              },
            ]}>
              <View style={styles.forecastCardHeader}>
                <Text style={[styles.forecastCardMonth, { color: isActive ? '#fff' : t.text }]}>
                  {row.label}
                  {isCurrentMonth ? ' ·  Now' : ''}
                </Text>
                <Text style={[
                  styles.forecastCardNet,
                  { color: isActive ? '#fff' : row.netChange >= 0 ? Colors.income : Colors.expense },
                ]}>
                  {row.netChange >= 0 ? '+' : ''}{fmt(row.netChange)}
                </Text>
              </View>

              <Text style={[styles.forecastCardBalance, { color: isActive ? '#fff' : row.balance >= 0 ? t.text : Colors.expense }]}>
                {fmt(row.balance)}
              </Text>
              <Text style={[styles.forecastCardBalLabel, { color: isActive ? 'rgba(255,255,255,0.65)' : t.textMuted }]}>Projected Balance</Text>

              <View style={styles.forecastCardRow}>
                <View style={styles.forecastCardStat}>
                  <Text style={[styles.forecastCardStatVal, { color: isActive ? 'rgba(255,255,255,0.9)' : Colors.income }]}>
                    {row.inflow > 0 ? fmt(row.inflow) : '—'}
                  </Text>
                  <Text style={[styles.forecastCardStatLabel, { color: isActive ? 'rgba(255,255,255,0.6)' : t.textMuted }]}>In</Text>
                </View>
                <View style={[styles.forecastCardDivider, { backgroundColor: isActive ? 'rgba(255,255,255,0.2)' : t.border }]} />
                <View style={styles.forecastCardStat}>
                  <Text style={[styles.forecastCardStatVal, { color: isActive ? 'rgba(255,255,255,0.9)' : Colors.expense }]}>
                    {row.outflow > 0 ? fmt(row.outflow) : '—'}
                  </Text>
                  <Text style={[styles.forecastCardStatLabel, { color: isActive ? 'rgba(255,255,255,0.6)' : t.textMuted }]}>Out</Text>
                </View>
              </View>

              {(row.recurItems.length > 0 || row.emiItems.length > 0 || row.ccItems.length > 0) && (
                <View style={[styles.forecastCardItems, { borderTopColor: isActive ? 'rgba(255,255,255,0.2)' : t.border }]}>
                  {row.recurItems.slice(0, 2).map((item, j) => (
                    <Text key={j} style={[styles.forecastCardItem, { color: isActive ? 'rgba(255,255,255,0.7)' : t.textMuted }]} numberOfLines={1}>• {item}</Text>
                  ))}
                  {row.emiItems.slice(0, 2).map((item, j) => (
                    <Text key={`e${j}`} style={[styles.forecastCardItem, { color: isActive ? 'rgba(255,255,255,0.7)' : t.textMuted }]} numberOfLines={1}>· {item}</Text>
                  ))}
                  {row.ccItems.map((item, j) => (
                    <Text key={`cc${j}`} style={[styles.forecastCardItem, { color: isActive ? 'rgba(255,255,255,0.85)' : Colors.warning }]} numberOfLines={1}>💳 {item}</Text>
                  ))}
                  {(row.recurItems.length + row.emiItems.length) > 4 && (
                    <Text style={[styles.forecastCardItem, { color: isActive ? 'rgba(255,255,255,0.5)' : t.textMuted }]}>
                      +{row.recurItems.length + row.emiItems.length - 4} more
                    </Text>
                  )}
                </View>
              )}
            </View>
          );
        }}
      />

      <Text style={[styles.disclaimer, { color: t.textMuted, marginTop: 16 }]}>
        * Based on recurring rules, EMIs, and credit card billing cycles. CC payments are reminders — they don't change your net worth.
      </Text>

      <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screenHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  screenTitle: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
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
  // Card nav header
  cardNavHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  cardNavBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardNavBtn: { borderRadius: 8, padding: 6 },
  cardNavCounter: { fontSize: 12, fontWeight: '600', minWidth: 32, textAlign: 'center' },
  // Forecast cards
  forecastCard: { borderRadius: 20, borderWidth: 1, padding: 18, overflow: 'hidden' },
  forecastCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  forecastCardMonth: { fontSize: 14, fontWeight: '700' },
  forecastCardNet: { fontSize: 13, fontWeight: '600' },
  forecastCardBalance: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginBottom: 2 },
  forecastCardBalLabel: { fontSize: 11, marginBottom: 14 },
  forecastCardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  forecastCardStat: { flex: 1, alignItems: 'center' },
  forecastCardStatVal: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  forecastCardStatLabel: { fontSize: 10 },
  forecastCardDivider: { width: 1, height: 28 },
  forecastCardItems: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 3 },
  forecastCardItem: { fontSize: 11, lineHeight: 16 },
  disclaimer: { fontSize: 11, textAlign: 'center', marginBottom: 8 },
});
