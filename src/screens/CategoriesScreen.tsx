import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Plus, Pencil, Trash2, ChevronUp, ChevronDown, TrendingUp, TrendingDown, Check, Tag, Smile } from 'lucide-react-native';
import { CategoryIcon, CATEGORY_ICON_LIST } from '../components/CategoryIcon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme, Colors } from '../theme';
import { getDb } from '../db/client';
import { categories, transactions, budgets } from '../db/schema';
import type { Category } from '../db/schema';
import { eq, and, asc } from 'drizzle-orm';

const PRESET_COLORS = [
  '#F87171', '#FB923C', '#FBBF24', '#34D399', '#22C55E',
  '#60A5FA', '#818CF8', '#A78BFA', '#F472B6', '#FB7185',
  '#10B981', '#14B8A6', '#06B6D4', '#3B82F6', '#8B5CF6',
  '#EC4899', '#6366F1', '#8A8AA0', '#4F6EF7', '#F59E0B',
];


function genId(): string {
  return `cat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

type TabType = 'expense' | 'income';

type IconMode = 'lucide' | 'emoji';

type FormState = {
  name: string;
  emoji: string;
  color: string;
  iconMode: IconMode;
  customEmoji: string;
};

const emptyForm = (): FormState => ({
  name: '',
  emoji: 'circle-dollar-sign',
  color: Colors.primary,
  iconMode: 'lucide',
  customEmoji: '',
});

export default function CategoriesScreen() {
  const t = useTheme();
  const [activeTab, setActiveTab] = useState<TabType>('expense');
  const [catList, setCatList] = useState<Category[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [loadError, setLoadError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadCategories = useCallback(async () => {
    setLoadError(false);
    setIsLoading(true);
    try {
      const db = getDb();
      const rows = await db
        .select()
        .from(categories)
        .where(eq(categories.type, activeTab))
        .orderBy(asc(categories.sortOrder));
      setCatList(rows);
    } catch (_e) {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const openAdd = () => {
    setEditingId(null);
    setForm(emptyForm());
    setModalVisible(true);
  };

  const openEdit = (cat: Category) => {
    setEditingId(cat.id);
    // Detect if stored icon is a lucide name or a raw emoji character
    const isLucide = CATEGORY_ICON_LIST.some((ic) => ic.name === cat.emoji);
    setForm({
      name: cat.name,
      emoji: isLucide ? cat.emoji : 'circle-dollar-sign',
      color: cat.color,
      iconMode: isLucide ? 'lucide' : 'emoji',
      customEmoji: isLucide ? '' : cat.emoji,
    });
    setModalVisible(true);
  };

  const saveCategory = async () => {
    const name = form.name.trim();
    if (!name) {
      Alert.alert('Required', 'Category name cannot be empty.');
      return;
    }
    // Resolve final icon: emoji mode uses customEmoji, lucide mode uses emoji name
    const resolvedIcon = form.iconMode === 'emoji'
      ? (form.customEmoji.trim() || '✦')
      : form.emoji;

    const db = getDb();
    const now = new Date();

    if (editingId) {
      await db
        .update(categories)
        .set({ name, emoji: resolvedIcon, color: form.color })
        .where(eq(categories.id, editingId));
    } else {
      const maxOrder = catList.length > 0 ? catList[catList.length - 1].sortOrder + 1 : 0;
      await db.insert(categories).values({
        id: genId(),
        name,
        type: activeTab,
        emoji: resolvedIcon,
        color: form.color,
        sortOrder: maxOrder,
        isDefault: false,
        createdAt: now,
      });
    }
    setModalVisible(false);
    loadCategories();
  };

  const confirmDelete = async (cat: Category) => {
    const db = getDb();
    const [used, linkedBudgets] = await Promise.all([
      db.select({ id: transactions.id }).from(transactions).where(eq(transactions.categoryId, cat.id)).limit(1),
      db.select({ id: budgets.id }).from(budgets).where(eq(budgets.categoryId, cat.id)),
    ]);

    const hasTransactions = used.length > 0;
    const hasBudget = linkedBudgets.length > 0;

    const title = 'Delete Category';
    let message = `Delete "${cat.name}"?`;
    if (hasTransactions && hasBudget) {
      message = `"${cat.name}" has existing transactions and a budget attached. Deleting will uncategorize those transactions and remove the budget. Continue?`;
    } else if (hasTransactions) {
      message = `"${cat.name}" is used by existing transactions. Deleting it will leave those transactions uncategorized. Continue?`;
    } else if (hasBudget) {
      message = `"${cat.name}" has a budget attached. Deleting the category will also delete its budget. Continue?`;
    } else if (cat.isDefault) {
      message = `"${cat.name}" is a default category. Deleting it will leave any linked transactions uncategorized. Continue?`;
    }

    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          // Delete budget first (FK dependency), then category
          if (hasBudget) {
            await db.delete(budgets).where(eq(budgets.categoryId, cat.id));
          }
          await db.delete(categories).where(eq(categories.id, cat.id));
          loadCategories();
        },
      },
    ]);
  };

  const moveUp = async (index: number) => {
    if (index === 0) return;
    const db = getDb();
    const current = catList[index];
    const prev = catList[index - 1];
    await db
      .update(categories)
      .set({ sortOrder: prev.sortOrder })
      .where(eq(categories.id, current.id));
    await db
      .update(categories)
      .set({ sortOrder: current.sortOrder })
      .where(eq(categories.id, prev.id));
    loadCategories();
  };

  const moveDown = async (index: number) => {
    if (index === catList.length - 1) return;
    const db = getDb();
    const current = catList[index];
    const next = catList[index + 1];
    await db
      .update(categories)
      .set({ sortOrder: next.sortOrder })
      .where(eq(categories.id, current.id));
    await db
      .update(categories)
      .set({ sortOrder: current.sortOrder })
      .where(eq(categories.id, next.id));
    loadCategories();
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Categories</Text>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: t.card, borderColor: t.border }]}
          onPress={openAdd}
        >
          <Plus color={t.text} size={20} strokeWidth={2.5} />
        </TouchableOpacity>
      </View>

      {loadError && (
        <TouchableOpacity
          style={[styles.errorBanner, { backgroundColor: Colors.expenseDim, borderColor: Colors.expense }]}
          onPress={loadCategories}
        >
          <Text style={{ color: Colors.expense, fontSize: 13, fontWeight: '600' }}>
            Failed to load categories — tap to retry
          </Text>
        </TouchableOpacity>
      )}

      {/* Tab Switcher */}
      <View style={[styles.tabBar, { backgroundColor: t.card, borderColor: t.border }]}>
        {(['expense', 'income'] as TabType[]).map((tab) => {
          const active = activeTab === tab;
          const color = tab === 'expense' ? Colors.expense : Colors.income;
          return (
            <TouchableOpacity
              key={tab}
              style={[
                styles.tabBtn,
                active && { backgroundColor: color + '22', borderColor: color },
                !active && { borderColor: 'transparent' },
              ]}
              onPress={() => setActiveTab(tab)}
            >
              <Text style={[styles.tabLabel, { color: active ? color : t.textMuted }]}>
                {tab === 'expense' ? <TrendingDown color={active ? color : t.textMuted} size={14} strokeWidth={2} /> : <TrendingUp color={active ? color : t.textMuted} size={14} strokeWidth={2} />}{'  '}{tab === 'expense' ? 'Expense' : 'Income'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {isLoading ? (
          <View style={styles.empty}>
            <ActivityIndicator color={Colors.primary} size="large" />
          </View>
        ) : catList.length === 0 ? (
          <View style={styles.empty}>
            <Tag color={t.textMuted} size={40} strokeWidth={1.5} style={{ marginBottom: 12 }} />
            <Text style={[styles.emptyText, { color: t.textMuted }]}>
              No {activeTab} categories.{'\n'}Tap + to add one.
            </Text>
          </View>
        ) : null}

        {catList.map((cat, index) => (
          <View
            key={cat.id}
            style={[styles.catRow, { backgroundColor: t.card, borderColor: t.border }]}
          >
            {/* Reorder buttons */}
            <View style={styles.reorderCol}>
              <TouchableOpacity
                onPress={() => moveUp(index)}
                style={[styles.reorderBtn, { opacity: index === 0 ? 0.2 : 1 }]}
              >
                <ChevronUp color={t.textMuted} size={16} strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => moveDown(index)}
                style={[
                  styles.reorderBtn,
                  { opacity: index === catList.length - 1 ? 0.2 : 1 },
                ]}
              >
                <ChevronDown color={t.textMuted} size={16} strokeWidth={2} />
              </TouchableOpacity>
            </View>

            {/* Icon bubble */}
            <View style={[styles.emojiBubble, { backgroundColor: cat.color + '22' }]}>
              <CategoryIcon name={cat.emoji} size={20} color={cat.color} />
            </View>

            {/* Name + badge */}
            <View style={styles.catInfo}>
              <Text style={[styles.catName, { color: t.text }]}>{cat.name}</Text>
              {cat.isDefault && (
                <Text style={[styles.defaultBadge, { color: t.textMuted }]}>default</Text>
              )}
            </View>

            {/* Color dot */}
            <View style={[styles.colorDot, { backgroundColor: cat.color }]} />

            {/* Edit */}
            <TouchableOpacity style={styles.editBtn} onPress={() => openEdit(cat)}>
              <Pencil color={t.textMuted} size={16} strokeWidth={2} />
            </TouchableOpacity>

            {/* Delete */}
            <TouchableOpacity style={styles.editBtn} onPress={() => confirmDelete(cat)}>
              <Trash2 color={Colors.expense} size={16} strokeWidth={2} />
            </TouchableOpacity>
          </View>
        ))}

        <View style={{ height: 32 }} />
      </ScrollView>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />
          <View style={[styles.modalSheet, { backgroundColor: t.surface }]}>
            <View style={[styles.modalHandle, { backgroundColor: t.border }]} />
            <Text style={[styles.modalTitle, { color: t.text }]}>
              {editingId ? 'Edit Category' : `New ${activeTab === 'expense' ? 'Expense' : 'Income'} Category`}
            </Text>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Preview */}
              <View style={styles.previewRow}>
                <View
                  style={[
                    styles.previewBubble,
                    { backgroundColor: form.color + '22', borderColor: form.color },
                  ]}
                >
                  {form.iconMode === 'emoji'
                    ? <Text style={{ fontSize: 26 }}>{form.customEmoji || '✦'}</Text>
                    : <CategoryIcon name={form.emoji} size={28} color={form.color} />
                  }
                </View>
                <Text style={[styles.previewName, { color: t.text }]}>
                  {form.name || 'Category Name'}
                </Text>
              </View>

              {/* Name */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>NAME</Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: t.card, color: t.text, borderColor: t.border },
                ]}
                value={form.name}
                onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
                placeholder="e.g. Food & Dining"
                placeholderTextColor={t.textMuted}
              />

              {/* Icon picker */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>ICON</Text>

              {/* Mode tabs: Lucide / Emoji */}
              <View style={[styles.iconModeTabs, { backgroundColor: t.surface, borderColor: t.border }]}>
                {(['lucide', 'emoji'] as IconMode[]).map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.iconModeTab, form.iconMode === m && { backgroundColor: form.color }]}
                    onPress={() => setForm((f) => ({ ...f, iconMode: m }))}
                  >
                    {m === 'lucide'
                      ? <Tag size={13} color={form.iconMode === m ? '#fff' : t.textSecondary} strokeWidth={2} style={{ marginRight: 4 }} />
                      : <Smile size={13} color={form.iconMode === m ? '#fff' : t.textSecondary} strokeWidth={2} style={{ marginRight: 4 }} />
                    }
                    <Text style={[styles.iconModeTabLabel, { color: form.iconMode === m ? '#fff' : t.textSecondary }]}>
                      {m === 'lucide' ? 'Icons' : 'Emoji'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {form.iconMode === 'lucide' ? (
                <View style={styles.emojiGrid}>
                  {CATEGORY_ICON_LIST.map((ic) => (
                    <TouchableOpacity
                      key={ic.name}
                      style={[
                        styles.emojiCell,
                        {
                          backgroundColor: form.emoji === ic.name ? form.color + '33' : t.card,
                          borderColor: form.emoji === ic.name ? form.color : t.border,
                        },
                      ]}
                      onPress={() => setForm((f) => ({ ...f, emoji: ic.name }))}
                    >
                      <CategoryIcon
                        name={ic.name}
                        size={20}
                        color={form.emoji === ic.name ? form.color : t.textMuted}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              ) : (
                <View style={[styles.emojiInputBox, { borderColor: t.border, backgroundColor: t.card }]}>
                  <Text style={[styles.emojiInputPreview, { color: t.text }]}>
                    {form.customEmoji || '✦'}
                  </Text>
                  <TextInput
                    style={[styles.emojiInputField, { color: t.text }]}
                    value={form.customEmoji}
                    onChangeText={(v) => {
                      // Keep only the first grapheme cluster (emoji or char)
                      const trimmed = [...v].slice(0, 2).join('');
                      setForm((f) => ({ ...f, customEmoji: trimmed }));
                    }}
                    placeholder="Type or paste an emoji…"
                    placeholderTextColor={t.textMuted}
                    maxLength={4}
                  />
                </View>
              )}

              {/* Color */}
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>COLOR</Text>
              <View style={styles.colorGrid}>
                {PRESET_COLORS.map((c) => (
                  <TouchableOpacity
                    key={c}
                    style={[
                      styles.colorCell,
                      { backgroundColor: c },
                      form.color === c && styles.colorCellSelected,
                    ]}
                    onPress={() => setForm((f) => ({ ...f, color: c }))}
                  >
                    {form.color === c && (
                      <Check color="#fff" size={12} strokeWidth={3} />
                    )}
                  </TouchableOpacity>
                ))}
              </View>

              <View style={{ height: 16 }} />
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.cancelBtn, { borderColor: t.border }]}
                onPress={() => setModalVisible(false)}
              >
                <Text style={[styles.cancelBtnText, { color: t.textMuted }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={saveCategory}>
                <Text style={styles.saveBtnText}>{editingId ? 'Save Changes' : 'Add Category'}</Text>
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
  errorBanner: { marginHorizontal: 20, marginBottom: 8, borderRadius: 10, borderWidth: 1, padding: 12, alignItems: 'center' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1.5,
  },
  tabLabel: { fontSize: 13, fontWeight: '600' },
  scroll: { paddingHorizontal: 20 },
  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 8,
    gap: 10,
  },
  reorderCol: { gap: 2 },
  reorderBtn: { padding: 2 },
  reorderArrow: { fontSize: 10 },
  emojiBubble: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catInfo: { flex: 1 },
  catName: { fontSize: 14, fontWeight: '600' },
  defaultBadge: { fontSize: 10, marginTop: 2 },
  colorDot: { width: 10, height: 10, borderRadius: 5 },
  editBtn: { padding: 4 },
  // Modal
  modalOverlay: { flex: 1 },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    maxHeight: '90%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 20 },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 14,
  },
  previewBubble: {
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewName: { fontSize: 18, fontWeight: '600', flex: 1 },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 8,
    marginTop: 16,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  iconModeTabs: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
    marginBottom: 12,
  },
  iconModeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 8,
  },
  iconModeTabLabel: { fontSize: 12, fontWeight: '600' },
  emojiInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  emojiInputPreview: { fontSize: 32, minWidth: 40, textAlign: 'center' },
  emojiInputField: { flex: 1, fontSize: 22 },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  emojiCell: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  colorCell: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorCellSelected: {
    borderWidth: 2.5,
    borderColor: '#fff',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  cancelBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelBtnText: { fontSize: 15, fontWeight: '600' },
  saveBtn: {
    flex: 2,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: Colors.primary,
  },
  saveBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
