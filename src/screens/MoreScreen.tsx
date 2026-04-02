import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme, Colors } from '../theme';
import type { RootStackParamList } from '../navigation/types';
import { getDb } from '../db/client';
import { transactions } from '../db/schema';
import { and, gte, lte } from 'drizzle-orm';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MENU_ITEMS: {
  id: keyof RootStackParamList | null;
  label: string;
  desc: string;
  emoji: string;
  color: string;
}[] = [
  { id: 'Budget', label: 'Budgets', desc: 'Set category limits', emoji: '🎯', color: '#818CF8' },
  { id: 'Categories', label: 'Categories', desc: 'Manage income & expense', emoji: '🏷️', color: '#34D399' },
  { id: 'Split', label: 'Split & Payback', desc: 'Track shared expenses', emoji: '🤝', color: '#60A5FA' },
  { id: 'Forecast', label: 'Forecast', desc: '10-year cashflow view', emoji: '📈', color: '#FBBF24' },
  { id: 'Recurring', label: 'Recurring & EMIs', desc: 'Auto-entries & loans', emoji: '🔁', color: '#F87171' },
  { id: 'Reports', label: 'Reports & Export', desc: 'PDF, CSV exports', emoji: '📊', color: '#A78BFA' },
  { id: null, label: 'Settings', desc: 'Preferences & security', emoji: '⚙️', color: '#8A8AA0' },
];

export default function MoreScreen() {
  const t = useTheme();
  const navigation = useNavigation<Nav>();
  const [income, setIncome] = useState(0);
  const [spent, setSpent] = useState(0);

  const loadStats = useCallback(async () => {
    const db = getDb();
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    const rows = await db
      .select({ type: transactions.type, amount: transactions.amount })
      .from(transactions)
      .where(and(gte(transactions.date, start), lte(transactions.date, end)));

    setIncome(rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0));
    setSpent(rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0));
  }, []);

  useFocusEffect(useCallback(() => { loadStats(); }, [loadStats]));

  function fmt(n: number): string {
    if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
    if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
    return `₹${n.toFixed(0)}`;
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>More</Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Quick Stats */}
        <View style={[styles.statsCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.statsTitle, { color: t.textSecondary }]}>This Month at a Glance</Text>
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: Colors.income }]}>{fmt(income)}</Text>
              <Text style={[styles.statLabel, { color: t.textMuted }]}>Income</Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: t.border }]} />
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: Colors.expense }]}>{fmt(spent)}</Text>
              <Text style={[styles.statLabel, { color: t.textMuted }]}>Spent</Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: t.border }]} />
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: Colors.primary }]}>{fmt(Math.max(0, income - spent))}</Text>
              <Text style={[styles.statLabel, { color: t.textMuted }]}>Saved</Text>
            </View>
          </View>
        </View>

        {/* Menu Grid */}
        <Text style={[styles.sectionTitle, { color: t.textSecondary }]}>Features</Text>
        <View style={styles.grid}>
          {MENU_ITEMS.map((item) => (
            <TouchableOpacity
              key={item.label}
              style={[styles.menuCard, { backgroundColor: t.card, borderColor: t.border }]}
              onPress={() => item.id && navigation.navigate(item.id as any)}
              activeOpacity={0.7}
            >
              <View style={[styles.menuIcon, { backgroundColor: item.color + '22' }]}>
                <Text style={{ fontSize: 24 }}>{item.emoji}</Text>
              </View>
              <Text style={[styles.menuLabel, { color: t.text }]}>{item.label}</Text>
              <Text style={[styles.menuDesc, { color: t.textMuted }]}>{item.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* App info */}
        <View style={[styles.appInfo, { borderTopColor: t.border }]}>
          <Text style={[styles.appName, { color: t.text }]}>Flowr</Text>
          <Text style={[styles.appVersion, { color: t.textMuted }]}>v1.0.0  ·  Your money, clearly.</Text>
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  scroll: { paddingHorizontal: 20 },
  statsCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 24,
  },
  statsTitle: { fontSize: 12, marginBottom: 12 },
  statsRow: { flexDirection: 'row', alignItems: 'center' },
  statItem: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 18, fontWeight: '700', marginBottom: 3 },
  statLabel: { fontSize: 11 },
  statDivider: { width: 1, height: 36 },
  sectionTitle: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 32 },
  menuCard: {
    width: '47.5%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  menuIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  menuLabel: { fontSize: 14, fontWeight: '600', marginBottom: 4 },
  menuDesc: { fontSize: 12, lineHeight: 16 },
  appInfo: { borderTopWidth: 1, paddingTop: 20, alignItems: 'center' },
  appName: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  appVersion: { fontSize: 12 },
});
