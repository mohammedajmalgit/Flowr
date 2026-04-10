import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { ChevronLeft, Check, Plus, Users, TrendingDown, TrendingUp, Pencil, Trash2 } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { DatePickerField } from '../components/DatePickerField';
import { CategoryIcon } from '../components/CategoryIcon';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { people, custodyEntries, accounts, transactions } from '../db/schema';
import { eq, desc, asc, isNotNull } from 'drizzle-orm';

type EntryMode = 'received' | 'returned';

type PersonRow = {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  lastDate: Date | null;
  lastMode: EntryMode | null;
};

type EntryRow = {
  id: string;
  personId: string;
  accountId: string;
  amount: number;
  date: Date;
  notes: string | null;
  source?: 'ledger' | 'transaction'; // 'transaction' = custody-tagged expense
};

type DbAccount = { id: string; name: string; icon: string };

function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

function fmtFull(n: number): string {
  return '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function fmtDate(d: Date): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function initials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

const AVATAR_COLORS = ['#818CF8', '#34D399', '#60A5FA', '#FBBF24', '#F87171', '#A78BFA', '#F472B6'];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[h];
}

export default function CustodyScreen() {
  const t = useTheme();

  const [persons, setPersons] = useState<PersonRow[]>([]);
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [entryFilter, setEntryFilter] = useState<'all' | 'received' | 'returned'>('all');

  // Add/edit-entry modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [showPersonPicker, setShowPersonPicker] = useState(false);
  const [mode, setMode] = useState<EntryMode>('returned');
  const [amountText, setAmountText] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [entryNotes, setEntryNotes] = useState('');
  const [entryDate, setEntryDate] = useState<Date>(new Date());
  const [isSaving, setIsSaving] = useState(false);

  // Add-person inline inside modal
  const [showAddPerson, setShowAddPerson] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonPhone, setNewPersonPhone] = useState('');

  const loadData = useCallback(async () => {
    const db = getDb();

    const [allPeople, allEntries, accs, custodyTx] = await Promise.all([
      db.select().from(people).orderBy(asc(people.name)),
      db.select().from(custodyEntries).orderBy(desc(custodyEntries.date)),
      db.select({ id: accounts.id, name: accounts.name, icon: accounts.icon })
        .from(accounts)
        .where(eq(accounts.isArchived, false))
        .orderBy(asc(accounts.createdAt)),
      // Custody-tagged expense transactions (money spent on behalf of person)
      db.select({
        id: transactions.id,
        custodyPersonId: transactions.custodyPersonId,
        accountId: transactions.accountId,
        amount: transactions.amount,
        date: transactions.date,
        notes: transactions.notes,
      })
        .from(transactions)
        .where(isNotNull(transactions.custodyPersonId))
        .orderBy(desc(transactions.date)),
    ]);

    setDbAccounts(accs);
    if (accs.length > 0 && !selectedAccountId) {
      setSelectedAccountId(accs[0].id);
    }

    // Compute per-person balance & last entry (ledger entries + custody-tagged transactions)
    const personMap = new Map<string, { balance: number; lastDate: Date | null; lastMode: EntryMode | null }>();
    for (const p of allPeople) {
      personMap.set(p.id, { balance: 0, lastDate: null, lastMode: null });
    }
    // Process ledger entries
    for (const e of allEntries) {
      const row = personMap.get(e.personId);
      if (row) {
        row.balance += e.amount;
        if (row.lastDate === null) {
          row.lastDate = e.date instanceof Date ? e.date : new Date(e.date as any);
          row.lastMode = e.amount >= 0 ? 'received' : 'returned';
        }
      }
    }
    // Process custody-tagged transactions (positive = person owes user)
    for (const tx of custodyTx) {
      if (!tx.custodyPersonId) continue;
      const row = personMap.get(tx.custodyPersonId);
      if (row) {
        const txDate = tx.date instanceof Date ? tx.date : new Date(tx.date as any);
        row.balance += tx.amount; // expense paid for person = they owe user
        if (row.lastDate === null || txDate > row.lastDate) {
          row.lastDate = txDate;
          row.lastMode = 'received'; // treated as "received from person" (they owe)
        }
      }
    }

    setPersons(
      allPeople.map((p) => {
        const stats = personMap.get(p.id) ?? { balance: 0, lastDate: null, lastMode: null };
        return { id: p.id, name: p.name, phone: p.phone, ...stats };
      }),
    );

    // Merge ledger entries and custody transactions into unified history, sorted by date
    const ledgerRows: EntryRow[] = allEntries.map((e) => ({
      id: e.id,
      personId: e.personId,
      accountId: e.accountId,
      amount: e.amount,
      date: e.date instanceof Date ? e.date : new Date(e.date as any),
      notes: e.notes,
      source: 'ledger' as const,
    }));
    const txRows: EntryRow[] = custodyTx
      .filter((tx) => tx.custodyPersonId != null)
      .map((tx) => ({
        id: tx.id,
        personId: tx.custodyPersonId!,
        accountId: tx.accountId,
        amount: tx.amount, // positive = paid for person
        date: tx.date instanceof Date ? tx.date : new Date(tx.date as any),
        notes: tx.notes,
        source: 'transaction' as const,
      }));
    const allUnified = [...ledgerRows, ...txRows].sort(
      (a, b) => b.date.getTime() - a.date.getTime(),
    );
    setEntries(allUnified);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const totalHolding = persons.reduce((s, p) => s + (p.balance > 0 ? p.balance : 0), 0);
  const activePeople = persons.filter((p) => p.balance !== 0);

  function openAddModal() {
    setEditingEntryId(null);
    setMode('returned');
    setAmountText('');
    setSelectedPersonId(null);
    setSelectedAccountId(null);
    setEntryNotes('');
    setEntryDate(new Date());
    setShowAddPerson(false);
    setNewPersonName('');
    setNewPersonPhone('');
    setShowAddModal(true);
  }

  function openEditEntry(entry: EntryRow) {
    setEditingEntryId(entry.id);
    setMode(entry.amount >= 0 ? 'received' : 'returned');
    setAmountText(String(Math.abs(entry.amount)));
    setSelectedPersonId(entry.personId);
    setSelectedAccountId(entry.accountId);
    setEntryNotes(entry.notes ?? '');
    setEntryDate(entry.date instanceof Date ? entry.date : new Date(entry.date));
    setShowAddPerson(false);
    setNewPersonName('');
    setNewPersonPhone('');
    setShowAddModal(true);
  }

  function handleSelectPerson(personId: string) {
    setSelectedPersonId(personId);
    setShowPersonPicker(false);
    // Auto-select the first account this person has used, or reset
    const personAccIds = new Set(
      entries.filter((e) => e.personId === personId).map((e) => e.accountId),
    );
    if (personAccIds.size > 0) {
      const first = dbAccounts.find((a) => personAccIds.has(a.id));
      setSelectedAccountId(first?.id ?? dbAccounts[0]?.id ?? null);
    } else {
      setSelectedAccountId(dbAccounts[0]?.id ?? null);
    }
  }

  async function handleAddPerson() {
    const name = newPersonName.trim();
    if (!name) return;
    const db = getDb();
    const id = genId('ppl');
    await db.insert(people).values({
      id,
      name,
      phone: newPersonPhone.trim() || null,
      createdAt: new Date(),
    });
    setSelectedPersonId(id);
    setShowAddPerson(false);
    setNewPersonName('');
    setNewPersonPhone('');
    await loadData();
  }

  async function handleSaveEntry() {
    const amt = parseFloat(amountText);
    if (!amt || amt <= 0) {
      Alert.alert('Invalid amount', 'Enter a valid positive amount.');
      return;
    }
    if (!selectedPersonId) {
      Alert.alert('Required', 'Please select a person.');
      return;
    }
    if (!selectedAccountId) {
      Alert.alert('Required', 'Please select an account.');
      return;
    }

    // Guard: cannot return more than the current custody balance for this person
    if (mode === 'returned') {
      const person = persons.find((p) => p.id === selectedPersonId);
      if (person && amt > person.balance + 0.01) {
        Alert.alert(
          'Exceeds Balance',
          `${person.name}'s custody balance is ${fmtFull(Math.max(0, person.balance))}. You cannot return more than what you're holding.`,
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      const db = getDb();
      const signedAmt = mode === 'received' ? amt : -amt;
      if (editingEntryId) {
        await db.update(custodyEntries)
          .set({
            amount: signedAmt,
            accountId: selectedAccountId!,
            date: entryDate,
            notes: entryNotes.trim() || null,
          })
          .where(eq(custodyEntries.id, editingEntryId));
      } else {
        await db.insert(custodyEntries).values({
          id: genId('cust'),
          personId: selectedPersonId!,
          accountId: selectedAccountId!,
          amount: signedAmt,
          date: entryDate,
          notes: entryNotes.trim() || null,
          createdAt: new Date(),
        });
      }
      setShowAddModal(false);
      await loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteEntry(entryId: string) {
    Alert.alert('Delete Entry', 'Remove this entry?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const db = getDb();
          await db.delete(custodyEntries).where(eq(custodyEntries.id, entryId));
          await loadData();
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Custody</Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={openAddModal}
        >
          <Plus color={t.text} size={20} strokeWidth={2.5} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Summary Banner */}
        <View style={[styles.banner, { backgroundColor: Colors.primary }]}>
          <Text style={styles.bannerLabel}>Total Holding</Text>
          <Text style={styles.bannerAmount}>{fmt(totalHolding)}</Text>
          <Text style={styles.bannerSub}>
            {activePeople.length} {activePeople.length === 1 ? 'person' : 'people'} · tap a row to see history
          </Text>
        </View>

        {persons.length === 0 && (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Users color={t.textMuted} size={36} style={{ marginBottom: 12 }} />
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No entries yet.{'\n'}Tap "+ Entry" to record money you're holding.
            </Text>
          </View>
        )}

        {persons.map((person) => {
          const personEntries = entries.filter((e) => e.personId === person.id);
          const isExpanded = expandedId === person.id;
          const color = avatarColor(person.name);
          const balColor = person.balance > 0 ? Colors.income : person.balance < 0 ? Colors.expense : t.textMuted;

          return (
            <View key={person.id} style={[styles.personCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <TouchableOpacity
                style={styles.personRow}
                onPress={() => { setExpandedId(isExpanded ? null : person.id); setEntryFilter('all'); }}
                activeOpacity={0.7}
              >
                <View style={[styles.avatar, { backgroundColor: color + '33' }]}>
                  <Text style={[styles.avatarText, { color }]}>{initials(person.name)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.personName, { color: t.text }]}>{person.name}</Text>
                  {person.lastDate ? (
                    <Text style={[styles.personSub, { color: t.textMuted }]}>
                      {fmtDate(person.lastDate)} · {person.lastMode === 'received' ? 'Received' : 'Returned'}
                    </Text>
                  ) : (
                    <Text style={[styles.personSub, { color: t.textMuted }]}>No entries</Text>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.personBalance, { color: balColor }]}>
                    {person.balance >= 0 ? '' : '−'}{fmt(Math.abs(person.balance))}
                  </Text>
                  <Text style={[styles.chevron, { color: t.textMuted }]}>{isExpanded ? '▲' : '▼'}</Text>
                </View>
              </TouchableOpacity>

              {isExpanded && (
                <View style={[styles.entryList, { borderTopColor: t.border }]}>
                  {/* Filter tabs */}
                  <View style={[styles.filterTabs, { borderBottomColor: t.border }]}>
                    {(['all', 'received', 'returned'] as const).map((f) => (
                      <TouchableOpacity
                        key={f}
                        style={[styles.filterTab, entryFilter === f && { borderBottomColor: Colors.primary, borderBottomWidth: 2 }]}
                        onPress={() => setEntryFilter(f)}
                      >
                        <Text style={[styles.filterTabLabel, { color: entryFilter === f ? Colors.primary : t.textMuted }]}>
                          {f.charAt(0).toUpperCase() + f.slice(1)}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {(() => {
                    const filtered = personEntries.filter((e) => {
                      if (entryFilter === 'received') return e.amount >= 0;
                      if (entryFilter === 'returned') return e.amount < 0;
                      return true;
                    });
                    if (filtered.length === 0) {
                      return <Text style={[styles.noEntries, { color: t.textMuted }]}>No entries.</Text>;
                    }
                    return filtered.map((e, i) => {
                      const isReceived = e.amount >= 0;
                      return (
                        <View
                          key={e.id}
                          style={[
                            styles.entryRow,
                            i < filtered.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
                          ]}
                        >
                          <View style={[styles.entryDot, { backgroundColor: isReceived ? Colors.incomeDim : Colors.expenseDim }]}>
                            {isReceived
                              ? <TrendingDown color={Colors.income} size={12} strokeWidth={2.5} />
                              : <TrendingUp color={Colors.expense} size={12} strokeWidth={2.5} />
                            }
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.entryMode, { color: t.text }]}>
                              {e.source === 'transaction' ? 'Paid Expense' : isReceived ? 'Received' : 'Returned'}
                            </Text>
                            {e.notes ? <Text style={[styles.entryNotes, { color: t.textMuted }]}>{e.notes}</Text> : null}
                            <Text style={[styles.entryDate, { color: t.textMuted }]}>{fmtDate(e.date)}</Text>
                          </View>
                          <Text style={[styles.entryAmt, { color: isReceived ? Colors.income : Colors.expense }]}>
                            {isReceived ? '+' : '−'}{fmtFull(Math.abs(e.amount))}
                          </Text>
                          {e.source === 'ledger' && (
                            <View style={styles.entryActions}>
                              <TouchableOpacity style={styles.entryActionBtn} onPress={() => openEditEntry(e)}>
                                <Pencil color={t.textMuted} size={14} strokeWidth={2} />
                              </TouchableOpacity>
                              <TouchableOpacity style={styles.entryActionBtn} onPress={() => handleDeleteEntry(e.id)}>
                                <Trash2 color={Colors.expense} size={14} strokeWidth={2} />
                              </TouchableOpacity>
                            </View>
                          )}
                          {e.source === 'transaction' && (
                            <Text style={[{ fontSize: 10, color: t.textMuted, marginLeft: 6 }]}>tx</Text>
                          )}
                        </View>
                      );
                    });
                  })()}
                </View>
              )}
            </View>
          );
        })}

        <View style={{ height: 80 }} />
      </ScrollView>

      {/* Add Entry Modal — person picker is inline (no nested modal) */}
      <Modal visible={showAddModal} transparent animationType="slide" onRequestClose={() => setShowAddModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => { setShowPersonPicker(false); setShowAddModal(false); }} />
          <View style={[styles.sheet, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />

            {/* ── Person picker view (replaces form when open) ── */}
            {showPersonPicker ? (
              <>
                <View style={styles.pickerHeader}>
                  <TouchableOpacity onPress={() => setShowPersonPicker(false)}>
                    <ChevronLeft color={Colors.primary} size={20} strokeWidth={2} />
                  </TouchableOpacity>
                  <Text style={[styles.sheetTitle, { color: t.text, marginBottom: 0 }]}>Select Person</Text>
                  <View style={{ width: 60 }} />
                </View>
                <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 8 }}>
                  {persons.map((p) => {
                    const color = avatarColor(p.name);
                    return (
                      <TouchableOpacity
                        key={p.id}
                        style={[styles.pickerRow, { borderBottomColor: t.border }]}
                        onPress={() => handleSelectPerson(p.id)}
                      >
                        <View style={[styles.avatar, { backgroundColor: color + '33', marginRight: 12 }]}>
                          <Text style={[styles.avatarText, { color }]}>{initials(p.name)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.personName, { color: t.text }]}>{p.name}</Text>
                          {p.phone ? <Text style={[styles.personSub, { color: t.textMuted }]}>{p.phone}</Text> : null}
                        </View>
                        {selectedPersonId === p.id && <Check color={Colors.primary} size={18} strokeWidth={2.5} />}
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[styles.pickerRow, { borderBottomColor: 'transparent' }]}
                    onPress={() => { setShowPersonPicker(false); setShowAddPerson(true); }}
                  >
                    <View style={[styles.avatar, { backgroundColor: t.surface, marginRight: 12 }]}>
                      <Plus color={t.textMuted} size={20} strokeWidth={2} />
                    </View>
                    <Text style={[styles.personName, { color: Colors.primary }]}>Add New Person</Text>
                  </TouchableOpacity>
                </ScrollView>
              </>
            ) : (
              /* ── Main entry form ── */
              <>
                <Text style={[styles.sheetTitle, { color: t.text }]}>{editingEntryId ? 'Edit Entry' : 'Record Entry'}</Text>

                {/* Mode toggle */}
                <View style={[styles.modeToggle, { backgroundColor: t.surface }]}>
                  {(['received', 'returned'] as EntryMode[]).map((m) => (
                    <TouchableOpacity
                      key={m}
                      style={[
                        styles.modeBtn,
                        mode === m && { backgroundColor: m === 'received' ? Colors.income : Colors.expense },
                      ]}
                      onPress={() => setMode(m)}
                    >
                      <Text style={[styles.modeBtnText, { color: mode === m ? '#fff' : t.textSecondary }]}>
                        {m === 'received' ? '↓ Received' : '↑ Returned'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Amount */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Amount</Text>
                <TextInput
                  style={[styles.amtInput, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                  value={amountText}
                  onChangeText={(v) => setAmountText(v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={t.textMuted}
                />

                {/* Person picker button */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Person</Text>
                <TouchableOpacity
                  style={[styles.dropdownBtn, { backgroundColor: t.surface, borderColor: t.border }]}
                  onPress={() => setShowPersonPicker(true)}
                >
                  <Text style={[styles.dropdownBtnText, { color: selectedPersonId ? t.text : t.textMuted }]}>
                    {selectedPersonId
                      ? persons.find((p) => p.id === selectedPersonId)?.name ?? 'Select person…'
                      : 'Select person…'}
                  </Text>
                  <ChevronLeft color={t.textMuted} size={14} style={{ transform: [{ rotate: '270deg' }] }} />
                </TouchableOpacity>

                {/* Inline add person form */}
                {showAddPerson && (
                  <View style={[styles.addPersonBox, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <TextInput
                      style={[styles.inlineInput, { color: t.text, borderBottomColor: t.border }]}
                      placeholder="Name *"
                      placeholderTextColor={t.textMuted}
                      value={newPersonName}
                      onChangeText={setNewPersonName}
                      autoFocus
                    />
                    <TextInput
                      style={[styles.inlineInput, { color: t.text, borderBottomColor: t.border }]}
                      placeholder="Phone (optional)"
                      placeholderTextColor={t.textMuted}
                      value={newPersonPhone}
                      onChangeText={setNewPersonPhone}
                      keyboardType="phone-pad"
                    />
                    <TouchableOpacity
                      style={[styles.addPersonBtn, { backgroundColor: Colors.primary }]}
                      onPress={handleAddPerson}
                    >
                      <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>Add Person</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Account picker — filtered to accounts used by selected person */}
                {(() => {
                  const personAccIds = selectedPersonId
                    ? new Set(entries.filter((e) => e.personId === selectedPersonId).map((e) => e.accountId))
                    : new Set<string>();
                  const filteredAccs = personAccIds.size > 0
                    ? dbAccounts.filter((a) => personAccIds.has(a.id))
                    : dbAccounts;
                  return (
                    <>
                      <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Account</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                        {filteredAccs.map((acc) => (
                          <TouchableOpacity
                            key={acc.id}
                            style={[
                              styles.personChip,
                              {
                                backgroundColor: selectedAccountId === acc.id ? Colors.primaryDim : t.surface,
                                borderColor: selectedAccountId === acc.id ? Colors.primary : t.border,
                              },
                            ]}
                            onPress={() => setSelectedAccountId(acc.id)}
                          >
                            <CategoryIcon name={acc.icon} size={14} color={Colors.primary} style={{ marginRight: 4 }} />
                            <Text style={[styles.personChipText, { color: selectedAccountId === acc.id ? Colors.primary : t.text }]}>
                              {acc.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </>
                  );
                })()}

                {/* Date */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Date</Text>
                <DatePickerField
                  value={entryDate}
                  onChange={(d) => setEntryDate(d ?? new Date())}
                  maxDate={new Date()}
                />

                {/* Notes */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Notes (optional)</Text>
                <TextInput
                  style={[styles.notesInput, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                  value={entryNotes}
                  onChangeText={setEntryNotes}
                  placeholder="e.g. Trip to Goa fund"
                  placeholderTextColor={t.textMuted}
                />

                <TouchableOpacity
                  style={[
                    styles.saveBtn,
                    { backgroundColor: mode === 'received' ? Colors.income : Colors.expense, opacity: isSaving ? 0.7 : 1 },
                  ]}
                  onPress={handleSaveEntry}
                  disabled={isSaving}
                >
                  <Text style={styles.saveBtnText}>
                    {isSaving ? 'Saving…' : editingEntryId ? 'Save Changes' : mode === 'received' ? 'Record Received' : 'Record Returned'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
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
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  scroll: { paddingHorizontal: 20 },
  banner: {
    borderRadius: 20,
    padding: 24,
    marginBottom: 20,
  },
  bannerLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  bannerAmount: { color: '#fff', fontSize: 36, fontWeight: '700', letterSpacing: -1, marginBottom: 6 },
  bannerSub: { color: 'rgba(255,255,255,0.6)', fontSize: 13 },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
  },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  personCard: {
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: { fontSize: 16, fontWeight: '700' },
  personName: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  personSub: { fontSize: 12 },
  personBalance: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  chevron: { fontSize: 11 },
  entryList: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  filterTabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 4,
  },
  filterTab: {
    flex: 1, alignItems: 'center', paddingVertical: 10,
    borderBottomWidth: 2, borderBottomColor: 'transparent',
  },
  filterTabLabel: { fontSize: 12, fontWeight: '600' },
  entryActions: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 8 },
  entryActionBtn: { padding: 6 },
  noEntries: { paddingVertical: 12, fontSize: 13, textAlign: 'center' },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  entryDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  entryMode: { fontSize: 14, fontWeight: '500', marginBottom: 1 },
  entryNotes: { fontSize: 12, marginBottom: 1 },
  entryDate: { fontSize: 11 },
  entryAmt: { fontSize: 14, fontWeight: '700' },
  // Sheet
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 16 },
  modeToggle: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  modeBtnText: { fontSize: 14, fontWeight: '600' },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  amtInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 16,
  },
  personChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    marginRight: 8,
  },
  personChipText: { fontSize: 13, fontWeight: '500' },
  addPersonBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  inlineInput: {
    paddingVertical: 8,
    fontSize: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  addPersonBtn: {
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  notesInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 16,
  },
  saveBtn: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
  },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 16,
  },
  dropdownBtnText: { fontSize: 15 },
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  pickerSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 40,
    maxHeight: '60%',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
});
