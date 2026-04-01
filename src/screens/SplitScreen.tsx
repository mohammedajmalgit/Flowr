import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme, Colors } from '../theme';

const SPLITS = [
  {
    id: '1',
    person: 'Rahul',
    avatar: '👨',
    balance: 1250,
    direction: 'owes_you' as const,
    items: [
      { desc: 'Dinner at Barbeque Nation', amount: 1800, your: 900, their: 900, date: 'Jun 3' },
      { desc: 'Petrol share', amount: 700, your: 350, their: 350, date: 'Jun 1' },
    ],
  },
  {
    id: '2',
    person: 'Priya',
    avatar: '👩',
    balance: 800,
    direction: 'you_owe' as const,
    items: [
      { desc: 'Movie tickets', amount: 1600, your: 800, their: 800, date: 'May 30' },
    ],
  },
  {
    id: '3',
    person: 'Arjun',
    avatar: '🧑',
    balance: 2100,
    direction: 'owes_you' as const,
    items: [
      { desc: 'Hotel booking', amount: 6300, your: 2100, their: 4200, date: 'May 22' },
    ],
  },
];

export default function SplitScreen() {
  const t = useTheme();

  const youAreOwed = SPLITS.filter((s) => s.direction === 'owes_you').reduce((sum, s) => sum + s.balance, 0);
  const youOwe = SPLITS.filter((s) => s.direction === 'you_owe').reduce((sum, s) => sum + s.balance, 0);

  return (
    <ScrollView style={[{ flex: 1, backgroundColor: t.bg }]} contentContainerStyle={styles.scroll}>
      {/* Summary */}
      <View style={styles.summaryRow}>
        <View style={[styles.summaryCard, { backgroundColor: Colors.incomeDim, flex: 1 }]}>
          <Text style={[styles.summaryLabel, { color: Colors.income }]}>You are owed</Text>
          <Text style={[styles.summaryValue, { color: Colors.income }]}>₹{youAreOwed.toLocaleString()}</Text>
        </View>
        <View style={{ width: 12 }} />
        <View style={[styles.summaryCard, { backgroundColor: Colors.expenseDim, flex: 1 }]}>
          <Text style={[styles.summaryLabel, { color: Colors.expense }]}>You owe</Text>
          <Text style={[styles.summaryValue, { color: Colors.expense }]}>₹{youOwe.toLocaleString()}</Text>
        </View>
      </View>

      <TouchableOpacity style={[styles.addBtn, { backgroundColor: Colors.primaryDim, borderColor: Colors.primary }]}>
        <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: '600' }}>+ New Split</Text>
      </TouchableOpacity>

      {SPLITS.map((s) => {
        const owesYou = s.direction === 'owes_you';
        const color = owesYou ? Colors.income : Colors.expense;

        return (
          <View key={s.id} style={[styles.splitCard, { backgroundColor: t.card, borderColor: t.border }]}>
            {/* Person header */}
            <View style={styles.personRow}>
              <View style={[styles.avatar, { backgroundColor: t.surface }]}>
                <Text style={{ fontSize: 22 }}>{s.avatar}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.personName, { color: t.text }]}>{s.person}</Text>
                <Text style={[styles.personStatus, { color }]}>
                  {owesYou ? 'Owes you' : 'You owe'} ₹{s.balance.toLocaleString()}
                </Text>
              </View>
              <TouchableOpacity style={[styles.settleBtn, { backgroundColor: color + '22', borderColor: color }]}>
                <Text style={[styles.settleBtnText, { color }]}>Settle</Text>
              </TouchableOpacity>
            </View>

            {/* Expenses */}
            {s.items.map((item, i) => (
              <View
                key={i}
                style={[
                  styles.expenseRow,
                  { borderTopColor: t.border, borderTopWidth: 1 },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.expenseDesc, { color: t.text }]}>{item.desc}</Text>
                  <Text style={[styles.expenseDate, { color: t.textMuted }]}>{item.date}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.expenseTotal, { color: t.textSecondary }]}>₹{item.amount.toLocaleString()}</Text>
                  <Text style={[styles.expenseShare, { color }]}>
                    {owesYou ? 'Their' : 'Your'}: ₹{(owesYou ? item.their : item.your).toLocaleString()}
                  </Text>
                </View>
              </View>
            ))}

            {/* Remind */}
            {owesYou && (
              <TouchableOpacity style={[styles.remindBtn, { borderTopColor: t.border }]}>
                <Text style={[styles.remindText, { color: Colors.primary }]}>Send reminder 💬</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 20 },
  summaryRow: { flexDirection: 'row', marginBottom: 16 },
  summaryCard: { borderRadius: 14, padding: 14 },
  summaryLabel: { fontSize: 12, marginBottom: 4 },
  summaryValue: { fontSize: 20, fontWeight: '700' },
  addBtn: { borderRadius: 14, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center', marginBottom: 20 },
  splitCard: { borderRadius: 16, borderWidth: 1, marginBottom: 14, overflow: 'hidden' },
  personRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  personName: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  personStatus: { fontSize: 13 },
  settleBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
  settleBtnText: { fontSize: 13, fontWeight: '600' },
  expenseRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  expenseDesc: { fontSize: 13, fontWeight: '500', marginBottom: 2 },
  expenseDate: { fontSize: 11 },
  expenseTotal: { fontSize: 13, marginBottom: 2 },
  expenseShare: { fontSize: 12, fontWeight: '500' },
  remindBtn: { borderTopWidth: 1, paddingVertical: 12, alignItems: 'center' },
  remindText: { fontSize: 13, fontWeight: '500' },
});
