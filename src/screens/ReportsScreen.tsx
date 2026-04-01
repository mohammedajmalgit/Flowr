import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme, Colors } from '../theme';

type ReportRange = 'Monthly' | 'Yearly' | 'Custom';

const MONTHLY_SUMMARIES = [
  { month: 'Jun 2025', income: 97000, expense: 32400, net: 64600 },
  { month: 'May 2025', income: 85000, expense: 41200, net: 43800 },
  { month: 'Apr 2025', income: 85000, expense: 38700, net: 46300 },
  { month: 'Mar 2025', income: 85000, expense: 52100, net: 32900 },
  { month: 'Feb 2025', income: 85000, expense: 29800, net: 55200 },
  { month: 'Jan 2025', income: 85000, expense: 35600, net: 49400 },
];

const TOP_CATEGORIES = [
  { label: 'Shopping', amount: 8500, emoji: '🛍️' },
  { label: 'Bills', amount: 5200, emoji: '📄' },
  { label: 'Food', amount: 4200, emoji: '🍔' },
  { label: 'Transport', amount: 3800, emoji: '🚗' },
  { label: 'Entertainment', amount: 2100, emoji: '🎬' },
];

const maxAmount = Math.max(...TOP_CATEGORIES.map((c) => c.amount));

function fmt(n: number): string {
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(0)}K`;
  return `₹${n}`;
}

export default function ReportsScreen() {
  const t = useTheme();
  const [range, setRange] = useState<ReportRange>('Monthly');

  return (
    <ScrollView style={[{ flex: 1, backgroundColor: t.bg }]} contentContainerStyle={styles.scroll}>
      {/* Range Selector */}
      <View style={[styles.rangeRow, { backgroundColor: t.surface }]}>
        {(['Monthly', 'Yearly', 'Custom'] as ReportRange[]).map((r) => (
          <TouchableOpacity
            key={r}
            style={[styles.rangeBtn, range === r && { backgroundColor: Colors.primary }]}
            onPress={() => setRange(r)}
          >
            <Text style={[styles.rangeLabel, { color: range === r ? '#fff' : t.textSecondary }]}>{r}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Export Buttons */}
      <View style={styles.exportRow}>
        <TouchableOpacity style={[styles.exportBtn, { backgroundColor: t.card, borderColor: t.border, flex: 1 }]}>
          <Text style={{ fontSize: 18, marginRight: 8 }}>📄</Text>
          <Text style={[styles.exportLabel, { color: t.text }]}>Export PDF</Text>
        </TouchableOpacity>
        <View style={{ width: 12 }} />
        <TouchableOpacity style={[styles.exportBtn, { backgroundColor: t.card, borderColor: t.border, flex: 1 }]}>
          <Text style={{ fontSize: 18, marginRight: 8 }}>📊</Text>
          <Text style={[styles.exportLabel, { color: t.text }]}>Export CSV</Text>
        </TouchableOpacity>
      </View>

      {/* YTD Summary */}
      <View style={[styles.ytdCard, { backgroundColor: Colors.primary }]}>
        <Text style={styles.ytdTitle}>2025 Year-to-Date</Text>
        <View style={styles.ytdRow}>
          <View style={styles.ytdItem}>
            <Text style={styles.ytdLabel}>Income</Text>
            <Text style={styles.ytdValue}>₹5.12L</Text>
          </View>
          <View style={styles.ytdDivider} />
          <View style={styles.ytdItem}>
            <Text style={styles.ytdLabel}>Expenses</Text>
            <Text style={styles.ytdValue}>₹2.29L</Text>
          </View>
          <View style={styles.ytdDivider} />
          <View style={styles.ytdItem}>
            <Text style={styles.ytdLabel}>Saved</Text>
            <Text style={[styles.ytdValue, { fontWeight: '800' }]}>₹2.83L</Text>
          </View>
        </View>
      </View>

      {/* Monthly Summary Table */}
      <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Monthly Breakdown</Text>
      <View style={[styles.tableCard, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={[styles.tableHeader, { borderBottomColor: t.border }]}>
          <Text style={[styles.thCell, { color: t.textMuted, flex: 1.3 }]}>Month</Text>
          <Text style={[styles.thCell, { color: t.textMuted }]}>Income</Text>
          <Text style={[styles.thCell, { color: t.textMuted }]}>Expense</Text>
          <Text style={[styles.thCell, { color: t.textMuted, textAlign: 'right' }]}>Net</Text>
        </View>
        {MONTHLY_SUMMARIES.map((row, i) => (
          <View
            key={row.month}
            style={[
              styles.tableRow,
              i < MONTHLY_SUMMARIES.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
            ]}
          >
            <Text style={[styles.tdCell, { color: t.textSecondary, flex: 1.3 }]}>{row.month}</Text>
            <Text style={[styles.tdCell, { color: Colors.income }]}>{fmt(row.income)}</Text>
            <Text style={[styles.tdCell, { color: Colors.expense }]}>{fmt(row.expense)}</Text>
            <Text style={[styles.tdCell, { color: Colors.primary, textAlign: 'right', fontWeight: '600' }]}>
              {fmt(row.net)}
            </Text>
          </View>
        ))}
      </View>

      {/* Top Categories */}
      <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Top Spend Categories (Jun)</Text>
      <View style={[styles.catCard, { backgroundColor: t.card, borderColor: t.border }]}>
        {TOP_CATEGORIES.map((cat, i) => {
          const barPct = (cat.amount / maxAmount) * 100;
          return (
            <View
              key={cat.label}
              style={[
                styles.catRow,
                i < TOP_CATEGORIES.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
              ]}
            >
              <Text style={{ fontSize: 18, marginRight: 12 }}>{cat.emoji}</Text>
              <View style={{ flex: 1 }}>
                <View style={styles.catLabelRow}>
                  <Text style={[styles.catLabel, { color: t.text }]}>{cat.label}</Text>
                  <Text style={[styles.catAmount, { color: t.textSecondary }]}>{fmt(cat.amount)}</Text>
                </View>
                <View style={[styles.barBg, { backgroundColor: t.surface }]}>
                  <View style={[styles.barFill, { width: `${barPct}%`, backgroundColor: Colors.primary }]} />
                </View>
              </View>
            </View>
          );
        })}
      </View>

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 20 },
  rangeRow: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 16 },
  rangeBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  rangeLabel: { fontSize: 13, fontWeight: '600' },
  exportRow: { flexDirection: 'row', marginBottom: 20 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, paddingVertical: 13 },
  exportLabel: { fontSize: 14, fontWeight: '500' },
  ytdCard: { borderRadius: 20, padding: 20, marginBottom: 24 },
  ytdTitle: { color: 'rgba(255,255,255,0.7)', fontSize: 12, marginBottom: 12 },
  ytdRow: { flexDirection: 'row', alignItems: 'center' },
  ytdItem: { flex: 1, alignItems: 'center' },
  ytdLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, marginBottom: 4 },
  ytdValue: { color: '#fff', fontSize: 18, fontWeight: '700' },
  ytdDivider: { width: 1, height: 40, backgroundColor: 'rgba(255,255,255,0.2)' },
  sectionTitle: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 },
  tableCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 24 },
  tableHeader: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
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
