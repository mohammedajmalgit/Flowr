import React, { useState } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTheme, Colors } from '../theme';

type TxType = 'expense' | 'income' | 'transfer';

const EXPENSE_CATEGORIES = [
  { id: 'food', label: 'Food', emoji: '🍔' },
  { id: 'transport', label: 'Transport', emoji: '🚗' },
  { id: 'shopping', label: 'Shopping', emoji: '🛍️' },
  { id: 'entertainment', label: 'Entertainment', emoji: '🎬' },
  { id: 'health', label: 'Health', emoji: '💊' },
  { id: 'bills', label: 'Bills', emoji: '📄' },
  { id: 'education', label: 'Education', emoji: '📚' },
  { id: 'other', label: 'Other', emoji: '✦' },
];

const INCOME_CATEGORIES = [
  { id: 'salary', label: 'Salary', emoji: '💼' },
  { id: 'freelance', label: 'Freelance', emoji: '💻' },
  { id: 'investment', label: 'Investment', emoji: '📈' },
  { id: 'gift', label: 'Gift', emoji: '🎁' },
  { id: 'other', label: 'Other', emoji: '✦' },
];

const ACCOUNTS = [
  { id: 'hdfc', label: 'HDFC Savings', emoji: '🏦' },
  { id: 'cash', label: 'Cash', emoji: '💵' },
  { id: 'phonepe', label: 'PhonePe', emoji: '📱' },
  { id: 'axis', label: 'Axis Credit', emoji: '💳' },
];

const CALC_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'];

export default function AddTransactionScreen() {
  const t = useTheme();
  const navigation = useNavigation();
  const [type, setType] = useState<TxType>('expense');
  const [amount, setAmount] = useState('0');
  const [category, setCategory] = useState('');
  const [account, setAccount] = useState('hdfc');
  const [notes, setNotes] = useState('');
  const [showCalc, setShowCalc] = useState(false);

  const categories = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  const accentColor = type === 'income' ? Colors.income : Colors.expense;

  function handleCalcKey(key: string) {
    if (key === '⌫') {
      setAmount((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
    } else if (key === '.' && amount.includes('.')) {
      return;
    } else {
      setAmount((prev) => (prev === '0' ? key : prev + key));
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]} edges={['top']}>
      <StatusBar barStyle={t.isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={[styles.cancelBtn, { color: t.textSecondary }]}>Cancel</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: t.text }]}>Add</Text>
        <TouchableOpacity>
          <Text style={[styles.saveBtn, { color: Colors.primary }]}>Save</Text>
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
            onPress={() => setType(tp)}
          >
            <Text
              style={[
                styles.typeLabel,
                { color: type === tp ? '#fff' : t.textSecondary },
              ]}
            >
              {tp.charAt(0).toUpperCase() + tp.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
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

          {/* Category */}
          {type !== 'transfer' && (
            <>
              <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
                {categories.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.catChip,
                      {
                        backgroundColor: category === cat.id ? Colors.primaryDim : t.card,
                        borderColor: category === cat.id ? Colors.primary : t.border,
                      },
                    ]}
                    onPress={() => setCategory(cat.id)}
                  >
                    <Text style={{ fontSize: 20, marginBottom: 4 }}>{cat.emoji}</Text>
                    <Text
                      style={[
                        styles.catLabel,
                        { color: category === cat.id ? Colors.primary : t.textSecondary },
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </>
          )}

          {/* Account */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Account</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
            {ACCOUNTS.map((acc) => (
              <TouchableOpacity
                key={acc.id}
                style={[
                  styles.accChip,
                  {
                    backgroundColor: account === acc.id ? Colors.primaryDim : t.card,
                    borderColor: account === acc.id ? Colors.primary : t.border,
                  },
                ]}
                onPress={() => setAccount(acc.id)}
              >
                <Text style={{ fontSize: 18, marginRight: 6 }}>{acc.emoji}</Text>
                <Text
                  style={[
                    styles.accLabel,
                    { color: account === acc.id ? Colors.primary : t.textSecondary },
                  ]}
                >
                  {acc.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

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

          {/* Date */}
          <View style={[styles.dateRow, { backgroundColor: t.card, borderColor: t.border }]}>
            <Text style={[styles.dateLabel, { color: t.textSecondary }]}>Date</Text>
            <Text style={[styles.dateValue, { color: t.text }]}>Today, Jun 7</Text>
          </View>

          {/* Tags */}
          <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Tags</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: t.card, borderColor: t.border, color: t.text }]}
            placeholder="#work  #travel  #home…"
            placeholderTextColor={t.textMuted}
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
  cancelBtn: { fontSize: 16 },
  title: { fontSize: 17, fontWeight: '600' },
  saveBtn: { fontSize: 16, fontWeight: '600' },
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
  fieldLabel: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 },
  catScroll: { marginHorizontal: -20, paddingHorizontal: 20, marginBottom: 20 },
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
  notesInput: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    fontSize: 15,
    marginBottom: 12,
    minHeight: 56,
  },
  dateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 20,
  },
  dateLabel: { fontSize: 14 },
  dateValue: { fontSize: 14, fontWeight: '500' },
});
