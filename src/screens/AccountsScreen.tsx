import React, { useState, useCallback } from 'react';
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
  ActivityIndicator,
} from 'react-native';
import { Plus, EyeOff, Landmark, ArrowLeftRight, ChevronUp, ChevronDown, ArrowUpDown } from 'lucide-react-native';
import { CategoryIcon } from '../components/CategoryIcon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, custodyEntries, recurring, emis } from '../db/schema';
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
  savings: 'landmark',
  cash: 'banknote',
  wallet: 'smartphone',
  credit: 'credit-card',
};

function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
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
  isExcluded: boolean;
};

const emptyForm = (): FormState => ({
  name: '',
  type: 'savings',
  openingBalance: '0',
  accountNumber: '',
  creditLimit: '',
  statementDay: '',
  dueDateDay: '',
  isExcluded: false,
});

export default function AccountsScreen() {
  const t = useTheme();
  const navigation = useNavigation<MainTabNav>();
  const [accountList, setAccountList] = useState<Account[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [originalType, setOriginalType] = useState<AccountType | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [custodySums, setCustodySums] = useState<Record<string, number>>({});
  const [expandedCcId, setExpandedCcId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [reorderMode, setReorderMode] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoadError(false);
    setIsLoading(true);
    try {
      const db = getDb();
      const rows = await db
        .select()
        .from(accounts)
        .where(eq(accounts.isArchived, false))
        .orderBy(asc(accounts.sortOrder), asc(accounts.createdAt));
      setAccountList(rows);

      // Compute per-account custody sums (positive = holding for others)
      const entries = await db.select().from(custodyEntries);
      const sums: Record<string, number> = {};
      for (const e of entries) {
        sums[e.accountId] = (sums[e.accountId] ?? 0) + e.amount;
      }
      setCustodySums(sums);
    } catch (_e) {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadAccounts(); }, [loadAccounts]));

  const openAdd = () => {
    setEditingId(null);
    setOriginalType(null);
    setForm(emptyForm());
    setModalVisible(true);
  };

  const openEdit = (acc: Account) => {
    setEditingId(acc.id);
    setOriginalType(acc.type as AccountType);
    const isCredit = acc.type === 'credit';
    setForm({
      name: acc.name,
      type: acc.type as AccountType,
      // Show current running balance (not the original opening balance)
      // For credit: balance is stored negative, show positive outstanding
      openingBalance: String(isCredit ? Math.abs(acc.balance) : acc.balance),
      accountNumber: acc.accountNumber ?? '',
      creditLimit: acc.creditLimit != null ? String(acc.creditLimit) : '',
      statementDay: acc.statementDay != null ? String(acc.statementDay) : '',
      dueDateDay: acc.dueDateDay != null ? String(acc.dueDateDay) : '',
      isExcluded: acc.isExcluded,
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

    if (isCredit) {
      const stmtDay = form.statementDay.trim() ? parseInt(form.statementDay, 10) : null;
      const dueDay = form.dueDateDay.trim() ? parseInt(form.dueDateDay, 10) : null;
      if (stmtDay !== null && (stmtDay < 1 || stmtDay > 31)) {
        Alert.alert('Invalid', 'Statement day must be between 1 and 31.'); return;
      }
      if (dueDay !== null && (dueDay < 1 || dueDay > 31)) {
        Alert.alert('Invalid', 'Due date day must be between 1 and 31.'); return;
      }
    }

    if (editingId) {
      // Directly set the balance to what the user entered (balance correction/reconciliation).
      // For credit cards, balance is stored as negative (outstanding debt).
      const newBalance = isCredit ? -openingBalance : openingBalance;

      await db
        .update(accounts)
        .set({
          name,
          type: form.type,
          openingBalance,
          balance: newBalance,
          icon: TYPE_ICONS[form.type],
          color: TYPE_COLORS[form.type],
          accountNumber,
          creditLimit: isCredit ? (parseFloat(form.creditLimit) || null) : null,
          statementDay: isCredit ? (parseInt(form.statementDay, 10) || null) : null,
          dueDateDay: isCredit ? (parseInt(form.dueDateDay, 10) || null) : null,
          isExcluded: form.isExcluded,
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
        isExcluded: form.isExcluded,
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
          const now = new Date();
          await db
            .update(accounts)
            .set({ isArchived: true, updatedAt: now })
            .where(eq(accounts.id, acc.id));
          // Deactivate any recurring rules and EMIs tied to this account
          // so they stop appearing in the "due today" list and can't be accidentally logged
          await db.update(recurring).set({ isActive: false }).where(eq(recurring.accountId, acc.id));
          await db.update(emis).set({ isSettled: true }).where(eq(emis.accountId, acc.id));
          loadAccounts();
        },
      },
    ]);
  };

  // Move account up or down by one position in the local list
  const moveAccount = (id: string, dir: -1 | 1) => {
    setAccountList((prev) => {
      const idx = prev.findIndex((a) => a.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  // Persist the current in-memory order to the database
  const saveOrder = async () => {
    const snapshot = [...accountList]; // keep for rollback
    try {
      const db = getDb();
      const now = new Date();
      for (let i = 0; i < accountList.length; i++) {
        await db
          .update(accounts)
          .set({ sortOrder: i, updatedAt: now })
          .where(eq(accounts.id, accountList[i].id));
      }
      setReorderMode(false);
    } catch (_e) {
      setAccountList(snapshot); // revert to pre-drag order
      Alert.alert('Error', 'Failed to save order. Please try again.');
    }
  };

  const totalAssets = accountList
    .filter((a) => a.balance >= 0)
    .reduce((s, a) => s + a.balance, 0);
  const totalLiabilities = accountList
    .filter((a) => a.balance < 0)
    .reduce((s, a) => s + Math.abs(a.balance), 0);
  const netWorth = totalAssets - totalLiabilities;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Accounts</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {reorderMode ? (
            <TouchableOpacity
              style={[styles.iconBtn, { backgroundColor: Colors.primaryDim, borderColor: Colors.primary }]}
              onPress={saveOrder}
            >
              <Text style={{ color: Colors.primary, fontSize: 13, fontWeight: '700' }}>Done</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                style={[styles.iconBtn, { backgroundColor: t.neuBg, borderColor: t.border, shadowColor: t.neuShadowColor }]}
                onPress={() => setReorderMode(true)}
              >
                <ArrowUpDown color={t.text} size={18} strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.iconBtn, { backgroundColor: t.neuBg, borderColor: t.border, shadowColor: t.neuShadowColor }]}
                onPress={openAdd}
              >
                <Plus color={t.text} size={20} strokeWidth={2.5} />
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      {loadError && (
        <TouchableOpacity
          style={[styles.errorBanner, { backgroundColor: Colors.expenseDim, borderColor: Colors.expense }]}
          onPress={loadAccounts}
        >
          <Text style={{ color: Colors.expense, fontSize: 13, fontWeight: '600' }}>
            Failed to load accounts — tap to retry
          </Text>
        </TouchableOpacity>
      )}

      {isLoading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      ) : null}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll} style={isLoading ? { opacity: 0 } : undefined}>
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
            <Landmark color={t.textMuted} size={40} style={{ marginBottom: 12 }} />
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No accounts yet.{'\n'}Tap + to add one.
            </Text>
          </View>
        )}

        {/* Account Cards */}
        {accountList.map((acc) => {
          const color = TYPE_COLORS[acc.type as AccountType] ?? '#8A8AA0';
          const isCredit = acc.type === 'credit';
          const isExpanded = expandedCcId === acc.id;
          const custodyHeld = custodySums[acc.id] ?? 0;
          const hasCustody = custodyHeld > 0;

          const subtitle = acc.accountNumber
            ? `····  ${acc.accountNumber}`
            : acc.type.charAt(0).toUpperCase() + acc.type.slice(1);

          const creditUsedPct = isCredit && acc.creditLimit && acc.creditLimit > 0
            ? Math.min(100, Math.round((Math.abs(acc.balance) / acc.creditLimit) * 100))
            : null;

          // CC expanded data
          let outstanding = 0, limit = 0, usedPct = 0, minDue = 0;
          let cycleLabel: string | null = null, dueDateLabel: string | null = null;
          let daysUntilDue: number | null = null, dueDateColor = t.text;
          if (isCredit) {
            outstanding = Math.abs(acc.balance);
            limit = acc.creditLimit ?? 0;
            usedPct = limit > 0 ? Math.min(100, Math.round((outstanding / limit) * 100)) : 0;
            minDue = Math.round(outstanding * 0.05);
            if (acc.statementDay && acc.dueDateDay) {
              const { lastClose, nextClose, dueDate } = computeCcCycle(acc.statementDay, acc.dueDateDay);
              cycleLabel = `${shortDate(lastClose)} – ${shortDate(nextClose)}`;
              dueDateLabel = shortDate(dueDate);
              daysUntilDue = Math.ceil((dueDate.getTime() - Date.now()) / 86400000);
              dueDateColor = daysUntilDue < 0 ? Colors.expense : daysUntilDue <= 7 ? Colors.warning : t.text;
            }
          }

          const accIdx = accountList.indexOf(acc);

          return (
            <TouchableOpacity
              key={acc.id}
              style={[styles.accountCard, { backgroundColor: t.neuBg, borderColor: t.border, borderTopColor: t.neuHighlightColor, shadowColor: t.neuShadowColor }]}
              onPress={() => {
                if (reorderMode) return;
                if (isCredit) {
                  setExpandedCcId(isExpanded ? null : acc.id);
                } else {
                  openEdit(acc);
                }
              }}
              onLongPress={() => { if (!reorderMode) confirmDelete(acc); }}
              activeOpacity={0.7}
            >
              {/* Top row */}
              <View style={styles.accountCardRow}>
                {reorderMode ? (
                  <View style={{ justifyContent: 'center', marginRight: 10, gap: 2 }}>
                    <TouchableOpacity
                      onPress={() => moveAccount(acc.id, -1)}
                      disabled={accIdx === 0}
                      hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
                    >
                      <ChevronUp color={accIdx === 0 ? t.border : Colors.primary} size={20} strokeWidth={2.5} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => moveAccount(acc.id, 1)}
                      disabled={accIdx === accountList.length - 1}
                      hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
                    >
                      <ChevronDown color={accIdx === accountList.length - 1 ? t.border : Colors.primary} size={20} strokeWidth={2.5} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={[styles.accountIconBox, { backgroundColor: color + '22' }]}>
                    <CategoryIcon name={acc.icon} size={22} color={color} />
                  </View>
                )}
                <View style={styles.accountInfo}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.accountName, { color: t.text, flex: 1 }]} numberOfLines={1} ellipsizeMode="tail">{acc.name}</Text>
                    {acc.isExcluded && (
                      <EyeOff color={t.textMuted} size={12} strokeWidth={2} />
                    )}
                  </View>
                  <Text style={[styles.accountBank, { color: t.textMuted }]}>
                    {subtitle}{'  ·  '}{reorderMode ? 'Tap ↑↓ to reorder' : isCredit ? 'Tap to expand' : 'Hold to delete'}
                  </Text>
                  {/* Mini credit bar — collapsed state only */}
                  {creditUsedPct !== null && !isExpanded && (
                    <View style={{ marginTop: 8 }}>
                      <View style={[styles.creditBar, { backgroundColor: t.surface }]}>
                        <View
                          style={[
                            styles.creditBarFill,
                            {
                              width: `${creditUsedPct}%`,
                              backgroundColor: creditUsedPct > 80 ? Colors.expense : creditUsedPct > 50 ? Colors.warning : Colors.income,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[styles.creditBarLabel, { color: t.textMuted }]}>
                        {creditUsedPct}% of ₹{acc.creditLimit!.toLocaleString('en-IN')} used
                      </Text>
                    </View>
                  )}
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
                  {isCredit && (
                    isExpanded
                      ? <ChevronUp color={t.textMuted} size={14} style={{ marginTop: 6 }} />
                      : <ChevronDown color={t.textMuted} size={14} style={{ marginTop: 6 }} />
                  )}
                </View>
              </View>

              {/* Custody breakdown row */}
              {hasCustody && (
                <View style={[styles.custodyBreakdown, { borderTopColor: t.border }]}>
                  <View style={styles.custodyBreakdownItem}>
                    <Text style={[styles.custodyBreakdownLabel, { color: t.textMuted }]}>Mine</Text>
                    <Text style={[styles.custodyBreakdownValue, { color: t.text }]}>
                      {fmt(acc.balance)}
                    </Text>
                  </View>
                  <View style={[styles.custodyBreakdownDivider, { backgroundColor: t.border }]} />
                  <View style={styles.custodyBreakdownItem}>
                    <Text style={[styles.custodyBreakdownLabel, { color: t.textMuted }]}>Custody</Text>
                    <Text style={[styles.custodyBreakdownValue, { color: '#FBBF24' }]}>
                      {fmt(custodyHeld)}
                    </Text>
                  </View>
                  <View style={[styles.custodyBreakdownDivider, { backgroundColor: t.border }]} />
                  <View style={styles.custodyBreakdownItem}>
                    <Text style={[styles.custodyBreakdownLabel, { color: t.textMuted }]}>Total</Text>
                    <Text style={[styles.custodyBreakdownValue, { color: t.text }]}>
                      {fmt(acc.balance + custodyHeld)}
                    </Text>
                  </View>
                </View>
              )}

              {/* Expanded CC details */}
              {isCredit && isExpanded && (
                <View style={[styles.ccExpanded, { borderTopColor: t.border }]}>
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
                  {cycleLabel ? (
                    <Text style={[styles.ccCycle, { color: t.textMuted }]}>
                      Statement: {cycleLabel}
                    </Text>
                  ) : (
                    <Text style={[styles.ccCycle, { color: t.textMuted, fontStyle: 'italic' }]}>
                      Cycle not configured — tap Edit to set statement &amp; due dates.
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
                  <TouchableOpacity
                    style={[styles.ccEditBtn, { borderColor: t.border }]}
                    onPress={() => openEdit(acc)}
                  >
                    <Text style={[styles.ccEditBtnText, { color: t.textMuted }]}>Edit Account</Text>
                  </TouchableOpacity>
                </View>
              )}
            </TouchableOpacity>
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
          <ArrowLeftRight color={Colors.primary} size={16} style={{ marginRight: 8 }} />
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
                    onPress={() => {
                      if (editingId && originalType && type !== form.type) {
                        Alert.alert(
                          'Change Account Type?',
                          'Changing the account type may make the current balance misleading. Please review your transactions after saving.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Change', onPress: () => setForm((f) => ({ ...f, type })) },
                          ],
                        );
                      } else {
                        setForm((f) => ({ ...f, type }));
                      }
                    }}
                  >
                    <CategoryIcon name={TYPE_ICONS[type]} size={20} color={form.type === type ? TYPE_COLORS[type] : t.textMuted} />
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

              {/* Exclude from dashboard */}
              <TouchableOpacity
                style={[styles.excludeRow, { borderColor: t.border }]}
                onPress={() => setForm((f) => ({ ...f, isExcluded: !f.isExcluded }))}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.excludeLabel, { color: t.text }]}>Exclude from dashboard total</Text>
                  <Text style={[styles.excludeDesc, { color: t.textMuted }]}>Balance won't count in net worth</Text>
                </View>
                <View style={[styles.toggle, { backgroundColor: form.isExcluded ? Colors.primary : t.border }]}>
                  <View style={[styles.toggleThumb, { transform: [{ translateX: form.isExcluded ? 18 : 2 }] }]} />
                </View>
              </TouchableOpacity>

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

              {/* Balance field */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>
                {form.type === 'credit'
                  ? (editingId ? 'CURRENT OUTSTANDING (₹)' : 'OPENING OUTSTANDING (₹)')
                  : (editingId ? 'CURRENT BALANCE (₹)' : 'OPENING BALANCE (₹)')}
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
  loadingBox: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  errorBanner: { marginHorizontal: 20, marginBottom: 8, borderRadius: 10, borderWidth: 1, padding: 12, alignItems: 'center' },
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
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
    elevation: 2,
  },
  scroll: { paddingHorizontal: 20 },
  banner: {
    borderRadius: 22, padding: 20, marginBottom: 20,
    shadowColor: '#000', shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28, shadowRadius: 16, elevation: 10,
    overflow: 'hidden',
    borderTopWidth: 1.5, borderTopColor: 'rgba(255,255,255,0.35)',
    borderWidth: 0,
  },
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
    borderRadius: 18,
    borderWidth: 1,
    borderTopWidth: 1.5,
    padding: 16,
    marginBottom: 10,
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.8,
    shadowRadius: 6,
    elevation: 3,
  },
  accountCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  typeBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, maxWidth: 72, alignSelf: 'flex-end' },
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
  creditBar: { height: 5, borderRadius: 3, overflow: 'hidden' },
  creditBarFill: { height: 5, borderRadius: 3 },
  creditBarLabel: { fontSize: 10, marginTop: 3 },
  custodyBreakdown: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  custodyBreakdownItem: { flex: 1, alignItems: 'center' },
  custodyBreakdownLabel: { fontSize: 10, marginBottom: 3 },
  custodyBreakdownValue: { fontSize: 13, fontWeight: '600' },
  custodyBreakdownDivider: { width: 1, marginHorizontal: 8 },
  ccExpanded: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  ccEditBtn: {
    marginTop: 12,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 8,
    alignItems: 'center',
  },
  ccEditBtnText: { fontSize: 13, fontWeight: '500' },
  excludeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    marginTop: 16,
  },
  excludeLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  excludeDesc: { fontSize: 12 },
  toggle: {
    width: 42,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    marginLeft: 12,
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#fff',
  },
});
