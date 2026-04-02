import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme, Colors } from '../theme';

type Tab = 'Recurring' | 'EMIs';

const RECURRING = [
  { id: '1', label: 'Rent', amount: 18000, freq: 'Monthly', next: 'Jul 1', emoji: '🏠', account: 'Federal' },
  { id: '2', label: 'Netflix', amount: 649, freq: 'Monthly', next: 'Jun 14', emoji: '🎬', account: 'Axis CC' },
  { id: '3', label: 'Spotify', amount: 119, freq: 'Monthly', next: 'Jun 21', emoji: '🎵', account: 'Axis CC' },
  { id: '4', label: 'Gym', amount: 2000, freq: 'Monthly', next: 'Jul 1', emoji: '🏋️', account: 'Cash' },
  { id: '5', label: 'Salary', amount: 85000, freq: 'Monthly', next: 'Jul 1', emoji: '💼', account: 'Federal', isIncome: true },
];

const EMIS = [
  {
    id: '1',
    label: 'Car Loan',
    bank: 'SBI',
    emoji: '🚗',
    amount: 8500,
    totalInstallments: 48,
    paid: 20,
    startDate: 'Oct 2023',
    endDate: 'Sep 2027',
    totalAmount: 408000,
  },
  {
    id: '2',
    label: 'Axis Credit Card EMI',
    bank: 'Axis Bank',
    emoji: '💳',
    amount: 4200,
    totalInstallments: 18,
    paid: 4,
    startDate: 'Mar 2025',
    endDate: 'Aug 2026',
    totalAmount: 75600,
  },
];

function fmt(n: number): string {
  return n >= 1000 ? `₹${(n / 1000).toFixed(1)}K` : `₹${n}`;
}

export default function RecurringScreen() {
  const t = useTheme();
  const [activeTab, setActiveTab] = useState<Tab>('Recurring');

  return (
    <ScrollView style={[{ flex: 1, backgroundColor: t.bg }]} contentContainerStyle={styles.scroll}>
      {/* Tab Switcher */}
      <View style={[styles.tabRow, { backgroundColor: t.surface }]}>
        {(['Recurring', 'EMIs'] as Tab[]).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.tabBtn, activeTab === tab && { backgroundColor: Colors.primary }]}
            onPress={() => setActiveTab(tab)}
          >
            <Text style={[styles.tabLabel, { color: activeTab === tab ? '#fff' : t.textSecondary }]}>
              {tab}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity style={[styles.addBtn, { backgroundColor: Colors.primaryDim, borderColor: Colors.primary }]}>
        <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: '600' }}>+ Add {activeTab === 'EMIs' ? 'EMI' : 'Recurring'}</Text>
      </TouchableOpacity>

      {activeTab === 'Recurring' && (
        <View style={[styles.list, { backgroundColor: t.card, borderColor: t.border }]}>
          {RECURRING.map((r, i) => (
            <View
              key={r.id}
              style={[
                styles.recurRow,
                i < RECURRING.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
              ]}
            >
              <View style={[styles.emojiBox, { backgroundColor: t.surface }]}>
                <Text style={{ fontSize: 18 }}>{r.emoji}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.recurLabel, { color: t.text }]}>{r.label}</Text>
                <Text style={[styles.recurMeta, { color: t.textMuted }]}>
                  {r.freq} · {r.account} · Next: {r.next}
                </Text>
              </View>
              <Text
                style={[
                  styles.recurAmount,
                  { color: r.isIncome ? Colors.income : Colors.expense },
                ]}
              >
                {r.isIncome ? '+' : '−'}{fmt(r.amount)}
              </Text>
            </View>
          ))}
        </View>
      )}

      {activeTab === 'EMIs' && (
        <>
          {EMIS.map((emi) => {
            const remaining = emi.totalInstallments - emi.paid;
            const pct = (emi.paid / emi.totalInstallments) * 100;
            const totalRemaining = remaining * emi.amount;

            return (
              <View key={emi.id} style={[styles.emiCard, { backgroundColor: t.card, borderColor: t.border }]}>
                <View style={styles.emiHeader}>
                  <Text style={{ fontSize: 22, marginRight: 12 }}>{emi.emoji}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.emiLabel, { color: t.text }]}>{emi.label}</Text>
                    <Text style={[styles.emiBankDate, { color: t.textMuted }]}>
                      {emi.bank} · {emi.startDate} – {emi.endDate}
                    </Text>
                  </View>
                  <Text style={[styles.emiMonthly, { color: Colors.expense }]}>
                    {fmt(emi.amount)}/mo
                  </Text>
                </View>

                <View style={[styles.progressBg, { backgroundColor: t.surface }]}>
                  <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: Colors.primary }]} />
                </View>

                <View style={styles.emiStats}>
                  <View style={styles.emiStat}>
                    <Text style={[styles.emiStatVal, { color: Colors.income }]}>{emi.paid}</Text>
                    <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Paid</Text>
                  </View>
                  <View style={styles.emiStat}>
                    <Text style={[styles.emiStatVal, { color: Colors.warning }]}>{remaining}</Text>
                    <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Left</Text>
                  </View>
                  <View style={styles.emiStat}>
                    <Text style={[styles.emiStatVal, { color: t.text }]}>{fmt(emi.totalAmount)}</Text>
                    <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Total</Text>
                  </View>
                  <View style={styles.emiStat}>
                    <Text style={[styles.emiStatVal, { color: Colors.expense }]}>{fmt(totalRemaining)}</Text>
                    <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Remaining</Text>
                  </View>
                </View>

                <TouchableOpacity style={[styles.foreclosureBtn, { borderTopColor: t.border }]}>
                  <Text style={[styles.foreclosureText, { color: t.textSecondary }]}>Mark as foreclosed</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </>
      )}

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 20 },
  tabRow: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 16 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabLabel: { fontSize: 14, fontWeight: '600' },
  addBtn: { borderRadius: 14, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center', marginBottom: 20 },
  list: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 20 },
  recurRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  emojiBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  recurLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  recurMeta: { fontSize: 12 },
  recurAmount: { fontSize: 15, fontWeight: '600' },
  emiCard: { borderRadius: 16, borderWidth: 1, marginBottom: 14, overflow: 'hidden' },
  emiHeader: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  emiLabel: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  emiBankDate: { fontSize: 12 },
  emiMonthly: { fontSize: 15, fontWeight: '600' },
  progressBg: { height: 6, marginHorizontal: 16, borderRadius: 3, marginBottom: 14, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  emiStats: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 16 },
  emiStat: { flex: 1, alignItems: 'center' },
  emiStatVal: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  emiStatLabel: { fontSize: 10 },
  foreclosureBtn: { borderTopWidth: 1, paddingVertical: 12, alignItems: 'center' },
  foreclosureText: { fontSize: 13 },
});
