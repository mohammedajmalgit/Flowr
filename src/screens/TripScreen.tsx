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
import { Plus, Check, Users, MapPin, ChevronDown, ChevronUp, Calendar } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { DatePickerField } from '../components/DatePickerField';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { trips, tripParticipants, people, transactions } from '../db/schema';
import { eq, desc, asc, and, isNotNull } from 'drizzle-orm';

type TripRow = {
  id: string;
  name: string;
  description: string | null;
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
  members: { id: string; name: string }[];
  totalSpend: number;
  txCount: number;
  customSplits: Record<string, number> | null; // null = equal split
};

type TxRow = {
  id: string;
  amount: number;
  notes: string | null;
  date: Date;
  type: string;
};

type PersonRow = { id: string; name: string };

const AVATAR_COLORS = ['#818CF8', '#34D399', '#60A5FA', '#FBBF24', '#F87171', '#A78BFA', '#F472B6'];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[h];
}
function initials(name: string): string {
  return name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
}
function genId(prefix = 'trip'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}
function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}
function fmtDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtDateShort(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export default function TripScreen() {
  const t = useTheme();

  const [tripList, setTripList] = useState<TripRow[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedTxs, setExpandedTxs] = useState<TxRow[]>([]);

  // Add/edit trip modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tripName, setTripName] = useState('');
  const [tripDesc, setTripDesc] = useState('');
  const [tripStart, setTripStart] = useState(new Date());
  const [tripEnd, setTripEnd] = useState<Date | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // People in DB
  const [allPeople, setAllPeople] = useState<PersonRow[]>([]);
  // Quick-add person inside modal
  const [showAddPerson, setShowAddPerson] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');

  // Custom split edit modal
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [splitEditTripId, setSplitEditTripId] = useState<string | null>(null);
  const [splitEditMembers, setSplitEditMembers] = useState<{ id: string; name: string }[]>([]);
  const [splitEditAmounts, setSplitEditAmounts] = useState<Record<string, string>>({});
  const [splitEditMode, setSplitEditMode] = useState<'equal' | 'custom'>('equal');
  const [splitEditTotalSpend, setSplitEditTotalSpend] = useState(0);
  const [isSavingSplit, setIsSavingSplit] = useState(false);

  const loadData = useCallback(async () => {
    const db = getDb();

    const [allTrips, allParticipants, allPeopleRows, allTxs] = await Promise.all([
      db.select().from(trips).orderBy(desc(trips.createdAt)),
      db.select().from(tripParticipants),
      db.select({ id: people.id, name: people.name }).from(people).orderBy(asc(people.name)),
      db.select({
        id: transactions.id,
        tripId: transactions.tripId,
        amount: transactions.amount,
        type: transactions.type,
      }).from(transactions).where(isNotNull(transactions.tripId)),
    ]);

    setAllPeople(allPeopleRows);

    // Silently remove stale tripParticipant rows that reference deleted people
    const validPersonIds = new Set(allPeopleRows.map(p => p.id));
    const ghostParticipants = allParticipants.filter(p => !validPersonIds.has(p.personId));
    for (const ghost of ghostParticipants) {
      await db.delete(tripParticipants).where(eq(tripParticipants.id, ghost.id));
    }
    const cleanParticipants = allParticipants.filter(p => validPersonIds.has(p.personId));

    const rows: TripRow[] = allTrips.map(trip => {
      const memberIds = cleanParticipants.filter(p => p.tripId === trip.id).map(p => p.personId);
      const members = memberIds
        .map(id => allPeopleRows.find(p => p.id === id))
        .filter(Boolean) as { id: string; name: string }[];

      const tripTxs = allTxs.filter(tx => tx.tripId === trip.id && tx.type === 'expense');
      const totalSpend = tripTxs.reduce((s, tx) => s + tx.amount, 0);

      let customSplits: Record<string, number> | null = null;
      if (trip.customSplits) {
        try { customSplits = JSON.parse(trip.customSplits); } catch { /* ignore */ }
      }

      return {
        id: trip.id,
        name: trip.name,
        description: trip.description,
        startDate: trip.startDate,
        endDate: trip.endDate,
        isActive: trip.isActive,
        members,
        totalSpend,
        txCount: tripTxs.length,
        customSplits,
      };
    });

    setTripList(rows);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  async function loadTripTxs(tripId: string) {
    const db = getDb();
    const rows = await db
      .select({
        id: transactions.id,
        amount: transactions.amount,
        notes: transactions.notes,
        date: transactions.date,
        type: transactions.type,
      })
      .from(transactions)
      .where(eq(transactions.tripId, tripId))
      .orderBy(desc(transactions.date));
    setExpandedTxs(rows.map(r => ({
      id: r.id,
      amount: r.amount,
      notes: r.notes,
      date: r.date instanceof Date ? r.date : new Date(r.date as any),
      type: r.type,
    })));
  }

  function toggleExpand(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedTxs([]);
    } else {
      setExpandedId(id);
      loadTripTxs(id);
    }
  }

  function openAdd() {
    setEditingId(null);
    setTripName('');
    setTripDesc('');
    setTripStart(new Date());
    setTripEnd(null);
    setSelectedMemberIds([]);
    setShowAddPerson(false);
    setNewPersonName('');
    setShowModal(true);
  }

  function openEdit(trip: TripRow) {
    setEditingId(trip.id);
    setTripName(trip.name);
    setTripDesc(trip.description ?? '');
    setTripStart(trip.startDate);
    setTripEnd(trip.endDate);
    setSelectedMemberIds(trip.members.map(m => m.id));
    setShowAddPerson(false);
    setNewPersonName('');
    setShowModal(true);
  }

  async function saveTrip() {
    const name = tripName.trim();
    if (!name) { Alert.alert('Required', 'Enter a trip name.'); return; }
    setIsSaving(true);
    try {
      const db = getDb();
      const now = new Date();
      if (editingId) {
        await db.update(trips).set({ name, description: tripDesc || null, startDate: tripStart, endDate: tripEnd }).where(eq(trips.id, editingId));
        await db.delete(tripParticipants).where(eq(tripParticipants.tripId, editingId));
        for (const pid of selectedMemberIds) {
          await db.insert(tripParticipants).values({ id: genId('tp'), tripId: editingId, personId: pid });
        }
      } else {
        const id = genId('trip');
        await db.insert(trips).values({ id, name, description: tripDesc || null, startDate: tripStart, endDate: tripEnd, isActive: true, createdAt: now });
        for (const pid of selectedMemberIds) {
          await db.insert(tripParticipants).values({ id: genId('tp'), tripId: id, personId: pid });
        }
      }
      setShowModal(false);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save trip.');
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleTripActive(trip: TripRow) {
    try {
      const db = getDb();
      await db.update(trips).set({ isActive: !trip.isActive }).where(eq(trips.id, trip.id));
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to update trip.');
    }
  }

  async function deleteTrip(trip: TripRow) {
    Alert.alert('Delete Trip', `Delete "${trip.name}"? Trip transactions will remain but won't be linked to any trip.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            const db = getDb();
            // Unlink transactions
            await db.update(transactions).set({ tripId: null } as any).where(eq(transactions.tripId as any, trip.id));
            await db.delete(tripParticipants).where(eq(tripParticipants.tripId, trip.id));
            await db.delete(trips).where(eq(trips.id, trip.id));
            if (expandedId === trip.id) { setExpandedId(null); setExpandedTxs([]); }
            loadData();
          } catch (e: any) {
            Alert.alert('Error', e?.message ?? 'Failed to delete trip.');
          }
        },
      },
    ]);
  }

  async function quickAddPerson() {
    const name = newPersonName.trim();
    if (!name) return;
    try {
      const db = getDb();
      const id = genId('person');
      await db.insert(people).values({ id, name, createdAt: new Date() });
      const updated = await db.select({ id: people.id, name: people.name }).from(people).orderBy(asc(people.name));
      setAllPeople(updated);
      setSelectedMemberIds(prev => [...prev, id]);
      setNewPersonName('');
      setShowAddPerson(false);
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to add person.');
    }
  }

  function openSplitEdit(trip: TripRow) {
    setSplitEditTripId(trip.id);
    setSplitEditMembers(trip.members);
    setSplitEditTotalSpend(trip.totalSpend);
    const isCustom = trip.customSplits !== null;
    setSplitEditMode(isCustom ? 'custom' : 'equal');
    const amounts: Record<string, string> = {};
    for (const m of trip.members) {
      amounts[m.id] = isCustom
        ? String(trip.customSplits![m.id] ?? 0)
        : String(Math.round(trip.totalSpend / Math.max(trip.members.length, 1)));
    }
    setSplitEditAmounts(amounts);
    setShowSplitModal(true);
  }

  async function saveSplitEdit() {
    if (!splitEditTripId) return;
    setIsSavingSplit(true);
    try {
      const db = getDb();
      const customSplits = splitEditMode === 'custom' ? splitEditAmounts : null;
      const json = customSplits
        ? JSON.stringify(Object.fromEntries(
            Object.entries(customSplits).map(([k, v]) => [k, parseFloat(v) || 0])
          ))
        : null;
      await db.update(trips).set({ customSplits: json } as any).where(eq(trips.id, splitEditTripId));
      setShowSplitModal(false);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save split.');
    } finally {
      setIsSavingSplit(false);
    }
  }

  const activeTrips = tripList.filter(t => t.isActive);
  const pastTrips = tripList.filter(t => !t.isActive);

  function renderTrip(trip: TripRow) {
    const isExpanded = expandedId === trip.id;
    const perPerson = trip.members.length > 0 ? trip.totalSpend / trip.members.length : 0;

    return (
      <TouchableOpacity
        key={trip.id}
        style={[styles.tripCard, { backgroundColor: t.card, borderColor: t.border }]}
        onPress={() => toggleExpand(trip.id)}
        activeOpacity={0.8}
      >
        {/* Header row */}
        <View style={styles.tripHeader}>
          <View style={[styles.tripIcon, { backgroundColor: Colors.primary + '20' }]}>
            <MapPin color={Colors.primary} size={18} strokeWidth={2} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.tripName, { color: t.text }]}>{trip.name}</Text>
            <Text style={[styles.tripMeta, { color: t.textMuted }]}>
              {fmtDateShort(trip.startDate)}{trip.endDate ? ` – ${fmtDateShort(trip.endDate)}` : '  (ongoing)'}
              {'  ·  '}{trip.members.length} {trip.members.length === 1 ? 'person' : 'people'}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Text style={[styles.tripAmount, { color: Colors.expense }]}>{fmt(trip.totalSpend)}</Text>
            <Text style={[styles.tripTxCount, { color: t.textMuted }]}>{trip.txCount} txns</Text>
          </View>
          {isExpanded
            ? <ChevronUp color={t.textMuted} size={16} strokeWidth={2} style={{ marginLeft: 8 }} />
            : <ChevronDown color={t.textMuted} size={16} strokeWidth={2} style={{ marginLeft: 8 }} />
          }
        </View>

        {/* Members avatars */}
        {trip.members.length > 0 && (
          <View style={styles.membersRow}>
            {trip.members.slice(0, 6).map(m => (
              <View key={m.id} style={[styles.avatar, { backgroundColor: avatarColor(m.name) }]}>
                <Text style={styles.avatarText}>{initials(m.name)}</Text>
              </View>
            ))}
            {trip.members.length > 6 && (
              <View style={[styles.avatar, { backgroundColor: t.surface }]}>
                <Text style={[styles.avatarText, { color: t.textSecondary }]}>+{trip.members.length - 6}</Text>
              </View>
            )}
          </View>
        )}

        {/* Expanded detail */}
        {isExpanded && (
          <View style={[styles.expandedSection, { borderTopColor: t.border }]}>
            {/* Per-member breakdown */}
            {trip.members.length > 0 && (() => {
              const isCustom = trip.customSplits !== null;
              return (
                <View style={[styles.splitCard, { backgroundColor: t.surface }]}>
                  <View style={styles.splitTitleRow}>
                    <Text style={[styles.splitTitle, { color: t.textSecondary }]}>
                      {isCustom ? 'Custom Split' : 'Equal Split'}
                    </Text>
                    <TouchableOpacity onPress={() => openSplitEdit(trip)} style={styles.splitEditBtn}>
                      <Text style={{ color: Colors.primary, fontSize: 12, fontWeight: '600' }}>Edit</Text>
                    </TouchableOpacity>
                  </View>
                  {trip.members.map(m => {
                    const share = isCustom
                      ? (trip.customSplits![m.id] ?? 0)
                      : perPerson;
                    return (
                      <View key={m.id} style={styles.splitRow}>
                        <View style={[styles.avatarSm, { backgroundColor: avatarColor(m.name) }]}>
                          <Text style={styles.avatarSmText}>{initials(m.name)}</Text>
                        </View>
                        <Text style={[styles.splitName, { color: t.text }]}>{m.name}</Text>
                        <Text style={[styles.splitAmt, { color: Colors.expense }]}>{fmt(share)}</Text>
                      </View>
                    );
                  })}
                  {isCustom && (() => {
                    const customTotal = Object.values(trip.customSplits!).reduce((s, v) => s + v, 0);
                    const diff = trip.totalSpend - customTotal;
                    if (Math.abs(diff) > 0.5) {
                      return (
                        <Text style={{ color: Colors.warning, fontSize: 11, marginTop: 6 }}>
                          ⚠ Custom shares total {fmt(customTotal)} vs trip spend {fmt(trip.totalSpend)} (diff {fmt(Math.abs(diff))})
                        </Text>
                      );
                    }
                    return null;
                  })()}
                </View>
              );
            })()}

            {/* Transaction list */}
            {expandedTxs.length > 0 && (
              <View style={{ marginTop: 12 }}>
                <Text style={[styles.splitTitle, { color: t.textSecondary, marginBottom: 6 }]}>Transactions</Text>
                {expandedTxs.map(tx => (
                  <View key={tx.id} style={[styles.txRow, { borderBottomColor: t.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.txNotes, { color: t.text }]} numberOfLines={1}>
                        {tx.notes || 'No notes'}
                      </Text>
                      <Text style={[styles.txDate, { color: t.textMuted }]}>{fmtDate(tx.date)}</Text>
                    </View>
                    <Text style={[styles.txAmt, { color: tx.type === 'income' ? Colors.income : Colors.expense }]}>
                      {tx.type === 'income' ? '+' : ''}{fmt(tx.amount)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {expandedTxs.length === 0 && (
              <Text style={[styles.emptyTxs, { color: t.textMuted }]}>No transactions yet. Tag expenses to this trip from the Add Transaction screen.</Text>
            )}

            {/* Actions */}
            <View style={styles.tripActions}>
              <TouchableOpacity
                style={[styles.tripActionBtn, { borderColor: t.border }]}
                onPress={() => openEdit(trip)}
              >
                <Text style={[styles.tripActionText, { color: t.text }]}>Edit Trip</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tripActionBtn, { borderColor: t.border }]}
                onPress={() => toggleTripActive(trip)}
              >
                <Text style={[styles.tripActionText, { color: Colors.primary }]}>
                  {trip.isActive ? 'Mark Complete' : 'Reopen'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tripActionBtn, { borderColor: '#FF3B3044' }]}
                onPress={() => deleteTrip(trip)}
              >
                <Text style={[styles.tripActionText, { color: '#FF3B30' }]}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Trips</Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={openAdd}
        >
          <Plus color={t.text} size={20} strokeWidth={2.5} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {tripList.length === 0 && (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <MapPin color={t.textMuted} size={36} strokeWidth={1.5} />
            <Text style={[styles.emptyTitle, { color: t.text }]}>No trips yet</Text>
            <Text style={[styles.emptyDesc, { color: t.textMuted }]}>Tap + to start a new trip and track shared expenses.</Text>
          </View>
        )}

        {activeTrips.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Active</Text>
            {activeTrips.map(renderTrip)}
          </>
        )}

        {pastTrips.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>Completed</Text>
            {pastTrips.map(renderTrip)}
          </>
        )}

        <View style={{ height: 32 }} />
      </ScrollView>

      {/* Split Edit Modal */}
      <Modal visible={showSplitModal} animationType="slide" transparent onRequestClose={() => setShowSplitModal(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%' }}>
            <View style={[styles.modalSheet, { backgroundColor: t.card }]}>
              <View style={styles.modalHandle} />
              <Text style={[styles.modalTitle, { color: t.text }]}>Edit Split</Text>

              {/* Mode toggle */}
              <View style={[styles.splitModeRow, { backgroundColor: t.surface, borderColor: t.border }]}>
                {(['equal', 'custom'] as const).map(mode => (
                  <TouchableOpacity
                    key={mode}
                    style={[styles.splitModeBtn, splitEditMode === mode && { backgroundColor: Colors.primary }]}
                    onPress={() => {
                      setSplitEditMode(mode);
                      if (mode === 'equal' && splitEditMembers.length > 0) {
                        const each = Math.round(splitEditTotalSpend / splitEditMembers.length);
                        const amounts: Record<string, string> = {};
                        for (const m of splitEditMembers) amounts[m.id] = String(each);
                        setSplitEditAmounts(amounts);
                      }
                    }}
                  >
                    <Text style={[styles.splitModeTxt, { color: splitEditMode === mode ? '#fff' : t.textSecondary }]}>
                      {mode === 'equal' ? 'Equal' : 'Custom'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {splitEditMembers.map(m => (
                  <View key={m.id} style={styles.splitEditRow}>
                    <View style={[styles.avatarSm, { backgroundColor: avatarColor(m.name) }]}>
                      <Text style={styles.avatarSmText}>{initials(m.name)}</Text>
                    </View>
                    <Text style={[styles.splitEditName, { color: t.text, flex: 1 }]}>{m.name}</Text>
                    <TextInput
                      style={[styles.splitEditInput, { backgroundColor: t.surface, borderColor: t.border, color: t.text }]}
                      value={splitEditAmounts[m.id] ?? '0'}
                      onChangeText={v => {
                        if (splitEditMode === 'custom') {
                          const cleaned = v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
                          setSplitEditAmounts(prev => ({ ...prev, [m.id]: cleaned }));
                        }
                      }}
                      editable={splitEditMode === 'custom'}
                      keyboardType="decimal-pad"
                    />
                  </View>
                ))}
                {splitEditMode === 'custom' && (() => {
                  const total = Object.values(splitEditAmounts).reduce((s, v) => s + (parseFloat(v) || 0), 0);
                  return (
                    <Text style={{ color: Math.abs(total - splitEditTotalSpend) > 0.5 ? Colors.warning : Colors.income, fontSize: 12, marginTop: 8, textAlign: 'right' }}>
                      Total: {fmt(total)} {Math.abs(total - splitEditTotalSpend) < 0.5 ? '✓' : `(trip: ${fmt(splitEditTotalSpend)})`}
                    </Text>
                  );
                })()}
                <View style={{ height: 16 }} />
              </ScrollView>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalBtn, { borderColor: t.border, borderWidth: 1 }]}
                  onPress={() => setShowSplitModal(false)}
                  disabled={isSavingSplit}
                >
                  <Text style={[styles.modalBtnText, { color: t.text }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: Colors.primary, opacity: isSavingSplit ? 0.6 : 1 }]}
                  onPress={saveSplitEdit}
                  disabled={isSavingSplit}
                >
                  <Text style={[styles.modalBtnText, { color: '#fff' }]}>{isSavingSplit ? 'Saving…' : 'Save Split'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Add/Edit Trip Modal */}
      <Modal visible={showModal} animationType="slide" transparent onRequestClose={() => setShowModal(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%' }}>
            <View style={[styles.modalSheet, { backgroundColor: t.card }]}>
              <View style={styles.modalHandle} />
              <Text style={[styles.modalTitle, { color: t.text }]}>{editingId ? 'Edit Trip' : 'New Trip'}</Text>

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {/* Name */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Trip Name *</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: t.surface, borderColor: t.border, color: t.text }]}
                  placeholder="Goa 2025, Ladakh Trip…"
                  placeholderTextColor={t.textMuted}
                  value={tripName}
                  onChangeText={setTripName}
                  autoFocus
                />

                {/* Description */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Description</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: t.surface, borderColor: t.border, color: t.text }]}
                  placeholder="Optional notes…"
                  placeholderTextColor={t.textMuted}
                  value={tripDesc}
                  onChangeText={setTripDesc}
                />

                {/* Dates */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Start Date</Text>
                <DatePickerField value={tripStart} onChange={(d) => d && setTripStart(d)} maxDate={new Date()} />

                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>End Date</Text>
                <DatePickerField value={tripEnd} onChange={setTripEnd} nullable />

                {/* Members */}
                <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Members</Text>
                {allPeople.length === 0 ? (
                  <Text style={[{ color: t.textMuted, fontSize: 13, marginBottom: 12 }]}>No people yet — add one below.</Text>
                ) : (
                  <View style={styles.memberGrid}>
                    {allPeople.map(p => {
                      const selected = selectedMemberIds.includes(p.id);
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[
                            styles.memberChip,
                            { borderColor: selected ? Colors.primary : t.border, backgroundColor: selected ? Colors.primary + '20' : t.surface },
                          ]}
                          onPress={() => {
                            setSelectedMemberIds(prev =>
                              prev.includes(p.id) ? prev.filter(x => x !== p.id) : [...prev, p.id]
                            );
                          }}
                        >
                          <View style={[styles.avatarSm, { backgroundColor: avatarColor(p.name) }]}>
                            <Text style={styles.avatarSmText}>{initials(p.name)}</Text>
                          </View>
                          <Text style={[styles.memberChipText, { color: selected ? Colors.primary : t.text }]}>{p.name}</Text>
                          {selected && <Check color={Colors.primary} size={13} strokeWidth={2.5} />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {/* Quick add person */}
                {showAddPerson ? (
                  <View style={[styles.addPersonRow, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <TextInput
                      style={[styles.addPersonInput, { color: t.text }]}
                      placeholder="Person name…"
                      placeholderTextColor={t.textMuted}
                      value={newPersonName}
                      onChangeText={setNewPersonName}
                      autoFocus
                    />
                    <TouchableOpacity onPress={quickAddPerson} style={[styles.addPersonConfirm, { backgroundColor: Colors.primary }]}>
                      <Check color="#fff" size={16} strokeWidth={2.5} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowAddPerson(false)} style={[styles.addPersonConfirm, { backgroundColor: t.border }]}>
                      <Text style={{ color: t.text, fontSize: 14 }}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity onPress={() => setShowAddPerson(true)} style={styles.addPersonLink}>
                    <Users color={Colors.primary} size={15} strokeWidth={2} />
                    <Text style={{ color: Colors.primary, fontSize: 13, marginLeft: 6 }}>Add new person</Text>
                  </TouchableOpacity>
                )}

                <View style={{ height: 20 }} />
              </ScrollView>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalBtn, { borderColor: t.border, borderWidth: 1 }]}
                  onPress={() => {
                    setEditingId(null);
                    setTripName('');
                    setTripDesc('');
                    setTripStart(new Date());
                    setTripEnd(null);
                    setSelectedMemberIds([]);
                    setShowAddPerson(false);
                    setNewPersonName('');
                    setShowModal(false);
                  }}
                  disabled={isSaving}
                >
                  <Text style={[styles.modalBtnText, { color: t.text }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: Colors.primary, opacity: isSaving ? 0.6 : 1 }]}
                  onPress={saveTrip}
                  disabled={isSaving}
                >
                  <Text style={[styles.modalBtnText, { color: '#fff' }]}>{isSaving ? 'Saving…' : editingId ? 'Update' : 'Create Trip'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  scroll: { paddingHorizontal: 16, paddingTop: 4 },
  sectionLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10, marginTop: 4, marginLeft: 4 },

  tripCard: { borderRadius: 16, borderWidth: 1, marginBottom: 12, overflow: 'hidden', padding: 14 },
  tripHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tripIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tripName: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  tripMeta: { fontSize: 12 },
  tripAmount: { fontSize: 15, fontWeight: '700' },
  tripTxCount: { fontSize: 11 },

  membersRow: { flexDirection: 'row', marginTop: 10, gap: 6, flexWrap: 'wrap' },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 10, fontWeight: '700' },

  expandedSection: { borderTopWidth: 1, marginTop: 12, paddingTop: 12 },
  splitCard: { borderRadius: 10, padding: 12 },
  splitTitle: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  splitTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  splitEditBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  splitRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: 10 },
  splitModeRow: { flexDirection: 'row', borderRadius: 10, padding: 3, marginBottom: 16, borderWidth: 1 },
  splitModeBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  splitModeTxt: { fontSize: 13, fontWeight: '600' },
  splitEditRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  splitEditName: { fontSize: 14, fontWeight: '500' },
  splitEditInput: { width: 100, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, textAlign: 'right' },
  avatarSm: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  avatarSmText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  splitName: { flex: 1, fontSize: 13 },
  splitAmt: { fontSize: 13, fontWeight: '600' },

  txRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  txNotes: { fontSize: 13, fontWeight: '500' },
  txDate: { fontSize: 11, marginTop: 2 },
  txAmt: { fontSize: 13, fontWeight: '600' },

  emptyTxs: { fontSize: 13, textAlign: 'center', paddingVertical: 12, lineHeight: 20 },

  tripActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  tripActionBtn: { flex: 1, borderRadius: 8, borderWidth: 1, paddingVertical: 8, alignItems: 'center' },
  tripActionText: { fontSize: 12, fontWeight: '600' },

  emptyCard: { borderRadius: 16, borderWidth: 1, padding: 40, alignItems: 'center', marginTop: 20, gap: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 20 },

  // Modal
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 12, paddingHorizontal: 20, paddingBottom: 40, maxHeight: '90%' },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#8A8AA044', alignSelf: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 16 },
  fieldLabel: { fontSize: 12, fontWeight: '600', marginBottom: 6, marginTop: 12 },
  input: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11, fontSize: 14 },

  memberGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  memberChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6, gap: 6 },
  memberChipText: { fontSize: 13, fontWeight: '500' },

  addPersonRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, borderWidth: 1, marginTop: 10, overflow: 'hidden' },
  addPersonInput: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  addPersonConfirm: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  addPersonLink: { flexDirection: 'row', alignItems: 'center', marginTop: 10, paddingVertical: 6 },

  modalActions: { flexDirection: 'row', gap: 12, marginTop: 16 },
  modalBtn: { flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  modalBtnText: { fontSize: 15, fontWeight: '600' },
});
