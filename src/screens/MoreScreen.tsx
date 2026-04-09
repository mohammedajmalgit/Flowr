import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import {
  Trash2, ChevronRight, Target, Tag, Users, TrendingUp, RefreshCw, BarChart2,
  Settings, Check, Minus, Landmark, ArrowLeftRight, Clock, Scale,
  Sun, Moon, Smartphone, Wallet, MapPin, type LucideProps,
} from 'lucide-react-native';

type IconComp = React.ComponentType<LucideProps>;
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme, Colors } from '../theme';
import { useSettings, type ThemePref, type CurrencyFormat } from '../context/SettingsContext';
import type { RootStackParamList } from '../navigation/types';
import { getDb } from '../db/client';
import { transactions, accounts, categories, emis, splits, payments, people, recurring, custodyEntries, budgets, trips, tripParticipants } from '../db/schema';
import { and, gte, lte, eq, asc } from 'drizzle-orm';
import { seedDefaultCategories } from '../db/seed';

type Nav = NativeStackNavigationProp<RootStackParamList>;

type TableKey = 'transactions' | 'accounts' | 'categories' | 'emis' | 'splits' | 'payments' | 'people' | 'recurring' | 'custody' | 'budgets' | 'trips';

const CLEARABLE_TABLES: { key: TableKey; label: string; desc: string; Icon: IconComp }[] = [
  { key: 'transactions', label: 'Transactions', desc: 'All income, expense & transfers', Icon: ArrowLeftRight },
  { key: 'accounts', label: 'Accounts', desc: 'Bank, wallet & card accounts', Icon: Landmark },
  { key: 'categories', label: 'Categories', desc: 'Income & expense categories', Icon: Tag },
  { key: 'emis', label: 'EMIs', desc: 'Active loan installments', Icon: Clock },
  { key: 'splits', label: 'Splits & Payments', desc: 'Shared expense records', Icon: Scale },
  { key: 'custody', label: 'Custody', desc: 'Money held on behalf of others', Icon: Users },
  { key: 'people', label: 'People', desc: 'Contacts used for splits & custody', Icon: Users },
  { key: 'trips', label: 'Trips', desc: 'Trip records and participant links', Icon: Scale },
  { key: 'recurring', label: 'Recurring', desc: 'Scheduled auto-entries', Icon: RefreshCw },
  { key: 'budgets', label: 'Budgets', desc: 'Category spending limits', Icon: Target },
];

type DbAccount = { id: string; name: string; type: string };

export default function MoreScreen() {
  const t = useTheme();
  const navigation = useNavigation<Nav>();
  const { theme, defaultAccountId, currencyFormat, setSetting } = useSettings();
  const [income, setIncome] = useState(0);
  const [spent, setSpent] = useState(0);
  const [isStatsLoading, setIsStatsLoading] = useState(true);

  // Default account picker
  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [showAccPicker, setShowAccPicker] = useState(false);

  // Reset modal
  const [showResetModal, setShowResetModal] = useState(false);
  const [selected, setSelected] = useState<Set<TableKey>>(
    new Set(CLEARABLE_TABLES.map((t) => t.key)),
  );
  const [isClearing, setIsClearing] = useState(false);

  const loadStats = useCallback(async () => {
    setIsStatsLoading(true);
    try {
      const db = getDb();
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

      const [rows, accs] = await Promise.all([
        db
          .select({ type: transactions.type, amount: transactions.amount })
          .from(transactions)
          .where(and(gte(transactions.date, start), lte(transactions.date, end))),
        db
          .select({ id: accounts.id, name: accounts.name, type: accounts.type })
          .from(accounts)
          .where(eq(accounts.isArchived, false))
          .orderBy(asc(accounts.createdAt)),
      ]);

      setIncome(rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0));
      setSpent(rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0));
      setDbAccounts(accs);
    } finally {
      setIsStatsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadStats(); }, [loadStats]));

  function fmt(n: number): string {
    const abs = Math.abs(n);
    if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(1)}Cr`;
    if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
    if (abs >= 10000) return `₹${Math.round(abs / 1000)}K`;
    return `₹${Math.round(abs).toLocaleString('en-IN')}`;
  }

  function toggleTable(key: TableKey) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === CLEARABLE_TABLES.length) setSelected(new Set());
    else setSelected(new Set(CLEARABLE_TABLES.map((t) => t.key)));
  }

  function openResetModal() {
    setSelected(new Set(CLEARABLE_TABLES.map((t) => t.key)));
    setShowResetModal(true);
  }

  async function handleClear() {
    if (selected.size === 0) {
      Alert.alert('Nothing selected', 'Please select at least one table to clear.');
      return;
    }

    const labels = CLEARABLE_TABLES.filter((t) => selected.has(t.key)).map((t) => t.label);

    Alert.alert(
      'Confirm Reset',
      `This will permanently delete all data in:\n\n${labels.join(', ')}\n\nThis cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setIsClearing(true);
            try {
              const db = getDb();
              const { sql } = await import('drizzle-orm');
              const toDelete = new Set(selected);

              if (toDelete.has('splits')) toDelete.add('payments');
              if (toDelete.has('transactions')) { toDelete.add('payments'); toDelete.add('splits'); }
              // people → cascade to payments, splits, custody, and trip_participants
              if (toDelete.has('people')) {
                toDelete.add('payments'); toDelete.add('splits'); toDelete.add('custody');
                toDelete.add('trips'); // trip_participants reference people
              }
              // trips → cascade to trip_participants (handled inline below)
              if (toDelete.has('accounts')) {
                toDelete.add('payments'); toDelete.add('splits'); toDelete.add('custody');
                toDelete.add('transactions'); toDelete.add('emis'); toDelete.add('recurring');
              }
              if (toDelete.has('categories')) {
                toDelete.add('payments'); toDelete.add('splits'); toDelete.add('custody');
                toDelete.add('transactions'); toDelete.add('emis'); toDelete.add('recurring');
                toDelete.add('budgets');
              }

              // Delete in FK-safe order: most-dependent first
              if (toDelete.has('payments')) await db.delete(payments);
              if (toDelete.has('splits')) await db.delete(splits);
              if (toDelete.has('custody')) await db.delete(custodyEntries);
              if (toDelete.has('transactions')) await db.delete(transactions);
              if (toDelete.has('emis')) await db.delete(emis);
              if (toDelete.has('recurring')) await db.delete(recurring);
              if (toDelete.has('budgets')) await db.delete(budgets);
              // trips: delete participants first (FK → people + trips), then trips
              if (toDelete.has('trips')) {
                await db.delete(tripParticipants);
                await db.delete(trips);
              }

              if (toDelete.has('accounts')) {
                await db.delete(accounts);
              } else if (selected.has('transactions')) {
                await db.update(accounts).set({ balance: sql`opening_balance` } as any);
              }

              if (toDelete.has('categories')) {
                await db.delete(categories);
                await seedDefaultCategories(true);
              }

              if (toDelete.has('people')) await db.delete(people);

              setShowResetModal(false);
              loadStats();
              Alert.alert('Done', 'Selected data has been cleared.');
            } catch (e: any) {
              Alert.alert('Error', e?.message ?? 'Failed to clear data.');
            } finally {
              setIsClearing(false);
            }
          },
        },
      ],
    );
  }

  const defaultAccName = dbAccounts.find(a => a.id === defaultAccountId)?.name ?? 'None';

  const THEME_OPTIONS: { value: ThemePref; label: string; Icon: IconComp }[] = [
    { value: 'system', label: 'Auto', Icon: Smartphone },
    { value: 'light', label: 'Light', Icon: Sun },
    { value: 'dark', label: 'Dark', Icon: Moon },
  ];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>More</Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>

        {/* ── Stats Card ── */}
        <View style={[styles.statsCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.statsTitle, { color: t.textSecondary }]}>This Month at a Glance</Text>
          <View style={[styles.statsRow, isStatsLoading && { opacity: 0.4 }]}>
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

        {/* ── Analytics ── */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Analytics</Text>
        <View style={styles.featureGrid}>
          {([
            { id: 'Budget', label: 'Budgets', desc: 'Category spend limits', Icon: Target, color: '#818CF8' },
            { id: 'Reports', label: 'Reports', desc: 'Income & expense stats', Icon: BarChart2, color: '#A78BFA' },
            { id: 'Forecast', label: 'Forecast', desc: '12-month cashflow view', Icon: TrendingUp, color: '#FBBF24' },
          ] as { id: keyof RootStackParamList; label: string; desc: string; Icon: IconComp; color: string }[]).map(item => (
            <TouchableOpacity
              key={item.id}
              style={[styles.featureCard, { backgroundColor: t.card, borderColor: t.border }]}
              onPress={() => navigation.navigate(item.id as any)}
              activeOpacity={0.7}
            >
              <View style={[styles.featureIcon, { backgroundColor: item.color + '22' }]}>
                <item.Icon color={item.color} size={22} strokeWidth={2} />
              </View>
              <Text style={[styles.featureLabel, { color: t.text }]}>{item.label}</Text>
              <Text style={[styles.featureDesc, { color: t.textMuted }]}>{item.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Money Tools ── */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Money Tools</Text>
        <View style={styles.featureGrid}>
          {([
            { id: 'Split', label: 'Split & Payback', desc: 'Track shared expenses', Icon: Scale, color: '#60A5FA' },
            { id: 'Custody', label: 'Custody', desc: 'Money held for others', Icon: Wallet, color: '#34D399' },
            { id: 'Trip', label: 'Trips', desc: 'Shared trip expenses', Icon: MapPin, color: '#F97316' },
            { id: 'Recurring', label: 'Recurring & EMIs', desc: 'Auto-entries & loans', Icon: RefreshCw, color: '#F87171' },
          ] as { id: keyof RootStackParamList; label: string; desc: string; Icon: IconComp; color: string }[]).map(item => (
            <TouchableOpacity
              key={item.id}
              style={[styles.featureCard, { backgroundColor: t.card, borderColor: t.border }]}
              onPress={() => navigation.navigate(item.id as any)}
              activeOpacity={0.7}
            >
              <View style={[styles.featureIcon, { backgroundColor: item.color + '22' }]}>
                <item.Icon color={item.color} size={22} strokeWidth={2} />
              </View>
              <Text style={[styles.featureLabel, { color: t.text }]}>{item.label}</Text>
              <Text style={[styles.featureDesc, { color: t.textMuted }]}>{item.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Manage ── */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Manage</Text>
        <View style={[styles.listCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <TouchableOpacity
            style={styles.listRow}
            onPress={() => navigation.navigate('Categories')}
            activeOpacity={0.7}
          >
            <View style={[styles.listIcon, { backgroundColor: '#34D39922' }]}>
              <Tag color="#34D399" size={18} strokeWidth={2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.listRowLabel, { color: t.text }]}>Categories</Text>
              <Text style={[styles.listRowDesc, { color: t.textMuted }]}>Manage income & expense categories</Text>
            </View>
            <ChevronRight color={t.textMuted} size={18} strokeWidth={2} />
          </TouchableOpacity>
        </View>

        {/* ── Settings ── */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Settings</Text>
        <View style={[styles.listCard, { backgroundColor: t.card, borderColor: t.border }]}>

          {/* Appearance */}
          <View style={[styles.settingRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
            <View style={[styles.listIcon, { backgroundColor: '#818CF822' }]}>
              <Settings color="#818CF8" size={18} strokeWidth={2} />
            </View>
            <Text style={[styles.settingLabel, { color: t.text }]}>Appearance</Text>
            <View style={[styles.segmentGroup, { backgroundColor: t.surface }]}>
              {THEME_OPTIONS.map(opt => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.segmentBtn,
                    theme === opt.value && { backgroundColor: Colors.primary },
                  ]}
                  onPress={() => setSetting('theme', opt.value)}
                >
                  <opt.Icon
                    color={theme === opt.value ? '#fff' : t.textSecondary}
                    size={13}
                    strokeWidth={2}
                  />
                  <Text style={[
                    styles.segmentText,
                    { color: theme === opt.value ? '#fff' : t.textSecondary },
                  ]}>{opt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Default Account */}
          <TouchableOpacity
            style={[styles.settingRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
            onPress={() => setShowAccPicker(true)}
            activeOpacity={0.7}
          >
            <View style={[styles.listIcon, { backgroundColor: '#60A5FA22' }]}>
              <Landmark color="#60A5FA" size={18} strokeWidth={2} />
            </View>
            <Text style={[styles.settingLabel, { color: t.text }]}>Default Account</Text>
            <View style={styles.settingValueRow}>
              <Text style={[styles.settingValue, { color: t.textSecondary }]} numberOfLines={1}>
                {defaultAccName}
              </Text>
              <ChevronRight color={t.textMuted} size={16} strokeWidth={2} />
            </View>
          </TouchableOpacity>

          {/* Currency Format */}
          <View style={styles.settingRow}>
            <View style={[styles.listIcon, { backgroundColor: '#FBBF2422' }]}>
              <Tag color="#FBBF24" size={18} strokeWidth={2} />
            </View>
            <Text style={[styles.settingLabel, { color: t.text }]}>Show Currency As</Text>
            <View style={[styles.segmentGroup, { backgroundColor: t.surface }]}>
              {([
                { value: 'short', label: 'Short' },
                { value: 'full', label: 'Exact' },
              ] as { value: CurrencyFormat; label: string }[]).map(opt => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.segmentBtn,
                    currencyFormat === opt.value && { backgroundColor: Colors.primary },
                  ]}
                  onPress={() => setSetting('currencyFormat', opt.value)}
                >
                  <Text style={[
                    styles.segmentText,
                    { color: currencyFormat === opt.value ? '#fff' : t.textSecondary },
                  ]}>{opt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>

        {/* ── Danger Zone ── */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Danger Zone</Text>
        <TouchableOpacity
          style={[styles.dangerBtn, { backgroundColor: '#FF3B3012', borderColor: '#FF3B3044' }]}
          onPress={openResetModal}
          activeOpacity={0.7}
        >
          <View style={[styles.listIcon, { backgroundColor: '#FF3B3022' }]}>
            <Trash2 color="#FF3B30" size={18} strokeWidth={2} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.listRowLabel, { color: '#FF3B30' }]}>Reset App Data</Text>
            <Text style={[styles.listRowDesc, { color: t.textMuted }]}>Clear selected tables permanently</Text>
          </View>
          <ChevronRight color="#FF3B30" size={18} strokeWidth={2} />
        </TouchableOpacity>

        {/* App info */}
        <View style={[styles.appInfo, { borderTopColor: t.border }]}>
          <Text style={[styles.appName, { color: t.text }]}>Flowr</Text>
          <Text style={[styles.appVersion, { color: t.textMuted }]}>v1.0.0  ·  Your money, clearly.</Text>
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>

      {/* ── Default Account Picker ── */}
      <Modal visible={showAccPicker} animationType="slide" transparent onRequestClose={() => setShowAccPicker(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: t.card }]}>
            <View style={styles.modalHandle} />
            <Text style={[styles.modalTitle, { color: t.text }]}>Default Account</Text>
            <Text style={[styles.modalSubtitle, { color: t.textSecondary }]}>
              Pre-selected when adding a new transaction.
            </Text>

            <ScrollView style={styles.tableList} showsVerticalScrollIndicator={false}>
              {/* None option */}
              <TouchableOpacity
                style={[styles.accRow, { borderBottomColor: t.border }]}
                onPress={() => { setSetting('defaultAccountId', null); setShowAccPicker(false); }}
                activeOpacity={0.7}
              >
                <Text style={[styles.accName, { color: t.textSecondary }]}>None (use first account)</Text>
                {defaultAccountId === null && <Check color={Colors.primary} size={18} strokeWidth={2.5} />}
              </TouchableOpacity>

              {dbAccounts.map(acc => (
                <TouchableOpacity
                  key={acc.id}
                  style={[styles.accRow, { borderBottomColor: t.border }]}
                  onPress={() => { setSetting('defaultAccountId', acc.id); setShowAccPicker(false); }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.accName, { color: t.text }]}>{acc.name}</Text>
                  <Text style={[styles.accType, { color: t.textMuted }]}>{acc.type}</Text>
                  {defaultAccountId === acc.id && <Check color={Colors.primary} size={18} strokeWidth={2.5} />}
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[styles.actionBtn, styles.cancelBtn, { borderColor: t.border, marginTop: 16 }]}
              onPress={() => setShowAccPicker(false)}
            >
              <Text style={[styles.actionBtnText, { color: t.text }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Reset Modal ── */}
      <Modal visible={showResetModal} animationType="slide" transparent onRequestClose={() => setShowResetModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: t.card }]}>
            <View style={styles.modalHandle} />
            <Text style={[styles.modalTitle, { color: t.text }]}>Reset App Data</Text>
            <Text style={[styles.modalSubtitle, { color: t.textSecondary }]}>
              Select the tables you want to clear. All checked data will be permanently deleted.
            </Text>

            <TouchableOpacity
              style={[styles.selectAllRow, { borderColor: t.border }]}
              onPress={toggleAll}
              activeOpacity={0.7}
            >
              <View style={[
                styles.checkbox,
                { borderColor: selected.size === CLEARABLE_TABLES.length ? '#FF3B30' : t.border },
                selected.size === CLEARABLE_TABLES.length && { backgroundColor: '#FF3B30' },
              ]}>
                {selected.size === CLEARABLE_TABLES.length && <Check color="#fff" size={13} strokeWidth={3} />}
                {selected.size > 0 && selected.size < CLEARABLE_TABLES.length && (
                  <Minus color="#FF3B30" size={13} strokeWidth={3} />
                )}
              </View>
              <Text style={[styles.selectAllLabel, { color: t.text }]}>
                {selected.size === CLEARABLE_TABLES.length ? 'Deselect All' : 'Select All'}
              </Text>
            </TouchableOpacity>

            <ScrollView style={styles.tableList} showsVerticalScrollIndicator={false}>
              {CLEARABLE_TABLES.map((item) => {
                const isChecked = selected.has(item.key);
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[styles.tableRow, { borderBottomColor: t.border }]}
                    onPress={() => toggleTable(item.key)}
                    activeOpacity={0.6}
                  >
                    <View style={[
                      styles.checkbox,
                      { borderColor: isChecked ? '#FF3B30' : t.border },
                      isChecked && { backgroundColor: '#FF3B30' },
                    ]}>
                      {isChecked && <Check color="#fff" size={13} strokeWidth={3} />}
                    </View>
                    <item.Icon color={t.textMuted} size={20} strokeWidth={2} style={{ width: 28 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.tableLabel, { color: t.text }]}>{item.label}</Text>
                      <Text style={[styles.tableDesc, { color: t.textMuted }]}>{item.desc}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.cancelBtn, { borderColor: t.border }]}
                onPress={() => setShowResetModal(false)}
                disabled={isClearing}
              >
                <Text style={[styles.actionBtnText, { color: t.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.deleteBtn, isClearing && { opacity: 0.6 }]}
                onPress={handleClear}
                disabled={isClearing}
              >
                {isClearing ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={[styles.actionBtnText, { color: '#fff' }]}>
                    Clear {selected.size > 0 ? `(${selected.size})` : ''}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  scroll: { paddingHorizontal: 20 },

  // Stats
  statsCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 28 },
  statsTitle: { fontSize: 12, marginBottom: 12 },
  statsRow: { flexDirection: 'row', alignItems: 'center' },
  statItem: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 18, fontWeight: '700', marginBottom: 3 },
  statLabel: { fontSize: 11 },
  statDivider: { width: 1, height: 36 },

  // Section label
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 10,
  },

  // Feature grid (2-col)
  featureGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 28 },
  featureCard: {
    width: '47.8%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  featureLabel: { fontSize: 13, fontWeight: '600', marginBottom: 3 },
  featureDesc: { fontSize: 11, lineHeight: 15 },

  // List card (Manage + Settings)
  listCard: { borderRadius: 14, borderWidth: 1, overflow: 'hidden', marginBottom: 28 },
  listRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  listIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  listRowLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  listRowDesc: { fontSize: 12 },

  // Settings rows
  settingRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  settingLabel: { fontSize: 14, fontWeight: '500', flex: 1 },
  settingValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 130 },
  settingValue: { fontSize: 13, flex: 1, textAlign: 'right' },

  // Segment controls
  segmentGroup: { flexDirection: 'row', borderRadius: 8, padding: 2, gap: 2 },
  segmentBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, gap: 4 },
  segmentText: { fontSize: 12, fontWeight: '600' },

  // Danger zone
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 28,
    gap: 12,
  },

  appInfo: { borderTopWidth: 1, paddingTop: 20, alignItems: 'center' },
  appName: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  appVersion: { fontSize: 12 },

  // Modal shared
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingHorizontal: 20,
    paddingBottom: 40,
    maxHeight: '85%',
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#8A8AA044', alignSelf: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  modalSubtitle: { fontSize: 13, lineHeight: 18, marginBottom: 16 },

  // Account picker
  accRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  accName: { flex: 1, fontSize: 14, fontWeight: '500' },
  accType: { fontSize: 12, textTransform: 'capitalize' },

  // Reset modal
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingBottom: 12,
    marginBottom: 4,
    gap: 12,
  },
  selectAllLabel: { fontSize: 14, fontWeight: '600' },
  tableList: { flexGrow: 0 },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  tableLabel: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  tableDesc: { fontSize: 12 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalActions: { flexDirection: 'row', gap: 12, marginTop: 20 },
  actionBtn: { flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cancelBtn: { borderWidth: 1 },
  deleteBtn: { backgroundColor: '#FF3B30' },
  actionBtnText: { fontSize: 15, fontWeight: '600' },
});
