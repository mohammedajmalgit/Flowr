import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme, Colors } from '../theme';

const PERIODS = ['Week', 'Month', 'Year'] as const;

const RECENT_TRANSACTIONS = [
  { id: '1', label: 'Swiggy', category: 'Food', amount: -450, date: 'Today', emoji: '🍔' },
  { id: '2', label: 'Salary', category: 'Income', amount: 85000, date: 'Jun 1', emoji: '💼' },
  { id: '3', label: 'Petrol', category: 'Transport', amount: -2500, date: 'Jun 2', emoji: '⛽' },
  { id: '4', label: 'Amazon', category: 'Shopping', amount: -3200, date: 'Jun 3', emoji: '🛍️' },
  { id: '5', label: 'Netflix', category: 'Entertainment', amount: -649, date: 'Jun 3', emoji: '🎬' },
  { id: '6', label: 'Electricity', category: 'Bills', amount: -1850, date: 'Jun 4', emoji: '⚡' },
];

const CATEGORIES = [
  { label: 'Shopping', amount: 8500, pct: 26, color: '#818CF8' },
  { label: 'Bills', amount: 5200, pct: 16, color: '#FB7185' },
  { label: 'Food', amount: 4200, pct: 13, color: '#34D399' },
  { label: 'Transport', amount: 3800, pct: 12, color: '#FBBF24' },
  { label: 'Others', amount: 5800, pct: 18, color: '#60A5FA' },
];

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs}`;
}

export default function DashboardScreen() {
  const t = useTheme();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('Month');

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={[styles.greeting, { color: t.textSecondary }]}>Good morning</Text>
          <Text style={[styles.title, { color: t.text }]}>Flowr</Text>
        </View>
        <TouchableOpacity style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={{ fontSize: 18 }}>🔔</Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Net Worth Card */}
        <View style={[styles.netWorthCard, { backgroundColor: Colors.primary }]}>
          <Text style={styles.netWorthLabel}>Net Worth</Text>
          <Text style={styles.netWorthAmount}>₹1,21,500</Text>
          <View style={styles.netWorthRow}>
            <View style={styles.netWorthItem}>
              <Text style={styles.netWorthItemLabel}>↑ Assets</Text>
              <Text style={styles.netWorthItemValue}>₹1,36,700</Text>
            </View>
            <View style={[styles.netWorthDivider]} />
            <View style={styles.netWorthItem}>
              <Text style={styles.netWorthItemLabel}>↓ Liabilities</Text>
              <Text style={styles.netWorthItemValue}>₹15,200</Text>
            </View>
          </View>
        </View>

        {/* Period Selector */}
        <View style={[styles.periodRow, { backgroundColor: t.surface }]}>
          {PERIODS.map((p) => (
            <TouchableOpacity
              key={p}
              style={[
                styles.periodBtn,
                period === p && { backgroundColor: Colors.primary },
              ]}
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
            <Text style={[styles.incExpValue, { color: Colors.income }]}>₹85,000</Text>
          </View>
          <View style={{ width: 12 }} />
          <View style={[styles.incExpCard, { backgroundColor: Colors.expenseDim, flex: 1 }]}>
            <Text style={[styles.incExpLabel, { color: Colors.expense }]}>Expenses</Text>
            <Text style={[styles.incExpValue, { color: Colors.expense }]}>₹32,400</Text>
          </View>
        </View>

        {/* Category Breakdown */}
        <Text style={[styles.sectionTitle, { color: t.text }]}>By Category</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
          {CATEGORIES.map((cat) => (
            <View key={cat.label} style={[styles.catCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <View style={[styles.catBar, { backgroundColor: cat.color, height: `${cat.pct * 2}%` as any }]} />
              <Text style={[styles.catPct, { color: cat.color }]}>{cat.pct}%</Text>
              <Text style={[styles.catLabel, { color: t.textSecondary }]}>{cat.label}</Text>
              <Text style={[styles.catAmount, { color: t.text }]}>{fmt(cat.amount)}</Text>
            </View>
          ))}
        </ScrollView>

        {/* Recent Transactions */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: t.text }]}>Recent</Text>
          <TouchableOpacity>
            <Text style={[styles.seeAll, { color: Colors.primary }]}>See all</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.txList, { backgroundColor: t.card, borderColor: t.border }]}>
          {RECENT_TRANSACTIONS.map((tx, i) => (
            <View
              key={tx.id}
              style={[
                styles.txRow,
                i < RECENT_TRANSACTIONS.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
              ]}
            >
              <View style={[styles.txEmoji, { backgroundColor: t.surface }]}>
                <Text style={{ fontSize: 18 }}>{tx.emoji}</Text>
              </View>
              <View style={styles.txInfo}>
                <Text style={[styles.txLabel, { color: t.text }]}>{tx.label}</Text>
                <Text style={[styles.txCategory, { color: t.textMuted }]}>{tx.category} · {tx.date}</Text>
              </View>
              <Text
                style={[
                  styles.txAmount,
                  { color: tx.amount > 0 ? Colors.income : Colors.expense },
                ]}
              >
                {tx.amount > 0 ? '+' : ''}
                {fmt(tx.amount)}
              </Text>
            </View>
          ))}
        </View>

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
  netWorthCard: {
    borderRadius: 20,
    padding: 24,
    marginBottom: 16,
  },
  netWorthLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  netWorthAmount: { color: '#fff', fontSize: 36, fontWeight: '700', letterSpacing: -1, marginBottom: 20 },
  netWorthRow: { flexDirection: 'row', alignItems: 'center' },
  netWorthItem: { flex: 1 },
  netWorthItemLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginBottom: 2 },
  netWorthItemValue: { color: '#fff', fontSize: 16, fontWeight: '600' },
  netWorthDivider: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.2)', marginHorizontal: 16 },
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
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  seeAll: { fontSize: 13, fontWeight: '500' },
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
  catBar: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 8, borderTopRightRadius: 8, opacity: 0.25 },
  catPct: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  catLabel: { fontSize: 11, marginBottom: 2 },
  catAmount: { fontSize: 12, fontWeight: '600' },
  txList: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  txRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  txEmoji: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  txInfo: { flex: 1 },
  txLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  txCategory: { fontSize: 12 },
  txAmount: { fontSize: 15, fontWeight: '600' },
});
