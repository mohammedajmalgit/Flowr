import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Switch,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import { DatePickerField } from '../components/DatePickerField';
import { CategoryIcon } from '../components/CategoryIcon';
import { RefreshCw, FileText, ChevronUp, ChevronDown, ArrowUpDown, Plus } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { recurring, emis, transactions, accounts, categories } from '../db/schema';
import type { Recurring, Emi } from '../db/schema';
import { eq, asc, desc } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

type Tab = 'Recurring' | 'EMIs';

type FreqType = 'daily' | 'weekly' | 'monthly' | 'custom';

type DbAccount = { id: string; name: string; icon: string; type: string };
type DbCategory = { id: string; name: string; emoji: string; type: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

function genId(prefix = 'r'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function parseDate(s: string): Date | null {
  const parts = s.split('/');
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy || yyyy < 2000) return null;
  const d = new Date(yyyy, mm - 1, dd);
  if (isNaN(d.getTime())) return null;
  return d;
}

function formatDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function shortDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });
}

function computeNextDue(current: Date, frequency: FreqType, intervalDays?: number | null): Date {
  const next = new Date(current);
  switch (frequency) {
    case 'daily':   next.setDate(next.getDate() + 1); break;
    case 'weekly':  next.setDate(next.getDate() + 7); break;
    case 'monthly': next.setMonth(next.getMonth() + 1); break;
    case 'custom':  next.setDate(next.getDate() + (intervalDays ?? 30)); break;
  }
  return next;
}

function freqLabel(r: Recurring): string {
  if (r.frequency === 'custom') return `Every ${r.intervalDays ?? '?'} days`;
  return r.frequency.charAt(0).toUpperCase() + r.frequency.slice(1);
}

function isDueToday(nextDue: Date): boolean {
  const today = new Date();
  return nextDue <= today;
}

// ---------------------------------------------------------------------------
// Recurring form state
// ---------------------------------------------------------------------------
type RForm = {
  label: string;
  type: 'income' | 'expense';
  amount: string;
  categoryId: string | null;
  accountId: string | null;
  frequency: FreqType;
  intervalDays: string;
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
};

function emptyRForm(): RForm {
  return {
    label: '',
    type: 'expense',
    amount: '',
    categoryId: null,
    accountId: null,
    frequency: 'monthly',
    intervalDays: '30',
    startDate: new Date(),
    endDate: null,
    isActive: true,
  };
}

// ---------------------------------------------------------------------------
// EMI form state
// ---------------------------------------------------------------------------
type EForm = {
  label: string;
  amount: string;
  totalInstallments: string;
  accountId: string | null;
  categoryId: string | null;
  startDate: Date;
  debitDay: string;
};

function emptyEForm(): EForm {
  return {
    label: '',
    amount: '',
    totalInstallments: '',
    accountId: null,
    categoryId: null,
    startDate: new Date(),
    debitDay: '',
  };
}

type EmiTab = 'Ongoing' | 'Past';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export default function RecurringScreen() {
  const t = useTheme();
  const [activeTab, setActiveTab] = useState<Tab>('Recurring');

  const [recurringList, setRecurringList] = useState<Recurring[]>([]);
  const [emiList, setEmiList] = useState<Emi[]>([]);
  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [dbCategories, setDbCategories] = useState<DbCategory[]>([]);
  const [accountMap, setAccountMap] = useState<Record<string, DbAccount>>({});
  const [categoryMap, setCategoryMap] = useState<Record<string, DbCategory>>({});

  // Recurring form
  const [showRForm, setShowRForm] = useState(false);
  const [editingRId, setEditingRId] = useState<string | null>(null);
  const [rForm, setRForm] = useState<RForm>(emptyRForm());
  const [rSaving, setRSaving] = useState(false);
  const [expandedRecurringId, setExpandedRecurringId] = useState<string | null>(null);

  // EMI form + tabs
  const [showEForm, setShowEForm] = useState(false);
  const [editingEId, setEditingEId] = useState<string | null>(null);
  const [eForm, setEForm] = useState<EForm>(emptyEForm());
  const [eSaving, setESaving] = useState(false);
  const [emiTab, setEmiTab] = useState<EmiTab>('Ongoing');
  const [expandedEmiId, setExpandedEmiId] = useState<string | null>(null);
  const [emiSort, setEmiSort] = useState<'label' | 'amount' | 'remaining'>('label');

  // Log payment modal
  const [showLogModal, setShowLogModal] = useState(false);
  const [logEmiTarget, setLogEmiTarget] = useState<Emi | null>(null);
  const [logDate, setLogDate] = useState<Date>(new Date());
  const [logAccountId, setLogAccountId] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Load
  // ---------------------------------------------------------------------------
  const loadData = useCallback(async () => {
    const db = getDb();
    const [rList, eList, accs, cats] = await Promise.all([
      db.select().from(recurring).orderBy(asc(recurring.nextDue)),
      db.select().from(emis).orderBy(asc(emis.startDate)),
      db.select({ id: accounts.id, name: accounts.name, icon: accounts.icon, type: accounts.type })
        .from(accounts).where(eq(accounts.isArchived, false)).orderBy(asc(accounts.name)),
      db.select({ id: categories.id, name: categories.name, emoji: categories.emoji, type: categories.type })
        .from(categories).orderBy(asc(categories.name)),
    ]);
    setRecurringList(rList);
    setEmiList(eList);
    setDbAccounts(accs);
    setDbCategories(cats);
    const aMap: Record<string, DbAccount> = {};
    accs.forEach((a) => { aMap[a.id] = a; });
    setAccountMap(aMap);
    const cMap: Record<string, DbCategory> = {};
    cats.forEach((c) => { cMap[c.id] = c; });
    setCategoryMap(cMap);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  // ---------------------------------------------------------------------------
  // Log recurring transaction now
  // ---------------------------------------------------------------------------
  async function handleLogNow(rule: Recurring) {
    const now = new Date();

    // Guard: rule already expired — don't log, just deactivate
    if (rule.endDate && now > new Date(rule.endDate)) {
      Alert.alert(
        'Rule Expired',
        `"${rule.label}" ended on ${shortDate(new Date(rule.endDate))} and has no more occurrences to log.`,
        [
          { text: 'OK' },
          {
            text: 'Deactivate',
            onPress: async () => {
              if (rule.isActive) {
                const db = getDb();
                await db.update(recurring).set({ isActive: false }).where(eq(recurring.id, rule.id));
                loadData();
              }
            },
          },
        ],
      );
      return;
    }

    Alert.alert(
      'Log Now',
      `Log "${rule.label}" (${fmt(rule.amount)}) now?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log',
          onPress: async () => {
            try {
              const db = getDb();
              const logTime = new Date();
              const txId = genId('tx');

              await db.insert(transactions).values({
                id: txId,
                type: rule.type,
                amount: rule.amount,
                categoryId: rule.categoryId ?? null,
                accountId: rule.accountId,
                date: logTime,
                notes: rule.label,
                recurringId: rule.id,
                createdAt: logTime,
                updatedAt: logTime,
              });

              await db.update(accounts)
                .set({
                  balance: rule.type === 'income'
                    ? sql`balance + ${rule.amount}`
                    : sql`balance - ${rule.amount}`,
                  updatedAt: logTime,
                })
                .where(eq(accounts.id, rule.accountId));

              const newNextDue = computeNextDue(rule.nextDue, rule.frequency as FreqType, rule.intervalDays);
              const willExpire = rule.endDate && newNextDue > new Date(rule.endDate);

              await db.update(recurring)
                .set({ nextDue: newNextDue, isActive: willExpire ? false : rule.isActive })
                .where(eq(recurring.id, rule.id));

              loadData();
            } catch (e: any) {
              Alert.alert('Error', e?.message ?? 'Failed to log transaction. Please try again.');
            }
          },
        },
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Log all due rules
  // ---------------------------------------------------------------------------
  async function handleLogAll() {
    const now = new Date();
    const allDue = recurringList.filter((r) => r.isActive && isDueToday(new Date(r.nextDue)));
    if (allDue.length === 0) return;

    // Separate expired rules (endDate passed) from valid ones — same guard as handleLogNow
    const expiredRules = allDue.filter((r) => r.endDate && now > new Date(r.endDate));
    const dueRules = allDue.filter((r) => !r.endDate || now <= new Date(r.endDate));

    if (dueRules.length === 0) {
      // All due rules are expired — deactivate them and inform user
      const db = getDb();
      for (const r of expiredRules) {
        await db.update(recurring).set({ isActive: false }).where(eq(recurring.id, r.id));
      }
      loadData();
      Alert.alert(
        'All Rules Expired',
        `${expiredRules.length} rule${expiredRules.length > 1 ? 's were' : ' was'} due but already past their end date. They have been deactivated.`,
      );
      return;
    }

    const expiredNote = expiredRules.length > 0
      ? ` (${expiredRules.length} expired rule${expiredRules.length > 1 ? 's' : ''} will be skipped)`
      : '';

    Alert.alert(
      'Log All Due',
      `Log ${dueRules.length} due rule${dueRules.length > 1 ? 's' : ''} now?${expiredNote}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log All',
          onPress: async () => {
            try {
              const db = getDb();
              // Deactivate any expired rules that were in the due list
              for (const r of expiredRules) {
                await db.update(recurring).set({ isActive: false }).where(eq(recurring.id, r.id));
              }
              for (const rule of dueRules) {
                const txId = genId('tx');
                await db.insert(transactions).values({
                  id: txId,
                  type: rule.type,
                  amount: rule.amount,
                  categoryId: rule.categoryId ?? null,
                  accountId: rule.accountId,
                  date: now,
                  notes: rule.label,
                  recurringId: rule.id,
                  createdAt: now,
                  updatedAt: now,
                });
                const balanceDelta = rule.type === 'income' ? rule.amount : -rule.amount;
                await db.update(accounts)
                  .set({ balance: sql`balance + ${balanceDelta}`, updatedAt: now })
                  .where(eq(accounts.id, rule.accountId));
                const newNextDue = computeNextDue(rule.nextDue, rule.frequency as FreqType, rule.intervalDays);
                const willExpire = rule.endDate && newNextDue > new Date(rule.endDate);
                await db.update(recurring)
                  .set({ nextDue: newNextDue, isActive: willExpire ? false : rule.isActive })
                  .where(eq(recurring.id, rule.id));
              }
              loadData();
            } catch (e: any) {
              Alert.alert('Error', e?.message ?? 'Failed to log transactions.');
            }
          },
        },
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Toggle recurring active
  // ---------------------------------------------------------------------------
  async function handleToggleActive(rule: Recurring) {
    const db = getDb();
    await db.update(recurring)
      .set({ isActive: !rule.isActive })
      .where(eq(recurring.id, rule.id));
    loadData();
  }

  // ---------------------------------------------------------------------------
  // Delete recurring
  // ---------------------------------------------------------------------------
  function handleDeleteRecurring(rule: Recurring) {
    Alert.alert('Delete', `Delete "${rule.label}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const db = getDb();
          await db.delete(recurring).where(eq(recurring.id, rule.id));
          loadData();
        },
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Save recurring rule
  // ---------------------------------------------------------------------------
  async function saveRecurring() {
    const label = rForm.label.trim();
    if (!label) { Alert.alert('Required', 'Enter a label.'); return; }
    const amount = parseFloat(rForm.amount);
    if (!amount || amount <= 0) { Alert.alert('Required', 'Enter a valid amount.'); return; }
    if (!rForm.accountId) { Alert.alert('Required', 'Select an account.'); return; }
    if (rForm.frequency === 'custom') {
      const days = parseInt(rForm.intervalDays, 10);
      if (!days || days < 1) { Alert.alert('Invalid', 'Interval must be at least 1 day.'); return; }
    }
    const startDate = rForm.startDate;
    const endDate = rForm.endDate;
    if (endDate && endDate <= startDate) {
      Alert.alert('Invalid dates', 'End date must be after start date.');
      return;
    }

    const nextDue = editingRId
      ? (recurringList.find((r) => r.id === editingRId)?.nextDue ?? startDate)
      : startDate;

    setRSaving(true);
    try {
      const db = getDb();
      if (editingRId) {
        await db.update(recurring).set({
          label,
          type: rForm.type,
          amount,
          categoryId: rForm.categoryId,
          accountId: rForm.accountId!,
          frequency: rForm.frequency,
          intervalDays: rForm.frequency === 'custom' ? parseInt(rForm.intervalDays, 10) || 30 : null,
          startDate,
          endDate,
          isActive: rForm.isActive,
        }).where(eq(recurring.id, editingRId));
      } else {
        await db.insert(recurring).values({
          id: genId('rec'),
          label,
          type: rForm.type,
          amount,
          categoryId: rForm.categoryId,
          accountId: rForm.accountId!,
          frequency: rForm.frequency,
          intervalDays: rForm.frequency === 'custom' ? parseInt(rForm.intervalDays, 10) || 30 : null,
          startDate,
          endDate,
          nextDue,
          isActive: rForm.isActive,
          createdAt: new Date(),
        });
      }
      setShowRForm(false);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save.');
    } finally {
      setRSaving(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Log EMI payment
  // ---------------------------------------------------------------------------
  function handleLogEmiPayment(emi: Emi) {
    setLogEmiTarget(emi);
    setLogDate(new Date());
    setLogAccountId(emi.accountId);
    setShowLogModal(true);
  }

  async function saveLogPayment() {
    if (!logEmiTarget) return;
    const emi = logEmiTarget;
    const payFromId = logAccountId ?? emi.accountId;
    const db = getDb();
    const now = new Date();
    const newPaid = emi.paidInstallments + 1;
    const isFullyPaid = newPaid >= emi.totalInstallments;

    // Determine if this is a "credit card EMI paid from a different account" scenario.
    // emi.accountId = the credit card the EMI lives on
    // payFromId     = the account the user is paying from (bank, cash, etc.)
    // If they differ AND the EMI account is a credit card, we do a transfer-style op:
    //   debit payFromId + credit emi.accountId (reduces CC outstanding).
    const emiAccount = accountMap[emi.accountId];
    const isCcTransfer = payFromId !== emi.accountId && emiAccount?.type === 'credit';

    try {
      if (isCcTransfer) {
        // Two-account operation: bank → credit card (like a payment/transfer)
        await db.insert(transactions).values({
          id: genId('tx'),
          type: 'transfer',
          amount: emi.amount,
          categoryId: null,
          accountId: payFromId,
          toAccountId: emi.accountId,
          date: logDate,
          notes: `${emi.label} — Installment ${newPaid}/${emi.totalInstallments}`,
          createdAt: now,
          updatedAt: now,
        });
        // Debit the paying account (bank/cash)
        await db.update(accounts)
          .set({ balance: sql`balance - ${emi.amount}`, updatedAt: now })
          .where(eq(accounts.id, payFromId));
        // Credit the credit card (reduces outstanding)
        await db.update(accounts)
          .set({ balance: sql`balance + ${emi.amount}`, updatedAt: now })
          .where(eq(accounts.id, emi.accountId));
      } else {
        // Standard single-account expense debit
        await db.insert(transactions).values({
          id: genId('tx'),
          type: 'expense',
          amount: emi.amount,
          categoryId: emi.categoryId ?? null,
          accountId: payFromId,
          date: logDate,
          notes: `${emi.label} — Installment ${newPaid}/${emi.totalInstallments}`,
          createdAt: now,
          updatedAt: now,
        });
        await db.update(accounts)
          .set({ balance: sql`balance - ${emi.amount}`, updatedAt: now })
          .where(eq(accounts.id, payFromId));
      }

      await db.update(emis)
        .set({ paidInstallments: newPaid, isSettled: isFullyPaid })
        .where(eq(emis.id, emi.id));

      setShowLogModal(false);
      setLogEmiTarget(null);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to log installment. Please try again.');
    }
  }

  // ---------------------------------------------------------------------------
  // Foreclose EMI
  // ---------------------------------------------------------------------------
  function handleForeclose(emi: Emi) {
    Alert.alert(
      'Foreclose EMI',
      `Mark "${emi.label}" as settled/foreclosed? No more installments will be due.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Foreclose', style: 'destructive',
          onPress: async () => {
            const db = getDb();
            await db.update(emis).set({ isSettled: true }).where(eq(emis.id, emi.id));
            loadData();
          },
        },
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Delete EMI
  // ---------------------------------------------------------------------------
  function handleDeleteEmi(emi: Emi) {
    Alert.alert('Delete', `Delete "${emi.label}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const db = getDb();
          await db.delete(emis).where(eq(emis.id, emi.id));
          loadData();
        },
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Save EMI
  // ---------------------------------------------------------------------------
  async function saveEmi() {
    const label = eForm.label.trim();
    if (!label) { Alert.alert('Required', 'Enter a label.'); return; }
    const amount = parseFloat(eForm.amount);
    if (!amount || amount <= 0) { Alert.alert('Required', 'Enter monthly installment amount.'); return; }
    const totalInstallments = parseInt(eForm.totalInstallments, 10);
    if (!totalInstallments || totalInstallments <= 0) { Alert.alert('Required', 'Enter total number of installments.'); return; }
    if (!eForm.accountId) { Alert.alert('Required', 'Select an account.'); return; }
    const startDate = eForm.startDate;
    const endDate = new Date(startDate);
    endDate.setMonth(endDate.getMonth() + totalInstallments);

    const debitDay = parseInt(eForm.debitDay, 10) || null;

    setESaving(true);
    try {
      const db = getDb();
      if (editingEId) {
        await db.update(emis).set({
          label,
          amount,
          totalInstallments,
          accountId: eForm.accountId!,
          categoryId: eForm.categoryId,
          startDate,
          endDate,
          debitDay,
        }).where(eq(emis.id, editingEId));
      } else {
        await db.insert(emis).values({
          id: genId('emi'),
          label,
          amount,
          totalInstallments,
          paidInstallments: 0,
          accountId: eForm.accountId!,
          categoryId: eForm.categoryId,
          startDate,
          endDate,
          debitDay,
          isSettled: false,
          createdAt: new Date(),
        });
      }
      setShowEForm(false);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save.');
    } finally {
      setESaving(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Due counts for badges
  // ---------------------------------------------------------------------------
  const dueRecurringCount = recurringList.filter(
    (r) => r.isActive && isDueToday(new Date(r.nextDue)),
  ).length;

  const sortedEmiList = useMemo(() => {
    const list = emiList.filter((e) => emiTab === 'Ongoing' ? !e.isSettled : e.isSettled);
    return [...list].sort((a, b) => {
      if (emiSort === 'amount') return b.amount - a.amount;
      if (emiSort === 'remaining') return (b.totalInstallments - b.paidInstallments) - (a.totalInstallments - a.paidInstallments);
      return a.label.localeCompare(b.label);
    });
  }, [emiList, emiTab, emiSort]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  const expenseCategories = dbCategories.filter((c) => c.type === 'expense');
  const incomeCategories = dbCategories.filter((c) => c.type === 'income');
  const rFormCategories = rForm.type === 'income' ? incomeCategories : expenseCategories;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>
          {activeTab === 'EMIs' ? 'EMIs' : 'Recurring'}
        </Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={() => {
            if (activeTab === 'Recurring') {
              setEditingRId(null); setRForm(emptyRForm()); setShowRForm(true);
            } else {
              setEditingEId(null); setEForm(emptyEForm()); setShowEForm(true);
            }
          }}
        >
          <Plus color={t.text} size={20} strokeWidth={2.5} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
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
                {tab === 'Recurring' && dueRecurringCount > 0 && (
                  <Text style={{ color: activeTab === tab ? '#ffffffaa' : Colors.warning }}>
                    {' '}({dueRecurringCount} due)
                  </Text>
                )}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ---- Recurring Tab ---- */}
        {activeTab === 'Recurring' && (
          <>
            {/* Log All banner */}
            {dueRecurringCount > 0 && (
              <TouchableOpacity
                style={[styles.logAllBanner, { backgroundColor: Colors.warning + '22', borderColor: Colors.warning }]}
                onPress={handleLogAll}
                activeOpacity={0.8}
              >
                <Text style={[styles.logAllText, { color: Colors.warning }]}>
                  {dueRecurringCount} rule{dueRecurringCount > 1 ? 's' : ''} due today
                </Text>
                <Text style={[styles.logAllBtn, { color: Colors.warning }]}>Log All →</Text>
              </TouchableOpacity>
            )}

            {recurringList.length === 0 && (
              <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
                <RefreshCw color={t.textMuted} size={36} style={{ marginBottom: 10 }} />
                <Text style={[styles.emptyText, { color: t.textMuted }]}>
                  No recurring rules yet.{'\n'}Add salary, subscriptions, or regular bills.
                </Text>
              </View>
            )}
            {recurringList.map((rule) => {
              const acc = accountMap[rule.accountId];
              const cat = rule.categoryId ? categoryMap[rule.categoryId] : null;
              const due = isDueToday(new Date(rule.nextDue));
              const isExpanded = expandedRecurringId === rule.id;
              return (
                <TouchableOpacity
                  key={rule.id}
                  style={[styles.recurCard, { backgroundColor: t.card, borderColor: due && rule.isActive ? Colors.warning : t.border }]}
                  onPress={() => setExpandedRecurringId(isExpanded ? null : rule.id)}
                  onLongPress={() => {
                    Alert.alert(rule.label, 'What do you want to do?', [
                      { text: 'Edit', onPress: () => {
                        setEditingRId(rule.id);
                        setRForm({
                          label: rule.label,
                          type: rule.type as 'income' | 'expense',
                          amount: String(rule.amount),
                          categoryId: rule.categoryId ?? null,
                          accountId: rule.accountId,
                          frequency: rule.frequency as FreqType,
                          intervalDays: String(rule.intervalDays ?? 30),
                          startDate: new Date(rule.startDate),
                          endDate: rule.endDate ? new Date(rule.endDate) : null,
                          isActive: rule.isActive,
                        });
                        setShowRForm(true);
                      }},
                      { text: 'Delete', style: 'destructive', onPress: () => handleDeleteRecurring(rule) },
                      { text: 'Cancel', style: 'cancel' },
                    ]);
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.recurTop}>
                    <View style={[styles.recurIcon, { backgroundColor: rule.type === 'income' ? '#34D39922' : '#F8717122' }]}>
                      <CategoryIcon name={cat?.emoji ?? 'circle-dollar-sign'} size={18} color={rule.type === 'income' ? Colors.income : Colors.expense} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.recurLabel, { color: t.text }]}>{rule.label}</Text>
                      <Text style={[styles.recurMeta, { color: t.textMuted }]}>
                        {freqLabel(rule)} · {acc?.name ?? '—'}
                        {cat ? ` · ${cat.name}` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.recurAmount, { color: rule.type === 'income' ? Colors.income : Colors.expense }]}>
                        {rule.type === 'income' ? '+' : '−'}{fmt(rule.amount)}
                      </Text>
                      <Text style={[styles.recurNextDue, { color: due ? Colors.warning : t.textMuted }]}>
                        {due ? '● Due' : `Next: ${shortDate(new Date(rule.nextDue))}`}
                      </Text>
                    </View>
                    {isExpanded
                      ? <ChevronUp color={t.textMuted} size={16} style={{ marginLeft: 8 }} />
                      : <ChevronDown color={t.textMuted} size={16} style={{ marginLeft: 8 }} />
                    }
                  </View>

                  {isExpanded && (
                    <View style={[styles.recurFooter, { borderTopColor: t.border }]}>
                      <View style={styles.recurToggleRow}>
                        <Text style={[styles.recurToggleLabel, { color: t.textMuted }]}>
                          {rule.isActive ? 'Active' : 'Paused'}
                        </Text>
                        <Switch
                          value={rule.isActive}
                          onValueChange={() => handleToggleActive(rule)}
                          trackColor={{ false: t.border, true: Colors.primary + '88' }}
                          thumbColor={rule.isActive ? Colors.primary : t.textMuted}
                          style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }}
                        />
                      </View>
                      {rule.isActive && (
                        <TouchableOpacity
                          style={[styles.logNowBtn, { backgroundColor: due ? Colors.warning + '22' : Colors.primaryDim, borderColor: due ? Colors.warning : Colors.primary }]}
                          onPress={() => handleLogNow(rule)}
                        >
                          <Text style={[styles.logNowText, { color: due ? Colors.warning : Colors.primary }]}>Log Now</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </>
        )}

        {/* ---- EMI Tab ---- */}
        {activeTab === 'EMIs' && (
          <>
            {/* Ongoing / Past sub-tabs + sort */}
            <View style={styles.emiHeaderRow}>
              <View style={[styles.emiSubTabRow, { backgroundColor: t.surface, flex: 1 }]}>
                {(['Ongoing', 'Past'] as EmiTab[]).map((tab) => (
                  <TouchableOpacity
                    key={tab}
                    style={[styles.emiSubTab, emiTab === tab && { backgroundColor: t.card }]}
                    onPress={() => setEmiTab(tab)}
                  >
                    <Text style={[styles.emiSubTabLabel, { color: emiTab === tab ? t.text : t.textMuted }]}>{tab}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity
                style={[styles.emiSortBtn, { backgroundColor: t.surface }]}
                onPress={() => setEmiSort((s) => s === 'label' ? 'amount' : s === 'amount' ? 'remaining' : 'label')}
              >
                <ArrowUpDown color={t.textMuted} size={14} strokeWidth={2} />
                <Text style={[styles.emiSortLabel, { color: t.textMuted }]}>
                  {emiSort === 'label' ? 'A–Z' : emiSort === 'amount' ? 'Amt' : 'Left'}
                </Text>
              </TouchableOpacity>
            </View>

            {sortedEmiList.length === 0 && (
              <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
                <FileText color={t.textMuted} size={36} style={{ marginBottom: 10 }} />
                <Text style={[styles.emptyText, { color: t.textMuted }]}>
                  {emiTab === 'Ongoing' ? 'No active EMIs.' : 'No past/settled EMIs.'}{'\n'}
                  {emiTab === 'Ongoing' ? 'Track loans, credit card EMIs, and installments.' : ''}
                </Text>
              </View>
            )}
            {sortedEmiList.map((emi) => {
              const remaining = emi.totalInstallments - emi.paidInstallments;
              const pct = (emi.paidInstallments / emi.totalInstallments) * 100;
              const totalPaid = emi.paidInstallments * emi.amount;
              const totalRemaining = remaining * emi.amount;
              const acc = accountMap[emi.accountId];
              const cat = emi.categoryId ? categoryMap[emi.categoryId] : null;
              const isExpanded = expandedEmiId === emi.id;
              return (
                <TouchableOpacity
                  key={emi.id}
                  activeOpacity={0.85}
                  style={[styles.emiCard, { backgroundColor: t.card, borderColor: t.border }]}
                  onPress={() => setExpandedEmiId(isExpanded ? null : emi.id)}
                  onLongPress={() => {
                    Alert.alert(emi.label, 'What do you want to do?', [
                      { text: 'Edit', onPress: () => {
                        setEditingEId(emi.id);
                        setEForm({
                          label: emi.label,
                          amount: String(emi.amount),
                          totalInstallments: String(emi.totalInstallments),
                          accountId: emi.accountId,
                          categoryId: emi.categoryId ?? null,
                          startDate: new Date(emi.startDate),
                          debitDay: emi.debitDay != null ? String(emi.debitDay) : '',
                        });
                        setShowEForm(true);
                      }},
                      { text: 'Delete', style: 'destructive', onPress: () => handleDeleteEmi(emi) },
                      { text: 'Cancel', style: 'cancel' },
                    ]);
                  }}
                >
                  <View style={styles.emiHeader}>
                    <View style={[styles.recurIcon, { backgroundColor: '#F8717122' }]}>
                      <CategoryIcon name={cat?.emoji ?? 'file-text'} size={18} color={Colors.expense} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.emiTitleRow}>
                        <Text style={[styles.emiLabel, { color: t.text }]}>{emi.label}</Text>
                        {emi.isSettled && (
                          <View style={[styles.settledBadge, { backgroundColor: Colors.income + '22' }]}>
                            <Text style={{ color: Colors.income, fontSize: 11, fontWeight: '600' }}>SETTLED</Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.emiMeta, { color: t.textMuted }]}>
                        <Text style={acc?.type === 'credit' ? { color: Colors.expense } : undefined}>
                          {acc?.name ?? '—'}{acc?.type === 'credit' ? ' (CC)' : ''}
                        </Text>
                        {' · '}{shortDate(new Date(emi.startDate))} – {shortDate(new Date(emi.endDate))}
                        {emi.debitDay != null ? ` · Debit day ${emi.debitDay}` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.emiMonthly, { color: Colors.expense }]}>{fmt(emi.amount)}/mo</Text>
                      {isExpanded
                        ? <ChevronUp color={t.textMuted} size={14} style={{ marginTop: 2 }} />
                        : <ChevronDown color={t.textMuted} size={14} style={{ marginTop: 2 }} />
                      }
                    </View>
                  </View>

                  <View style={[styles.progressBg, { backgroundColor: t.surface }]}>
                    <View style={[styles.progressFill, { width: `${Math.min(100, pct)}%`, backgroundColor: emi.isSettled ? Colors.income : Colors.primary }]} />
                  </View>

                  <View style={styles.emiStats}>
                    <View style={styles.emiStat}>
                      <Text style={[styles.emiStatVal, { color: Colors.income }]}>{emi.paidInstallments}</Text>
                      <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Paid</Text>
                    </View>
                    <View style={styles.emiStat}>
                      <Text style={[styles.emiStatVal, { color: Colors.warning }]}>{remaining}</Text>
                      <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Left</Text>
                    </View>
                    <View style={styles.emiStat}>
                      <Text style={[styles.emiStatVal, { color: Colors.income }]}>{fmt(totalPaid)}</Text>
                      <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Paid ₹</Text>
                    </View>
                    <View style={styles.emiStat}>
                      <Text style={[styles.emiStatVal, { color: Colors.expense }]}>{fmt(totalRemaining)}</Text>
                      <Text style={[styles.emiStatLabel, { color: t.textMuted }]}>Remaining</Text>
                    </View>
                  </View>

                  {isExpanded && !emi.isSettled && (
                    <View style={[styles.emiBtns, { borderTopColor: t.border }]}>
                      <TouchableOpacity
                        style={[styles.emiLogBtn, { backgroundColor: Colors.primaryDim, borderColor: Colors.primary }]}
                        onPress={() => handleLogEmiPayment(emi)}
                        disabled={remaining <= 0}
                      >
                        <Text style={{ color: Colors.primary, fontSize: 13, fontWeight: '600' }}>
                          Log Payment #{emi.paidInstallments + 1}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.emiForecloseBtn, { borderColor: t.border }]}
                        onPress={() => handleForeclose(emi)}
                      >
                        <Text style={{ color: t.textMuted, fontSize: 13 }}>Foreclose</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* ========================================================= */}
      {/* Log Payment Modal                                          */}
      {/* ========================================================= */}
      <Modal visible={showLogModal} transparent animationType="slide" onRequestClose={() => setShowLogModal(false)}>
        <TouchableOpacity
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)' }}
          activeOpacity={1}
          onPress={() => setShowLogModal(false)}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end' }}>
          <View style={[styles.logModalSheet, { backgroundColor: t.elevated }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.sheetTitle, { color: t.text, marginBottom: 4 }]}>Log EMI Payment</Text>
            {logEmiTarget && (
              <Text style={{ color: t.textMuted, fontSize: 13, marginBottom: 20 }}>
                {logEmiTarget.label} · Installment #{logEmiTarget.paidInstallments + 1}/{logEmiTarget.totalInstallments} · {fmt(logEmiTarget.amount)}
              </Text>
            )}

            <Text style={[styles.fieldLabel, { color: t.textMuted, marginTop: 0 }]}>PAYMENT DATE</Text>
            <DatePickerField value={logDate} onChange={(d) => setLogDate(d ?? new Date())} />

            {(() => {
              const emiAcc = logEmiTarget ? accountMap[logEmiTarget.accountId] : null;
              const isCcEmi = emiAcc?.type === 'credit';
              const isCcTransferActive = logAccountId !== logEmiTarget?.accountId && isCcEmi;
              return (
                <>
                  {isCcEmi && (
                    <View style={[styles.ccEmiNotice, { backgroundColor: Colors.incomeDim, borderColor: Colors.income }]}>
                      <Text style={{ color: Colors.income, fontSize: 12, fontWeight: '600' }}>
                        Credit Card EMI · {emiAcc?.name}
                      </Text>
                      <Text style={{ color: Colors.income, fontSize: 11, marginTop: 2 }}>
                        {isCcTransferActive
                          ? `Paying from another account will reduce ${emiAcc?.name} outstanding.`
                          : `Select a bank/cash account below to pay and reduce CC outstanding.`}
                      </Text>
                    </View>
                  )}
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>
                    {isCcEmi ? 'PAY FROM (BANK / CASH)' : 'DEBIT FROM ACCOUNT'}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                    {dbAccounts.map((acc) => {
                      const isEmiAcc = acc.id === logEmiTarget?.accountId;
                      const isSelected = logAccountId === acc.id;
                      return (
                        <TouchableOpacity
                          key={acc.id}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: isSelected ? Colors.primaryDim : t.surface,
                              borderColor: isSelected ? Colors.primary : isEmiAcc && isCcEmi ? Colors.expense : t.border,
                              marginRight: 8,
                            },
                          ]}
                          onPress={() => setLogAccountId(acc.id)}
                        >
                          <CategoryIcon name={acc.icon} size={14} color={isSelected ? Colors.primary : isEmiAcc && isCcEmi ? Colors.expense : t.textMuted} />
                          <View style={{ marginLeft: 6 }}>
                            <Text style={[styles.chipText, { color: isSelected ? Colors.primary : t.text }]}>
                              {acc.name}
                            </Text>
                            {isEmiAcc && isCcEmi && (
                              <Text style={{ fontSize: 9, color: Colors.expense }}>CC (charges here)</Text>
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </>
              );
            })()}

            <View style={styles.logModalActions}>
              <TouchableOpacity
                style={[styles.logCancelBtn, { borderColor: t.border }]}
                onPress={() => setShowLogModal(false)}
              >
                <Text style={[styles.logCancelText, { color: t.textMuted }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.logConfirmBtn, { backgroundColor: Colors.primary }]}
                onPress={saveLogPayment}
              >
                <Text style={styles.logConfirmText}>
                  Log Payment #{logEmiTarget ? logEmiTarget.paidInstallments + 1 : ''}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================= */}
      {/* Recurring Form Modal                                       */}
      {/* ========================================================= */}
      <Modal visible={showRForm} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowRForm(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView style={[{ flex: 1, backgroundColor: t.bg }]} edges={['top', 'bottom']}>
            <View style={[styles.sheetHeader, { borderBottomColor: t.border }]}>
              <TouchableOpacity onPress={() => setShowRForm(false)}>
                <Text style={{ color: Colors.primary, fontSize: 16 }}>Cancel</Text>
              </TouchableOpacity>
              <Text style={[styles.sheetTitle, { color: t.text }]}>
                {editingRId ? 'Edit Recurring' : 'New Recurring'}
              </Text>
              <TouchableOpacity onPress={saveRecurring} disabled={rSaving}>
                {rSaving ? (
                  <ActivityIndicator color={Colors.primary} />
                ) : (
                  <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: '700' }}>Save</Text>
                )}
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.formScroll} keyboardShouldPersistTaps="handled">
              {/* Type */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>TYPE</Text>
              <View style={[styles.modeToggle, { backgroundColor: t.surface }]}>
                {(['income', 'expense'] as const).map((tp) => (
                  <TouchableOpacity
                    key={tp}
                    style={[styles.modeBtn, rForm.type === tp && { backgroundColor: tp === 'income' ? Colors.income : Colors.expense }]}
                    onPress={() => setRForm((f) => ({ ...f, type: tp, categoryId: null }))}
                  >
                    <Text style={[styles.modeBtnText, { color: rForm.type === tp ? '#fff' : t.textMuted }]}>
                      {tp.charAt(0).toUpperCase() + tp.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Label */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>LABEL</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={rForm.label}
                onChangeText={(v) => setRForm((f) => ({ ...f, label: v }))}
                placeholder="e.g. Rent, Netflix, Salary"
                placeholderTextColor={t.textMuted}
              />

              {/* Amount */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>AMOUNT (₹)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={rForm.amount}
                onChangeText={(v) => setRForm((f) => ({ ...f, amount: v.replace(/[^0-9.]/g, '') }))}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={t.textMuted}
              />

              {/* Frequency */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>FREQUENCY</Text>
              <View style={[styles.chipRow, { flexWrap: 'wrap' }]}>
                {(['daily', 'weekly', 'monthly', 'custom'] as FreqType[]).map((freq) => (
                  <TouchableOpacity
                    key={freq}
                    style={[styles.chip, { backgroundColor: rForm.frequency === freq ? Colors.primaryDim : t.surface, borderColor: rForm.frequency === freq ? Colors.primary : t.border }]}
                    onPress={() => setRForm((f) => ({ ...f, frequency: freq }))}
                  >
                    <Text style={[styles.chipText, { color: rForm.frequency === freq ? Colors.primary : t.text }]}>
                      {freq.charAt(0).toUpperCase() + freq.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {rForm.frequency === 'custom' && (
                <>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>EVERY N DAYS</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                    value={rForm.intervalDays}
                    onChangeText={(v) => setRForm((f) => ({ ...f, intervalDays: v.replace(/\D/g, '') }))}
                    keyboardType="number-pad"
                    placeholder="30"
                    placeholderTextColor={t.textMuted}
                  />
                </>
              )}

              {/* Account */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>ACCOUNT</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                {dbAccounts.map((acc) => (
                  <TouchableOpacity
                    key={acc.id}
                    style={[styles.chip, { backgroundColor: rForm.accountId === acc.id ? Colors.primaryDim : t.surface, borderColor: rForm.accountId === acc.id ? Colors.primary : t.border }]}
                    onPress={() => setRForm((f) => ({ ...f, accountId: acc.id }))}
                  >
                    <CategoryIcon name={acc.icon} size={14} color={Colors.primary} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, { color: rForm.accountId === acc.id ? Colors.primary : t.text }]}>{acc.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Category */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>CATEGORY (optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                {rFormCategories.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    style={[styles.chip, { backgroundColor: rForm.categoryId === cat.id ? Colors.primaryDim : t.surface, borderColor: rForm.categoryId === cat.id ? Colors.primary : t.border }]}
                    onPress={() => setRForm((f) => ({ ...f, categoryId: f.categoryId === cat.id ? null : cat.id }))}
                  >
                    <CategoryIcon name={cat.emoji} size={14} color={Colors.primary} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, { color: rForm.categoryId === cat.id ? Colors.primary : t.text }]}>{cat.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Start Date */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>START DATE</Text>
              <DatePickerField
                value={rForm.startDate}
                onChange={(d) => setRForm((f) => ({ ...f, startDate: d ?? new Date() }))}
              />

              {/* End Date */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>END DATE (optional)</Text>
              <DatePickerField
                value={rForm.endDate}
                onChange={(d) => setRForm((f) => ({ ...f, endDate: d }))}
                nullable
                placeholder="No end date"
              />

              {/* Active */}
              <View style={[styles.toggleRow, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View>
                  <Text style={[styles.toggleLabel, { color: t.text }]}>Active</Text>
                  <Text style={[styles.toggleSub, { color: t.textMuted }]}>Paused rules won't auto-log</Text>
                </View>
                <Switch
                  value={rForm.isActive}
                  onValueChange={(v) => setRForm((f) => ({ ...f, isActive: v }))}
                  trackColor={{ false: t.border, true: Colors.primary + '88' }}
                  thumbColor={rForm.isActive ? Colors.primary : t.textMuted}
                />
              </View>

              <View style={{ height: 40 }} />
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================= */}
      {/* EMI Form Modal                                             */}
      {/* ========================================================= */}
      <Modal visible={showEForm} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowEForm(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView style={[{ flex: 1, backgroundColor: t.bg }]} edges={['top', 'bottom']}>
            <View style={[styles.sheetHeader, { borderBottomColor: t.border }]}>
              <TouchableOpacity onPress={() => setShowEForm(false)}>
                <Text style={{ color: Colors.primary, fontSize: 16 }}>Cancel</Text>
              </TouchableOpacity>
              <Text style={[styles.sheetTitle, { color: t.text }]}>
                {editingEId ? 'Edit EMI' : 'New EMI'}
              </Text>
              <TouchableOpacity onPress={saveEmi} disabled={eSaving}>
                {eSaving ? (
                  <ActivityIndicator color={Colors.primary} />
                ) : (
                  <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: '700' }}>Save</Text>
                )}
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.formScroll} keyboardShouldPersistTaps="handled">
              {/* Label */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>LABEL</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={eForm.label}
                onChangeText={(v) => setEForm((f) => ({ ...f, label: v }))}
                placeholder="e.g. Car Loan, HDFC CC EMI"
                placeholderTextColor={t.textMuted}
              />

              {/* Monthly amount */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>MONTHLY INSTALLMENT (₹)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={eForm.amount}
                onChangeText={(v) => setEForm((f) => ({ ...f, amount: v.replace(/[^0-9.]/g, '') }))}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={t.textMuted}
              />

              {/* Total installments */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>TOTAL INSTALLMENTS</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={eForm.totalInstallments}
                onChangeText={(v) => setEForm((f) => ({ ...f, totalInstallments: v.replace(/\D/g, '') }))}
                keyboardType="number-pad"
                placeholder="e.g. 24 for 2-year loan"
                placeholderTextColor={t.textMuted}
              />

              {/* Total computed */}
              {eForm.amount && eForm.totalInstallments ? (
                <Text style={[styles.computedHint, { color: t.textMuted }]}>
                  Total outflow:{' '}
                  <Text style={{ color: Colors.expense, fontWeight: '600' }}>
                    {fmt((parseFloat(eForm.amount) || 0) * (parseInt(eForm.totalInstallments, 10) || 0))}
                  </Text>
                  {' · '}End month:{' '}
                  <Text style={{ color: t.text, fontWeight: '600' }}>
                    {(() => {
                      const sd = eForm.startDate;
                      const ed = new Date(sd);
                      ed.setMonth(ed.getMonth() + (parseInt(eForm.totalInstallments, 10) || 0));
                      return shortDate(ed);
                    })()}
                  </Text>
                </Text>
              ) : null}

              {/* Account */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>EMI ACCOUNT</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                {dbAccounts.map((acc) => {
                  const isSelected = eForm.accountId === acc.id;
                  const isCredit = acc.type === 'credit';
                  return (
                    <TouchableOpacity
                      key={acc.id}
                      style={[styles.chip, {
                        backgroundColor: isSelected ? Colors.primaryDim : t.surface,
                        borderColor: isSelected ? Colors.primary : t.border,
                        marginRight: 8,
                      }]}
                      onPress={() => setEForm((f) => ({ ...f, accountId: acc.id }))}
                    >
                      <CategoryIcon name={acc.icon} size={14} color={isSelected ? Colors.primary : isCredit ? Colors.expense : t.textMuted} style={{ marginRight: 4 }} />
                      <View>
                        <Text style={[styles.chipText, { color: isSelected ? Colors.primary : t.text }]}>{acc.name}</Text>
                        {isCredit && (
                          <Text style={{ fontSize: 9, color: isSelected ? Colors.primary : Colors.expense }}>Credit Card</Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {eForm.accountId && accountMap[eForm.accountId]?.type === 'credit' && (
                <View style={[styles.ccEmiNotice, { backgroundColor: Colors.incomeDim, borderColor: Colors.income, marginTop: 4 }]}>
                  <Text style={{ color: Colors.income, fontSize: 12, fontWeight: '600' }}>Credit Card EMI</Text>
                  <Text style={{ color: Colors.income, fontSize: 11, marginTop: 2 }}>
                    When logging payments, you can pay from a bank/cash account and the credit card outstanding will reduce automatically.
                  </Text>
                </View>
              )}

              {/* Category */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>CATEGORY (optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                {expenseCategories.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    style={[styles.chip, { backgroundColor: eForm.categoryId === cat.id ? Colors.primaryDim : t.surface, borderColor: eForm.categoryId === cat.id ? Colors.primary : t.border }]}
                    onPress={() => setEForm((f) => ({ ...f, categoryId: f.categoryId === cat.id ? null : cat.id }))}
                  >
                    <CategoryIcon name={cat.emoji} size={14} color={Colors.primary} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, { color: eForm.categoryId === cat.id ? Colors.primary : t.text }]}>{cat.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Start Date */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>START DATE</Text>
              <DatePickerField
                value={eForm.startDate}
                onChange={(d) => setEForm((f) => ({ ...f, startDate: d ?? new Date() }))}
              />

              {/* Debit Day */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>DEBIT DAY (optional, 1–31)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.card, color: t.text, borderColor: t.border }]}
                value={eForm.debitDay}
                onChangeText={(v) => setEForm((f) => ({ ...f, debitDay: v.replace(/\D/g, '').slice(0, 2) }))}
                placeholder="e.g. 5"
                placeholderTextColor={t.textMuted}
                keyboardType="number-pad"
                maxLength={2}
              />

              <View style={{ height: 40 }} />
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  scroll: { padding: 20 },
  tabRow: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 16 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabLabel: { fontSize: 14, fontWeight: '600' },
  addBtn: { borderRadius: 14, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center', marginBottom: 20 },
  emptyCard: { borderRadius: 16, borderWidth: 1, padding: 32, alignItems: 'center', marginBottom: 16 },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },

  // Log All banner
  logAllBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, borderWidth: 1.5, padding: 12, marginBottom: 16 },
  logAllText: { fontSize: 13, fontWeight: '600' },
  logAllBtn: { fontSize: 13, fontWeight: '700' },

  // EMI sub-tabs
  emiHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  emiSubTabRow: { flexDirection: 'row', borderRadius: 10, padding: 3 },
  emiSubTab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  emiSubTabLabel: { fontSize: 13, fontWeight: '600' },
  emiSortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9 },
  emiSortLabel: { fontSize: 11, fontWeight: '600' },
  logModalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  ccEmiNotice: { borderRadius: 10, borderWidth: 1, padding: 10, marginBottom: 12 },
  logModalActions: { flexDirection: 'row', gap: 12, marginTop: 24 },
  logCancelBtn: { flex: 1, borderRadius: 12, borderWidth: 1, paddingVertical: 14, alignItems: 'center' },
  logCancelText: { fontSize: 15, fontWeight: '600' },
  logConfirmBtn: { flex: 2, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  logConfirmText: { fontSize: 15, fontWeight: '700', color: '#fff' },

  // Recurring card
  recurCard: { borderRadius: 16, borderWidth: 1, marginBottom: 12, overflow: 'hidden' },
  recurTop: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  recurIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  recurLabel: { fontSize: 14, fontWeight: '600', marginBottom: 2 },
  recurMeta: { fontSize: 12, lineHeight: 18 },
  recurAmount: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  recurNextDue: { fontSize: 11 },
  recurFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 10 },
  recurToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recurToggleLabel: { fontSize: 13 },
  logNowBtn: { borderRadius: 8, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 6 },
  logNowText: { fontSize: 13, fontWeight: '600' },

  // EMI card
  emiCard: { borderRadius: 16, borderWidth: 1, marginBottom: 14, overflow: 'hidden' },
  emiHeader: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingBottom: 12 },
  emiTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  emiLabel: { fontSize: 15, fontWeight: '600' },
  emiMeta: { fontSize: 12 },
  settledBadge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  emiMonthly: { fontSize: 14, fontWeight: '700' },
  progressBg: { height: 6, marginHorizontal: 16, borderRadius: 3, marginBottom: 14, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  emiStats: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 16 },
  emiStat: { flex: 1, alignItems: 'center' },
  emiStatVal: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  emiStatLabel: { fontSize: 10 },
  emiBtns: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  emiLogBtn: { flex: 2, borderRadius: 10, borderWidth: 1.5, paddingVertical: 10, alignItems: 'center' },
  emiForecloseBtn: { flex: 1, borderRadius: 10, borderWidth: 1, paddingVertical: 10, alignItems: 'center' },

  // Form
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 16, fontWeight: '700' },
  formScroll: { padding: 20 },
  fieldLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, marginBottom: 8, marginTop: 16 },
  input: { borderRadius: 12, borderWidth: 1, padding: 13, fontSize: 15 },
  modeToggle: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 4 },
  modeBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  modeBtnText: { fontSize: 14, fontWeight: '600' },
  chipRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 8, marginRight: 8, marginBottom: 4 },
  chipText: { fontSize: 13, fontWeight: '500' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, borderWidth: 1, padding: 14, marginTop: 8 },
  toggleLabel: { fontSize: 15, fontWeight: '500', marginBottom: 2 },
  toggleSub: { fontSize: 12 },
  computedHint: { fontSize: 13, marginTop: 6, marginBottom: 4 },
});
