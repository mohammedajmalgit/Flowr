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
  Image,
  Keyboard,
} from 'react-native';
import DateTimePicker, { DateTimePickerChangeEvent } from '@react-native-community/datetimepicker';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { CategoryIcon } from '../components/CategoryIcon';
import { Plus, ChevronRight, Check, Calculator, Camera, X } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useTheme, Colors } from '../theme';
import { useSettings } from '../context/SettingsContext';
import { getDb } from '../db/client';
import { accounts, transactions, categories, people, splits, custodyEntries, trips, tripParticipants } from '../db/schema';
import { eq, and, asc, isNotNull, count } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { TabParamList, EditTxParams, MainTabNav } from '../navigation/types';

type TxType = 'expense' | 'income' | 'transfer';
type Nav = MainTabNav;

type DbAccount = { id: string; name: string; icon: string; type: string; balance: number; creditLimit: number | null };
type DbCategory = { id: string; name: string; emoji: string };
type DbPerson = { id: string; name: string };
type SplitRow = { personId: string; name: string; share: string };
type DbTrip = { id: string; name: string };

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
  const { defaultAccountId } = useSettings();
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
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showCalc, setShowCalc] = useState(false);
  const [calcOperand, setCalcOperand] = useState<string | null>(null);
  const [calcOperator, setCalcOperator] = useState<'+' | '-' | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [editTx, setEditTx] = useState<EditTxParams | null>(null);

  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [dbCategories, setDbCategories] = useState<DbCategory[]>([]);
  const [dbPeople, setDbPeople] = useState<DbPerson[]>([]);

  // Account picker modal
  const [showAccModal, setShowAccModal] = useState(false);
  const [showToAccModal, setShowToAccModal] = useState(false);

  // Quick-add category modal
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatEmoji, setNewCatEmoji] = useState('✦');

  // Split state
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitRow[]>([]);
  const [splitEqualMode, setSplitEqualMode] = useState(true);
  const [showPersonPicker, setShowPersonPicker] = useState(false);

  // Custody state
  const [custodyPersonId, setCustodyPersonId] = useState<string | null>(null);
  const [showCustodyPicker, setShowCustodyPicker] = useState(false);
  const [hasCustodyPeople, setHasCustodyPeople] = useState(false);

  // Trip state
  const [tripId, setTripId] = useState<string | null>(null);
  const [activeTrips, setActiveTrips] = useState<DbTrip[]>([]);
  const [showTripPicker, setShowTripPicker] = useState(false);

  // Receipt photo
  const [receiptUri, setReceiptUri] = useState<string | null>(null);

  // Quick-add person (inside split)
  const [showAddPersonInSplit, setShowAddPersonInSplit] = useState(false);
  const [newSplitPersonName, setNewSplitPersonName] = useState('');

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
    setSplitEnabled(false);
    setSplitRows([]);
    setSplitEqualMode(true);
    setCustodyPersonId(null);
    setTripId(null);
    setReceiptUri(null);
    setShowAddPersonInSplit(false);
    setNewSplitPersonName('');
  }, []);

  useFocusEffect(
    useCallback(() => {
      const load = async () => {
        // Read params inside the effect so we always get the latest values
        const currentParams = (route.params ?? {}) as { edit?: EditTxParams; preset?: 'transfer' };
        // Clear params immediately so they don't re-apply on the next focus event
        // (handles hardware back / swipe-back without saving)
        if (currentParams.edit || currentParams.preset) {
          navigation.setParams({ edit: undefined, preset: undefined } as any);
        }
        const db = getDb();

        const [accs, ps, tripRows, custodyCount] = await Promise.all([
          db
            .select({ id: accounts.id, name: accounts.name, icon: accounts.icon, type: accounts.type, balance: accounts.balance, creditLimit: accounts.creditLimit })
            .from(accounts)
            .where(eq(accounts.isArchived, false))
            .orderBy(asc(accounts.createdAt)),
          db.select({ id: people.id, name: people.name }).from(people).orderBy(asc(people.name)),
          db.select({ id: trips.id, name: trips.name }).from(trips).where(eq(trips.isActive, true)).orderBy(asc(trips.createdAt)),
          db.select({ cnt: count() }).from(custodyEntries),
        ]);
        setDbAccounts(accs);
        setDbPeople(ps);
        setActiveTrips(tripRows);
        setHasCustodyPeople((custodyCount[0]?.cnt ?? 0) > 0);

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
          setReceiptUri(e.receiptUri ?? null);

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

          const preferred = defaultAccountId ? accs.find(a => a.id === defaultAccountId) : null;
          setAccountId(preferred?.id ?? accs[0]?.id ?? null);
        }
      };
      load();
    }, [route, navigation, resetForm, defaultAccountId]),
  );

  // Receipt photo picker
  function pickReceipt() {
    Alert.alert('Attach Receipt', 'Choose source', [
      {
        text: 'Camera',
        onPress: () => launchCamera({ mediaType: 'photo', quality: 0.7 }, res => {
          if (res.assets?.[0]?.uri) setReceiptUri(res.assets[0].uri);
        }),
      },
      {
        text: 'Photo Library',
        onPress: () => launchImageLibrary({ mediaType: 'photo', quality: 0.7 }, res => {
          if (res.assets?.[0]?.uri) setReceiptUri(res.assets[0].uri);
        }),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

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
    if (splitEnabled && splitRows.length > 0) {
      const totalShares = splitRows.reduce((sum, r) => sum + (parseFloat(r.share) || 0), 0);
      if (splitRows.some((r) => !(parseFloat(r.share) > 0))) {
        Alert.alert('Invalid split', 'Enter a share amount for each person.');
        return;
      }
      if (totalShares >= amt) {
        Alert.alert('Invalid split', 'The sum of others\' shares must be less than the total amount.');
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
        // Re-validate transfer accounts on edit
        if (type === 'transfer' && toAccountId && toAccountId === accountId) {
          Alert.alert('Invalid', 'Source and destination accounts must be different.');
          setIsSaving(false);
          return;
        }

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
            receiptUri: receiptUri ?? null,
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
          receiptUri: receiptUri ?? null,
          custodyPersonId: type !== 'transfer' ? custodyPersonId : null,
          tripId: type !== 'transfer' ? tripId : null,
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
          // Source always loses money
          await db
            .update(accounts)
            .set({ balance: sql`balance - ${amt}`, updatedAt: now })
            .where(eq(accounts.id, accountId));
          // Destination: for credit cards, always reduce the absolute outstanding
          // (stored as negative, so +amt makes it less negative = less debt).
          // The CASE guard handles any legacy row where balance was stored positive.
          await db
            .update(accounts)
            .set({ balance: sql`CASE WHEN balance <= 0 THEN balance + ${amt} ELSE balance - ${amt} END`, updatedAt: now })
            .where(eq(accounts.id, toAccountId));
        }

        // Insert split rows if enabled — track IDs for rollback on failure
        if (splitEnabled && splitRows.length > 0) {
          const splitNow = new Date();
          const createdSplitIds: string[] = [];
          // In equal mode: compute canonical per-person share rounded to 2dp;
          // assign any rounding remainder to "your share" (not any person's share).
          const equalPerPerson = splitEqualMode && splitRows.length > 0
            ? Math.floor((amt / (splitRows.length + 1)) * 100) / 100
            : null;
          try {
            for (const row of splitRows) {
              const theirShare = equalPerPerson !== null ? equalPerPerson : (parseFloat(row.share) || 0);
              if (theirShare <= 0) continue;
              const splitId = `sp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              await db.insert(splits).values({
                id: splitId,
                transactionId: newTxId,
                personId: row.personId,
                totalAmount: amt,
                yourShare: amt - theirShare,
                theirShare,
                isSettled: false,
                createdAt: splitNow,
              });
              createdSplitIds.push(splitId);
            }
          } catch (splitErr: any) {
            // Roll back in FK-safe order: splits → transaction → balance reversal
            const rollbackErrs: string[] = [];
            for (const sid of createdSplitIds) {
              try { await db.delete(splits).where(eq(splits.id, sid)); } catch (e: any) { rollbackErrs.push(`split: ${e?.message}`); }
            }
            try { await db.delete(transactions).where(eq(transactions.id, newTxId)); } catch (e: any) { rollbackErrs.push(`tx: ${e?.message}`); }
            // Reverse the balance that was applied before the split loop
            try {
              if (type === 'expense') {
                await db.update(accounts).set({ balance: sql`balance + ${amt}`, updatedAt: now }).where(eq(accounts.id, accountId));
              } else if (type === 'income') {
                await db.update(accounts).set({ balance: sql`balance - ${amt}`, updatedAt: now }).where(eq(accounts.id, accountId));
              } else if (type === 'transfer' && toAccountId) {
                await db.update(accounts).set({ balance: sql`balance + ${amt}`, updatedAt: now }).where(eq(accounts.id, accountId));
                await db.update(accounts).set({ balance: sql`CASE WHEN balance >= 0 THEN balance + ${amt} ELSE balance - ${amt} END`, updatedAt: now }).where(eq(accounts.id, toAccountId));
              }
            } catch (e: any) { rollbackErrs.push(`balance: ${e?.message}`); }
            const detail = rollbackErrs.length > 0
              ? `\n\nRollback issues: ${rollbackErrs.join(', ')} — check your balance manually.`
              : ' Transaction has been rolled back.';
            Alert.alert('Error', (splitErr?.message ?? 'Failed to save split records.') + detail);
            return;
          }
        }

        resetForm();
        navigation.setParams({ edit: undefined, preset: undefined } as any);
        navigation.navigate('Transactions', undefined);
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
          .set({ balance: sql`CASE WHEN balance <= 0 THEN balance + ${amt} ELSE balance - ${amt} END`, updatedAt: now })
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
              <Calculator color={Colors.primary} size={22} strokeWidth={1.5} />
            </TouchableOpacity>
          </View>

          {/* Category grid (not for transfer) */}
          {type !== 'transfer' && (
            <>
              <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Category</Text>
              {(() => {
                const allItems = [
                  ...dbCategories.map((cat) => ({ type: 'cat' as const, cat })),
                  { type: 'new' as const },
                ];
                // chunk into columns of 3 rows each
                const ROWS = 3;
                const columns: (typeof allItems)[] = [];
                for (let i = 0; i < allItems.length; i += ROWS) {
                  columns.push(allItems.slice(i, i + ROWS));
                }
                return (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.catGridContent}
                    style={{ marginBottom: 20 }}
                    keyboardShouldPersistTaps="handled"
                  >
                    {columns.map((col, ci) => (
                      <View key={ci} style={styles.catColumn}>
                        {col.map((item, ri) =>
                          item.type === 'cat' ? (
                            <TouchableOpacity
                              key={item.cat.id}
                              style={[
                                styles.catChip,
                                {
                                  backgroundColor: categoryId === item.cat.id ? Colors.primaryDim : t.card,
                                  borderColor: categoryId === item.cat.id ? Colors.primary : t.border,
                                },
                              ]}
                              onPress={() => setCategoryId(item.cat.id)}
                            >
                              <CategoryIcon name={item.cat.emoji} size={22} color={categoryId === item.cat.id ? Colors.primary : t.textSecondary} style={{ marginBottom: 4 }} />
                              <Text
                                style={[styles.catLabel, { color: categoryId === item.cat.id ? Colors.primary : t.textSecondary }]}
                                numberOfLines={1}
                              >
                                {item.cat.name}
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <TouchableOpacity
                              key="new"
                              style={[styles.catChip, { backgroundColor: t.surface, borderColor: t.border, borderStyle: 'dashed' }]}
                              onPress={() => { setNewCatName(''); setNewCatEmoji('✦'); setShowAddCat(true); }}
                            >
                              <Plus color={t.textMuted} size={22} style={{ marginBottom: 4 }} />
                              <Text style={[styles.catLabel, { color: t.textMuted }]}>New</Text>
                            </TouchableOpacity>
                          )
                        )}
                      </View>
                    ))}
                  </ScrollView>
                );
              })()}
            </>
          )}

          {/* Account picker */}
          {(() => {
            const fromAcc = dbAccounts.find((a) => a.id === accountId);
            const toAcc = dbAccounts.find((a) => a.id === toAccountId);
            const fromIsCredit = fromAcc?.type === 'credit';
            const toIsCredit = toAcc?.type === 'credit';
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
                  <>
                    <TouchableOpacity
                      style={[styles.accPickerBtn, {
                        backgroundColor: t.card,
                        borderColor: fromIsCredit && type === 'transfer' ? Colors.expense : t.border,
                      }]}
                      onPress={() => setShowAccModal(true)}
                    >
                      <CategoryIcon name={fromAcc?.icon ?? 'landmark'} size={20} color={fromIsCredit && type === 'transfer' ? Colors.expense : Colors.primary} style={{ marginRight: 10 }} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.accPickerName, { color: t.text }]}>
                          {fromAcc?.name ?? 'Select account'}
                        </Text>
                        {fromAcc && (
                          <Text style={[styles.accPickerBal, { color: fromIsCredit ? Colors.expense : t.textSecondary }]}>
                            {fromIsCredit
                              ? `₹${Math.abs(fromAcc.balance).toLocaleString('en-IN')} outstanding`
                              : fmtBalance(fromAcc.balance)}
                          </Text>
                        )}
                      </View>
                      <ChevronRight color={t.textMuted} size={18} />
                    </TouchableOpacity>
                    {fromIsCredit && type === 'transfer' && (
                      <Text style={[styles.emptyHint, { color: Colors.expense, marginTop: 6, marginBottom: 0 }]}>
                        Charging to credit card increases debt. To pay off the card, select your bank/savings account here.
                      </Text>
                    )}
                  </>
                )}

                {type === 'transfer' && (
                  <>
                    <Text style={[styles.fieldLabel, { color: t.textSecondary, marginTop: 16 }]}>To Account</Text>
                    <TouchableOpacity
                      style={[styles.accPickerBtn, { backgroundColor: t.card, borderColor: t.border }]}
                      onPress={() => setShowToAccModal(true)}
                    >
                      <CategoryIcon name={toAcc?.icon ?? 'landmark'} size={20} color={Colors.primary} style={{ marginRight: 10 }} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.accPickerName, { color: t.text }]}>
                          {toAcc?.name ?? 'Select account'}
                        </Text>
                        {toAcc && (
                          <Text style={[styles.accPickerBal, { color: toIsCredit ? Colors.income : t.textSecondary }]}>
                            {toIsCredit
                              ? `₹${Math.abs(toAcc.balance).toLocaleString('en-IN')} outstanding`
                              : fmtBalance(toAcc.balance)}
                          </Text>
                        )}
                      </View>
                      <ChevronRight color={t.textMuted} size={18} />
                    </TouchableOpacity>
                    {toIsCredit && (
                      <Text style={[styles.emptyHint, { color: Colors.income, marginTop: 6, marginBottom: 0 }]}>
                        Paying off credit card — outstanding balance will reduce by this amount.
                      </Text>
                    )}
                  </>
                )}
              </>
            );
          })()}

          {/* Custody tagging — only shown when custody entries exist */}
          {type !== 'transfer' && !editTx && hasCustodyPeople && (
            <>
              <View style={[styles.splitToggleRow, { backgroundColor: t.card, borderColor: t.border, marginBottom: custodyPersonId ? 8 : 20 }]}>
                <Text style={[styles.fieldLabel, { color: t.text, marginBottom: 0 }]}>Tag as Custody</Text>
                <TouchableOpacity
                  onPress={() => { setCustodyPersonId(null); if (!custodyPersonId) setShowCustodyPicker(true); }}
                  style={[styles.togglePill, { backgroundColor: custodyPersonId ? Colors.primary : t.border }]}
                  activeOpacity={0.8}
                >
                  <View style={[styles.toggleThumb, { transform: [{ translateX: custodyPersonId ? 16 : 0 }] }]} />
                </TouchableOpacity>
              </View>
              {custodyPersonId && (
                <TouchableOpacity
                  style={[styles.splitAddPersonBtn, { borderColor: Colors.primary, marginBottom: 20 }]}
                  onPress={() => setShowCustodyPicker(true)}
                >
                  <Text style={{ color: Colors.primary, fontSize: 14 }}>
                    For: <Text style={{ fontWeight: '600' }}>{dbPeople.find((p) => p.id === custodyPersonId)?.name ?? '—'}</Text>
                    {'  '}(tap to change)
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {/* Trip tagging — expense/income only, when active trips exist */}
          {type !== 'transfer' && !editTx && activeTrips.length > 0 && (
            <>
              <View style={[styles.splitToggleRow, { backgroundColor: t.card, borderColor: t.border, marginBottom: tripId ? 8 : 20 }]}>
                <Text style={[styles.fieldLabel, { color: t.text, marginBottom: 0 }]}>Tag to Trip</Text>
                <TouchableOpacity
                  onPress={() => { if (tripId) setTripId(null); else setShowTripPicker(true); }}
                  style={[styles.togglePill, { backgroundColor: tripId ? Colors.primary : t.border }]}
                  activeOpacity={0.8}
                >
                  <View style={[styles.toggleThumb, { transform: [{ translateX: tripId ? 16 : 0 }] }]} />
                </TouchableOpacity>
              </View>
              {tripId && (
                <TouchableOpacity
                  style={[styles.splitAddPersonBtn, { borderColor: Colors.primary, marginBottom: 20 }]}
                  onPress={() => setShowTripPicker(true)}
                >
                  <Text style={{ color: Colors.primary, fontSize: 14 }}>
                    Trip: <Text style={{ fontWeight: '600' }}>{activeTrips.find(tr => tr.id === tripId)?.name ?? '—'}</Text>
                    {'  '}(tap to change)
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {/* Date */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Date</Text>
          <View style={[styles.dateRow, { backgroundColor: t.card, borderColor: t.border }]}>
            <TouchableOpacity onPress={() => shiftDate(-1)} style={styles.dateArrow}>
              <ChevronRight color={Colors.primary} size={20} style={{ transform: [{ rotate: '180deg' }] }} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowDatePicker(true)} style={{ flex: 1, alignItems: 'center' }}>
              <Text style={[styles.dateValue, { color: t.text }]}>{fmtDate(date)}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => shiftDate(1)}
              style={styles.dateArrow}
              disabled={date.toDateString() === new Date().toDateString()}
            >
              <ChevronRight
                color={date.toDateString() === new Date().toDateString() ? t.textMuted : Colors.primary}
                size={20}
              />
            </TouchableOpacity>
          </View>

          {/* Native date picker (Android: dialog; iOS: modal spinner) */}
          {Platform.OS === 'android' && showDatePicker && (
            <DateTimePicker
              value={date}
              mode="date"
              display="default"
              maximumDate={new Date()}
              onValueChange={(_e: DateTimePickerChangeEvent, d: Date) => {
                setShowDatePicker(false);
                setDate(d);
              }}
              onDismiss={() => setShowDatePicker(false)}
            />
          )}
          {Platform.OS === 'ios' && showDatePicker && (
            <Modal transparent animationType="fade" onRequestClose={() => setShowDatePicker(false)}>
              <TouchableOpacity
                style={{ ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' } as any}
                activeOpacity={1}
                onPress={() => setShowDatePicker(false)}
              />
              <View style={[styles.iosDateSheet, { backgroundColor: t.card }]}>
                <View style={[styles.iosDateHeader, { borderBottomColor: t.border }]}>
                  <View style={{ width: 60 }} />
                  <Text style={[{ fontSize: 16, fontWeight: '600', color: t.text }]}>Select Date</Text>
                  <TouchableOpacity onPress={() => setShowDatePicker(false)}>
                    <Text style={{ fontSize: 15, fontWeight: '500', color: Colors.primary }}>Done</Text>
                  </TouchableOpacity>
                </View>
                <DateTimePicker
                  value={date}
                  mode="date"
                  display="spinner"
                  maximumDate={new Date()}
                  onValueChange={(_e: DateTimePickerChangeEvent, d: Date) => { setDate(d); }}
                  style={{ height: 216 }}
                />
              </View>
            </Modal>
          )}

          {/* Notes */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Notes</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: t.card, borderColor: t.border, color: t.text }]}
            placeholder="Add a note…"
            placeholderTextColor={t.textMuted}
            value={notes}
            onChangeText={setNotes}
            multiline
            blurOnSubmit
            returnKeyType="done"
            onSubmitEditing={Keyboard.dismiss}
          />

          {/* Tags */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Tags</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: t.card, borderColor: t.border, color: t.text }]}
            placeholder="#work  #travel  #home…"
            placeholderTextColor={t.textMuted}
            value={tagsInput}
            onChangeText={setTagsInput}
            returnKeyType="done"
            onSubmitEditing={Keyboard.dismiss}
          />

          {/* Receipt photo */}
          <TouchableOpacity
            style={[styles.receiptBtn, { borderColor: t.border, backgroundColor: t.card }]}
            onPress={receiptUri ? () => Alert.alert('Receipt', 'Replace or remove?', [
              { text: 'Replace', onPress: pickReceipt },
              { text: 'Remove', style: 'destructive', onPress: () => setReceiptUri(null) },
              { text: 'Cancel', style: 'cancel' },
            ]) : pickReceipt}
            activeOpacity={0.7}
          >
            {receiptUri ? (
              <View style={styles.receiptRow}>
                <Image source={{ uri: receiptUri }} style={styles.receiptThumb} resizeMode="cover" />
                <Text style={[styles.receiptLabel, { color: t.text }]}>Receipt attached · tap to change</Text>
                <TouchableOpacity onPress={() => setReceiptUri(null)}>
                  <X color={t.textMuted} size={16} strokeWidth={2} />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.receiptRow}>
                <Camera color={t.textMuted} size={18} strokeWidth={2} />
                <Text style={[styles.receiptLabel, { color: t.textMuted }]}>Attach receipt photo</Text>
              </View>
            )}
          </TouchableOpacity>

          {/* Split section — expense only, not in edit mode */}
          {type === 'expense' && !editTx && (
            <>
              <View style={[styles.splitToggleRow, { backgroundColor: t.card, borderColor: t.border }]}>
                <Text style={[styles.fieldLabel, { color: t.text, marginBottom: 0 }]}>Split with others</Text>
                <TouchableOpacity
                  onPress={() => { setSplitEnabled((v) => !v); setSplitRows([]); }}
                  style={[styles.togglePill, { backgroundColor: splitEnabled ? Colors.primary : t.border }]}
                  activeOpacity={0.8}
                >
                  <View style={[styles.toggleThumb, { transform: [{ translateX: splitEnabled ? 16 : 0 }] }]} />
                </TouchableOpacity>
              </View>

              {splitEnabled && (
                <View style={[styles.splitBox, { backgroundColor: t.card, borderColor: t.border }]}>
                  {/* Equal split toggle */}
                  <View style={[styles.splitEqualRow, { borderBottomColor: t.border }]}>
                    <Text style={[styles.splitEqualLabel, { color: t.textMuted }]}>Equal split</Text>
                    <TouchableOpacity
                      onPress={() => {
                        setSplitEqualMode((v) => !v);
                        // Recalculate shares
                        if (!splitEqualMode && splitRows.length > 0) {
                          const each = ((parseFloat(amount) || 0) / (splitRows.length + 1)).toFixed(2);
                          setSplitRows((rows) => rows.map((r) => ({ ...r, share: each })));
                        }
                      }}
                      style={[styles.togglePillSm, { backgroundColor: splitEqualMode ? Colors.primary : t.border }]}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.toggleThumbSm, { transform: [{ translateX: splitEqualMode ? 12 : 0 }] }]} />
                    </TouchableOpacity>
                  </View>

                  {/* Person rows */}
                  {splitRows.map((row, idx) => {
                    const equalShare = splitRows.length > 0
                      ? ((parseFloat(amount) || 0) / (splitRows.length + 1)).toFixed(2)
                      : '0';
                    return (
                      <View key={row.personId} style={[styles.splitPersonRow, { borderBottomColor: t.border }]}>
                        <Text style={[styles.splitPersonName, { color: t.text }]} numberOfLines={1}>{row.name}</Text>
                        <TextInput
                          style={[styles.splitShareInput, { backgroundColor: t.surface, borderColor: t.border, color: t.text }]}
                          value={splitEqualMode ? equalShare : row.share}
                          onChangeText={(v) => {
                            if (!splitEqualMode) {
                              const cleaned = v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
                              setSplitRows((rows) => rows.map((r, i) => i === idx ? { ...r, share: cleaned } : r));
                            }
                          }}
                          editable={!splitEqualMode}
                          keyboardType="decimal-pad"
                          placeholder="0"
                          placeholderTextColor={t.textMuted}
                        />
                        <TouchableOpacity onPress={() => setSplitRows((rows) => rows.filter((_, i) => i !== idx))} style={styles.splitRemoveBtn}>
                          <Text style={{ color: t.textMuted, fontSize: 18 }}>×</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}

                  {/* Your share summary */}
                  {splitRows.length > 0 && (() => {
                    const amt = parseFloat(amount) || 0;
                    const theirTotal = splitEqualMode
                      ? ((amt / (splitRows.length + 1)) * splitRows.length)
                      : splitRows.reduce((s, r) => s + (parseFloat(r.share) || 0), 0);
                    const yourShare = Math.max(0, amt - theirTotal);
                    return (
                      <Text style={[styles.splitYourShare, { color: t.textMuted }]}>
                        Your share: <Text style={{ color: Colors.primary, fontWeight: '600' }}>₹{yourShare.toFixed(2)}</Text>
                      </Text>
                    );
                  })()}

                  {/* Add person button + quick-create */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      style={[styles.splitAddPersonBtn, { borderColor: Colors.primary, flex: 1 }]}
                      onPress={() => setShowPersonPicker(true)}
                    >
                      <Text style={{ color: Colors.primary, fontWeight: '600', fontSize: 14 }}>Choose person</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.splitAddPersonBtn, { borderColor: t.border, flex: 1 }]}
                      onPress={() => { setShowAddPersonInSplit(v => !v); setNewSplitPersonName(''); }}
                    >
                      <Text style={{ color: t.textSecondary, fontWeight: '600', fontSize: 14 }}>+ New person</Text>
                    </TouchableOpacity>
                  </View>
                  {showAddPersonInSplit && (
                    <View style={[styles.addPersonRow, { backgroundColor: t.surface, borderColor: t.border, marginTop: 8 }]}>
                      <TextInput
                        style={[styles.addPersonInput, { color: t.text }]}
                        placeholder="Name…"
                        placeholderTextColor={t.textMuted}
                        value={newSplitPersonName}
                        onChangeText={setNewSplitPersonName}
                        autoFocus
                      />
                      <TouchableOpacity
                        style={[styles.addPersonConfirm, { backgroundColor: Colors.primary }]}
                        onPress={async () => {
                          const name = newSplitPersonName.trim();
                          if (!name) return;
                          const db = getDb();
                          const newId = `person_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                          await db.insert(people).values({ id: newId, name, createdAt: new Date() });
                          const updated = await db.select({ id: people.id, name: people.name }).from(people).orderBy(asc(people.name));
                          setDbPeople(updated);
                          const equalShare = ((parseFloat(amount) || 0) / (splitRows.length + 2)).toFixed(2);
                          setSplitRows(rows => [...rows, { personId: newId, name, share: equalShare }]);
                          setNewSplitPersonName('');
                          setShowAddPersonInSplit(false);
                        }}
                      >
                        <Plus color="#fff" size={16} strokeWidth={2.5} />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </>
          )}


          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: accentColor, opacity: isSaving ? 0.7 : 1 }]}
            onPress={handleSave}
            disabled={isSaving}
            activeOpacity={0.85}
          >
            <Text style={styles.saveBtnText}>{isSaving ? 'Saving…' : editTx ? 'Update' : 'Save'}</Text>
          </TouchableOpacity>
          <View style={{ height: 24 }} />

          {/* Custody person picker modal */}
          <Modal visible={showCustodyPicker} transparent animationType="slide" onRequestClose={() => setShowCustodyPicker(false)}>
            <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowCustodyPicker(false)}>
              <View style={[styles.accSheet, { backgroundColor: t.card }]}>
                <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
                <Text style={[styles.sheetTitle, { color: t.text }]}>Select Person (Custody)</Text>
                {dbPeople.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.accRow, { borderBottomColor: t.border }]}
                    onPress={() => { setCustodyPersonId(item.id); setShowCustodyPicker(false); }}
                  >
                    <Text style={[styles.accRowName, { color: t.text }]}>{item.name}</Text>
                  </TouchableOpacity>
                ))}
                {dbPeople.length === 0 && (
                  <Text style={{ color: t.textMuted, padding: 16, textAlign: 'center' }}>
                    No people yet. Add them in the Custody screen.
                  </Text>
                )}
              </View>
            </TouchableOpacity>
          </Modal>

          {/* Trip picker modal */}
          <Modal visible={showTripPicker} transparent animationType="slide" onRequestClose={() => setShowTripPicker(false)}>
            <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowTripPicker(false)}>
              <View style={[styles.accSheet, { backgroundColor: t.card }]}>
                <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
                <Text style={[styles.sheetTitle, { color: t.text }]}>Select Trip</Text>
                {activeTrips.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.accRow, { borderBottomColor: t.border }]}
                    onPress={() => { setTripId(item.id); setShowTripPicker(false); }}
                  >
                    <Text style={[styles.accRowName, { color: t.text }]}>{item.name}</Text>
                    {tripId === item.id && <Check color={Colors.primary} size={18} strokeWidth={2.5} />}
                  </TouchableOpacity>
                ))}
              </View>
            </TouchableOpacity>
          </Modal>

          {/* Person picker modal */}
          <Modal visible={showPersonPicker} transparent animationType="slide" onRequestClose={() => setShowPersonPicker(false)}>
            <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowPersonPicker(false)}>
              <View style={[styles.accSheet, { backgroundColor: t.card }]}>
                <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
                <Text style={[styles.sheetTitle, { color: t.text }]}>Add person to split</Text>
                {dbPeople.length === 0 ? (
                  <Text style={[{ color: t.textMuted, padding: 20, textAlign: 'center' }]}>No people yet — add people in the Split or Custody screen.</Text>
                ) : (
                  <FlatList
                    data={dbPeople.filter((p) => !splitRows.find((r) => r.personId === p.id))}
                    keyExtractor={(p) => p.id}
                    renderItem={({ item }) => (
                      <TouchableOpacity
                        style={[styles.accRow, { borderBottomColor: t.border }]}
                        onPress={() => {
                          const equalShare = ((parseFloat(amount) || 0) / (splitRows.length + 2)).toFixed(2);
                          setSplitRows((rows) => [...rows, { personId: item.id, name: item.name, share: equalShare }]);
                          setShowPersonPicker(false);
                        }}
                      >
                        <Text style={[styles.accRowName, { color: t.text }]}>{item.name}</Text>
                      </TouchableOpacity>
                    )}
                  />
                )}
              </View>
            </TouchableOpacity>
          </Modal>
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
                  <CategoryIcon name={acc.icon} size={24} color={Colors.primary} style={{ marginRight: 14 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accRowName, { color: t.text }]}>{acc.name}</Text>
                    <Text style={[styles.accRowType, { color: t.textMuted }]}>
                      {isCredit ? 'Credit Card' : acc.type}
                    </Text>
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
                    <Text style={[styles.accRowBal, { color: isCredit ? Colors.expense : t.text }]}>
                      {isCredit
                        ? `−₹${Math.abs(acc.balance).toLocaleString('en-IN')}`
                        : fmtBalance(acc.balance)}
                    </Text>
                    {isCredit && (
                      <Text style={{ fontSize: 10, color: t.textMuted, marginTop: 2 }}>outstanding</Text>
                    )}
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
                  <CategoryIcon name={acc.icon} size={24} color={Colors.primary} style={{ marginRight: 14 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accRowName, { color: t.text }]}>{acc.name}</Text>
                    <Text style={[styles.accRowType, { color: isCredit ? Colors.income : t.textMuted }]}>
                      {isCredit ? 'Pay off credit card' : acc.type}
                    </Text>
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
                    <Text style={[styles.accRowBal, { color: isCredit ? Colors.expense : t.text }]}>
                      {isCredit
                        ? `−₹${Math.abs(acc.balance).toLocaleString('en-IN')}`
                        : fmtBalance(acc.balance)}
                    </Text>
                    {isCredit && (
                      <Text style={{ fontSize: 10, color: t.textMuted, marginTop: 2 }}>outstanding</Text>
                    )}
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
    borderWidth: 1,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 4, elevation: 2,
  },
  typeBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  typeLabel: { fontSize: 14, fontWeight: '600' },
  scroll: { paddingHorizontal: 20 },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderTopWidth: 1.5,
    padding: 20,
    marginBottom: 12,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.8, shadowRadius: 6, elevation: 3,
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
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 14,
    elevation: 8,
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
  catGridContent: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  catColumn: {
    flexDirection: 'column',
    gap: 10,
  },
  catChip: {
    width: 76,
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
    borderTopWidth: 1.5,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 20,
    shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.7, shadowRadius: 4, elevation: 2,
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
  // Quick-add person inline in split
  addPersonRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, borderWidth: 1, overflow: 'hidden' },
  addPersonInput: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  addPersonConfirm: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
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
  // Split
  splitToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 12,
  },
  splitBox: {
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
    overflow: 'hidden',
  },
  splitEqualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  splitEqualLabel: { fontSize: 13 },
  splitPersonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  splitPersonName: { flex: 1, fontSize: 14, fontWeight: '500' },
  splitShareInput: {
    width: 90,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    textAlign: 'right',
  },
  splitRemoveBtn: { paddingHorizontal: 4 },
  splitYourShare: { fontSize: 13, paddingHorizontal: 14, paddingVertical: 8 },
  splitAddPersonBtn: {
    margin: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    paddingVertical: 10,
    alignItems: 'center',
    borderStyle: 'dashed',
  },
  // Toggle pill
  togglePill: {
    width: 40,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    padding: 2,
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#fff',
  },
  togglePillSm: {
    width: 32,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    padding: 2,
  },
  toggleThumbSm: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#fff',
  },
  iosDateSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingBottom: 34,
  },
  iosDateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  receiptBtn: {
    borderRadius: 12, borderWidth: 1, borderStyle: 'dashed',
    paddingVertical: 12, paddingHorizontal: 14, marginBottom: 16,
  },
  receiptRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  receiptThumb: { width: 40, height: 40, borderRadius: 6 },
  receiptLabel: { flex: 1, fontSize: 13 },
});

