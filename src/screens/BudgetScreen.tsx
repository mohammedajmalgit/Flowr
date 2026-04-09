import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Alert,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { CategoryIcon } from '../components/CategoryIcon';
import { Target, Plus } from 'lucide-react-native';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { budgets, categories, transactions } from '../db/schema';
import type { Budget } from '../db/schema';
import { eq, and, gte, lte } from 'drizzle-orm';

type PeriodType = 'monthly' | 'weekly';

type DbCategory = { id: string; name: string; emoji: string; color: string };

type BudgetRow = {
  id: string;
  categoryId: string;
  catName: string;
  catEmoji: string;
  catColor: string;
  period: PeriodType;
  amount: number;
  spent: number;
};

function genId(): string {
  return `bud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 10000) return `₹${Math.round(abs / 1000)}K`;
  return `₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function getPeriodRange(period: PeriodType): { start: Date; end: Date } {
  const now = new Date();
  if (period === 'weekly') {
    const start = new Date(now);
    start.setDate(now.getDate() - now.getDay()); // start of this week (Sun)
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }
  // monthly
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return { start, end };
}

export default function BudgetScreen() {
  const t = useTheme();

  const [budgetRows, setBudgetRows] = useState<BudgetRow[]>([]);
  const [allCategories, setAllCategories] = useState<DbCategory[]>([]);
  const [loading, setLoading] = useState(true);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formCategoryId, setFormCategoryId] = useState<string | null>(null);
  const [formPeriod, setFormPeriod] = useState<PeriodType>('monthly');
  const [formAmount, setFormAmount] = useState('');
  const [saving, setSaving] = useState(false);

  // ---------------------------------------------------------------------------
  // Load
  // ---------------------------------------------------------------------------
  const loadData = useCallback(async () => {
    setLoading(true);
    const db = getDb();

    const [allBudgets, allCats] = await Promise.all([
      db.select().from(budgets),
      db.select({ id: categories.id, name: categories.name, emoji: categories.emoji, color: categories.color })
        .from(categories)
        .where(eq(categories.type, 'expense')),
    ]);

    setAllCategories(allCats);

    // For each budget compute spent in its period
    const rows: BudgetRow[] = await Promise.all(
      allBudgets.map(async (b) => {
        const cat = allCats.find((c) => c.id === b.categoryId);
        const { start, end } = getPeriodRange(b.period as PeriodType);
        const txRows = await db
          .select({ amount: transactions.amount })
          .from(transactions)
          .where(
            and(
              eq(transactions.categoryId, b.categoryId),
              eq(transactions.type, 'expense'),
              gte(transactions.date, start),
              lte(transactions.date, end),
            ),
          );
        const spent = txRows.reduce((s, tx) => s + tx.amount, 0);
        return {
          id: b.id,
          categoryId: b.categoryId,
          catName: cat?.name ?? 'Unknown',
          catEmoji: cat?.emoji ?? '✦',
          catColor: cat?.color ?? Colors.primary,
          period: b.period as PeriodType,
          amount: b.amount,
          spent,
        };
      }),
    );

    setBudgetRows(rows.sort((a, b) => b.spent / b.amount - a.spent / a.amount));
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  // ---------------------------------------------------------------------------
  // Save
  // ---------------------------------------------------------------------------
  async function handleSave() {
    if (!formCategoryId) { Alert.alert('Required', 'Select a category.'); return; }
    const amt = parseFloat(formAmount);
    if (!amt || amt <= 0) { Alert.alert('Required', 'Enter a valid budget amount.'); return; }

    setSaving(true);
    try {
      const db = getDb();
      const now = new Date();
      if (editingId) {
        await db.update(budgets).set({
          categoryId: formCategoryId,
          period: formPeriod,
          amount: amt,
          updatedAt: now,
        }).where(eq(budgets.id, editingId));
      } else {
        // Check for duplicate category
        const existing = budgetRows.find((r) => r.categoryId === formCategoryId);
        if (existing) {
          Alert.alert('Duplicate', `A budget for "${existing.catName}" already exists. Edit it instead.`);
          setSaving(false);
          return;
        }
        await db.insert(budgets).values({
          id: genId(),
          categoryId: formCategoryId,
          period: formPeriod,
          amount: amt,
          createdAt: now,
          updatedAt: now,
        });
      }
      setShowForm(false);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  }

  function openAdd() {
    setEditingId(null);
    setFormCategoryId(null);
    setFormPeriod('monthly');
    setFormAmount('');
    setShowForm(true);
  }

  function openEdit(row: BudgetRow) {
    setEditingId(row.id);
    setFormCategoryId(row.categoryId);
    setFormPeriod(row.period);
    setFormAmount(String(row.amount));
    setShowForm(true);
  }

  async function handleDelete(row: BudgetRow) {
    Alert.alert('Delete Budget', `Remove budget for "${row.catName}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const db = getDb();
          await db.delete(budgets).where(eq(budgets.id, row.id));
          loadData();
        },
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  const totalBudget = budgetRows.reduce((s, r) => s + r.amount, 0);
  const totalSpent = budgetRows.reduce((s, r) => s + r.spent, 0);
  const overCount = budgetRows.filter((r) => r.spent > r.amount).length;
  const warnCount = budgetRows.filter((r) => r.spent > 0 && (r.spent / r.amount) >= 0.8 && (r.spent / r.amount) < 1).length;

  // Categories not yet budgeted
  const budgetedCatIds = new Set(budgetRows.map((r) => r.categoryId));
  const unbodgetedCats = allCategories.filter((c) => !budgetedCatIds.has(c.id));

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (loading) {
    return (
      <View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg }]}>
        <ActivityIndicator color={Colors.primary} />
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Budgets</Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={openAdd}
        >
          <Plus color={t.text} size={20} strokeWidth={2.5} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Overview Banner */}
        <View style={[styles.overviewCard, { backgroundColor: Colors.primary }]}>
          <Text style={styles.overviewLabel}>Total Budget (this period)</Text>
          <Text style={styles.overviewAmount}>{fmt(totalBudget)}</Text>
          <View style={styles.overviewRow}>
            <Text style={styles.overviewSub}>{fmt(totalSpent)} spent</Text>
            <Text style={styles.overviewSub}>  ·  {fmt(Math.max(0, totalBudget - totalSpent))} remaining</Text>
          </View>
          {(overCount > 0 || warnCount > 0) && (
            <View style={styles.alertRow}>
              {overCount > 0 && (
                <View style={styles.alertBadge}>
                  <Text style={[styles.alertText, { color: Colors.expense }]}>
                    ⚠ {overCount} over budget
                  </Text>
                </View>
              )}
              {warnCount > 0 && (
                <View style={[styles.alertBadge, { backgroundColor: Colors.warningDim }]}>
                  <Text style={[styles.alertText, { color: Colors.warning }]}>
                    ⚡ {warnCount} near limit
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>


        {/* Empty state */}
        {budgetRows.length === 0 && (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Target color={t.textMuted} size={36} style={{ marginBottom: 10 }} />
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No budgets set yet.{'\n'}Tap "+ Set Budget" to add a spending limit for a category.
            </Text>
          </View>
        )}

        {/* Budget cards */}
        {budgetRows.map((row) => {
          const pct = row.amount > 0 ? Math.min(100, (row.spent / row.amount) * 100) : 0;
          const over = row.spent > row.amount;
          const warn = !over && pct >= 80;
          const barColor = over ? Colors.expense : warn ? Colors.warning : Colors.income;
          const remaining = row.amount - row.spent;

          return (
            <TouchableOpacity
              key={row.id}
              style={[styles.budgetCard, { backgroundColor: t.card, borderColor: over ? Colors.expense + '55' : t.border }]}
              onPress={() => openEdit(row)}
              onLongPress={() => handleDelete(row)}
            >
              <View style={styles.budgetHeader}>
                <View style={[styles.catIcon, { backgroundColor: row.catColor + '22' }]}>
                  <CategoryIcon name={row.catEmoji} size={18} color={row.catColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.budgetCat, { color: t.text }]}>{row.catName}</Text>
                  <Text style={[styles.budgetPeriod, { color: t.textMuted }]}>
                    {row.period === 'monthly' ? 'Monthly' : 'Weekly'} · Long press to delete
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {over && (
                    <View style={[styles.badge, { backgroundColor: Colors.expenseDim }]}>
                      <Text style={[styles.badgeText, { color: Colors.expense }]}>Over</Text>
                    </View>
                  )}
                  {warn && (
                    <View style={[styles.badge, { backgroundColor: Colors.warningDim }]}>
                      <Text style={[styles.badgeText, { color: Colors.warning }]}>Near</Text>
                    </View>
                  )}
                  {!over && !warn && (
                    <Text style={[styles.pctText, { color: Colors.income }]}>{Math.round(pct)}%</Text>
                  )}
                </View>
              </View>

              {/* Progress bar */}
              <View style={[styles.progressBg, { backgroundColor: t.surface }]}>
                <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
              </View>

              {/* Footer */}
              <View style={styles.budgetFooter}>
                <Text style={[styles.footerSpent, { color: over ? Colors.expense : t.text }]}>
                  {fmt(row.spent)}
                </Text>
                <Text style={[styles.footerOf, { color: t.textMuted }]}> / {fmt(row.amount)}</Text>
                <View style={{ flex: 1 }} />
                <Text style={[styles.footerRemain, { color: over ? Colors.expense : t.textMuted }]}>
                  {over ? `${fmt(Math.abs(remaining))} over` : `${fmt(remaining)} left`}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}

        {/* Unbudgeted categories hint */}
        {unbodgetedCats.length > 0 && budgetRows.length > 0 && (
          <View style={[styles.hintCard, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text style={[styles.hintTitle, { color: t.textSecondary }]}>No budget set for:</Text>
            <Text style={[styles.hintBody, { color: t.textMuted }]}>
              {unbodgetedCats.map((c) => `${c.emoji} ${c.name}`).join('  ·  ')}
            </Text>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* ======================== Form Modal ======================== */}
      <Modal
        visible={showForm}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowForm(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView style={[{ flex: 1, backgroundColor: t.bg }]} edges={['top', 'bottom']}>
            {/* Header */}
            <View style={[styles.sheetHeader, { borderBottomColor: t.border }]}>
              <TouchableOpacity onPress={() => setShowForm(false)}>
                <Text style={{ color: Colors.primary, fontSize: 16 }}>Cancel</Text>
              </TouchableOpacity>
              <Text style={[styles.sheetTitle, { color: t.text }]}>
                {editingId ? 'Edit Budget' : 'New Budget'}
              </Text>
              <TouchableOpacity onPress={handleSave} disabled={saving}>
                {saving
                  ? <ActivityIndicator color={Colors.primary} />
                  : <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: '700' }}>Save</Text>
                }
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.formScroll} keyboardShouldPersistTaps="handled">

              {/* Category picker */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>CATEGORY</Text>
              <View style={styles.catGrid}>
                {allCategories.map((cat) => {
                  const selected = formCategoryId === cat.id;
                  const alreadyBudgeted = !editingId && budgetedCatIds.has(cat.id);
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: selected ? Colors.primaryDim : t.surface,
                          borderColor: selected ? Colors.primary : t.border,
                          opacity: alreadyBudgeted ? 0.4 : 1,
                        },
                      ]}
                      onPress={() => !alreadyBudgeted && setFormCategoryId(cat.id)}
                    >
                      <CategoryIcon name={cat.emoji} size={16} color={selected ? Colors.primary : t.textMuted} style={{ marginBottom: 4 }} />
                      <Text style={[styles.catChipText, { color: selected ? Colors.primary : t.text }]}
                        numberOfLines={1}>
                        {cat.name}
                      </Text>
                      {alreadyBudgeted && (
                        <Text style={{ fontSize: 9, color: t.textMuted }}>budgeted</Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Period */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>RESETS EVERY</Text>
              <View style={[styles.periodToggle, { backgroundColor: t.surface }]}>
                {(['monthly', 'weekly'] as PeriodType[]).map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[styles.periodBtn, formPeriod === p && { backgroundColor: Colors.primary }]}
                    onPress={() => setFormPeriod(p)}
                  >
                    <Text style={[styles.periodBtnText, { color: formPeriod === p ? '#fff' : t.textMuted }]}>
                      {p === 'monthly' ? 'Month' : 'Week'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Amount */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>LIMIT (₹)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: t.surface, color: t.text, borderColor: t.border }]}
                value={formAmount}
                onChangeText={(v) => setFormAmount(v.replace(/[^0-9.]/g, ''))}
                keyboardType="decimal-pad"
                placeholder="e.g. 5000"
                placeholderTextColor={t.textMuted}
              />

              {/* Preview */}
              {formCategoryId && parseFloat(formAmount) > 0 && (
                <View style={[styles.previewCard, { backgroundColor: t.surface }]}>
                  <Text style={[styles.previewText, { color: t.textMuted }]}>
                    {allCategories.find((c) => c.id === formCategoryId)?.emoji}{' '}
                    {allCategories.find((c) => c.id === formCategoryId)?.name} budget:{' '}
                    <Text style={{ color: Colors.primary, fontWeight: '700' }}>
                      {fmt(parseFloat(formAmount))} / {formPeriod === 'monthly' ? 'month' : 'week'}
                    </Text>
                  </Text>
                </View>
              )}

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

  overviewCard: { borderRadius: 20, padding: 24, marginBottom: 16 },
  overviewLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 },
  overviewAmount: { color: '#fff', fontSize: 34, fontWeight: '700', letterSpacing: -1, marginBottom: 6 },
  overviewRow: { flexDirection: 'row' },
  overviewSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
  alertRow: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
  alertBadge: { backgroundColor: 'rgba(248,113,113,0.2)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  alertText: { fontSize: 12, fontWeight: '600' },

  emptyCard: { borderRadius: 16, borderWidth: 1, padding: 32, alignItems: 'center', marginBottom: 16 },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },

  budgetCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 12 },
  budgetHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  catIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  budgetCat: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  budgetPeriod: { fontSize: 11 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  pctText: { fontSize: 14, fontWeight: '700' },
  progressBg: { height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 10 },
  progressFill: { height: '100%', borderRadius: 4 },
  budgetFooter: { flexDirection: 'row', alignItems: 'center' },
  footerSpent: { fontSize: 15, fontWeight: '700' },
  footerOf: { fontSize: 14 },
  footerRemain: { fontSize: 13 },

  hintCard: { borderRadius: 14, borderWidth: 1, padding: 14, marginTop: 4 },
  hintTitle: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  hintBody: { fontSize: 12, lineHeight: 20 },

  // Form
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 16, fontWeight: '700' },
  formScroll: { padding: 20 },
  fieldLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, marginTop: 20, marginBottom: 10 },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catChip: { width: 80, borderRadius: 12, borderWidth: 1.5, padding: 10, alignItems: 'center' },
  catChipText: { fontSize: 11, fontWeight: '500', textAlign: 'center' },
  periodToggle: { flexDirection: 'row', borderRadius: 12, padding: 4 },
  periodBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  periodBtnText: { fontSize: 14, fontWeight: '600' },
  input: { borderRadius: 12, borderWidth: 1, padding: 13, fontSize: 16 },
  previewCard: { borderRadius: 12, padding: 14, marginTop: 14 },
  previewText: { fontSize: 14, lineHeight: 22 },
});
