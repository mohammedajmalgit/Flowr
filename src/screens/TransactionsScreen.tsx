import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme, Colors } from '../theme';

const TRANSACTIONS = [
  {
    date: 'Today, Jun 7',
    items: [
      { id: '1', label: 'Swiggy', category: 'Food', amount: -450, account: 'PhonePe', emoji: '🍔', tags: ['#lunch'] },
      { id: '2', label: 'Uber', category: 'Transport', amount: -320, account: 'HDFC', emoji: '🚗', tags: [] },
    ],
  },
  {
    date: 'Jun 4',
    items: [
      { id: '3', label: 'Electricity Bill', category: 'Bills', amount: -1850, account: 'HDFC', emoji: '⚡', tags: ['#home'] },
      { id: '4', label: 'Freelance Payment', category: 'Income', amount: 12000, account: 'HDFC', emoji: '💻', tags: ['#work'] },
    ],
  },
  {
    date: 'Jun 3',
    items: [
      { id: '5', label: 'Amazon', category: 'Shopping', amount: -3200, account: 'Axis CC', emoji: '🛍️', tags: [] },
      { id: '6', label: 'Netflix', category: 'Entertainment', amount: -649, account: 'Axis CC', emoji: '🎬', tags: [] },
    ],
  },
  {
    date: 'Jun 2',
    items: [
      { id: '7', label: 'Petrol', category: 'Transport', amount: -2500, account: 'Cash', emoji: '⛽', tags: [] },
      { id: '8', label: 'Pharmacy', category: 'Health', amount: -380, account: 'Cash', emoji: '💊', tags: [] },
    ],
  },
  {
    date: 'Jun 1',
    items: [
      { id: '9', label: 'Salary', category: 'Income', amount: 85000, account: 'HDFC', emoji: '💼', tags: ['#work'] },
    ],
  },
];

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs}`;
}

export default function TransactionsScreen() {
  const t = useTheme();
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Transactions</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={() => setShowSearch(!showSearch)}
          >
            <Text style={{ fontSize: 16 }}>🔍</Text>
          </TouchableOpacity>
          <View style={{ width: 8 }} />
          <TouchableOpacity style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}>
            <Text style={{ fontSize: 16 }}>⊞</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Search Bar */}
      {showSearch && (
        <View style={[styles.searchBar, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={{ fontSize: 16, marginRight: 8 }}>🔍</Text>
          <TextInput
            style={[styles.searchInput, { color: t.text }]}
            placeholder="Search transactions…"
            placeholderTextColor={t.textMuted}
            value={search}
            onChangeText={setSearch}
            autoFocus
          />
        </View>
      )}

      {/* Month selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.monthScroll}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {['Apr', 'May', 'Jun', 'Jul'].map((m, i) => (
          <TouchableOpacity
            key={m}
            style={[
              styles.monthChip,
              {
                backgroundColor: i === 2 ? Colors.primary : t.card,
                borderColor: i === 2 ? Colors.primary : t.border,
              },
            ]}
          >
            <Text
              style={[
                styles.monthLabel,
                { color: i === 2 ? '#fff' : t.textSecondary },
              ]}
            >
              {m} {i === 2 ? '2025' : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Summary strip */}
      <View style={[styles.summaryStrip, { backgroundColor: t.surface }]}>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryLabel, { color: t.textMuted }]}>Income</Text>
          <Text style={[styles.summaryValue, { color: Colors.income }]}>+₹97K</Text>
        </View>
        <View style={[styles.summaryDivider, { backgroundColor: t.border }]} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryLabel, { color: t.textMuted }]}>Expenses</Text>
          <Text style={[styles.summaryValue, { color: Colors.expense }]}>−₹32.4K</Text>
        </View>
        <View style={[styles.summaryDivider, { backgroundColor: t.border }]} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryLabel, { color: t.textMuted }]}>Net</Text>
          <Text style={[styles.summaryValue, { color: Colors.primary }]}>₹64.6K</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {TRANSACTIONS.map((group) => (
          <View key={group.date} style={styles.group}>
            <Text style={[styles.groupDate, { color: t.textMuted }]}>{group.date}</Text>
            <View style={[styles.groupList, { backgroundColor: t.card, borderColor: t.border }]}>
              {group.items.map((tx, i) => (
                <TouchableOpacity
                  key={tx.id}
                  style={[
                    styles.txRow,
                    i < group.items.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.border },
                  ]}
                  activeOpacity={0.7}
                >
                  <View style={[styles.txEmoji, { backgroundColor: t.surface }]}>
                    <Text style={{ fontSize: 18 }}>{tx.emoji}</Text>
                  </View>
                  <View style={styles.txInfo}>
                    <Text style={[styles.txLabel, { color: t.text }]}>{tx.label}</Text>
                    <Text style={[styles.txMeta, { color: t.textMuted }]}>
                      {tx.category} · {tx.account}
                      {tx.tags.length > 0 ? '  ' + tx.tags.join(' ') : ''}
                    </Text>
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
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}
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
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  headerActions: { flexDirection: 'row' },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 15 },
  monthScroll: { marginBottom: 12 },
  monthChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
    borderWidth: 1,
  },
  monthLabel: { fontSize: 13, fontWeight: '500' },
  summaryStrip: {
    flexDirection: 'row',
    marginHorizontal: 20,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, marginBottom: 3 },
  summaryValue: { fontSize: 15, fontWeight: '700' },
  summaryDivider: { width: 1, marginVertical: 4 },
  scroll: { paddingHorizontal: 20 },
  group: { marginBottom: 20 },
  groupDate: { fontSize: 12, fontWeight: '500', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  groupList: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  txRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  txEmoji: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  txInfo: { flex: 1 },
  txLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  txMeta: { fontSize: 12 },
  txAmount: { fontSize: 15, fontWeight: '600' },
});
