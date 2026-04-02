import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts } from '../db/schema';
import type { Account } from '../db/schema';
import type { MainTabNav } from '../navigation/types';
import { eq, asc } from 'drizzle-orm';

type AccountType = 'savings' | 'cash' | 'wallet' | 'credit';

const TYPE_COLORS: Record<AccountType, string> = {
  savings: '#818CF8',
  cash: '#34D399',
  wallet: '#60A5FA',
  credit: '#F87171',
};

const TYPE_ICONS: Record<AccountType, string> = {
  savings: '🏦',
  cash: '💵',
  wallet: '📱',
  credit: '💳',
};

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
  return `₹${abs.toFixed(0)}`;
}

function genId(): string {
  return `acc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// Given a statement close day, compute last close, next close, and due date
function computeCcCycle(
  statementDay: number,
  dueDateDay: number,
): { lastClose: Date; nextClose: Date; dueDate: Date } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  // Last close: most recent past statementDay
  let lastClose: Date;
  if (now.getDate() >= statementDay) {
    lastClose = new Date(y, m, statementDay);
  } else {
    lastClose = new Date(y, m - 1, statementDay);
  }

  // Next close: one month after lastClose
  const nextClose = new Date(lastClose.getFullYear(), lastClose.getMonth() + 1, statementDay);

  // Due date: dueDateDay in the month after nextClose
  const dueDate = new Date(nextClose.getFullYear(), nextClose.getMonth() + 1, dueDateDay);

  return { lastClose, nextClose, dueDate };
}

function shortDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

type FormState = {
  name: string;
  type: AccountType;
  openingBalance: string;
  accountNumber: string;
  creditLimit: string;
  statementDay: string;
  dueDateDay: string;
};

const emptyForm = (): FormState => ({
  name: '',
  type: 'savings',
  openingBalance: '0',
  accountNumber: '',
  creditLimit: '',
  statementDay: '',
  dueDateDay: '',
});

export default function AccountsScreen() {
  const t = useTheme();
  const navigation = useNavigation<MainTabNav>();
  const [accountList, setAccountList] = useState<Account[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());

  const loadAccounts = useCallback(async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(accounts)
      .where(eq(accounts.isArchived, false))
      .orderBy(asc(accounts.createdAt));
    setAccountList(rows);
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const openAdd = () => {
    setEditingId(null);
    setForm(emptyForm());
    setModalVisible(true);
  };

  const openEdit = (acc: Account) => {
    setEditingId(acc.id);
    setForm({
      name: acc.name,
      type: acc.type as AccountType,
      openingBalance: String(acc.openingBalance),
      accountNumber: acc.accountNumber ?? '',
      creditLimit: acc.creditLimit != null ? String(acc.creditLimit) : '',
      statementDay: acc.statementDay != null ? String(acc.statementDay) : '',
      dueDateDay: acc.dueDateDay != null ? String(acc.dueDateDay) : '',
    });
    setModalVisible(true);
  };

  const saveAccount = async () => {
    const name = form.name.trim();
    if (!name) {
      Alert.alert('Required', 'Account name cannot be empty.');
      return;
    }
    const db = getDb();
    const now = new Date();
    const openingBalance = parseFloat(form.openingBalance) || 0;
    const isCredit = form.type === 'credit';
    const balance = isCredit ? -openingBalance : openingBalance;
    const accountNumber = form.accountNumber.trim().replace(/\D/g, '').slice(0, 4) || null;

    if (editingId) {
      await db
        .update(accounts)
        .set({
          name,
          type: form.type,
          openingBalance,
          balance,
          icon: TYPE_ICONS[form.type],
          color: TYPE_COLORS[form.type],
          accountNumber,
          creditLimit: isCredit ? (parseFloat(form.creditLimit) || null) : null,
          statementDay: isCredit ? (parseInt(form.statementDay, 10) || null) : null,
          dueDateDay: isCredit ? (parseInt(form.dueDateDay, 10) || null) : null,
          updatedAt: now,
        })
        .where(eq(accounts.id, editingId));
    } else {
      await db.insert(accounts).values({
        id: genId(),
        name,
        type: form.type,
        openingBalance,
        balance,
        currency: 'INR',
        color: TYPE_COLORS[form.type],
        icon: TYPE_ICONS[form.type],
        accountNumber,
        creditLimit: isCredit ? (parseFloat(form.creditLimit) || null) : null,
        statementDay: isCredit ? (parseInt(form.statementDay, 10) || null) : null,
        dueDateDay: isCredit ? (parseInt(form.dueDateDay, 10) || null) : null,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    setModalVisible(false);
    loadAccounts();
  };

  const confirmDelete = (acc: Account) => {
    Alert.alert('Delete Account', `Delete "${acc.name}"? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const db = getDb();
          await db
            .update(accounts)
            .set({ isArchived: true, updatedAt: new Date() })
            .where(eq(accounts.id, acc.id));
          loadAccounts();
        },
      },
    ]);
  };

  const totalAssets = accountList
    .filter((a) => a.balance >= 0)
    .reduce((s, a) => s + a.balance, 0);
  const totalLiabilities = accountList
    .filter((a) => a.balance < 0)
    .reduce((s, a) => s + Math.abs(a.balance), 0);
  const netWorth = totalAssets - totalLiabilities;
  const creditAccounts = accountList.filter((a) => a.type === 'credit');

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Accounts</Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={openAdd}
        >
          <Text style={{ fontSize: 18, color: t.text }}>+</Text>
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
              <Text style={[styles.bannerValue, { color: 'rgba(255,255,255,0.8)' }]}>
                {fmt(totalLiabilities)}
              </Text>
            </View>
          </View>
        </View>

        {accountList.length === 0 && (
          <View style={styles.empty}>
            <Text style={{ fontSize: 40, marginBottom: 12 }}>🏦</Text>
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No accounts yet.{'\n'}Tap + to add one.
            </Text>
          </View>
        )}

        {/* Account Cards */}
        {accountList.map((acc) => {
          const color = TYPE_COLORS[acc.type as AccountType] ?? '#8A8AA0';
          const isCredit = acc.type === 'credit';
          const subtitle = acc.accountNumber
            ? `····  ${acc.accountNumber}`
            : acc.type.charAt(0).toUpperCase() + acc.type.slice(1);
          return (
            <TouchableOpacity
              key={acc.id}
              style={[styles.accountCard, { backgroundColor: t.card, borderColor: t.border }]}
              onPress={() => openEdit(acc)}
              onLongPress={() => confirmDelete(acc)}
              activeOpacity={0.7}
            >
              <View style={[styles.accountIconBox, { backgroundColor: color + '22' }]}>
                <Text style={{ fontSize: 22 }}>{acc.icon}</Text>
              </View>
              <View style={styles.accountInfo}>
                <Text style={[styles.accountName, { color: t.text }]}>{acc.name}</Text>
                <Text style={[styles.accountBank, { color: t.textMuted }]}>
                  {subtitle}{'  ·  Hold to delete'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.accountBalance, { color: isCredit ? Colors.expense : t.text }]}>
                  {isCredit ? '−' : ''}{fmt(Math.abs(acc.balance))}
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

        {/* Credit Card Details */}
        {creditAccounts.map((acc) => {
          const outstanding = Math.abs(acc.balance);
          const limit = acc.creditLimit ?? 0;
          const usedPct = limit > 0 ? Math.min(100, Math.round((outstanding / limit) * 100)) : 0;
          const minDue = Math.round(outstanding * 0.05);

          let cycleLabel: string | null = null;
          let dueDateLabel: string | null = null;
          let daysUntilDue: number | null = null;
          if (acc.statementDay && acc.dueDateDay) {
            const { lastClose, nextClose, dueDate } = computeCcCycle(acc.statementDay, acc.dueDateDay);
            cycleLabel = `${shortDate(lastClose)} – ${shortDate(nextClose)}`;
            dueDateLabel = shortDate(dueDate);
            daysUntilDue = Math.ceil((dueDate.getTime() - Date.now()) / 86400000);
          }

          const dueDateColor =
            daysUntilDue == null
              ? t.text
              : daysUntilDue < 0
                ? Colors.expense
                : daysUntilDue <= 7
                  ? Colors.warning
                  : t.text;

          return (
            <View
              key={`cc_${acc.id}`}
              style={[styles.ccCard, { backgroundColor: t.card, borderColor: t.border }]}
            >
              <Text style={[styles.ccTitle, { color: t.text }]}>{acc.name}</Text>
              <View style={styles.ccRow}>
                <View style={styles.ccItem}>
                  <Text style={[styles.ccLabel, { color: t.textMuted }]}>Outstanding</Text>
                  <Text style={[styles.ccValue, { color: Colors.expense }]}>
                    ₹{outstanding.toLocaleString('en-IN')}
                  </Text>
                </View>
                <View style={styles.ccItem}>
                  <Text style={[styles.ccLabel, { color: t.textMuted }]}>Min Due (5%)</Text>
                  <Text style={[styles.ccValue, { color: Colors.warning }]}>
                    ₹{minDue.toLocaleString('en-IN')}
                  </Text>
                </View>
                <View style={styles.ccItem}>
                  <Text style={[styles.ccLabel, { color: t.textMuted }]}>Due</Text>
                  <Text style={[styles.ccValue, { color: dueDateColor }]}>
                    {dueDateLabel
                      ? `${dueDateLabel}${daysUntilDue != null ? ` (${daysUntilDue}d)` : ''}`
                      : '—'}
                  </Text>
                </View>
              </View>
              {cycleLabel && (
                <Text style={[styles.ccCycle, { color: t.textMuted }]}>
                  Statement: {cycleLabel}
                </Text>
              )}
              {limit > 0 && (
                <>
                  <View style={[styles.ccProgressBg, { backgroundColor: t.surface }]}>
                    <View
                      style={[
                        styles.ccProgressFill,
                        { width: `${usedPct}%`, backgroundColor: Colors.expense },
                      ]}
                    />
                  </View>
                  <View style={styles.ccLimitRow}>
                    <Text style={[styles.ccLimitLabel, { color: t.textMuted }]}>
                      ₹{outstanding.toLocaleString('en-IN')} of ₹{limit.toLocaleString('en-IN')} used
                    </Text>
                    <Text style={[styles.ccLimitPct, { color: Colors.expense }]}>{usedPct}%</Text>
                  </View>
                </>
              )}
            </View>
          );
        })}

        {/* Fund Transfer */}
        <TouchableOpacity
          style={[
            styles.transferBtn,
            { backgroundColor: Colors.primaryDim, borderColor: Colors.primary },
          ]}
          onPress={() => navigation.navigate('AddTransaction', { preset: 'transfer' })}
        >
          <Text style={{ fontSize: 16, marginRight: 8 }}>⇄</Text>
          <Text style={[styles.transferLabel, { color: Colors.primary }]}>Fund Transfer</Text>
        </TouchableOpacity>

        <View style={{ height: 24 }} />
      </ScrollView>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />
          <View style={[styles.modalSheet, { backgroundColor: t.surface }]}>
            <View style={[styles.modalHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.modalTitle, { color: t.text }]}>
              {editingId ? 'Edit Account' : 'New Account'}
            </Text>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Type */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>TYPE</Text>
              <View style={styles.typeRow}>
                {(['savings', 'cash', 'wallet', 'credit'] as AccountType[]).map((type) => (
                  <TouchableOpacity
                    key={type}
                    style={[
                      styles.typeChip,
                      {
                        borderColor:
                          form.type === type ? TYPE_COLORS[type] : t.border,
                        backgroundColor:
                          form.type === type ? TYPE_COLORS[type] + '22' : t.card,
                      },
                    ]}
                    onPress={() => setForm((f) => ({ ...f, type }))}
                  >
                    <Text style={{ fontSize: 18 }}>{TYPE_ICONS[type]}</Text>
                    <Text
                      style={[
                        styles.typeChipLabel,
                        { color: form.type === type ? TYPE_COLORS[type] : t.textMuted },
                      ]}
                    >
                      {type.charAt(0).toUpperCase() + type.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Name */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>NAME</Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: t.card, color: t.text, borderColor: t.border },
                ]}
                value={form.name}
                onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
                placeholder={
                  form.type === 'savings'
                    ? 'e.g. Bank Savings'
                    : form.type === 'credit'
                      ? 'e.g. Axis Credit Card'
                      : form.type === 'wallet'
                        ? 'e.g. PhonePe Wallet'
                        : 'e.g. Cash'
                }
                placeholderTextColor={t.textMuted}
              />

              {/* Last 4 digits (savings, wallet, credit only — skip for cash) */}
              {form.type !== 'cash' && (
                <>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>LAST 4 DIGITS</Text>
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: t.card, color: t.text, borderColor: t.border },
                    ]}
                    value={form.accountNumber}
                    onChangeText={(v) => setForm((f) => ({ ...f, accountNumber: v.replace(/\D/g, '').slice(0, 4) }))}
                    placeholder="e.g. 4242"
                    placeholderTextColor={t.textMuted}
                    keyboardType="number-pad"
                    maxLength={4}
                  />
                </>
              )}

              {/* Opening Balance / Outstanding */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>
                {form.type === 'credit' ? 'CURRENT OUTSTANDING (₹)' : 'OPENING BALANCE (₹)'}
              </Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: t.card, color: t.text, borderColor: t.border },
                ]}
                value={form.openingBalance}
                onChangeText={(v) => setForm((f) => ({ ...f, openingBalance: v }))}
                placeholder="0"
                placeholderTextColor={t.textMuted}
                keyboardType="numeric"
              />

              {/* Credit card extra fields */}
              {form.type === 'credit' && (
                <>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>CREDIT LIMIT (₹)</Text>
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: t.card, color: t.text, borderColor: t.border },
                    ]}
                    value={form.creditLimit}
                    onChangeText={(v) => setForm((f) => ({ ...f, creditLimit: v }))}
                    placeholder="e.g. 100000"
                    placeholderTextColor={t.textMuted}
                    keyboardType="numeric"
                  />
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.fieldLabel, { color: t.textMuted }]}>STATEMENT DAY</Text>
                      <TextInput
                        style={[
                          styles.input,
                          { backgroundColor: t.card, color: t.text, borderColor: t.border },
                        ]}
                        value={form.statementDay}
                        onChangeText={(v) => setForm((f) => ({ ...f, statementDay: v }))}
                        placeholder="1–31"
                        placeholderTextColor={t.textMuted}
                        keyboardType="number-pad"
                        maxLength={2}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.fieldLabel, { color: t.textMuted }]}>DUE DATE DAY</Text>
                      <TextInput
                        style={[
                          styles.input,
                          { backgroundColor: t.card, color: t.text, borderColor: t.border },
                        ]}
                        value={form.dueDateDay}
                        onChangeText={(v) => setForm((f) => ({ ...f, dueDateDay: v }))}
                        placeholder="1–31"
                        placeholderTextColor={t.textMuted}
                        keyboardType="number-pad"
                        maxLength={2}
                      />
                    </View>
                  </View>
                </>
              )}

              <View style={{ height: 16 }} />
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.cancelBtn, { borderColor: t.border }]}
                onPress={() => setModalVisible(false)}
              >
                <Text style={[styles.cancelBtnText, { color: t.textMuted }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={saveAccount}>
                <Text style={styles.saveBtnText}>{editingId ? 'Save Changes' : 'Add Account'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  banner: { borderRadius: 20, padding: 20, marginBottom: 20 },
  bannerRow: { flexDirection: 'row', alignItems: 'center' },
  bannerItem: { flex: 1 },
  bannerItemCenter: { flex: 1.2, alignItems: 'center' },
  bannerLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, marginBottom: 4 },
  bannerValue: { color: '#fff', fontSize: 17, fontWeight: '600' },
  bannerNetLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 11, marginBottom: 4 },
  bannerNet: { color: '#fff', fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  bannerDivider: {
    width: 1,
    height: 40,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginHorizontal: 12,
  },
  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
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
  accountBank: { fontSize: 11 },
  accountBalance: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  typeBadgeText: { fontSize: 10, fontWeight: '600' },
  ccCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  ccTitle: { fontSize: 14, fontWeight: '600', marginBottom: 12 },
  ccRow: { flexDirection: 'row', marginBottom: 10 },
  ccItem: { flex: 1 },
  ccLabel: { fontSize: 11, marginBottom: 3 },
  ccValue: { fontSize: 14, fontWeight: '600' },
  ccCycle: { fontSize: 11, marginBottom: 10 },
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
    marginBottom: 8,
  },
  transferLabel: { fontSize: 15, fontWeight: '600' },
  // Modal
  modalOverlay: { flex: 1 },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    maxHeight: '85%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 20 },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 8,
    marginTop: 16,
  },
  typeRow: { flexDirection: 'row', gap: 8 },
  typeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    gap: 4,
  },
  typeChipLabel: { fontSize: 10, fontWeight: '600' },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  cancelBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelBtnText: { fontSize: 15, fontWeight: '600' },
  saveBtn: {
    flex: 2,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: Colors.primary,
  },
  saveBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
