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
  Modal,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { accounts, transactions, categories } from '../db/schema';
import { eq, and, asc } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { TabParamList, EditTxParams, MainTabNav } from '../navigation/types';

type TxType = 'expense' | 'income' | 'transfer';
type Nav = MainTabNav;

type DbAccount = { id: string; name: string; icon: string; type: string; balance: number; creditLimit: number | null };
type DbCategory = { id: string; name: string; emoji: string };

const CALC_DIGIT_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'];
const CALC_OP_KEYS = ['+', '-', '='] as const;

function genId(): string {
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function fmtDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtBalance(n: number): string {
  return '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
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
  const [calcOperand, setCalcOperand] = useState<string | null>(null);
  const [calcOperator, setCalcOperator] = useState<'+' | '-' | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [editTx, setEditTx] = useState<EditTxParams | null>(null);

  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [dbCategories, setDbCategories] = useState<DbCategory[]>([]);

  // Account picker modal
  const [showAccModal, setShowAccModal] = useState(false);
  const [showToAccModal, setShowToAccModal] = useState(false);

  // Quick-add category modal
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatEmoji, setNewCatEmoji] = useState('✦');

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
    setCalcOperand(null);
    setCalcOperator(null);
    setEditTx(null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      const load = async () => {
        // Read params inside the effect so we always get the latest values
        const currentParams = (route.params ?? {}) as { edit?: EditTxParams; preset?: 'transfer' };
        const db = getDb();

        const accs = await db
          .select({ id: accounts.id, name: accounts.name, icon: accounts.icon, type: accounts.type, balance: accounts.balance, creditLimit: accounts.creditLimit })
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
    } else if (key === '+' || key === '-') {
      setCalcOperand(amount);
      setCalcOperator(key);
      setAmount('0');
    } else if (key === '=') {
      if (calcOperand !== null && calcOperator !== null) {
        const a = parseFloat(calcOperand);
        const b = parseFloat(amount);
        const result = calcOperator === '+' ? a + b : a - b;
        const formatted = Number.isInteger(result)
          ? String(Math.max(0, result))
          : Math.max(0, result).toFixed(2).replace(/\.?0+$/, '');
        setAmount(formatted || '0');
        setCalcOperand(null);
        setCalcOperator(null);
      }
      setShowCalc(false);
    } else {
      setAmount((prev) => (prev === '0' ? key : prev + key));
    }
  }

  const reloadCategories = useCallback(async (catType: 'income' | 'expense') => {
    const db = getDb();
    const cats = await db
      .select({ id: categories.id, name: categories.name, emoji: categories.emoji })
      .from(categories)
      .where(eq(categories.type, catType))
      .orderBy(asc(categories.sortOrder));
    setDbCategories(cats);
  }, []);

  const handleAddCategory = useCallback(async () => {
    const name = newCatName.trim();
    if (!name) return;
    const catType: 'income' | 'expense' = type === 'income' ? 'income' : 'expense';
    const db = getDb();
    const now = new Date();
    const id = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await db.insert(categories).values({
      id,
      name,
      type: catType,
      emoji: newCatEmoji || '✦',
      color: '#8A8AA0',
      sortOrder: dbCategories.length,
      isDefault: false,
      createdAt: now,
    });
    setNewCatName('');
    setNewCatEmoji('✦');
    setShowAddCat(false);
    await reloadCategories(catType);
    setCategoryId(id);
  }, [newCatName, newCatEmoji, type, dbCategories.length, reloadCategories]);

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
        const newTxId = genId();
        await db.insert(transactions).values({
          id: newTxId,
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

        // Offer to split expense with others
        if (type === 'expense') {
          Alert.alert(
            'Split this expense?',
            'Would you like to split this expense with others?',
            [
              {
                text: 'No', style: 'cancel',
                onPress: () => navigation.navigate('Transactions', undefined),
              },
              {
                text: 'Split it',
                onPress: () => {
                  navigation.navigate('Split', {
                    existingTxId: newTxId,
                    existingAmount: amt,
                    existingAccountId: accountId!,
                    existingDesc: notes.trim() || null,
                  });
                },
              },
            ],
          );
        } else {
          navigation.navigate('Transactions', undefined);
        }
        return;
      }

      // Apply new balance effects for edit path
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
        <View style={{ width: 60 }} />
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
          <View style={[styles.amountBox, { backgroundColor: t.card, borderColor: t.border }]}>
            <View style={{ flex: 1 }}>
              {calcOperand !== null && calcOperator !== null && (
                <Text style={[styles.calcContext, { color: t.textMuted }]}>
                  {calcOperand} {calcOperator}
                </Text>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[styles.currencySymbol, { color: t.textMuted }]}>₹</Text>
                <TextInput
                  style={[styles.amountText, { color: accentColor }]}
                  value={amount === '0' ? '' : amount}
                  onChangeText={(text) => {
                    const cleaned = text.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
                    setAmount(cleaned || '0');
                  }}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={accentColor + '88'}
                  returnKeyType="done"
                  selectTextOnFocus
                />
              </View>
            </View>
            <TouchableOpacity
              onPress={() => setShowCalc(true)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text style={[styles.calcToggle, { color: Colors.primary }]}>⊞</Text>
            </TouchableOpacity>
          </View>

          {/* Category grid (not for transfer) */}
          {type !== 'transfer' && (
            <>
              <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Category</Text>
              <View style={styles.catGrid}>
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
                    <Text style={{ fontSize: 22, marginBottom: 4 }}>{cat.emoji}</Text>
                    <Text
                      style={[
                        styles.catLabel,
                        { color: categoryId === cat.id ? Colors.primary : t.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                ))}
                {/* Quick-add tile */}
                <TouchableOpacity
                  style={[styles.catChip, { backgroundColor: t.surface, borderColor: t.border, borderStyle: 'dashed' }]}
                  onPress={() => { setNewCatName(''); setNewCatEmoji('✦'); setShowAddCat(true); }}
                >
                  <Text style={{ fontSize: 22, marginBottom: 4, color: t.textMuted }}>+</Text>
                  <Text style={[styles.catLabel, { color: t.textMuted }]}>New</Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {/* Account picker */}
          {(() => {
            const fromAcc = dbAccounts.find((a) => a.id === accountId);
            const toAcc = dbAccounts.find((a) => a.id === toAccountId);
            return (
              <>
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>
                  {type === 'transfer' ? 'From Account' : 'Account'}
                </Text>
                {dbAccounts.length === 0 ? (
                  <Text style={[styles.emptyHint, { color: t.textMuted }]}>
                    No accounts — add one in the Accounts tab.
                  </Text>
                ) : (
                  <TouchableOpacity
                    style={[styles.accPickerBtn, { backgroundColor: t.card, borderColor: t.border }]}
                    onPress={() => setShowAccModal(true)}
                  >
                    <Text style={{ fontSize: 20, marginRight: 10 }}>{fromAcc?.icon ?? '🏦'}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.accPickerName, { color: t.text }]}>
                        {fromAcc?.name ?? 'Select account'}
                      </Text>
                      {fromAcc && (
                        <Text style={[styles.accPickerBal, { color: t.textSecondary }]}>
                          {fmtBalance(fromAcc.balance)}
                        </Text>
                      )}
                    </View>
                    <Text style={[styles.accPickerChevron, { color: t.textMuted }]}>›</Text>
                  </TouchableOpacity>
                )}

                {type === 'transfer' && (
                  <>
                    <Text style={[styles.fieldLabel, { color: t.textSecondary, marginTop: 16 }]}>To Account</Text>
                    <TouchableOpacity
                      style={[styles.accPickerBtn, { backgroundColor: t.card, borderColor: t.border }]}
                      onPress={() => setShowToAccModal(true)}
                    >
                      <Text style={{ fontSize: 20, marginRight: 10 }}>{toAcc?.icon ?? '🏦'}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.accPickerName, { color: t.text }]}>
                          {toAcc?.name ?? 'Select account'}
                        </Text>
                        {toAcc && (
                          <Text style={[styles.accPickerBal, { color: t.textSecondary }]}>
                            {fmtBalance(toAcc.balance)}
                          </Text>
                        )}
                      </View>
                      <Text style={[styles.accPickerChevron, { color: t.textMuted }]}>›</Text>
                    </TouchableOpacity>
                  </>
                )}
              </>
            );
          })()}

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

          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: accentColor, opacity: isSaving ? 0.7 : 1 }]}
            onPress={handleSave}
            disabled={isSaving}
            activeOpacity={0.85}
          >
            <Text style={styles.saveBtnText}>{isSaving ? 'Saving…' : editTx ? 'Update' : 'Save'}</Text>
          </TouchableOpacity>
          <View style={{ height: 24 }} />
        </ScrollView>
      </KeyboardAvoidingView>
      {/* Calculator Modal */}
      <Modal visible={showCalc} transparent animationType="fade" onRequestClose={() => setShowCalc(false)}>
        <TouchableOpacity style={styles.calcModalBg} activeOpacity={1} onPress={() => setShowCalc(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.calcModalSheet, { backgroundColor: t.card }]}>
            {/* Display */}
            <View style={[styles.calcDisplay, { borderBottomColor: t.border }]}>
              {calcOperand !== null && calcOperator !== null && (
                <Text style={[styles.calcContext, { color: t.textMuted }]}>{calcOperand} {calcOperator}</Text>
              )}
              <Text style={[styles.calcDisplayAmt, { color: accentColor }]}>₹ {amount || '0'}</Text>
            </View>
            {/* Grid */}
            <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 3, flexDirection: 'row', flexWrap: 'wrap' }}>
                {CALC_DIGIT_KEYS.map((key) => (
                  <TouchableOpacity
                    key={key}
                    style={[styles.calcKey, { width: '33.33%', backgroundColor: t.surface, borderBottomWidth: 1, borderRightWidth: 1, borderColor: t.border }]}
                    onPress={() => handleCalcKey(key)}
                  >
                    <Text style={[styles.calcKeyText, { color: key === '⌫' ? Colors.expense : t.text }]}>{key}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={{ width: 80, borderLeftWidth: 1, borderLeftColor: t.border }}>
                {CALC_OP_KEYS.map((key, i) => (
                  <TouchableOpacity
                    key={key}
                    style={[
                      styles.calcOpKey,
                      {
                        flex: key === '=' ? 2 : 1,
                        borderTopWidth: i > 0 ? 1 : 0,
                        borderTopColor: t.border,
                        backgroundColor: key === '=' ? accentColor : calcOperator === key ? Colors.primaryDim : t.surface,
                      },
                    ]}
                    onPress={() => handleCalcKey(key)}
                  >
                    <Text style={[styles.calcKeyText, { color: key === '=' ? '#fff' : calcOperator === key ? Colors.primary : t.text, fontWeight: '600' }]}>
                      {key}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Account Picker Modal — From */}
      <Modal visible={showAccModal} transparent animationType="slide" onRequestClose={() => setShowAccModal(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowAccModal(false)}>
          <View style={[styles.accSheet, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.sheetTitle, { color: t.text }]}>Select Account</Text>
            {dbAccounts.map((acc) => {
              const isCredit = acc.type === 'credit';
              const usedPct = isCredit && acc.creditLimit && acc.creditLimit > 0
                ? Math.min(100, Math.round((Math.abs(acc.balance) / acc.creditLimit) * 100))
                : null;
              return (
                <TouchableOpacity
                  key={acc.id}
                  style={[styles.accRow, { borderBottomColor: t.border }]}
                  onPress={() => { setAccountId(acc.id); setShowAccModal(false); }}
                >
                  <Text style={{ fontSize: 24, marginRight: 14 }}>{acc.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accRowName, { color: t.text }]}>{acc.name}</Text>
                    <Text style={[styles.accRowType, { color: t.textMuted }]}>{acc.type}</Text>
                    {usedPct !== null && (
                      <View style={{ marginTop: 6 }}>
                        <View style={[styles.miniProgressBg, { backgroundColor: t.border }]}>
                          <View style={[styles.miniProgressFill, { width: `${usedPct}%`, backgroundColor: usedPct > 80 ? Colors.expense : Colors.warning }]} />
                        </View>
                        <Text style={{ fontSize: 10, color: t.textMuted, marginTop: 2 }}>{usedPct}% of ₹{acc.creditLimit!.toLocaleString('en-IN')} used</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
                    <Text style={[styles.accRowBal, { color: acc.balance < 0 ? Colors.expense : t.text }]}>
                      {fmtBalance(acc.balance)}
                    </Text>
                    {accountId === acc.id && <Text style={{ color: Colors.primary, marginTop: 4 }}>✓</Text>}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Account Picker Modal — To (transfer) */}
      <Modal visible={showToAccModal} transparent animationType="slide" onRequestClose={() => setShowToAccModal(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowToAccModal(false)}>
          <View style={[styles.accSheet, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.sheetTitle, { color: t.text }]}>To Account</Text>
            {dbAccounts.filter((a) => a.id !== accountId).map((acc) => {
              const isCredit = acc.type === 'credit';
              const usedPct = isCredit && acc.creditLimit && acc.creditLimit > 0
                ? Math.min(100, Math.round((Math.abs(acc.balance) / acc.creditLimit) * 100))
                : null;
              return (
                <TouchableOpacity
                  key={acc.id}
                  style={[styles.accRow, { borderBottomColor: t.border }]}
                  onPress={() => { setToAccountId(acc.id); setShowToAccModal(false); }}
                >
                  <Text style={{ fontSize: 24, marginRight: 14 }}>{acc.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accRowName, { color: t.text }]}>{acc.name}</Text>
                    <Text style={[styles.accRowType, { color: t.textMuted }]}>{acc.type}</Text>
                    {usedPct !== null && (
                      <View style={{ marginTop: 6 }}>
                        <View style={[styles.miniProgressBg, { backgroundColor: t.border }]}>
                          <View style={[styles.miniProgressFill, { width: `${usedPct}%`, backgroundColor: usedPct > 80 ? Colors.expense : Colors.warning }]} />
                        </View>
                        <Text style={{ fontSize: 10, color: t.textMuted, marginTop: 2 }}>{usedPct}% of ₹{acc.creditLimit!.toLocaleString('en-IN')} used</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
                    <Text style={[styles.accRowBal, { color: acc.balance < 0 ? Colors.expense : t.text }]}>
                      {fmtBalance(acc.balance)}
                    </Text>
                    {toAccountId === acc.id && <Text style={{ color: Colors.primary, marginTop: 4 }}>✓</Text>}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Quick-add Category Modal */}
      <Modal visible={showAddCat} transparent animationType="slide" onRequestClose={() => setShowAddCat(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setShowAddCat(false)} />
          <View style={[styles.addCatSheet, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.sheetTitle, { color: t.text }]}>New Category</Text>
            <View style={styles.addCatRow}>
              <TextInput
                style={[styles.emojiInput, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={newCatEmoji}
                onChangeText={setNewCatEmoji}
                maxLength={2}
                textAlign="center"
                autoCorrect={false}
              />
              <TextInput
                style={[styles.catNameInput, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                placeholder="Category name"
                placeholderTextColor={t.textMuted}
                value={newCatName}
                onChangeText={setNewCatName}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={handleAddCategory}
              />
            </View>
            <TouchableOpacity
              style={[styles.addCatConfirm, { backgroundColor: accentColor }]}
              onPress={handleAddCategory}
            >
              <Text style={styles.saveBtnText}>Add Category</Text>
            </TouchableOpacity>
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
  calcContext: { fontSize: 13, fontWeight: '400', marginBottom: 2 },
  calcKey: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  calcOpKey: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calcKeyText: { fontSize: 20, fontWeight: '400' },
  // Calculator modal
  calcModalBg: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  calcModalSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  calcDisplay: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'flex-end',
  },
  calcDisplayAmt: {
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: -1,
  },
  // Mini credit utilization bar
  miniProgressBg: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  miniProgressFill: {
    height: 4,
    borderRadius: 2,
  },
  saveBtn: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: { fontSize: 17, fontWeight: '700', color: '#fff' },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  // Category grid
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  catChip: {
    width: '22%',
    flexGrow: 1,
    maxWidth: 90,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  catLabel: { fontSize: 11, fontWeight: '500', textAlign: 'center' },
  // Account picker button
  accPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 20,
  },
  accPickerName: { fontSize: 15, fontWeight: '600' },
  accPickerBal: { fontSize: 12, marginTop: 2 },
  accPickerChevron: { fontSize: 22, fontWeight: '300' },
  // Account picker modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  accSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 32,
    paddingTop: 12,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    paddingHorizontal: 20,
    marginBottom: 8,
  },
  accRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  accRowName: { fontSize: 15, fontWeight: '600' },
  accRowType: { fontSize: 12, marginTop: 2, textTransform: 'capitalize' },
  accRowBal: { fontSize: 15, fontWeight: '600' },
  // Quick-add category modal
  addCatSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 32,
    paddingTop: 12,
    paddingHorizontal: 20,
  },
  addCatRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  emojiInput: {
    width: 56,
    height: 56,
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 24,
  },
  catNameInput: {
    flex: 1,
    height: 56,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  addCatConfirm: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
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

