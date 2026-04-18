import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { TrendingUp, TrendingDown, ArrowLeftRight, Target, CircleDollarSign, Users } from 'lucide-react-native';
import { CategoryIcon } from '../components/CategoryIcon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories, budgets } from '../db/schema';
import { eq, and, gte, lte, desc, isNotNull, isNull } from 'drizzle-orm';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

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
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

function fmtDate(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// Builds 7 daily buckets ending today
function buildDailyBuckets(): { label: string; start: Date; end: Date }[] {
  const DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const start = new Date(d); start.setHours(0, 0, 0, 0);
    const end = new Date(d); end.setHours(23, 59, 59, 999);
    return { label: i === 6 ? 'Today' : DAY_LABELS[d.getDay()], start, end };
  });
}

// Builds 4 weekly buckets for the current month
function buildWeeklyBuckets(): { label: string; start: Date; end: Date }[] {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const buckets: { label: string; start: Date; end: Date }[] = [];
  let cursor = new Date(monthStart);
  let week = 1;
  while (cursor <= monthEnd && week <= 4) {
    const start = new Date(cursor);
    const end = new Date(cursor);
    end.setDate(cursor.getDate() + 6);
    if (end > monthEnd) { end.setTime(monthEnd.getTime()); }
    buckets.push({ label: `Wk ${week}`, start, end });
    cursor.setDate(cursor.getDate() + 7);
    week++;
  }
  return buckets;
}

// Builds 12 monthly buckets for the current year
function buildMonthlyBuckets(): { label: string; start: Date; end: Date }[] {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const year = new Date().getFullYear();
  return MONTHS.map((label, m) => ({
    label,
    start: new Date(year, m, 1, 0, 0, 0, 0),
    end: new Date(year, m + 1, 0, 23, 59, 59, 999),
  }));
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

type CatItem = { label: string; color: string; emoji: string; amount: number; pct: number };

type CcCard = {
  id: string;
  name: string;
  balance: number;      // negative (debt)
  creditLimit: number | null;
};

type BudgetAlert = {
  id: string;
  catName: string;
  catEmoji: string;
  catColor: string;
  limit: number;
  spent: number;
  pct: number;
  period: string;
};

type ChartBar = { label: string; amount: number; height: number };

const CARD_W = Dimensions.get('window').width - 40; // 20px padding each side

export default function DashboardScreen() {
  const t = useTheme();
  const navigation = useNavigation<Nav>();
  const [period, setPeriod] = useState<Period>('Month');
  const [runningBalance, setRunningBalance] = useState(0);
  const [totalBalance, setTotalBalance] = useState(0);
  const [custodyBalance, setCustodyBalance] = useState(0);
  const [income, setIncome] = useState(0);
  const [expense, setExpense] = useState(0);
  const [recentTx, setRecentTx] = useState<RecentTx[]>([]);
  const [catBreakdown, setCatBreakdown] = useState<CatItem[]>([]);
  const [budgetAlerts, setBudgetAlerts] = useState<BudgetAlert[]>([]);
  const [chartBars, setChartBars] = useState<ChartBar[]>([]);
  const [ccCards, setCcCards] = useState<CcCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const balanceScrollRef = useRef<ScrollView>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
    const db = getDb();
    const { start, end } = getPeriodRange(period);

    // --- Balances ---
    const accs = await db
      .select({
        id: accounts.id,
        name: accounts.name,
        type: accounts.type,
        balance: accounts.balance,
        creditLimit: accounts.creditLimit,
        isExcluded: accounts.isExcluded,
      })
      .from(accounts)
      .where(eq(accounts.isArchived, false));

    // Credit cards are excluded from net worth — shown separately
    const nonCcAccs = accs.filter((a) => a.type !== 'credit');
    const ccAccs = accs.filter((a) => a.type === 'credit');
    setRunningBalance(nonCcAccs.filter((a) => !a.isExcluded).reduce((s, a) => s + a.balance, 0));
    setTotalBalance(nonCcAccs.reduce((s, a) => s + a.balance, 0));
    setCcCards(ccAccs.map((a) => ({
      id: a.id,
      name: a.name,
      balance: a.balance,
      creditLimit: a.creditLimit ?? null,
    })));

    // --- Custody balance (net outflows tagged as custody, excluding isExcluded accounts) ---
    const custodyTx = await db
      .select({ type: transactions.type, amount: transactions.amount, isExcluded: accounts.isExcluded })
      .from(transactions)
      .leftJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(isNotNull(transactions.custodyPersonId));
    const custOut = custodyTx.filter((tx) => tx.type === 'expense' && !tx.isExcluded).reduce((s, tx) => s + tx.amount, 0);
    const custIn = custodyTx.filter((tx) => tx.type === 'income' && !tx.isExcluded).reduce((s, tx) => s + tx.amount, 0);
    setCustodyBalance(custOut - custIn);

    // --- Period transactions (exclude custody + trip tagged — those show separately) ---
    const periodTx = await db
      .select({ type: transactions.type, amount: transactions.amount, categoryId: transactions.categoryId })
      .from(transactions)
      .where(and(
        gte(transactions.date, start),
        lte(transactions.date, end),
        isNull(transactions.custodyPersonId),
        isNull(transactions.tripId),
      ));

    setIncome(periodTx.filter((tx) => tx.type === 'income').reduce((s, tx) => s + tx.amount, 0));
    setExpense(periodTx.filter((tx) => tx.type === 'expense').reduce((s, tx) => s + tx.amount, 0));

    // --- Category breakdown (top 5) ---
    const allCats = await db.select().from(categories);
    const catLookup = new Map(allCats.map((c) => [c.id, c]));
    const expenseTx = periodTx.filter((tx) => tx.type === 'expense');
    if (expenseTx.length > 0) {
      const catMap = new Map<string, number>();
      for (const tx of expenseTx) {
        const key = tx.categoryId ?? '__other__';
        catMap.set(key, (catMap.get(key) ?? 0) + tx.amount);
      }
      const sorted = Array.from(catMap.entries())
        .map(([id, amount]) => ({
          label: catLookup.get(id)?.name ?? 'Other',
          color: catLookup.get(id)?.color ?? '#8A8AA0',
          emoji: catLookup.get(id)?.emoji ?? '✦',
          amount,
        }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5);
      const totalExp = sorted.reduce((s, c) => s + c.amount, 0);
      setCatBreakdown(sorted.map((c) => ({
        ...c,
        pct: totalExp > 0 ? Math.round((c.amount / totalExp) * 100) : 0,
      })));
    } else {
      setCatBreakdown([]);
    }

    // --- Spending chart (dynamic per period) ---
    const buckets = period === 'Week' ? buildDailyBuckets()
      : period === 'Month' ? buildWeeklyBuckets()
      : buildMonthlyBuckets();
    const chartStart = buckets[0].start;
    const chartEnd = buckets[buckets.length - 1].end;
    const chartTx = await db
      .select({ amount: transactions.amount, date: transactions.date })
      .from(transactions)
      .where(and(
        eq(transactions.type, 'expense'),
        gte(transactions.date, chartStart),
        lte(transactions.date, chartEnd),
        isNull(transactions.custodyPersonId),
        isNull(transactions.tripId),
      ));
    const bucketAmts = buckets.map((b) => {
      const amt = chartTx
        .filter((tx) => {
          const d = tx.date instanceof Date ? tx.date : new Date(tx.date as any);
          return d >= b.start && d <= b.end;
        })
        .reduce((s, tx) => s + tx.amount, 0);
      return { label: b.label, amount: amt };
    });
    const maxAmt = Math.max(...bucketAmts.map((b) => b.amount), 1);
    setChartBars(bucketAmts.map((b) => ({
      ...b,
      height: Math.max(4, Math.round((b.amount / maxAmt) * 80)),
    })));

    // --- Budget alerts ---
    const allBudgets = await db.select().from(budgets);
    if (allBudgets.length > 0) {
      const now = new Date();
      const alerts: BudgetAlert[] = [];
      for (const b of allBudgets) {
        const bStart = b.period === 'weekly'
          ? (() => { const d = new Date(now); d.setDate(d.getDate() - d.getDay()); d.setHours(0,0,0,0); return d; })()
          : new Date(now.getFullYear(), now.getMonth(), 1);
        const bEnd = b.period === 'weekly'
          ? (() => { const d = new Date(now); d.setDate(d.getDate() - d.getDay() + 6); d.setHours(23,59,59,999); return d; })()
          : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

        const bTx = await db
          .select({ amount: transactions.amount })
          .from(transactions)
          .where(and(
            eq(transactions.categoryId, b.categoryId),
            eq(transactions.type, 'expense'),
            gte(transactions.date, bStart),
            lte(transactions.date, bEnd),
          ));
        const spent = bTx.reduce((s, tx) => s + tx.amount, 0);
        const pct = b.amount > 0 ? (spent / b.amount) * 100 : 0;

        // Only surface budgets at ≥ 70% or over
        if (pct >= 70) {
          const cat = catLookup.get(b.categoryId);
          alerts.push({
            id: b.id,
            catName: cat?.name ?? 'Unknown',
            catEmoji: cat?.emoji ?? '✦',
            catColor: cat?.color ?? Colors.primary,
            limit: b.amount,
            spent,
            pct,
            period: b.period,
          });
        }
      }
      setBudgetAlerts(alerts.sort((a, b) => b.pct - a.pct));
    } else {
      setBudgetAlerts([]);
    }

    // --- Recent transactions ---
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
    } catch (_e) {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [period]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const savingsRate = income > 0 ? Math.round(((income - expense) / income) * 100) : null;
  const chartLabel = period === 'Week' ? '7-Day Spending' : period === 'Month' ? '4-Week Spending' : 'Monthly Spending';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <View>
          <Text style={[styles.greeting, { color: t.textSecondary }]}>{getGreeting()}</Text>
          <Text style={[styles.title, { color: t.text }]}>Flowr</Text>
        </View>
        <TouchableOpacity
          style={[styles.iconBtn, {
            backgroundColor: t.neuBg,
            borderColor: t.border,
            shadowColor: t.neuShadowColor,
          }]}
          onPress={() => navigation.navigate('Budget')}
        >
          <Target color={t.text} size={20} strokeWidth={2} />
        </TouchableOpacity>
      </View>

      {loadError && (
        <TouchableOpacity
          style={[styles.errorBanner, { backgroundColor: Colors.expenseDim, borderColor: Colors.expense }]}
          onPress={loadData}
        >
          <Text style={{ color: Colors.expense, fontSize: 13, fontWeight: '600' }}>
            Failed to load data — tap to retry
          </Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>

          {/* Swipeable Balance Cards */}
          <ScrollView
            ref={balanceScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            style={{ marginBottom: 6 }}
            snapToInterval={CARD_W + 12}
            decelerationRate="fast"
            contentContainerStyle={{ gap: 12 }}
          >
            {/* Page 1: Running Balance (excluded accounts hidden, CC excluded) */}
            <View style={[styles.balanceCard, { backgroundColor: Colors.primary, width: CARD_W }]}>
              <View style={styles.balCardSheen} />
              <Text style={styles.balCardLabel}>Net Worth</Text>
              <Text style={styles.balCardAmount}>{fmt(runningBalance)}</Text>
              <Text style={styles.balCardHint}>Credit cards excluded · Swipe for total ›</Text>
              {custodyBalance > 0 && (
                <View style={styles.custodyRow}>
                  <Users color="rgba(255,255,255,0.7)" size={13} strokeWidth={2} />
                  <Text style={styles.custodyText}>Custody: {fmt(custodyBalance)}</Text>
                </View>
              )}
            </View>
            {/* Page 2: Total Balance (all non-credit accounts) */}
            <View style={[styles.balanceCard, { backgroundColor: t.elevated, borderColor: t.border, borderWidth: 1, borderTopColor: t.neuHighlightColor, width: CARD_W }]}>
              <View style={styles.balCardSheen} />
              <Text style={[styles.balCardLabel, { color: t.textSecondary }]}>Total Balance</Text>
              <Text style={[styles.balCardAmount, { color: t.text }]}>{fmt(totalBalance)}</Text>
              <Text style={[styles.balCardHint, { color: t.textMuted }]}>All accounts incl. excluded (no CC)</Text>
              <View style={styles.balTotalRow}>
                <View style={styles.balTotalItem}>
                  <TrendingUp color={t.textSecondary} size={13} strokeWidth={2} />
                  <Text style={[styles.balTotalLabel, { color: t.textSecondary }]}>
                    Assets  {fmt(Math.max(0, totalBalance))}
                  </Text>
                </View>
              </View>
            </View>
          </ScrollView>
          {/* Dot indicators */}
          <View style={styles.dotRow}>
            <View style={[styles.dot, { backgroundColor: Colors.primary }]} />
            <View style={[styles.dot, { backgroundColor: t.border }]} />
          </View>

          {/* Period Selector */}
          <View style={[styles.periodRow, {
            backgroundColor: t.neuBg,
            shadowColor: t.neuShadowColor,
            borderColor: t.border,
          }]}>
            {PERIODS.map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.periodBtn, period === p && { backgroundColor: Colors.primary, shadowColor: Colors.primary }]}
                onPress={() => setPeriod(p)}
              >
                <Text style={[styles.periodLabel, { color: period === p ? '#fff' : t.textSecondary }]}>
                  {p}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Income / Expense */}
          <View style={styles.incExpRow}>
            <View style={[styles.incExpCard, {
              backgroundColor: t.neuBg,
              borderColor: t.border,
              borderTopColor: Colors.income + '55',
              flex: 1,
              shadowColor: t.neuShadowColor,
            }]}>
              <TrendingUp color={Colors.income} size={14} strokeWidth={2.5} style={{ marginBottom: 8 }} />
              <Text style={[styles.incExpLabel, { color: t.textSecondary }]}>Income</Text>
              <Text style={[styles.incExpValue, { color: Colors.income }]}>{fmt(income)}</Text>
            </View>
            <View style={{ width: 12 }} />
            <View style={[styles.incExpCard, {
              backgroundColor: t.neuBg,
              borderColor: t.border,
              borderTopColor: Colors.expense + '55',
              flex: 1,
              shadowColor: t.neuShadowColor,
            }]}>
              <TrendingDown color={Colors.expense} size={14} strokeWidth={2.5} style={{ marginBottom: 8 }} />
              <Text style={[styles.incExpLabel, { color: t.textSecondary }]}>Expenses</Text>
              <Text style={[styles.incExpValue, { color: Colors.expense }]}>{fmt(expense)}</Text>
            </View>
          </View>

          {/* Savings rate strip */}
          {savingsRate !== null && income > 0 && (
            <View style={[styles.savingsStrip, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor }]}>
              <Text style={[styles.savingsLabel, { color: t.textSecondary }]}>Savings rate</Text>
              <View style={[styles.savingsBarBg, { backgroundColor: t.border }]}>
                <View style={[
                  styles.savingsBarFill,
                  {
                    width: `${Math.max(0, Math.min(100, savingsRate))}%`,
                    backgroundColor: savingsRate < 0 ? Colors.expense : savingsRate < 20 ? Colors.warning : Colors.income,
                  },
                ]} />
              </View>
              <Text style={[styles.savingsPct, {
                color: savingsRate < 0 ? Colors.expense : savingsRate < 20 ? Colors.warning : Colors.income,
              }]}>
                {savingsRate}%
              </Text>
            </View>
          )}

          {/* Credit Cards */}
          {ccCards.length > 0 && (() => {
            const totalOutstanding = ccCards.reduce((s, c) => s + Math.abs(c.balance), 0);
            const totalLimit = ccCards.reduce((s, c) => s + (c.creditLimit ?? 0), 0);
            const overallUtil = totalLimit > 0 ? Math.round((totalOutstanding / totalLimit) * 100) : null;
            const utilColor = overallUtil == null ? Colors.primary
              : overallUtil >= 90 ? Colors.expense
              : overallUtil >= 60 ? Colors.warning
              : Colors.income;
            return (
              <>
                <Text style={[styles.sectionTitle, { color: t.text }]}>Credit Cards</Text>
                <View style={[styles.ccCard, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}>
                  {/* Summary row */}
                  <View style={styles.ccSummaryRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.ccSummaryLabel, { color: t.textSecondary }]}>Total Outstanding</Text>
                      <Text style={[styles.ccSummaryAmount, { color: Colors.expense }]}>
                        −{fmt(totalOutstanding)}
                      </Text>
                      {totalLimit > 0 && (
                        <Text style={[styles.ccSummaryLimit, { color: t.textMuted }]}>
                          of {fmt(totalLimit)} limit
                        </Text>
                      )}
                    </View>
                    {overallUtil !== null && (
                      <View style={styles.ccUtilBadge}>
                        <Text style={[styles.ccUtilPct, { color: utilColor }]}>{overallUtil}%</Text>
                        <Text style={[styles.ccUtilLabel, { color: t.textMuted }]}>used</Text>
                      </View>
                    )}
                  </View>

                  {/* Overall utilization bar */}
                  {overallUtil !== null && (
                    <View style={[styles.ccBarBg, { backgroundColor: t.surface, marginBottom: 14 }]}>
                      <View style={[styles.ccBarFill, {
                        width: `${Math.min(100, overallUtil)}%`,
                        backgroundColor: utilColor,
                      }]} />
                    </View>
                  )}

                  {/* Per-card rows */}
                  {ccCards.map((card, i) => {
                    const outstanding = Math.abs(card.balance);
                    const cardUtil = card.creditLimit && card.creditLimit > 0
                      ? Math.round((outstanding / card.creditLimit) * 100)
                      : null;
                    const cardUtilColor = cardUtil == null ? Colors.primary
                      : cardUtil >= 90 ? Colors.expense
                      : cardUtil >= 60 ? Colors.warning
                      : Colors.income;
                    return (
                      <View
                        key={card.id}
                        style={[
                          styles.ccRow,
                          i < ccCards.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.ccRowName, { color: t.text }]}>{card.name}</Text>
                          {card.creditLimit != null && card.creditLimit > 0 && (
                            <View style={[styles.ccMiniBarBg, { backgroundColor: t.surface, marginTop: 4 }]}>
                              <View style={[styles.ccMiniBarFill, {
                                width: `${Math.min(100, cardUtil ?? 0)}%`,
                                backgroundColor: cardUtilColor,
                              }]} />
                            </View>
                          )}
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[styles.ccRowAmount, { color: Colors.expense }]}>
                            −{fmt(outstanding)}
                          </Text>
                          {cardUtil !== null && (
                            <Text style={[styles.ccRowUtil, { color: cardUtilColor }]}>
                              {cardUtil}% used
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            );
          })()}

          {/* Spending Trend — dynamic per period */}
          <Text style={[styles.sectionTitle, { color: t.text }]}>{chartLabel}</Text>
          <View style={[styles.chartCard, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}>
            <View style={styles.barsRow}>
              {chartBars.map((bar, i) => {
                const isLast = i === chartBars.length - 1;
                return (
                  <View key={i} style={styles.barCol}>
                    <Text style={[styles.barAmount, { color: bar.amount > 0 ? t.textSecondary : 'transparent' }]}>
                      {bar.amount > 0 ? fmt(bar.amount) : '·'}
                    </Text>
                    <View style={styles.barWrapper}>
                      <View style={[
                        styles.bar,
                        {
                          height: bar.height,
                          backgroundColor: isLast ? Colors.primary : Colors.expense + '88',
                        },
                      ]} />
                    </View>
                    <Text style={[styles.barLabel, { color: isLast ? Colors.primary : t.textMuted, fontWeight: isLast ? '700' : '400' }]}>
                      {bar.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Budget Alerts */}
          {budgetAlerts.length > 0 && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: t.text }]}>Budget Alerts</Text>
                <TouchableOpacity onPress={() => navigation.navigate('Budget')}>
                  <Text style={{ color: Colors.primary, fontSize: 13, fontWeight: '600' }}>See all</Text>
                </TouchableOpacity>
              </View>
              {budgetAlerts.slice(0, 3).map((b) => {
                const over = b.pct > 100;
                const barColor = over ? Colors.expense : Colors.warning;
                const pctCapped = Math.min(100, b.pct);
                return (
                  <TouchableOpacity
                    key={b.id}
                    style={[styles.budgetAlertCard, {
                      backgroundColor: t.neuBg,
                      borderColor: t.border,
                      borderTopColor: over ? Colors.expense + '88' : Colors.warning + '88',
                      shadowColor: t.neuShadowColor,
                    }]}
                    onPress={() => navigation.navigate('Budget')}
                  >
                    <View style={styles.budgetAlertRow}>
                      <CategoryIcon name={b.catEmoji} size={18} color={Colors.primary} style={{ marginRight: 10 }} />
                      <View style={{ flex: 1 }}>
                        <View style={styles.budgetAlertTitleRow}>
                          <Text style={[styles.budgetAlertName, { color: t.text }]}>{b.catName}</Text>
                          <View style={[styles.budgetBadge, { backgroundColor: over ? Colors.expenseDim : Colors.warningDim }]}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: barColor }}>
                              {over ? `${Math.round(b.pct - 100)}% over` : `${Math.round(b.pct)}%`}
                            </Text>
                          </View>
                        </View>
                        <View style={[styles.budgetBarBg, { backgroundColor: t.surface }]}>
                          <View style={[styles.budgetBarFill, { width: `${pctCapped}%`, backgroundColor: barColor }]} />
                        </View>
                        <Text style={[styles.budgetAlertSub, { color: t.textMuted }]}>
                          {fmt(b.spent)} of {fmt(b.limit)} {b.period === 'monthly' ? 'this month' : 'this week'}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          {/* Category Breakdown */}
          {catBreakdown.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: t.text }]}>By Category</Text>
              <View style={[styles.catList, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}>
                {catBreakdown.map((cat, i) => (
                  <View
                    key={cat.label}
                    style={[styles.catRow, i < catBreakdown.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
                  >
                    <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                    <CategoryIcon name={cat.emoji} size={16} color={cat.color} style={{ marginRight: 8 }} />
                    <Text style={[styles.catLabel, { color: t.text, flex: 1 }]}>{cat.label}</Text>
                    <View style={[styles.catBarBg, { backgroundColor: t.surface }]}>
                      <View style={[styles.catBarFill, { width: `${cat.pct}%`, backgroundColor: cat.color }]} />
                    </View>
                    <Text style={[styles.catPct, { color: t.textSecondary }]}>{cat.pct}%</Text>
                    <Text style={[styles.catAmount, { color: t.text }]}>{fmt(cat.amount)}</Text>
                  </View>
                ))}
              </View>
            </>
          )}

          {/* Recent Transactions */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: t.text }]}>Recent</Text>
          </View>

          {recentTx.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor }]}>
              <CircleDollarSign color={t.textMuted} size={32} style={{ marginBottom: 8 }} />
              <Text style={[styles.emptyText, { color: t.textMuted }]}>
                No transactions yet.{'\n'}Add one to get started.
              </Text>
            </View>
          ) : (
            <View style={[styles.txList, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}>
              {recentTx.map((tx, i) => (
                <View
                  key={tx.id}
                  style={[styles.txRow, i < recentTx.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border }]}
                >
                  <View style={[styles.txEmoji, { backgroundColor: t.neuBg, shadowColor: t.neuShadowColor }]}>
                    {tx.type === 'transfer' ? (
                      <ArrowLeftRight color={Colors.primary} size={18} strokeWidth={2} />
                    ) : (
                      <CategoryIcon name={tx.catEmoji ?? 'circle-dollar-sign'} size={18} color={Colors.primary} />
                    )}
                  </View>
                  <View style={styles.txInfo}>
                    <Text style={[styles.txLabel, { color: t.text }]}>
                      {tx.catName ?? (tx.type === 'transfer' ? 'Transfer' : 'Uncategorized')}
                    </Text>
                    <Text style={[styles.txMeta, { color: t.textMuted }]}>
                      {tx.accName ?? '—'} · {fmtDate(tx.date instanceof Date ? tx.date : new Date(tx.date))}
                    </Text>
                  </View>
                  <Text style={[styles.txAmount, {
                    color: tx.type === 'income' ? Colors.income : tx.type === 'transfer' ? Colors.primary : Colors.expense,
                  }]}>
                    {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '' : '−'}{fmt(tx.amount)}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View style={{ height: 24 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 12,
  },
  greeting: { fontSize: 13 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: {
    width: 40, height: 40, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.9, shadowRadius: 4, elevation: 3,
  },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorBanner: { marginHorizontal: 20, marginBottom: 8, borderRadius: 10, borderWidth: 1, padding: 12, alignItems: 'center' },
  scroll: { paddingHorizontal: 20 },

  // Balance cards
  balanceCard: {
    borderRadius: 24, padding: 22, marginTop: 4,
    shadowColor: '#000', shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28, shadowRadius: 16, elevation: 10,
    overflow: 'hidden',
  },
  balCardSheen: {
    position: 'absolute', top: 0, left: 0, right: 0, height: 1.5,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  balCardLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  balCardAmount: { color: '#fff', fontSize: 36, fontWeight: '700', letterSpacing: -1, marginBottom: 6 },
  balCardHint: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 10 },
  custodyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, alignSelf: 'flex-start' },
  custodyText: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '600' },
  balTotalRow: { flexDirection: 'row', gap: 16, marginTop: 4 },
  balTotalItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  balTotalLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  dotRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 14 },
  dot: { width: 6, height: 6, borderRadius: 3 },

  // Period
  periodRow: {
    flexDirection: 'row', borderRadius: 14, padding: 4, marginBottom: 16,
    borderWidth: 1,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 4, elevation: 2,
  },
  periodBtn: {
    flex: 1, paddingVertical: 8, borderRadius: 11, alignItems: 'center',
    shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0, shadowRadius: 8,
  },
  periodLabel: { fontSize: 13, fontWeight: '600' },

  // Income/expense
  incExpRow: { flexDirection: 'row', marginBottom: 12 },
  incExpCard: {
    borderRadius: 18, padding: 16,
    borderWidth: 1, borderTopWidth: 1.5,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 6, elevation: 3,
  },
  incExpLabel: { fontSize: 12, fontWeight: '500', marginBottom: 4 },
  incExpValue: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },

  // Savings rate
  savingsStrip: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 12, marginBottom: 20, gap: 10,
    borderWidth: 1, borderTopWidth: 1.5,
  },
  savingsLabel: { fontSize: 12, fontWeight: '500', width: 80 },
  savingsBarBg: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  savingsBarFill: { height: '100%', borderRadius: 3 },
  savingsPct: { fontSize: 13, fontWeight: '700', width: 40, textAlign: 'right' },

  // Section
  sectionTitle: { fontSize: 16, fontWeight: '600', marginBottom: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },

  // 7-day chart
  chartCard: {
    borderRadius: 18, borderWidth: 1, borderTopWidth: 1.5, padding: 16, marginBottom: 24,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 6, elevation: 3,
  },
  barsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  barCol: { alignItems: 'center', flex: 1 },
  barAmount: { fontSize: 9, marginBottom: 4, textAlign: 'center' },
  barWrapper: { height: 80, justifyContent: 'flex-end', alignItems: 'center', width: '100%' },
  bar: { width: '55%', borderRadius: 4, minHeight: 4 },
  barLabel: { fontSize: 10, marginTop: 6 },

  // Budget alerts
  budgetAlertCard: {
    borderRadius: 16, borderWidth: 1, borderTopWidth: 1.5, padding: 14, marginBottom: 10,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 5, elevation: 2,
  },
  budgetAlertRow: { flexDirection: 'row', alignItems: 'center' },
  budgetAlertTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  budgetAlertName: { fontSize: 14, fontWeight: '600' },
  budgetBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  budgetBarBg: { height: 6, borderRadius: 3, overflow: 'hidden', marginBottom: 6 },
  budgetBarFill: { height: '100%', borderRadius: 3 },
  budgetAlertSub: { fontSize: 12 },

  // Category breakdown (horizontal bar list)
  catList: {
    borderRadius: 18, borderWidth: 1, borderTopWidth: 1.5, overflow: 'hidden', marginBottom: 24,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 6, elevation: 3,
  },
  catRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, gap: 6 },
  catDot: { width: 8, height: 8, borderRadius: 4 },
  catLabel: { fontSize: 13, fontWeight: '500' },
  catBarBg: { width: 60, height: 5, borderRadius: 3, overflow: 'hidden' },
  catBarFill: { height: '100%', borderRadius: 3 },
  catPct: { fontSize: 12, width: 32, textAlign: 'right' },
  catAmount: { fontSize: 13, fontWeight: '600', width: 60, textAlign: 'right' },

  // Recent
  emptyCard: { borderRadius: 18, borderWidth: 1, borderTopWidth: 1.5, padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  txList: {
    borderRadius: 18, borderWidth: 1, borderTopWidth: 1.5, overflow: 'hidden',
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 6, elevation: 3,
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

  // Credit cards widget
  ccCard: {
    borderRadius: 18, borderWidth: 1, borderTopWidth: 1.5, overflow: 'hidden', marginBottom: 24,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 6, elevation: 3,
    padding: 16,
  },
  ccSummaryRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 10 },
  ccSummaryLabel: { fontSize: 12, fontWeight: '500', marginBottom: 2 },
  ccSummaryAmount: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
  ccSummaryLimit: { fontSize: 12, marginTop: 2 },
  ccUtilBadge: { alignItems: 'center', justifyContent: 'center', paddingLeft: 12 },
  ccUtilPct: { fontSize: 28, fontWeight: '700', letterSpacing: -1 },
  ccUtilLabel: { fontSize: 11, fontWeight: '500', marginTop: -2 },
  ccBarBg: { height: 7, borderRadius: 4, overflow: 'hidden' },
  ccBarFill: { height: '100%', borderRadius: 4 },
  ccRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 },
  ccRowName: { fontSize: 14, fontWeight: '500' },
  ccMiniBarBg: { height: 4, borderRadius: 2, overflow: 'hidden', width: '100%' },
  ccMiniBarFill: { height: '100%', borderRadius: 2 },
  ccRowAmount: { fontSize: 14, fontWeight: '600' },
  ccRowUtil: { fontSize: 11, fontWeight: '500', marginTop: 2 },
});
