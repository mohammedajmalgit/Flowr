import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme, Colors } from '../theme';

type Period = 'Monthly' | 'Yearly';

const COMMITTED = [
  { label: 'Rent', amount: 18000, type: 'recurring', emoji: '🏠' },
  { label: 'Axis CC EMI', amount: 4200, type: 'emi', emoji: '💳', endsIn: '14 months' },
  { label: 'Netflix', amount: 649, type: 'subscription', emoji: '🎬' },
  { label: 'Spotify', amount: 119, type: 'subscription', emoji: '🎵' },
  { label: 'Car Loan EMI', amount: 8500, type: 'emi', emoji: '🚗', endsIn: '28 months' },
  { label: 'Gym', amount: 2000, type: 'recurring', emoji: '🏋️' },
];

const FORECAST_YEARS = [
  { year: 'Jun 2025', balance: 121500, inflow: 85000, committed: 33468 },
  { year: 'Jul 2025', balance: 173032, inflow: 85000, committed: 33468 },
  { year: 'Aug 2025', balance: 224564, inflow: 85000, committed: 33468 },
  { year: 'Sep 2025', balance: 276096, inflow: 85000, committed: 33468 },
  { year: 'Dec 2025', balance: 379160, inflow: 85000, committed: 33468 },
  { year: 'Jun 2026', balance: 595288, inflow: 85000, committed: 29268 },
  { year: 'Jun 2027', balance: 1043544, inflow: 85000, committed: 29268 },
  { year: 'Jun 2030', balance: 1852000, inflow: 85000, committed: 20768 },
  { year: 'Jun 2035', balance: 3120000, inflow: 85000, committed: 20768 },
];

function fmt(n: number): string {
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(0)}K`;
  return `₹${n}`;
}

export default function ForecastScreen() {
  const t = useTheme();
  const [period, setPeriod] = useState<Period>('Monthly');

  const totalCommitted = COMMITTED.reduce((s, c) => s + c.amount, 0);
  const disposable = 85000 - totalCommitted;

  return (
    <ScrollView style={[{ flex: 1, backgroundColor: t.bg }]} contentContainerStyle={styles.scroll}>
      {/* Summary */}
      <View style={[styles.summaryCard, { backgroundColor: Colors.primary }]}>
        <Text style={styles.summaryLabel}>Monthly Committed Outflows</Text>
        <Text style={styles.summaryAmount}>{fmt(totalCommitted)}</Text>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryIncome}>Income ₹85,000</Text>
          <Text style={styles.summaryDisposable}>Disposable {fmt(disposable)}</Text>
        </View>
      </View>

      {/* Committed Expenses */}
      <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Committed Expenses</Text>
      <View style={[styles.committedList, { backgroundColor: t.card, borderColor: t.border }]}>
        {COMMITTED.map((c, i) => (
          <View
            key={c.label}
            style={[
              styles.committedRow,
              i < COMMITTED.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
            ]}
          >
            <Text style={{ fontSize: 18, marginRight: 12 }}>{c.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.committedLabel, { color: t.text }]}>{c.label}</Text>
              {c.endsIn && (
                <Text style={[styles.committedEnds, { color: t.textMuted }]}>Ends in {c.endsIn}</Text>
              )}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.committedAmount, { color: t.text }]}>₹{c.amount.toLocaleString()}/mo</Text>
              <View style={[styles.typeBadge, { backgroundColor: t.surface }]}>
                <Text style={[styles.typeBadgeText, { color: t.textMuted }]}>{c.type}</Text>
              </View>
            </View>
          </View>
        ))}
      </View>

      {/* Forecast Table */}
      <View style={styles.periodRow}>
        {(['Monthly', 'Yearly'] as Period[]).map((p) => (
          <TouchableOpacity
            key={p}
            style={[
              styles.periodBtn,
              { backgroundColor: period === p ? Colors.primary : t.surface },
            ]}
            onPress={() => setPeriod(p)}
          >
            <Text style={[styles.periodLabel, { color: period === p ? '#fff' : t.textSecondary }]}>{p}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Projected Balance</Text>
      <View style={[styles.forecastTable, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={[styles.forecastHeader, { borderBottomColor: t.border }]}>
          <Text style={[styles.forecastHeaderCell, { color: t.textMuted, flex: 1.2 }]}>Period</Text>
          <Text style={[styles.forecastHeaderCell, { color: t.textMuted }]}>Inflow</Text>
          <Text style={[styles.forecastHeaderCell, { color: t.textMuted }]}>Committed</Text>
          <Text style={[styles.forecastHeaderCell, { color: t.textMuted, textAlign: 'right' }]}>Balance</Text>
        </View>
        {FORECAST_YEARS.map((row, i) => (
          <View
            key={row.year}
            style={[
              styles.forecastRow,
              i < FORECAST_YEARS.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
            ]}
          >
            <Text style={[styles.forecastCell, { color: t.textSecondary, flex: 1.2 }]}>{row.year}</Text>
            <Text style={[styles.forecastCell, { color: Colors.income }]}>{fmt(row.inflow)}</Text>
            <Text style={[styles.forecastCell, { color: Colors.expense }]}>{fmt(row.committed)}</Text>
            <Text style={[styles.forecastCell, { color: Colors.primary, textAlign: 'right', fontWeight: '600' }]}>
              {fmt(row.balance)}
            </Text>
          </View>
        ))}
      </View>

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 20 },
  summaryCard: { borderRadius: 20, padding: 24, marginBottom: 24 },
  summaryLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  summaryAmount: { color: '#fff', fontSize: 34, fontWeight: '700', letterSpacing: -1, marginBottom: 12 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryIncome: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  summaryDisposable: { color: '#fff', fontSize: 13, fontWeight: '600' },
  sectionTitle: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 },
  committedList: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 24 },
  committedRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  committedLabel: { fontSize: 14, fontWeight: '500' },
  committedEnds: { fontSize: 11, marginTop: 2 },
  committedAmount: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  typeBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  typeBadgeText: { fontSize: 10 },
  periodRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  periodBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 10 },
  periodLabel: { fontSize: 13, fontWeight: '600' },
  forecastTable: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 24 },
  forecastHeader: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  forecastHeaderCell: { flex: 1, fontSize: 11, fontWeight: '600' },
  forecastRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 12 },
  forecastCell: { flex: 1, fontSize: 13 },
});
