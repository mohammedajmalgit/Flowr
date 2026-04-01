import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme, Colors } from '../theme';

const BUDGETS = [
  { id: '1', category: 'Shopping', emoji: '🛍️', limit: 6000, spent: 8500 },
  { id: '2', category: 'Transport', emoji: '🚗', limit: 4000, spent: 3800 },
  { id: '3', category: 'Food', emoji: '🍔', limit: 5000, spent: 4200 },
  { id: '4', category: 'Entertainment', emoji: '🎬', limit: 3000, spent: 2100 },
  { id: '5', category: 'Bills', emoji: '📄', limit: 6000, spent: 5200 },
  { id: '6', category: 'Health', emoji: '💊', limit: 2000, spent: 380 },
];

function fmt(n: number): string {
  return n >= 1000 ? `₹${(n / 1000).toFixed(1)}K` : `₹${n}`;
}

export default function BudgetScreen() {
  const t = useTheme();

  const totalLimit = BUDGETS.reduce((s, b) => s + b.limit, 0);
  const totalSpent = BUDGETS.reduce((s, b) => s + b.spent, 0);
  const overCount = BUDGETS.filter((b) => b.spent > b.limit).length;

  return (
    <ScrollView style={[styles.safe, { backgroundColor: t.bg }]} contentContainerStyle={styles.scroll}>
      {/* Overview */}
      <View style={[styles.overviewCard, { backgroundColor: Colors.primary }]}>
        <Text style={styles.overviewLabel}>Total Budget</Text>
        <Text style={styles.overviewAmount}>{fmt(totalLimit)}</Text>
        <Text style={styles.overviewSub}>
          {fmt(totalSpent)} spent · {fmt(totalLimit - totalSpent)} remaining
        </Text>
        {overCount > 0 && (
          <View style={styles.alertBadge}>
            <Text style={styles.alertText}>⚠ {overCount} category over budget</Text>
          </View>
        )}
      </View>

      <TouchableOpacity style={[styles.addBtn, { backgroundColor: Colors.primaryDim, borderColor: Colors.primary }]}>
        <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: '600' }}>+ Set Budget</Text>
      </TouchableOpacity>

      {BUDGETS.map((b) => {
        const pct = Math.min((b.spent / b.limit) * 100, 100);
        const over = b.spent > b.limit;
        const warn = !over && pct >= 80;
        const barColor = over ? Colors.expense : warn ? Colors.warning : Colors.income;

        return (
          <View key={b.id} style={[styles.budgetCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <View style={styles.budgetHeader}>
              <Text style={{ fontSize: 20, marginRight: 10 }}>{b.emoji}</Text>
              <Text style={[styles.budgetCat, { color: t.text }]}>{b.category}</Text>
              <View style={{ flex: 1 }} />
              {over && (
                <View style={[styles.badge, { backgroundColor: Colors.expenseDim }]}>
                  <Text style={[styles.badgeText, { color: Colors.expense }]}>Over</Text>
                </View>
              )}
              {warn && (
                <View style={[styles.badge, { backgroundColor: Colors.warningDim }]}>
                  <Text style={[styles.badgeText, { color: Colors.warning }]}>Alert</Text>
                </View>
              )}
            </View>

            <View style={[styles.progressBg, { backgroundColor: t.surface }]}>
              <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
            </View>

            <View style={styles.budgetFooter}>
              <Text style={[styles.budgetSpent, { color: over ? Colors.expense : t.text }]}>
                {fmt(b.spent)}
              </Text>
              <Text style={[styles.budgetOf, { color: t.textMuted }]}> of {fmt(b.limit)}</Text>
              <View style={{ flex: 1 }} />
              <Text style={[styles.budgetPct, { color: barColor }]}>{Math.round(pct)}%</Text>
            </View>
          </View>
        );
      })}

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 20 },
  overviewCard: { borderRadius: 20, padding: 24, marginBottom: 16 },
  overviewLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  overviewAmount: { color: '#fff', fontSize: 34, fontWeight: '700', letterSpacing: -1, marginBottom: 6 },
  overviewSub: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  alertBadge: { backgroundColor: 'rgba(251,191,36,0.2)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start', marginTop: 12 },
  alertText: { color: Colors.warning, fontSize: 12, fontWeight: '500' },
  addBtn: { borderRadius: 14, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center', marginBottom: 20 },
  budgetCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 10 },
  budgetHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  budgetCat: { fontSize: 15, fontWeight: '600' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  progressBg: { height: 8, borderRadius: 4, marginBottom: 10, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  budgetFooter: { flexDirection: 'row', alignItems: 'center' },
  budgetSpent: { fontSize: 14, fontWeight: '600' },
  budgetOf: { fontSize: 14 },
  budgetPct: { fontSize: 13, fontWeight: '600' },
});
