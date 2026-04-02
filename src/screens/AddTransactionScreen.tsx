import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories } from '../db/schema';
import { eq, and, asc } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { TabParamList, EditTxParams } from '../navigation/types';

type TxType = 'expense' | 'income' | 'transfer';
type Nav = BottomTabNavigationProp<TabParamList>;

type DbAccount = { id: string; name: string; icon: string; type: string };
type DbCategory = { id: string; name: string; emoji: string };

const CALC_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'];

function genId(): string {
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function fmtDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function AddTransactionScreen() {
  const t = useTheme();
  const navigation = useNavigation<Nav>();
  const route = useRoute();

  const [type, setType] = useState<TxType>('expense');
  const [amount, setAmount] = useState('0');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [toAccountId, setToAccountId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [date, setDate] = useState(new Date());
  const [showCalc, setShowCalc] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editTx, setEditTx] = useState<EditTxParams | null>(null);

  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [dbCategories, setDbCategories] = useState<DbCategory[]>([]);

  const resetForm = useCallback(() => {
    setType('expense');
    setAmount('0');
    setCategoryId(null);
    setAccountId(null);
    setToAccountId(null);
    setNotes('');
    setTagsInput('');
    setDate(new Date());
    setShowCalc(false);
    setEditTx(null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      const load = async () => {
        // Read params inside the effect so we always get the latest values
        const currentParams = (route.params ?? {}) as { edit?: EditTxParams; preset?: 'transfer' };
        const db = getDb();

        const accs = await db
          .select({ id: accounts.id, name: accounts.name, icon: accounts.icon, type: accounts.type })
          .from(accounts)
          .where(eq(accounts.isArchived, false))
          .orderBy(asc(accounts.createdAt));
        setDbAccounts(accs);

        if (currentParams.edit) {
          const e = currentParams.edit;
          setEditTx(e);
          setType(e.type as TxType);
          setAmount(String(e.amount));
          setAccountId(e.accountId);
          setToAccountId(e.toAccountId ?? null);
          setCategoryId(e.categoryId ?? null);
          setNotes(e.notes ?? '');
          setTagsInput(e.tags ?? '');
          setDate(new Date(e.date));

          const catType: 'income' | 'expense' = e.type === 'income' ? 'income' : 'expense';
          const cats = await db
            .select({ id: categories.id, name: categories.name, emoji: categories.emoji })
            .from(categories)
            .where(eq(categories.type, catType))
            .orderBy(asc(categories.sortOrder));
          setDbCategories(cats);
        } else {
          if (currentParams.preset === 'transfer') {
            setType('transfer');
          } else {
            resetForm();
          }
          const cats = await db
            .select({ id: categories.id, name: categories.name, emoji: categories.emoji })
            .from(categories)
            .where(eq(categories.type, 'expense'))
            .orderBy(asc(categories.sortOrder));
          setDbCategories(cats);

          if (accs.length > 0) setAccountId(accs[0].id);
        }
      };
      load();
    }, [route, navigation, resetForm]),
  );

  // Reload categories when type changes (not during edit prefill)
  const onTypeChange = useCallback(
    async (newType: TxType) => {
      setType(newType);
      setCategoryId(null);
      const db = getDb();
      const catType: 'income' | 'expense' = newType === 'income' ? 'income' : 'expense';
    const cats = await db
        .select({ id: categories.id, name: categories.name, emoji: categories.emoji })
        .from(categories)
        .where(eq(categories.type, catType))
        .orderBy(asc(categories.sortOrder));
      setDbCategories(cats);
    },
    [],
  );

  function handleCalcKey(key: string) {
    if (key === '⌫') {
      setAmount((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
    } else if (key === '.' && amount.includes('.')) {
      return;
    } else {
      setAmount((prev) => (prev === '0' ? key : prev + key));
    }
  }

  function shiftDate(days: number) {
    setDate((d) => {
      const nd = new Date(d);
      nd.setDate(nd.getDate() + days);
      return nd;
    });
  }

  const handleSave = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      Alert.alert('Invalid amount', 'Please enter a valid amount.');
      return;
    }
    if (!accountId) {
      Alert.alert('Required', 'Please select an account.');
      return;
    }
    if (type === 'transfer') {
      if (!toAccountId) {
        Alert.alert('Required', 'Please select a destination account for transfer.');
        return;
      }
      if (toAccountId === accountId) {
        Alert.alert('Invalid', 'Source and destination accounts must be different.');
        return;
      }
    }

    setIsSaving(true);
    try {
      const db = getDb();
      const now = new Date();
      const tagsJson = tagsInput.trim()
        ? JSON.stringify(
            tagsInput
              .split(/\s+/)
              .map((t) => t.replace(/^#/, ''))
              .filter(Boolean),
          )
        : null;

      if (editTx) {
        // 1. Reverse old balance effects
        const oldType = editTx.type as TxType;
        const oldAmt = editTx.amount;
        if (oldType === 'expense') {
          await db
            .update(accounts)
            .set({ balance: sql`balance + ${oldAmt}`, updatedAt: now })
            .where(eq(accounts.id, editTx.accountId));
        } else if (oldType === 'income') {
          await db
            .update(accounts)
            .set({ balance: sql`balance - ${oldAmt}`, updatedAt: now })
            .where(eq(accounts.id, editTx.accountId));
        } else if (oldType === 'transfer' && editTx.toAccountId) {
          await db
            .update(accounts)
            .set({ balance: sql`balance + ${oldAmt}`, updatedAt: now })
            .where(eq(accounts.id, editTx.accountId));
          await db
            .update(accounts)
            .set({ balance: sql`balance - ${oldAmt}`, updatedAt: now })
            .where(eq(accounts.id, editTx.toAccountId));
        }

        // 2. Update transaction row
        await db
          .update(transactions)
          .set({
            type,
            amount: amt,
            accountId,
            toAccountId: type === 'transfer' ? toAccountId : null,
            categoryId: type !== 'transfer' ? categoryId : null,
            date,
            notes: notes.trim() || null,
            tags: tagsJson,
            updatedAt: now,
          })
          .where(eq(transactions.id, editTx.id));
      } else {
        // Insert new transaction
        await db.insert(transactions).values({
          id: genId(),
          type,
          amount: amt,
          accountId,
          toAccountId: type === 'transfer' ? toAccountId : null,
          categoryId: type !== 'transfer' ? categoryId : null,
          date,
          notes: notes.trim() || null,
          tags: tagsJson,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Apply new balance effects
      if (type === 'expense') {
        await db
          .update(accounts)
          .set({ balance: sql`balance - ${amt}`, updatedAt: now })
          .where(eq(accounts.id, accountId));
      } else if (type === 'income') {
        await db
          .update(accounts)
          .set({ balance: sql`balance + ${amt}`, updatedAt: now })
          .where(eq(accounts.id, accountId));
      } else if (type === 'transfer' && toAccountId) {
        await db
          .update(accounts)
          .set({ balance: sql`balance - ${amt}`, updatedAt: now })
          .where(eq(accounts.id, accountId));
        await db
          .update(accounts)
          .set({ balance: sql`balance + ${amt}`, updatedAt: now })
          .where(eq(accounts.id, toAccountId));
      }

      resetForm();
      navigation.setParams({ edit: undefined, preset: undefined } as any);
      navigation.navigate('Transactions', undefined);
    } catch (err) {
      Alert.alert('Error', 'Failed to save transaction. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const accentColor = type === 'income' ? Colors.income : type === 'transfer' ? Colors.primary : Colors.expense;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => {
            resetForm();
            navigation.setParams({ edit: undefined, preset: undefined } as any);
            navigation.navigate('Dashboard', undefined);
          }}
        >
          <Text style={[styles.headerBtn, { color: t.textSecondary }]}>Cancel</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: t.text }]}>{editTx ? 'Edit' : 'Add'}</Text>
        <TouchableOpacity onPress={handleSave} disabled={isSaving}>
          <Text style={[styles.headerBtn, { color: Colors.primary, fontWeight: '700' }]}>
            {isSaving ? 'Saving…' : 'Save'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Type Toggle */}
      <View style={[styles.typeRow, { backgroundColor: t.surface }]}>
        {(['expense', 'income', 'transfer'] as TxType[]).map((tp) => (
          <TouchableOpacity
            key={tp}
            style={[
              styles.typeBtn,
              type === tp && {
                backgroundColor:
                  tp === 'income' ? Colors.income : tp === 'expense' ? Colors.expense : Colors.primary,
              },
            ]}
            onPress={() => onTypeChange(tp)}
          >
            <Text style={[styles.typeLabel, { color: type === tp ? '#fff' : t.textSecondary }]}>
              {tp.charAt(0).toUpperCase() + tp.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Amount */}
          <TouchableOpacity
            style={[styles.amountBox, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={() => setShowCalc(!showCalc)}
            activeOpacity={0.8}
          >
            <Text style={[styles.currencySymbol, { color: t.textMuted }]}>₹</Text>
            <Text style={[styles.amountText, { color: accentColor }]}>{amount}</Text>
            <Text style={[styles.calcToggle, { color: Colors.primary }]}>{showCalc ? '▲' : '▼'}</Text>
          </TouchableOpacity>

          {/* Inline Calculator */}
          {showCalc && (
            <View style={[styles.calcGrid, { backgroundColor: t.card, borderColor: t.border }]}>
              {CALC_KEYS.map((key) => (
                <TouchableOpacity
                  key={key}
                  style={[styles.calcKey, { backgroundColor: t.surface }]}
                  onPress={() => handleCalcKey(key)}
                >
                  <Text style={[styles.calcKeyText, { color: key === '⌫' ? Colors.expense : t.text }]}>
                    {key}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Category (not for transfer) */}
          {type !== 'transfer' && (
            <>
              <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Category</Text>
              {dbCategories.length === 0 ? (
                <Text style={[styles.emptyHint, { color: t.textMuted }]}>
                  No categories yet — add some in More › Categories.
                </Text>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                  {dbCategories.map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: categoryId === cat.id ? Colors.primaryDim : t.card,
                          borderColor: categoryId === cat.id ? Colors.primary : t.border,
                        },
                      ]}
                      onPress={() => setCategoryId(cat.id)}
                    >
                      <Text style={{ fontSize: 20, marginBottom: 4 }}>{cat.emoji}</Text>
                      <Text
                        style={[
                          styles.catLabel,
                          { color: categoryId === cat.id ? Colors.primary : t.textSecondary },
                        ]}
                      >
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </>
          )}

          {/* Account (From) */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>
            {type === 'transfer' ? 'From Account' : 'Account'}
          </Text>
          {dbAccounts.length === 0 ? (
            <Text style={[styles.emptyHint, { color: t.textMuted }]}>
              No accounts — add one in the Accounts tab.
            </Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
              {dbAccounts.map((acc) => (
                <TouchableOpacity
                  key={acc.id}
                  style={[
                    styles.accChip,
                    {
                      backgroundColor: accountId === acc.id ? Colors.primaryDim : t.card,
                      borderColor: accountId === acc.id ? Colors.primary : t.border,
                    },
                  ]}
                  onPress={() => setAccountId(acc.id)}
                >
                  <Text style={{ fontSize: 16, marginRight: 6 }}>{acc.icon}</Text>
                  <Text
                    style={[
                      styles.accLabel,
                      { color: accountId === acc.id ? Colors.primary : t.textSecondary },
                    ]}
                  >
                    {acc.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {/* To Account (transfer only) */}
          {type === 'transfer' && (
            <>
              <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>To Account</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {dbAccounts
                  .filter((a) => a.id !== accountId)
                  .map((acc) => (
                    <TouchableOpacity
                      key={acc.id}
                      style={[
                        styles.accChip,
                        {
                          backgroundColor: toAccountId === acc.id ? Colors.primaryDim : t.card,
                          borderColor: toAccountId === acc.id ? Colors.primary : t.border,
                        },
                      ]}
                      onPress={() => setToAccountId(acc.id)}
                    >
                      <Text style={{ fontSize: 16, marginRight: 6 }}>{acc.icon}</Text>
                      <Text
                        style={[
                          styles.accLabel,
                          { color: toAccountId === acc.id ? Colors.primary : t.textSecondary },
                        ]}
                      >
                        {acc.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
              </ScrollView>
            </>
          )}

          {/* Date */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Date</Text>
          <View style={[styles.dateRow, { backgroundColor: t.card, borderColor: t.border }]}>
            <TouchableOpacity onPress={() => shiftDate(-1)} style={styles.dateArrow}>
              <Text style={[styles.dateArrowText, { color: Colors.primary }]}>‹</Text>
            </TouchableOpacity>
            <Text style={[styles.dateValue, { color: t.text }]}>{fmtDate(date)}</Text>
            <TouchableOpacity
              onPress={() => shiftDate(1)}
              style={styles.dateArrow}
              disabled={date.toDateString() === new Date().toDateString()}
            >
              <Text
                style={[
                  styles.dateArrowText,
                  {
                    color:
                      date.toDateString() === new Date().toDateString()
                        ? t.textMuted
                        : Colors.primary,
                  },
                ]}
              >
                ›
              </Text>
            </TouchableOpacity>
          </View>

          {/* Notes */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Notes</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: t.card, borderColor: t.border, color: t.text }]}
            placeholder="Add a note…"
            placeholderTextColor={t.textMuted}
            value={notes}
            onChangeText={setNotes}
            multiline
          />

          {/* Tags */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Tags</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: t.card, borderColor: t.border, color: t.text }]}
            placeholder="#work  #travel  #home…"
            placeholderTextColor={t.textMuted}
            value={tagsInput}
            onChangeText={setTagsInput}
          />

          <View style={{ height: 32 }} />
        </ScrollView>
      </KeyboardAvoidingView>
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
    paddingVertical: 14,
  },
  headerBtn: { fontSize: 16 },
  title: { fontSize: 17, fontWeight: '600' },
  typeRow: {
    flexDirection: 'row',
    marginHorizontal: 20,
    borderRadius: 14,
    padding: 4,
    marginBottom: 20,
  },
  typeBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  typeLabel: { fontSize: 14, fontWeight: '600' },
  scroll: { paddingHorizontal: 20 },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    marginBottom: 12,
  },
  currencySymbol: { fontSize: 24, marginRight: 8, fontWeight: '300' },
  amountText: { flex: 1, fontSize: 42, fontWeight: '700', letterSpacing: -1 },
  calcToggle: { fontSize: 14 },
  calcGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 20,
    gap: 1,
  },
  calcKey: {
    width: '33.33%',
    paddingVertical: 16,
    alignItems: 'center',
  },
  calcKeyText: { fontSize: 20, fontWeight: '400' },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  chipScroll: { marginHorizontal: -20, paddingHorizontal: 20, marginBottom: 20 },
  catChip: {
    width: 76,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    marginRight: 10,
    alignItems: 'center',
  },
  catLabel: { fontSize: 11, fontWeight: '500' },
  accChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    marginRight: 10,
  },
  accLabel: { fontSize: 13, fontWeight: '500' },
  dateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 20,
    overflow: 'hidden',
  },
  dateArrow: { paddingHorizontal: 18, paddingVertical: 14 },
  dateArrowText: { fontSize: 22, fontWeight: '300' },
  dateValue: { fontSize: 15, fontWeight: '500' },
  notesInput: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    fontSize: 15,
    marginBottom: 12,
    minHeight: 56,
  },
  emptyHint: { fontSize: 13, marginBottom: 20, fontStyle: 'italic' },
});
