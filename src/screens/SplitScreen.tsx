import React, { useState, useCallback, useRef } from 'react';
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
  Share,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, X, Users, Plus } from 'lucide-react-native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation/types';
import { launchImageLibrary, launchCamera } from 'react-native-image-picker';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { people, splits, payments, transactions, accounts, categories } from '../db/schema';
import { eq, asc, desc } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type SplitRow = {
  id: string;
  personId: string;
  transactionId: string;
  totalAmount: number;
  yourShare: number;
  theirShare: number;
  isSettled: boolean;
  desc: string | null;
  date: Date;
  receiptUri: string | null;
  paidSoFar: number;
  remaining: number;
};

type PersonRow = {
  id: string;
  name: string;
  phone: string | null;
  totalOwed: number;
  splits: SplitRow[];
};

type Participant = { personId: string; share: string };
type DbAccount = { id: string; name: string; icon: string };
type PersonEntry = { id: string; name: string; phone: string | null };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

function fmtFull(n: number): string {
  return '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function fmtDate(d: Date): string {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '—';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function initials(name: string): string {
  return name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

const AVATAR_COLORS = ['#818CF8', '#34D399', '#60A5FA', '#FBBF24', '#F87171', '#A78BFA', '#F472B6'];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[h];
}

// View for new-split modal: form | personPicker | addPerson
type NewSplitView = 'form' | 'personPicker' | 'addPerson';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export default function SplitScreen() {
  const t = useTheme();
  const route = useRoute<RouteProp<RootStackParamList, 'Split'>>();

  // If navigated from AddTransaction with an existing tx, pre-fill the form
  const fromTxParams = route.params;

  const [personRows, setPersonRows] = useState<PersonRow[]>([]);
  const [dbAccounts, setDbAccounts] = useState<DbAccount[]>([]);
  const [expandedPersonId, setExpandedPersonId] = useState<string | null>(null);
  const [allPeopleList, setAllPeopleList] = useState<PersonEntry[]>([]);

  // ---- New Split modal ----
  const [showNewSplit, setShowNewSplit] = useState(false);
  const [nsView, setNsView] = useState<NewSplitView>('form');
  const [nsPickingForIndex, setNsPickingForIndex] = useState<number | null>(null);
  const [nsParticipants, setNsParticipants] = useState<Participant[]>([{ personId: '', share: '' }]);
  const [nsEqualSplit, setNsEqualSplit] = useState(true);
  const [nsMyShare, setNsMyShare] = useState('');
  const [nsDesc, setNsDesc] = useState('');
  const [nsTotal, setNsTotal] = useState('');
  const [nsAccountId, setNsAccountId] = useState<string | null>(null);
  const [nsReceiptUri, setNsReceiptUri] = useState<string | null>(null);
  const [nsSaving, setNsSaving] = useState(false);

  // Add-person inline state (inside new person form view)
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonPhone, setNewPersonPhone] = useState('');

  // ---- Log Payback modal ----
  const [showPayback, setShowPayback] = useState(false);
  const [paybackSplitId, setPaybackSplitId] = useState<string | null>(null);
  const [paybackSplitLabel, setPaybackSplitLabel] = useState('');
  const [paybackMax, setPaybackMax] = useState(0);
  const [paybackAmount, setPaybackAmount] = useState('');
  const [paybackNotes, setPaybackNotes] = useState('');
  const [paybackSaving, setPaybackSaving] = useState(false);

  // ---- People management modal ----
  const [showPeopleMgmt, setShowPeopleMgmt] = useState(false);
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [editPersonName, setEditPersonName] = useState('');
  const [editPersonPhone, setEditPersonPhone] = useState('');
  const [showAddPersonForm, setShowAddPersonForm] = useState(false);

  // ---- Receipt viewer ----
  const [viewReceiptUri, setViewReceiptUri] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Data loading
  // ---------------------------------------------------------------------------
  const loadData = useCallback(async () => {
    const db = getDb();

    const [allPeople, allSplitsRaw, allPaymentsRaw, accs] = await Promise.all([
      db.select().from(people).orderBy(asc(people.name)),
      db
        .select({
          id: splits.id,
          personId: splits.personId,
          transactionId: splits.transactionId,
          totalAmount: splits.totalAmount,
          yourShare: splits.yourShare,
          theirShare: splits.theirShare,
          isSettled: splits.isSettled,
          createdAt: splits.createdAt,
          txNotes: transactions.notes,
          txDate: transactions.date,
          txReceiptUri: transactions.receiptUri,
        })
        .from(splits)
        .leftJoin(transactions, eq(splits.transactionId, transactions.id))
        .orderBy(desc(splits.createdAt)),
      db.select().from(payments),
      db
        .select({ id: accounts.id, name: accounts.name, icon: accounts.icon })
        .from(accounts)
        .where(eq(accounts.isArchived, false))
        .orderBy(asc(accounts.createdAt)),
    ]);

    setDbAccounts(accs);
    setNsAccountId((prev) => prev ?? (accs[0]?.id ?? null));
    setAllPeopleList(allPeople.map((p) => ({ id: p.id, name: p.name, phone: p.phone })));

    const rows: PersonRow[] = allPeople.map((person) => {
      const personSplits: SplitRow[] = allSplitsRaw
        .filter((s) => s.personId === person.id)
        .map((s) => {
          const paidSoFar = allPaymentsRaw
            .filter((p) => p.splitId === s.id)
            .reduce((sum, p) => sum + p.amount, 0);
          const remaining = Math.max(0, s.theirShare - paidSoFar);
          const rawDate = s.txDate;
          const date = rawDate instanceof Date ? rawDate : new Date(rawDate ?? s.createdAt);
          return {
            id: s.id,
            personId: s.personId,
            transactionId: s.transactionId,
            totalAmount: s.totalAmount,
            yourShare: s.yourShare,
            theirShare: s.theirShare,
            isSettled: s.isSettled,
            desc: s.txNotes,
            date,
            receiptUri: s.txReceiptUri ?? null,
            paidSoFar,
            remaining,
          };
        });

      const totalOwed = personSplits
        .filter((s) => !s.isSettled)
        .reduce((sum, s) => sum + s.remaining, 0);

      return { id: person.id, name: person.name, phone: person.phone, totalOwed, splits: personSplits };
    });

    setPersonRows(rows.filter((r) => r.splits.length > 0));
  }, []);

  // Track the last txId we already auto-opened so re-focuses don't re-trigger it
  const processedTxIdRef = useRef<string | null>(null);

  useFocusEffect(useCallback(() => {
    loadData().then(() => {
      const txId = fromTxParams?.existingTxId;
      if (txId && txId !== processedTxIdRef.current) {
        processedTxIdRef.current = txId;
        setNsParticipants([{ personId: '', share: '' }]);
        setNsEqualSplit(true);
        setNsMyShare('');
        setNsDesc(fromTxParams.existingDesc ?? '');
        setNsTotal(String(fromTxParams.existingAmount));
        setNsAccountId(fromTxParams.existingAccountId);
        setNsReceiptUri(null);
        setNsView('form');
        setShowNewSplit(true);
      }
    });
  }, [loadData, fromTxParams]));

  const grandTotal = personRows.reduce((s, p) => s + Math.max(0, p.totalOwed), 0);

  // ---------------------------------------------------------------------------
  // New Split helpers
  // ---------------------------------------------------------------------------
  function openNewSplit() {
    setNsParticipants([{ personId: '', share: '' }]);
    setNsEqualSplit(true);
    setNsMyShare('');
    setNsDesc('');
    setNsTotal('');
    setNsReceiptUri(null);
    setNsView('form');
    setShowNewSplit(true);
  }

  function addParticipant() {
    setNsParticipants((prev) => [...prev, { personId: '', share: '' }]);
  }

  function removeParticipant(idx: number) {
    setNsParticipants((prev) => prev.filter((_, i) => i !== idx));
  }

  function openPersonPickerForIndex(idx: number) {
    setNsPickingForIndex(idx);
    setNsView('personPicker');
  }

  function handlePickPerson(personId: string) {
    if (nsPickingForIndex === null) return;
    setNsParticipants((prev) =>
      prev.map((p, i) => (i === nsPickingForIndex ? { ...p, personId } : p)),
    );
    setNsPickingForIndex(null);
    setNsView('form');
  }

  // Recalculate equal shares: total split among (n others + you), each other person gets 1 share
  function recalcEqualShares(participants: Participant[], total: string): Participant[] {
    const n = participants.length;
    if (n === 0) return participants;
    const t_n = parseFloat(total) || 0;
    // n+1 because you are also one participant
    const each = t_n > 0 ? (t_n / (n + 1)).toFixed(2) : '';
    return participants.map((p) => ({ ...p, share: each }));
  }

  function handleTotalChange(v: string) {
    setNsTotal(v);
    if (nsEqualSplit) {
      setNsParticipants((prev) => recalcEqualShares(prev, v));
    }
  }

  function handleToggleEqualSplit(equal: boolean) {
    setNsEqualSplit(equal);
    if (equal) {
      setNsParticipants((prev) => recalcEqualShares(prev, nsTotal));
    }
  }

  function handleParticipantShareChange(idx: number, value: string) {
    setNsParticipants((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, share: value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') } : p)),
    );
  }

  async function handleAddNewPerson() {
    const name = newPersonName.trim();
    if (!name) return;
    const db = getDb();
    const id = genId('ppl');
    await db.insert(people).values({
      id, name,
      phone: newPersonPhone.trim() || null,
      createdAt: new Date(),
    });
    const allP = await db.select().from(people).orderBy(asc(people.name));
    setAllPeopleList(allP.map((p) => ({ id: p.id, name: p.name, phone: p.phone })));
    setNewPersonName('');
    setNewPersonPhone('');
    handlePickPerson(id);
  }

  // ---------------------------------------------------------------------------
  // Receipt picker
  // ---------------------------------------------------------------------------
  function pickFromLibrary() {
    try {
      launchImageLibrary({ mediaType: 'photo', quality: 0.7 }, (res) => {
        if (!res.didCancel && res.assets?.[0]?.uri) setNsReceiptUri(res.assets[0].uri!);
      });
    } catch {
      Alert.alert('Not available', 'Please rebuild the app (yarn ios) to enable photo library access.');
    }
  }

  function pickFromCamera() {
    try {
      launchCamera({ mediaType: 'photo', quality: 0.7 }, (res) => {
        if (!res.didCancel && res.assets?.[0]?.uri) setNsReceiptUri(res.assets[0].uri!);
      });
    } catch {
      Alert.alert('Not available', 'Please rebuild the app (yarn ios) to enable camera access.');
    }
  }

  function promptReceiptPicker() {
    Alert.alert('Add Receipt', 'Choose source', [
      { text: 'Camera', onPress: pickFromCamera },
      { text: 'Photo Library', onPress: pickFromLibrary },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Save new split
  // ---------------------------------------------------------------------------
  async function handleSaveNewSplit() {
    const total = parseFloat(nsTotal);
    if (!total || total <= 0) { Alert.alert('Invalid', 'Enter a valid total amount.'); return; }
    if (!nsAccountId) { Alert.alert('Required', 'Select an account.'); return; }

    const validParticipants = nsParticipants.filter((p) => p.personId);
    if (validParticipants.length === 0) { Alert.alert('Required', 'Add at least one person.'); return; }

    for (const p of validParticipants) {
      if (!p.share || parseFloat(p.share) <= 0) {
        Alert.alert('Invalid', 'Each person must have a share amount greater than zero.');
        return;
      }
    }

    if (!nsEqualSplit) {
      const sumTheirs = validParticipants.reduce((s, p) => s + (parseFloat(p.share) || 0), 0);
      const myShareVal = parseFloat(nsMyShare) || 0;
      const sumAll = sumTheirs + myShareVal;
      if (myShareVal > 0 && Math.abs(sumAll - total) > 0.5) {
        Alert.alert('Mismatch', `All shares (${fmtFull(sumAll)}) must equal the total (${fmtFull(total)}).`);
        return;
      }
      if (sumTheirs > total + 0.5) {
        Alert.alert('Mismatch', `Their shares (${fmtFull(sumTheirs)}) exceed the total (${fmtFull(total)}). Please reduce.`);
        return;
      }
    }

    setNsSaving(true);
    // Track what we create so we can roll back correctly on failure
    let createdTxId: string | null = null;
    let createdTxAccountId: string | null = null;
    const createdSplitIds: string[] = [];
    try {
      const db = getDb();
      const now = new Date();

      let txId: string;

      if (fromTxParams?.existingTxId) {
        // Transaction already exists and account already debited — just attach splits
        txId = fromTxParams.existingTxId;
        // Attach receipt to existing transaction if one was chosen
        if (nsReceiptUri) {
          await db.update(transactions).set({ receiptUri: nsReceiptUri, updatedAt: now }).where(eq(transactions.id, txId));
        }
      } else {
        const expCats = await db.select({ id: categories.id }).from(categories).where(eq(categories.type, 'expense')).limit(1);
        const catId = expCats[0]?.id ?? null;

        // Create new transaction + debit account
        txId = genId('tx');
        await db.insert(transactions).values({
          id: txId,
          type: 'expense',
          amount: total,
          categoryId: catId,
          accountId: nsAccountId,
          date: now,
          notes: nsDesc.trim() || null,
          receiptUri: nsReceiptUri ?? null,
          createdAt: now,
          updatedAt: now,
        });
        await db.update(accounts).set({ balance: sql`balance - ${total}`, updatedAt: now }).where(eq(accounts.id, nsAccountId));
        createdTxId = txId;
        createdTxAccountId = nsAccountId;
      }

      const n = validParticipants.length;
      // In equal mode: split total among (n others + you), so each gets total/(n+1)
      const equalEachShare = Math.round((total / (n + 1)) * 100) / 100;
      const totalTheirShares = nsEqualSplit
        ? equalEachShare * n
        : validParticipants.reduce((s, p) => s + (parseFloat(p.share) || 0), 0);
      // In custom mode, use explicitly entered my share if provided; else compute as remainder
      const yourTotalShare = nsEqualSplit
        ? Math.round((total - equalEachShare * n) * 100) / 100
        : (parseFloat(nsMyShare) > 0 ? parseFloat(nsMyShare) : Math.round((total - totalTheirShares) * 100) / 100);

      for (const p of validParticipants) {
        const theirShare = nsEqualSplit
          ? equalEachShare
          : parseFloat(p.share);
        const yourShare = yourTotalShare;
        const splitId = genId('spl');

        await db.insert(splits).values({
          id: splitId,
          transactionId: txId,
          personId: p.personId,
          totalAmount: total,
          yourShare,
          theirShare,
          isSettled: false,
          createdAt: now,
        });
        // Track after successful insert so rollback knows which splits to clean up
        createdSplitIds.push(splitId);
      }

      setShowNewSplit(false);
      await loadData();
    } catch (e: any) {
      // Roll back in FK-safe order: splits first, then transaction, then credit account
      if (createdTxId) {
        try {
          const db = getDb();
          const now = new Date();
          // Delete any splits that were already inserted before the failure
          for (const sid of createdSplitIds) {
            await db.delete(splits).where(eq(splits.id, sid));
          }
          await db.delete(transactions).where(eq(transactions.id, createdTxId));
          if (createdTxAccountId) {
            await db.update(accounts)
              .set({ balance: sql`balance + ${total}`, updatedAt: now })
              .where(eq(accounts.id, createdTxAccountId));
          }
        } catch (_rollbackErr) {
          // Rollback failed — nothing more we can do
        }
      }
      Alert.alert('Error', e?.message ?? 'Failed to save split. Any new transaction has been rolled back.');
    } finally {
      setNsSaving(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Log Payback
  // ---------------------------------------------------------------------------
  function openPayback(split: SplitRow) {
    setPaybackSplitId(split.id);
    setPaybackSplitLabel(split.desc ?? 'Split');
    setPaybackMax(split.remaining);
    setPaybackAmount(String(split.remaining));
    setPaybackNotes('');
    setShowPayback(true);
  }

  async function handleSavePayback() {
    const amt = parseFloat(paybackAmount);
    if (!amt || amt <= 0) { Alert.alert('Invalid', 'Enter a valid amount.'); return; }
    if (amt > paybackMax) { Alert.alert('Too much', `Amount exceeds what is owed (${fmtFull(paybackMax)}).`); return; }
    if (!paybackSplitId) return;

    setPaybackSaving(true);
    try {
      const db = getDb();
      const now = new Date();
      await db.insert(payments).values({
        id: genId('pay'),
        splitId: paybackSplitId,
        amount: amt,
        date: now,
        notes: paybackNotes.trim() || null,
        createdAt: now,
      });
      if (amt >= paybackMax) {
        await db.update(splits).set({ isSettled: true }).where(eq(splits.id, paybackSplitId));
      }
      setShowPayback(false);
      await loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save.');
    } finally {
      setPaybackSaving(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Mark Settled
  // ---------------------------------------------------------------------------
  function handleMarkSettled(splitId: string) {
    Alert.alert('Mark Settled', 'Mark this split as fully settled?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Settle',
        onPress: async () => {
          const db = getDb();
          await db.update(splits).set({ isSettled: true }).where(eq(splits.id, splitId));
          await loadData();
        },
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Reminder
  // ---------------------------------------------------------------------------
  async function handleSendReminder(person: PersonRow) {
    const msg = `Hi ${person.name}, just a friendly reminder — you owe me ${fmtFull(person.totalOwed)} for shared expenses. Please transfer when convenient, thanks!`;
    try { await Share.share({ message: msg }); } catch { }
  }

  // ---------------------------------------------------------------------------
  // People management
  // ---------------------------------------------------------------------------
  function openPeopleMgmt() {
    setEditingPersonId(null);
    setEditPersonName('');
    setEditPersonPhone('');
    setShowAddPersonForm(false);
    setShowPeopleMgmt(true);
  }

  function startEditPerson(p: PersonEntry) {
    setEditingPersonId(p.id);
    setEditPersonName(p.name);
    setEditPersonPhone(p.phone ?? '');
    setShowAddPersonForm(true);
  }

  async function handleSavePerson() {
    const name = editPersonName.trim();
    if (!name) return;
    const db = getDb();
    if (editingPersonId) {
      await db.update(people).set({ name, phone: editPersonPhone.trim() || null }).where(eq(people.id, editingPersonId));
    } else {
      await db.insert(people).values({ id: genId('ppl'), name, phone: editPersonPhone.trim() || null, createdAt: new Date() });
    }
    setEditingPersonId(null);
    setEditPersonName('');
    setEditPersonPhone('');
    setShowAddPersonForm(false);
    const allP = await db.select().from(people).orderBy(asc(people.name));
    setAllPeopleList(allP.map((p) => ({ id: p.id, name: p.name, phone: p.phone })));
    await loadData();
  }

  async function handleDeletePerson(personId: string) {
    Alert.alert('Delete Person', 'Delete this person?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const db = getDb();
          const related = await db.select({ id: splits.id }).from(splits).where(eq(splits.personId, personId)).limit(1);
          if (related.length > 0) {
            Alert.alert('Cannot Delete', 'This person has existing splits. Settle all splits first.');
            return;
          }
          await db.delete(people).where(eq(people.id, personId));
          const allP = await db.select().from(people).orderBy(asc(people.name));
          setAllPeopleList(allP.map((p) => ({ id: p.id, name: p.name, phone: p.phone })));
          await loadData();
        },
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Computed: share preview (you are always an implicit participant)
  // ---------------------------------------------------------------------------
  const nsTotal_n = parseFloat(nsTotal) || 0;
  const nValidParticipants = nsParticipants.filter((p) => p.personId).length;
  // Equal: divide among (n others + you), each other person owes 1 share
  const nsEachShare = nsTotal_n > 0 && nValidParticipants > 0
    ? nsTotal_n / (nValidParticipants + 1)
    : 0;
  // Custom: your share = total − sum of their entered shares
  const nsCustomSumTheirs = nsParticipants.reduce((s, p) => s + (parseFloat(p.share) || 0), 0);
  const nsYourShare = nsEqualSplit
    ? nsTotal_n - nsEachShare * nValidParticipants
    : Math.max(0, nsTotal_n - nsCustomSumTheirs);
  // Real-time validation: custom shares must not meet or exceed the total
  const nsSharesExceedTotal = !nsEqualSplit && nsTotal_n > 0 && nsCustomSumTheirs >= nsTotal_n;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Split & Payback</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={openPeopleMgmt}
          >
            <Users color={t.text} size={18} strokeWidth={2} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={openNewSplit}
          >
            <Plus color={t.text} size={20} strokeWidth={2.5} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Summary */}
        <View style={[styles.banner, { backgroundColor: Colors.primary }]}>
          <Text style={styles.bannerLabel}>Total You Are Owed</Text>
          <Text style={styles.bannerAmt}>{fmt(grandTotal)}</Text>
          <Text style={styles.bannerSub}>
            {personRows.filter((p) => p.totalOwed > 0).length} people with outstanding balance
          </Text>
        </View>

        {personRows.length === 0 && (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Users color={t.textMuted} size={36} style={{ marginBottom: 12 }} />
            <Text style={[styles.emptyText, { color: t.textMuted, textAlign: 'center' }]}>
              No splits yet.{'\n'}Tap + to record a shared expense.
            </Text>
          </View>
        )}

        {personRows.map((person) => {
          const color = avatarColor(person.name);
          const isExpanded = expandedPersonId === person.id;
          const hasBalance = person.totalOwed > 0;

          return (
            <View key={person.id} style={[styles.personCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <TouchableOpacity
                style={styles.personRow}
                onPress={() => setExpandedPersonId(isExpanded ? null : person.id)}
                activeOpacity={0.7}
              >
                <View style={[styles.avatar, { backgroundColor: color + '33' }]}>
                  <Text style={[styles.avatarText, { color }]}>{initials(person.name)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.personName, { color: t.text }]}>{person.name}</Text>
                  <Text style={[styles.personSub, { color: t.textMuted }]}>
                    {person.splits.filter((s) => !s.isSettled).length} active · {person.splits.length} total
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.personBalance, { color: hasBalance ? Colors.income : t.textMuted }]}>
                    {hasBalance ? fmt(person.totalOwed) : 'Settled'}
                  </Text>
                  {hasBalance && <Text style={[styles.personBalanceSub, { color: t.textMuted }]}>owed to you</Text>}
                  <Text style={[styles.chevron, { color: t.textMuted }]}>{isExpanded ? '▲' : '▼'}</Text>
                </View>
              </TouchableOpacity>

              {isExpanded && (
                <View style={[styles.splitList, { borderTopColor: t.border }]}>
                  {person.splits.map((split, i) => {
                    const isLast = i === person.splits.length - 1;
                    return (
                      <View
                        key={split.id}
                        style={[
                          styles.splitItem,
                          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
                          split.isSettled && { opacity: 0.5 },
                        ]}
                      >
                        <View style={styles.splitItemTop}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.splitDesc, { color: t.text }]} numberOfLines={1}>
                              {split.desc ?? 'Shared expense'}
                            </Text>
                            <Text style={[styles.splitDate, { color: t.textMuted }]}>{fmtDate(split.date)}</Text>
                          </View>
                          <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            {split.isSettled ? (
                              <View style={[styles.settledBadge, { backgroundColor: Colors.incomeDim }]}>
                                <Text style={[styles.settledBadgeText, { color: Colors.income }]}>✓ Settled</Text>
                              </View>
                            ) : (
                              <Text style={[styles.splitRemaining, { color: Colors.income }]}>
                                {fmtFull(split.remaining)} left
                              </Text>
                            )}
                            {split.receiptUri && (
                              <TouchableOpacity onPress={() => setViewReceiptUri(split.receiptUri)}>
                                <Image source={{ uri: split.receiptUri }} style={styles.receiptThumb} />
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>

                        {/* Breakdown */}
                        <View style={[styles.splitBreakdown, { backgroundColor: t.surface }]}>
                          <View style={styles.splitBreakdownItem}>
                            <Text style={[styles.splitBreakdownLabel, { color: t.textMuted }]}>Total</Text>
                            <Text style={[styles.splitBreakdownVal, { color: t.text }]}>{fmtFull(split.totalAmount)}</Text>
                          </View>
                          <View style={[styles.splitBreakdownDivider, { backgroundColor: t.border }]} />
                          <View style={styles.splitBreakdownItem}>
                            <Text style={[styles.splitBreakdownLabel, { color: t.textMuted }]}>Yours</Text>
                            <Text style={[styles.splitBreakdownVal, { color: t.text }]}>{fmtFull(split.yourShare)}</Text>
                          </View>
                          <View style={[styles.splitBreakdownDivider, { backgroundColor: t.border }]} />
                          <View style={styles.splitBreakdownItem}>
                            <Text style={[styles.splitBreakdownLabel, { color: t.textMuted }]}>Theirs</Text>
                            <Text style={[styles.splitBreakdownVal, { color: Colors.income }]}>{fmtFull(split.theirShare)}</Text>
                          </View>
                          {split.paidSoFar > 0 && (
                            <>
                              <View style={[styles.splitBreakdownDivider, { backgroundColor: t.border }]} />
                              <View style={styles.splitBreakdownItem}>
                                <Text style={[styles.splitBreakdownLabel, { color: t.textMuted }]}>Paid</Text>
                                <Text style={[styles.splitBreakdownVal, { color: Colors.primary }]}>{fmtFull(split.paidSoFar)}</Text>
                              </View>
                            </>
                          )}
                        </View>

                        {!split.isSettled && (
                          <View style={styles.splitActions}>
                            <TouchableOpacity
                              style={[styles.splitActionBtn, { borderColor: Colors.primary, backgroundColor: Colors.primaryDim }]}
                              onPress={() => openPayback(split)}
                            >
                              <Text style={[styles.splitActionBtnText, { color: Colors.primary }]}>Log Payback</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.splitActionBtn, { borderColor: Colors.income, backgroundColor: Colors.incomeDim }]}
                              onPress={() => handleMarkSettled(split.id)}
                            >
                              <Text style={[styles.splitActionBtnText, { color: Colors.income }]}>Mark Settled</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    );
                  })}

                  {person.totalOwed > 0 && (
                    <TouchableOpacity
                      style={[styles.reminderBtn, { borderTopColor: t.border }]}
                      onPress={() => handleSendReminder(person)}
                    >
                      <Text style={[styles.reminderText, { color: Colors.primary }]}>
                        💬 Send Reminder to {person.name}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          );
        })}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* ================================================================
          New Split Modal — person picker is inline (no nested modal)
          ================================================================ */}
      <Modal visible={showNewSplit} transparent animationType="slide" onRequestClose={() => setShowNewSplit(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => {
            if (nsView !== 'form') { setNsView('form'); } else { setShowNewSplit(false); }
          }} />
          <View style={[styles.sheet, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />

            {/* ── Person Picker view ── */}
            {nsView === 'personPicker' && (
              <>
                <View style={styles.pickerHeader}>
                  <TouchableOpacity onPress={() => setNsView('form')}>
                    <Text style={{ color: Colors.primary, fontSize: 15 }}>← Back</Text>
                  </TouchableOpacity>
                  <Text style={[styles.sheetTitle, { color: t.text, marginBottom: 0 }]}>Select Person</Text>
                  <TouchableOpacity onPress={() => setNsView('addPerson')}>
                    <Text style={{ color: Colors.primary, fontSize: 14 }}>+ New</Text>
                  </TouchableOpacity>
                </View>
                <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 10 }}>
                  {allPeopleList.map((p) => {
                    const alreadyAdded = nsParticipants.some((pt, i) => i !== nsPickingForIndex && pt.personId === p.id);
                    const color = avatarColor(p.name);
                    return (
                      <TouchableOpacity
                        key={p.id}
                        style={[styles.pickerRow, { borderBottomColor: t.border, opacity: alreadyAdded ? 0.4 : 1 }]}
                        onPress={() => !alreadyAdded && handlePickPerson(p.id)}
                        disabled={alreadyAdded}
                      >
                        <View style={[styles.avatar, { backgroundColor: color + '33', marginRight: 12 }]}>
                          <Text style={[styles.avatarText, { color }]}>{initials(p.name)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.personName, { color: t.text }]}>{p.name}</Text>
                          {p.phone ? <Text style={[styles.personSub, { color: t.textMuted }]}>{p.phone}</Text> : null}
                        </View>
                        {nsParticipants[nsPickingForIndex ?? -1]?.personId === p.id && (
                          <Check color={Colors.primary} size={18} strokeWidth={2.5} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                  {allPeopleList.length === 0 && (
                    <Text style={[styles.emptyText, { color: t.textMuted, padding: 20, textAlign: 'center' }]}>
                      No people yet. Tap "+ New" above.
                    </Text>
                  )}
                  <View style={{ height: 20 }} />
                </ScrollView>
              </>
            )}

            {/* ── Add Person view ── */}
            {nsView === 'addPerson' && (
              <>
                <View style={styles.pickerHeader}>
                  <TouchableOpacity onPress={() => setNsView('personPicker')}>
                    <Text style={{ color: Colors.primary, fontSize: 15 }}>← Back</Text>
                  </TouchableOpacity>
                  <Text style={[styles.sheetTitle, { color: t.text, marginBottom: 0 }]}>New Person</Text>
                  <View style={{ width: 60 }} />
                </View>
                <View style={{ marginTop: 16 }}>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>NAME *</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                    value={newPersonName}
                    onChangeText={setNewPersonName}
                    placeholder="Full name"
                    placeholderTextColor={t.textMuted}
                    autoFocus
                  />
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>PHONE (OPTIONAL)</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border, marginBottom: 20 }]}
                    value={newPersonPhone}
                    onChangeText={setNewPersonPhone}
                    placeholder="e.g. 9876543210"
                    placeholderTextColor={t.textMuted}
                    keyboardType="phone-pad"
                  />
                  <TouchableOpacity
                    style={[styles.saveBtn, { backgroundColor: Colors.primary }]}
                    onPress={handleAddNewPerson}
                  >
                    <Text style={styles.saveBtnText}>Add & Select</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* ── Main Form view ── */}
            {nsView === 'form' && (
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={[styles.sheetTitle, { color: t.text }]}>New Split</Text>

                {/* Description */}
                <Text style={[styles.fieldLabel, { color: t.textMuted }]}>DESCRIPTION</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                  value={nsDesc}
                  onChangeText={setNsDesc}
                  placeholder="e.g. Dinner, Hotel, Trip…"
                  placeholderTextColor={t.textMuted}
                />

                {/* Total amount */}
                <Text style={[styles.fieldLabel, { color: t.textMuted }]}>TOTAL AMOUNT (₹)</Text>
                <TextInput
                  style={[
                    styles.input, styles.amtInput,
                    { backgroundColor: t.surface, color: t.text, borderColor: t.border },
                    !!fromTxParams?.existingTxId && { opacity: 0.6 },
                  ]}
                  value={nsTotal}
                  onChangeText={handleTotalChange}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={t.textMuted}
                  editable={!fromTxParams?.existingTxId}
                />
                {!!fromTxParams?.existingTxId && (
                  <Text style={{ color: t.textMuted, fontSize: 11, marginTop: 4 }}>
                    Total is locked — already recorded in the linked transaction.
                  </Text>
                )}

                {/* Split mode */}
                <Text style={[styles.fieldLabel, { color: t.textMuted }]}>SPLIT MODE</Text>
                <View style={[styles.modeToggle, { backgroundColor: t.surface }]}>
                  <TouchableOpacity
                    style={[styles.modeBtn, nsEqualSplit && { backgroundColor: Colors.primary }]}
                    onPress={() => handleToggleEqualSplit(true)}
                  >
                    <Text style={[styles.modeBtnText, { color: nsEqualSplit ? '#fff' : t.textMuted }]}>Equal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modeBtn, !nsEqualSplit && { backgroundColor: Colors.primary }]}
                    onPress={() => handleToggleEqualSplit(false)}
                  >
                    <Text style={[styles.modeBtnText, { color: !nsEqualSplit ? '#fff' : t.textMuted }]}>Custom</Text>
                  </TouchableOpacity>
                </View>

                {/* Participants */}
                <View style={styles.participantsHeader}>
                  <Text style={[styles.fieldLabel, { color: t.textMuted, marginTop: 0 }]}>PEOPLE</Text>
                  <TouchableOpacity onPress={addParticipant}>
                    <Text style={{ color: Colors.primary, fontSize: 13, fontWeight: '600' }}>+ Add Person</Text>
                  </TouchableOpacity>
                </View>

                {nsParticipants.map((p, idx) => {
                  const personInfo = allPeopleList.find((pl) => pl.id === p.personId);
                  const color = personInfo ? avatarColor(personInfo.name) : t.border;
                  return (
                    <View key={idx} style={[styles.participantRow, { backgroundColor: t.surface, borderColor: t.border }]}>
                      {/* Person selector */}
                      <TouchableOpacity
                        style={styles.participantPersonBtn}
                        onPress={() => openPersonPickerForIndex(idx)}
                      >
                        {personInfo ? (
                          <>
                            <View style={[styles.avatarSmall, { backgroundColor: color + '33' }]}>
                              <Text style={[styles.avatarSmallText, { color }]}>{initials(personInfo.name)}</Text>
                            </View>
                            <Text style={[styles.participantName, { color: t.text }]} numberOfLines={1}>
                              {personInfo.name}
                            </Text>
                          </>
                        ) : (
                          <Text style={[styles.participantName, { color: t.textMuted }]}>Select person ▾</Text>
                        )}
                      </TouchableOpacity>

                      {/* Share amount */}
                      <TextInput
                        style={[styles.shareInput, { backgroundColor: t.card, color: t.text, borderColor: t.border }]}
                        value={p.share}
                        onChangeText={(v) => {
                          if (!nsEqualSplit) handleParticipantShareChange(idx, v);
                        }}
                        keyboardType="decimal-pad"
                        placeholder={nsEqualSplit && nsEachShare > 0 ? nsEachShare.toFixed(0) : '0'}
                        placeholderTextColor={t.textMuted}
                        editable={!nsEqualSplit}
                      />

                      {/* Remove */}
                      {nsParticipants.length > 1 && (
                        <TouchableOpacity onPress={() => removeParticipant(idx)} style={styles.removeBtn}>
                          <X color={Colors.expense} size={18} strokeWidth={2.5} />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}

                {/* "You" row — always shown, editable in custom mode */}
                <View style={[styles.participantRow, { backgroundColor: t.surface, borderColor: Colors.primary + '55' }]}>
                  <View style={styles.participantPersonBtn}>
                    <View style={[styles.avatarSmall, { backgroundColor: Colors.primary + '33', marginRight: 8 }]}>
                      <Text style={[styles.avatarSmallText, { color: Colors.primary }]}>ME</Text>
                    </View>
                    <Text style={[styles.participantName, { color: t.text, fontWeight: '600' }]}>You</Text>
                  </View>
                  <TextInput
                    style={[styles.shareInput, { backgroundColor: t.card, color: nsEqualSplit ? t.textMuted : t.text, borderColor: t.border }]}
                    value={nsEqualSplit ? (nsYourShare > 0 ? nsYourShare.toFixed(2) : '') : nsMyShare}
                    onChangeText={(v) => { if (!nsEqualSplit) setNsMyShare(v.replace(/[^0-9.]/g, '')); }}
                    keyboardType="decimal-pad"
                    placeholder={nsEqualSplit && nsYourShare > 0 ? nsYourShare.toFixed(0) : '0'}
                    placeholderTextColor={t.textMuted}
                    editable={!nsEqualSplit}
                  />
                </View>

                {/* Split summary hint */}
                {nsTotal_n > 0 && nValidParticipants > 0 && (
                  <View style={[styles.equalSplitHint, { backgroundColor: t.surface }]}>
                    {nsEqualSplit ? (
                      <Text style={[styles.equalSplitHintText, { color: t.textMuted }]}>
                        Split equally among {nValidParticipants + 1} people (you + {nValidParticipants}).{'\n'}
                        Each person owes you{' '}
                        <Text style={{ color: Colors.income, fontWeight: '700' }}>{fmtFull(nsEachShare)}</Text>
                      </Text>
                    ) : (
                      <Text style={[styles.equalSplitHintText, { color: nsSharesExceedTotal ? Colors.expense : t.textMuted }]}>
                        Their total:{' '}
                        <Text style={{ color: nsSharesExceedTotal ? Colors.expense : Colors.income, fontWeight: '700' }}>{fmtFull(nsCustomSumTheirs)}</Text>
                        {nsSharesExceedTotal
                          ? ' exceeds the total — reduce shares.'
                          : <>{'  ·  '}All shares must sum to{' '}<Text style={{ color: t.text, fontWeight: '600' }}>{fmtFull(nsTotal_n)}</Text></>
                        }
                      </Text>
                    )}
                  </View>
                )}

                {/* Account */}
                <Text style={[styles.fieldLabel, { color: t.textMuted }]}>PAID FROM ACCOUNT</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                  {dbAccounts.map((acc) => (
                    <TouchableOpacity
                      key={acc.id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: nsAccountId === acc.id ? Colors.primaryDim : t.surface,
                          borderColor: nsAccountId === acc.id ? Colors.primary : t.border,
                        },
                      ]}
                      onPress={() => setNsAccountId(acc.id)}
                    >
                      <Text style={{ fontSize: 14, marginRight: 4 }}>{acc.icon}</Text>
                      <Text style={[styles.chipText, { color: nsAccountId === acc.id ? Colors.primary : t.text }]}>
                        {acc.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                {/* Receipt */}
                <Text style={[styles.fieldLabel, { color: t.textMuted }]}>RECEIPT (OPTIONAL)</Text>
                <TouchableOpacity
                  style={[styles.receiptPickerBtn, { backgroundColor: t.surface, borderColor: t.border }]}
                  onPress={promptReceiptPicker}
                >
                  {nsReceiptUri ? (
                    <View style={styles.receiptPreviewRow}>
                      <Image source={{ uri: nsReceiptUri }} style={styles.receiptPreview} />
                      <Text style={[styles.receiptPickerLabel, { color: t.text }]}>Tap to change</Text>
                    </View>
                  ) : (
                    <Text style={[styles.receiptPickerLabel, { color: t.textMuted }]}>📷 Add receipt photo</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: Colors.primary, opacity: (nsSaving || nsSharesExceedTotal) ? 0.5 : 1, marginTop: 16 }]}
                  onPress={handleSaveNewSplit}
                  disabled={nsSaving || nsSharesExceedTotal}
                >
                  <Text style={styles.saveBtnText}>{nsSaving ? 'Saving…' : 'Save Split'}</Text>
                </TouchableOpacity>
                <View style={{ height: 12 }} />
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ================================================================
          Log Payback Modal
          ================================================================ */}
      <Modal visible={showPayback} transparent animationType="slide" onRequestClose={() => setShowPayback(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setShowPayback(false)} />
          <View style={[styles.sheet, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.sheetTitle, { color: t.text }]}>Log Payback</Text>
            {paybackSplitLabel ? (
              <Text style={[styles.paybackSubtitle, { color: t.textMuted }]}>
                {paybackSplitLabel} · Remaining: {fmtFull(paybackMax)}
              </Text>
            ) : null}

            <Text style={[styles.fieldLabel, { color: t.textMuted }]}>AMOUNT (₹)</Text>
            <TextInput
              style={[styles.input, styles.amtInput, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
              value={paybackAmount}
              onChangeText={(v) => setPaybackAmount(v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={t.textMuted}
              autoFocus
            />

            <Text style={[styles.fieldLabel, { color: t.textMuted }]}>NOTES (OPTIONAL)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border, marginBottom: 20 }]}
              value={paybackNotes}
              onChangeText={setPaybackNotes}
              placeholder="e.g. Via UPI"
              placeholderTextColor={t.textMuted}
            />

            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: Colors.income, opacity: paybackSaving ? 0.7 : 1 }]}
              onPress={handleSavePayback}
              disabled={paybackSaving}
            >
              <Text style={styles.saveBtnText}>{paybackSaving ? 'Saving…' : 'Record Payment'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ================================================================
          People Management Modal
          ================================================================ */}
      <Modal visible={showPeopleMgmt} transparent animationType="slide" onRequestClose={() => setShowPeopleMgmt(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setShowPeopleMgmt(false)} />
          <View style={[styles.sheet, styles.sheetTall, { backgroundColor: t.card }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <View style={styles.peopleMgmtHeader}>
              <Text style={[styles.sheetTitle, { color: t.text }]}>Manage People</Text>
              <TouchableOpacity
                style={[styles.addPersonBtn, { backgroundColor: Colors.primary }]}
                onPress={() => { setEditingPersonId(null); setEditPersonName(''); setEditPersonPhone(''); setShowAddPersonForm(true); }}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>+ Add</Text>
              </TouchableOpacity>
            </View>

            {showAddPersonForm && (
              <View style={[styles.addPersonBox, { backgroundColor: t.surface, borderColor: t.border }]}>
                <TextInput
                  style={[styles.inlineInput, { color: t.text, borderBottomColor: t.border }]}
                  placeholder="Name *"
                  placeholderTextColor={t.textMuted}
                  value={editPersonName}
                  onChangeText={setEditPersonName}
                  autoFocus
                />
                <TextInput
                  style={[styles.inlineInput, { color: t.text, borderBottomColor: t.border }]}
                  placeholder="Phone (optional)"
                  placeholderTextColor={t.textMuted}
                  value={editPersonPhone}
                  onChangeText={setEditPersonPhone}
                  keyboardType="phone-pad"
                />
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                  <TouchableOpacity
                    style={[styles.inlineActionBtn, { borderColor: t.border, flex: 1 }]}
                    onPress={() => setShowAddPersonForm(false)}
                  >
                    <Text style={{ color: t.textMuted, fontWeight: '600', fontSize: 13 }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.inlineActionBtn, { backgroundColor: Colors.primary, flex: 2 }]}
                    onPress={handleSavePerson}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                      {editingPersonId ? 'Save Changes' : 'Add Person'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <ScrollView showsVerticalScrollIndicator={false}>
              {allPeopleList.length === 0 && (
                <Text style={[styles.emptyText, { color: t.textMuted, padding: 20, textAlign: 'center' }]}>
                  No people yet. Tap "+ Add" to create one.
                </Text>
              )}
              {allPeopleList.map((p) => {
                const color = avatarColor(p.name);
                return (
                  <View key={p.id} style={[styles.peopleMgmtRow, { borderBottomColor: t.border }]}>
                    <View style={[styles.avatar, { backgroundColor: color + '33', marginRight: 12 }]}>
                      <Text style={[styles.avatarText, { color }]}>{initials(p.name)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.personName, { color: t.text }]}>{p.name}</Text>
                      {p.phone ? <Text style={[styles.personSub, { color: t.textMuted }]}>{p.phone}</Text> : null}
                    </View>
                    <TouchableOpacity style={styles.editIconBtn} onPress={() => startEditPerson(p)}>
                      <Text style={{ color: Colors.primary, fontSize: 13, fontWeight: '600' }}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.editIconBtn} onPress={() => handleDeletePerson(p.id)}>
                      <Text style={{ color: Colors.expense, fontSize: 13, fontWeight: '600' }}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ================================================================
          Receipt full-screen viewer
          ================================================================ */}
      <Modal visible={!!viewReceiptUri} transparent animationType="fade" onRequestClose={() => setViewReceiptUri(null)}>
        <TouchableOpacity
          style={styles.receiptViewerOverlay}
          activeOpacity={1}
          onPress={() => setViewReceiptUri(null)}
        >
          {viewReceiptUri && (
            <Image source={{ uri: viewReceiptUri }} style={styles.receiptViewerImage} resizeMode="contain" />
          )}
          <Text style={styles.receiptViewerHint}>Tap anywhere to close</Text>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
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
  headerActions: { flexDirection: 'row', gap: 8 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  scroll: { paddingHorizontal: 20 },
  banner: { borderRadius: 20, padding: 24, marginBottom: 16 },
  bannerLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  bannerAmt: { color: '#fff', fontSize: 36, fontWeight: '700', letterSpacing: -1, marginBottom: 6 },
  bannerSub: { color: 'rgba(255,255,255,0.6)', fontSize: 13 },
  emptyCard: { borderRadius: 16, borderWidth: 1, padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 14, lineHeight: 22 },
  personCard: { borderRadius: 16, borderWidth: 1, marginBottom: 12, overflow: 'hidden' },
  personRow: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700' },
  avatarSmall: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  avatarSmallText: { fontSize: 11, fontWeight: '700' },
  personName: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  personSub: { fontSize: 12 },
  personBalance: { fontSize: 17, fontWeight: '700', marginBottom: 2 },
  personBalanceSub: { fontSize: 10, marginBottom: 4 },
  chevron: { fontSize: 11 },
  splitList: { borderTopWidth: StyleSheet.hairlineWidth },
  splitItem: { paddingHorizontal: 16, paddingVertical: 14 },
  splitItemTop: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 10 },
  splitDesc: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  splitDate: { fontSize: 11 },
  splitRemaining: { fontSize: 14, fontWeight: '700' },
  settledBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  settledBadgeText: { fontSize: 11, fontWeight: '600' },
  receiptThumb: { width: 40, height: 40, borderRadius: 6 },
  splitBreakdown: { flexDirection: 'row', borderRadius: 10, padding: 10, marginBottom: 10 },
  splitBreakdownItem: { flex: 1, alignItems: 'center' },
  splitBreakdownLabel: { fontSize: 10, marginBottom: 3 },
  splitBreakdownVal: { fontSize: 13, fontWeight: '600' },
  splitBreakdownDivider: { width: StyleSheet.hairlineWidth, marginHorizontal: 6 },
  splitActions: { flexDirection: 'row', gap: 10 },
  splitActionBtn: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  splitActionBtnText: { fontSize: 13, fontWeight: '600' },
  reminderBtn: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 14, alignItems: 'center' },
  reminderText: { fontSize: 14, fontWeight: '500' },
  // Sheet
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
    maxHeight: '90%',
  },
  sheetTall: { maxHeight: '75%' },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 16 },
  paybackSubtitle: { fontSize: 13, marginTop: -8, marginBottom: 16 },
  fieldLabel: {
    fontSize: 11, fontWeight: '600', letterSpacing: 0.5,
    marginBottom: 8, marginTop: 14,
  },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginBottom: 4 },
  amtInput: { fontSize: 22, fontWeight: '700' },
  modeToggle: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 4 },
  modeBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  modeBtnText: { fontSize: 14, fontWeight: '600' },
  // Participants
  participantsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, marginBottom: 8 },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginBottom: 8,
    gap: 8,
  },
  participantPersonBtn: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  participantName: { fontSize: 14, fontWeight: '500', flex: 1 },
  shareInput: {
    width: 80,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'right',
  },
  removeBtn: { paddingHorizontal: 4 },
  equalSplitHint: { borderRadius: 10, padding: 12, marginTop: 4, marginBottom: 4 },
  equalSplitHintText: { fontSize: 13, lineHeight: 20 },
  // Account chips
  chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1.5, marginRight: 8 },
  chipText: { fontSize: 13, fontWeight: '500' },
  // Receipt
  receiptPickerBtn: { borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', paddingVertical: 14, alignItems: 'center', marginBottom: 4 },
  receiptPickerLabel: { fontSize: 14 },
  receiptPreviewRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  receiptPreview: { width: 56, height: 56, borderRadius: 8 },
  // Save
  saveBtn: { borderRadius: 16, paddingVertical: 16, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  // Picker header
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  // People mgmt
  peopleMgmtHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, marginTop: -8 },
  addPersonBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  addPersonBox: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 16 },
  inlineInput: { paddingVertical: 8, fontSize: 15, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 8 },
  inlineActionBtn: { borderRadius: 10, borderWidth: 1, paddingVertical: 10, alignItems: 'center' },
  peopleMgmtRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  editIconBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  // Receipt viewer
  receiptViewerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center' },
  receiptViewerImage: { width: '92%', height: '80%' },
  receiptViewerHint: { color: 'rgba(255,255,255,0.4)', fontSize: 13, marginTop: 16 },
});
