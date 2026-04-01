import React from 'react';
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

type AccountType = 'savings' | 'cash' | 'wallet' | 'credit';

const ACCOUNTS: {
  id: string;
  name: string;
  bank: string;
  balance: number;
  type: AccountType;
  emoji: string;
  last4?: string;
}[] = [
  { id: '1', name: 'HDFC Savings', bank: 'HDFC Bank', balance: 125000, type: 'savings', emoji: '🏦', last4: '3421' },
  { id: '2', name: 'Cash', bank: 'In hand', balance: 8500, type: 'cash', emoji: '💵' },
  { id: '3', name: 'PhonePe Wallet', bank: 'PhonePe', balance: 3200, type: 'wallet', emoji: '📱' },
  { id: '4', name: 'Axis Credit Card', bank: 'Axis Bank', balance: -15200, type: 'credit', emoji: '💳', last4: '8801' },
];

const TYPE_COLORS: Record<AccountType, string> = {
  savings: '#818CF8',
  cash: '#34D399',
  wallet: '#60A5FA',
  credit: '#F87171',
};

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs}`;
}

export default function AccountsScreen() {
  const t = useTheme();

  const totalAssets = ACCOUNTS.filter((a) => a.balance > 0).reduce((s, a) => s + a.balance, 0);
  const totalLiabilities = ACCOUNTS.filter((a) => a.balance < 0).reduce((s, a) => s + Math.abs(a.balance), 0);
  const netWorth = totalAssets - totalLiabilities;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Accounts</Text>
        <TouchableOpacity style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={{ fontSize: 18 }}>+</Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Net Worth Banner */}
        <View style={[styles.banner, { backgroundColor: Colors.primary }]}>
          <View style={styles.bannerRow}>
            <View style={styles.bannerItem}>
              <Text style={styles.bannerLabel}>Assets</Text>
              <Text style={styles.bannerValue}>{fmt(totalAssets)}</Text>
            </View>
            <View style={styles.bannerDivider} />
            <View style={styles.bannerItemCenter}>
              <Text style={styles.bannerNetLabel}>Net Worth</Text>
              <Text style={styles.bannerNet}>{fmt(netWorth)}</Text>
            </View>
            <View style={styles.bannerDivider} />
            <View style={[styles.bannerItem, { alignItems: 'flex-end' }]}>
              <Text style={styles.bannerLabel}>Liabilities</Text>
              <Text style={[styles.bannerValue, { color: 'rgba(255,255,255,0.8)' }]}>{fmt(totalLiabilities)}</Text>
            </View>
          </View>
        </View>

        {/* Account Cards */}
        {ACCOUNTS.map((acc) => {
          const color = TYPE_COLORS[acc.type];
          const isCredit = acc.type === 'credit';
          return (
            <TouchableOpacity
              key={acc.id}
              style={[styles.accountCard, { backgroundColor: t.card, borderColor: t.border }]}
              activeOpacity={0.7}
            >
              <View style={[styles.accountIconBox, { backgroundColor: color + '22' }]}>
                <Text style={{ fontSize: 22 }}>{acc.emoji}</Text>
              </View>
              <View style={styles.accountInfo}>
                <Text style={[styles.accountName, { color: t.text }]}>{acc.name}</Text>
                <Text style={[styles.accountBank, { color: t.textMuted }]}>
                  {acc.bank}
                  {acc.last4 ? `  ·  ····${acc.last4}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text
                  style={[
                    styles.accountBalance,
                    { color: isCredit ? Colors.expense : t.text },
                  ]}
                >
                  {isCredit ? '−' : ''}{fmt(acc.balance)}
                </Text>
                <View style={[styles.typeBadge, { backgroundColor: color + '22' }]}>
                  <Text style={[styles.typeBadgeText, { color }]}>
                    {acc.type.charAt(0).toUpperCase() + acc.type.slice(1)}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })}

        {/* Credit Card Detail */}
        <View style={[styles.ccCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.ccTitle, { color: t.text }]}>Axis Credit Card</Text>
          <View style={styles.ccRow}>
            <View style={styles.ccItem}>
              <Text style={[styles.ccLabel, { color: t.textMuted }]}>Outstanding</Text>
              <Text style={[styles.ccValue, { color: Colors.expense }]}>₹15,200</Text>
            </View>
            <View style={styles.ccItem}>
              <Text style={[styles.ccLabel, { color: t.textMuted }]}>Min Due</Text>
              <Text style={[styles.ccValue, { color: Colors.warning }]}>₹760</Text>
            </View>
            <View style={styles.ccItem}>
              <Text style={[styles.ccLabel, { color: t.textMuted }]}>Due Date</Text>
              <Text style={[styles.ccValue, { color: t.text }]}>Jun 18</Text>
            </View>
          </View>
          <View style={[styles.ccProgressBg, { backgroundColor: t.surface }]}>
            <View style={[styles.ccProgressFill, { width: '38%', backgroundColor: Colors.expense }]} />
          </View>
          <View style={styles.ccLimitRow}>
            <Text style={[styles.ccLimitLabel, { color: t.textMuted }]}>₹15,200 of ₹40,000 used</Text>
            <Text style={[styles.ccLimitPct, { color: Colors.expense }]}>38%</Text>
          </View>
        </View>

        {/* Transfer Button */}
        <TouchableOpacity style={[styles.transferBtn, { backgroundColor: Colors.primaryDim, borderColor: Colors.primary }]}>
          <Text style={{ fontSize: 16, marginRight: 8 }}>⇄</Text>
          <Text style={[styles.transferLabel, { color: Colors.primary }]}>Fund Transfer</Text>
        </TouchableOpacity>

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
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  scroll: { paddingHorizontal: 20 },
  banner: {
    borderRadius: 20,
    padding: 20,
    marginBottom: 20,
  },
  bannerRow: { flexDirection: 'row', alignItems: 'center' },
  bannerItem: { flex: 1 },
  bannerItemCenter: { flex: 1.2, alignItems: 'center' },
  bannerLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, marginBottom: 4 },
  bannerValue: { color: '#fff', fontSize: 17, fontWeight: '600' },
  bannerNetLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 11, marginBottom: 4 },
  bannerNet: { color: '#fff', fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  bannerDivider: { width: 1, height: 40, backgroundColor: 'rgba(255,255,255,0.2)', marginHorizontal: 12 },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 10,
  },
  accountIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  accountInfo: { flex: 1 },
  accountName: { fontSize: 15, fontWeight: '600', marginBottom: 3 },
  accountBank: { fontSize: 12 },
  accountBalance: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  typeBadgeText: { fontSize: 10, fontWeight: '600' },
  ccCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginTop: 4,
    marginBottom: 14,
  },
  ccTitle: { fontSize: 14, fontWeight: '600', marginBottom: 12 },
  ccRow: { flexDirection: 'row', marginBottom: 14 },
  ccItem: { flex: 1 },
  ccLabel: { fontSize: 11, marginBottom: 3 },
  ccValue: { fontSize: 15, fontWeight: '600' },
  ccProgressBg: { height: 6, borderRadius: 3, marginBottom: 6, overflow: 'hidden' },
  ccProgressFill: { height: '100%', borderRadius: 3 },
  ccLimitRow: { flexDirection: 'row', justifyContent: 'space-between' },
  ccLimitLabel: { fontSize: 11 },
  ccLimitPct: { fontSize: 11, fontWeight: '600' },
  transferBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1.5,
    paddingVertical: 14,
  },
  transferLabel: { fontSize: 15, fontWeight: '600' },
});
