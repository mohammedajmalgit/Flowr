import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  StatusBar, Modal, TextInput, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Plus, Users, ChevronRight, Check, Pencil, Trash2 } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { people, splits, custodyEntries, transactions, payments } from '../db/schema';
import type { Person } from '../db/schema';
import { eq, desc, and, isNotNull } from 'drizzle-orm';

function fmt(n: number): string {
  return '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

function genId(): string {
  return `ppl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function initials(name: string): string {
  return name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

const AVATAR_COLORS = ['#4361EE', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4', '#EC4899'];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[h];
}

type PersonRow = Person & {
  splitOwed: number;    // total unsettled split their_share
  custodyBalance: number; // positive = you hold their money
};

export default function PeopleScreen() {
  const t = useTheme();
  const [personList, setPersonList] = useState<PersonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    const db = getDb();

    const [allPeople, allSplits, allEntries, custodyTx] = await Promise.all([
      db.select().from(people).orderBy(people.name),
      db.select({
        personId: splits.personId,
        theirShare: splits.theirShare,
        isSettled: splits.isSettled,
      }).from(splits),
      db.select({
        personId: custodyEntries.personId,
        amount: custodyEntries.amount,
      }).from(custodyEntries),
      db.select({
        custodyPersonId: transactions.custodyPersonId,
        amount: transactions.amount,
        type: transactions.type,
      }).from(transactions).where(isNotNull(transactions.custodyPersonId)),
    ]);

    // Per-person split owed (unsettled their_share)
    const splitMap = new Map<string, number>();
    for (const s of allSplits) {
      if (!s.isSettled) {
        splitMap.set(s.personId, (splitMap.get(s.personId) ?? 0) + s.theirShare);
      }
    }

    // Per-person custody balance (ledger entries + custody-tagged transactions)
    const custodyMap = new Map<string, number>();
    for (const e of allEntries) {
      custodyMap.set(e.personId, (custodyMap.get(e.personId) ?? 0) + e.amount);
    }
    for (const tx of custodyTx) {
      if (tx.custodyPersonId) {
        const delta = tx.type === 'income' ? -tx.amount : tx.amount;
        custodyMap.set(tx.custodyPersonId, (custodyMap.get(tx.custodyPersonId) ?? 0) + delta);
      }
    }

    setPersonList(allPeople.map((p) => ({
      ...p,
      splitOwed: splitMap.get(p.id) ?? 0,
      custodyBalance: custodyMap.get(p.id) ?? 0,
    })));
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  function openAdd() {
    setEditingId(null);
    setName('');
    setPhone('');
    setModalVisible(true);
  }

  function openEdit(p: PersonRow) {
    setEditingId(p.id);
    setName(p.name);
    setPhone(p.phone ?? '');
    setModalVisible(true);
  }

  async function savePerson() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      Alert.alert('Required', 'Name cannot be empty.');
      return;
    }
    const db = getDb();
    if (editingId) {
      await db.update(people)
        .set({ name: trimmedName, phone: phone.trim() || null })
        .where(eq(people.id, editingId));
    } else {
      await db.insert(people).values({
        id: genId(),
        name: trimmedName,
        phone: phone.trim() || null,
        createdAt: new Date(),
      });
    }
    setModalVisible(false);
    loadData();
  }

  async function confirmDelete(p: PersonRow) {
    const db = getDb();
    const [hasSplits, hasCustody] = await Promise.all([
      db.select({ id: splits.id }).from(splits).where(eq(splits.personId, p.id)).limit(1),
      db.select({ id: custodyEntries.id }).from(custodyEntries).where(eq(custodyEntries.personId, p.id)).limit(1),
    ]);

    let msg = `Delete "${p.name}"?`;
    if (hasSplits.length > 0 || hasCustody.length > 0) {
      msg = `"${p.name}" has existing splits or custody entries. Deleting will orphan that data. Continue?`;
    }

    Alert.alert('Delete Person', msg, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          await db.delete(people).where(eq(people.id, p.id));
          loadData();
        },
      },
    ]);
  }

  const totalSplitOwed = personList.reduce((s, p) => s + p.splitOwed, 0);
  const totalCustody = personList.reduce((s, p) => s + (p.custodyBalance > 0 ? p.custodyBalance : 0), 0);
  const activeCount = personList.filter((p) => p.splitOwed > 0 || p.custodyBalance !== 0).length;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>People</Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.neuBg, borderColor: t.border }]}
          onPress={openAdd}
        >
          <Plus color={t.text} size={20} strokeWidth={2.5} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>

        {/* Summary banner */}
        {(totalSplitOwed > 0 || totalCustody > 0) && (
          <View style={[styles.banner, { backgroundColor: Colors.primary }]}>
            <View style={styles.bannerRow}>
              {totalSplitOwed > 0 && (
                <View style={styles.bannerItem}>
                  <Text style={styles.bannerLabel}>Split Owed to You</Text>
                  <Text style={styles.bannerValue}>{fmt(totalSplitOwed)}</Text>
                </View>
              )}
              {totalSplitOwed > 0 && totalCustody > 0 && (
                <View style={styles.bannerDivider} />
              )}
              {totalCustody > 0 && (
                <View style={styles.bannerItem}>
                  <Text style={styles.bannerLabel}>Custody Holding</Text>
                  <Text style={styles.bannerValue}>{fmt(totalCustody)}</Text>
                </View>
              )}
            </View>
            <Text style={styles.bannerSub}>{activeCount} active {activeCount === 1 ? 'person' : 'people'}</Text>
          </View>
        )}

        {personList.length === 0 && !loading && (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Users color={t.textMuted} size={36} style={{ marginBottom: 12 }} />
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No people yet.{'\n'}Tap + to add a contact.
            </Text>
          </View>
        )}

        {personList.map((person) => {
          const color = avatarColor(person.name);
          const hasSplit = person.splitOwed > 0;
          const hasCustody = person.custodyBalance !== 0;
          return (
            <View key={person.id} style={[styles.personCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <View style={styles.personRow}>
                <View style={[styles.avatar, { backgroundColor: color + '22' }]}>
                  <Text style={[styles.avatarText, { color }]}>{initials(person.name)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.personName, { color: t.text }]}>{person.name}</Text>
                  {person.phone ? (
                    <Text style={[styles.personSub, { color: t.textMuted }]}>{person.phone}</Text>
                  ) : null}
                </View>
                <TouchableOpacity style={styles.actionBtn} onPress={() => openEdit(person)}>
                  <Pencil color={t.textMuted} size={15} strokeWidth={2} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => confirmDelete(person)}>
                  <Trash2 color={Colors.expense} size={15} strokeWidth={2} />
                </TouchableOpacity>
              </View>

              {(hasSplit || hasCustody) && (
                <View style={[styles.balanceRow, { borderTopColor: t.border }]}>
                  {hasSplit && (
                    <View style={[styles.balancePill, { backgroundColor: Colors.primaryDim }]}>
                      <Text style={[styles.balancePillLabel, { color: Colors.primary }]}>Split owed</Text>
                      <Text style={[styles.balancePillValue, { color: Colors.primary }]}>{fmt(person.splitOwed)}</Text>
                    </View>
                  )}
                  {hasCustody && (
                    <View style={[styles.balancePill, {
                      backgroundColor: person.custodyBalance > 0 ? Colors.incomeDim : Colors.expenseDim,
                    }]}>
                      <Text style={[styles.balancePillLabel, {
                        color: person.custodyBalance > 0 ? Colors.income : Colors.expense,
                      }]}>Custody</Text>
                      <Text style={[styles.balancePillValue, {
                        color: person.custodyBalance > 0 ? Colors.income : Colors.expense,
                      }]}>{person.custodyBalance > 0 ? '' : '−'}{fmt(Math.abs(person.custodyBalance))}</Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          );
        })}

        <View style={{ height: 32 }} />
      </ScrollView>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setModalVisible(false)} />
          <View style={[styles.sheet, { backgroundColor: t.elevated }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.sheetTitle, { color: t.text }]}>
              {editingId ? 'Edit Person' : 'Add Person'}
            </Text>

            <Text style={[styles.fieldLabel, { color: t.textMuted }]}>NAME</Text>
            <TextInput
              style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
              value={name}
              onChangeText={setName}
              placeholder="Full name"
              placeholderTextColor={t.textMuted}
              autoFocus
            />

            <Text style={[styles.fieldLabel, { color: t.textMuted }]}>PHONE (optional)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 98765 43210"
              placeholderTextColor={t.textMuted}
              keyboardType="phone-pad"
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.cancelBtn, { borderColor: t.border }]}
                onPress={() => setModalVisible(false)}
              >
                <Text style={[styles.cancelBtnText, { color: t.textMuted }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveBtn, { backgroundColor: Colors.primary }]} onPress={savePerson}>
                <Text style={styles.saveBtnText}>{editingId ? 'Save' : 'Add Person'}</Text>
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
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 12,
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  scroll: { paddingHorizontal: 20 },
  banner: {
    borderRadius: 18, padding: 20, marginBottom: 16,
  },
  bannerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  bannerItem: { flex: 1 },
  bannerDivider: { width: 1, height: 36, backgroundColor: 'rgba(255,255,255,0.2)', marginHorizontal: 16 },
  bannerLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 11, marginBottom: 3 },
  bannerValue: { color: '#fff', fontSize: 20, fontWeight: '700' },
  bannerSub: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  emptyCard: { borderRadius: 16, borderWidth: 1, padding: 32, alignItems: 'center', marginTop: 16 },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  personCard: {
    borderRadius: 14, borderWidth: 1, marginBottom: 10, overflow: 'hidden',
  },
  personRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { fontSize: 15, fontWeight: '700' },
  personName: { fontSize: 15, fontWeight: '600' },
  personSub: { fontSize: 12, marginTop: 1 },
  actionBtn: { padding: 8 },
  balanceRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 10,
  },
  balancePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5,
  },
  balancePillLabel: { fontSize: 11, fontWeight: '500' },
  balancePillValue: { fontSize: 12, fontWeight: '700' },
  // Modal
  modalOverlay: { flex: 1 },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 20 },
  fieldLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.5, marginBottom: 8, marginTop: 8 },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginBottom: 4 },
  modalActions: { flexDirection: 'row', gap: 12, marginTop: 20 },
  cancelBtn: { flex: 1, borderRadius: 12, borderWidth: 1, paddingVertical: 14, alignItems: 'center' },
  cancelBtnText: { fontSize: 15, fontWeight: '600' },
  saveBtn: { flex: 2, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  saveBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
