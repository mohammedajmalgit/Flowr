import React, { useState } from 'react';
import {
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerChangeEvent,
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Colors, useTheme } from '../theme';
import { CalendarDays, X } from 'lucide-react-native';

interface DatePickerFieldProps {
  value: Date | null;
  onChange: (date: Date | null) => void;
  minDate?: Date;
  maxDate?: Date;
  /** When true, a "Clear" button is shown to set value back to null */
  nullable?: boolean;
  placeholder?: string;
}

function fmt(d: Date): string {
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function DatePickerField({
  value,
  onChange,
  minDate,
  maxDate,
  nullable = false,
  placeholder = 'Select date',
}: DatePickerFieldProps) {
  const t = useTheme();
  const [show, setShow] = useState(false);
  // iOS needs a local temp value before confirming
  const [tempDate, setTempDate] = useState<Date>(value ?? new Date());

  const handleOpen = () => {
    setTempDate(value ?? new Date());
    setShow(true);
  };

  // iOS: fires continuously as user spins the wheel
  const handleIOSChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (selected) setTempDate(selected);
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.row, { backgroundColor: t.surface, borderColor: t.border }]}
        onPress={handleOpen}
        activeOpacity={0.7}
      >
        <Text style={[styles.value, { color: value ? t.text : t.textMuted }]}>
          {value ? fmt(value) : placeholder}
        </Text>
        {nullable && value ? (
          <TouchableOpacity
            onPress={() => onChange(null)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <X color={t.textMuted} size={16} />
          </TouchableOpacity>
        ) : (
          <CalendarDays color={Colors.primary} size={18} />
        )}
      </TouchableOpacity>

      {/* Android: show as dialog — uses new onValueChange / onDismiss API */}
      {Platform.OS === 'android' && show && (
        <DateTimePicker
          value={value ?? new Date()}
          mode="date"
          display="default"
          onValueChange={(_event: DateTimePickerChangeEvent, selected: Date) => {
            setShow(false);
            onChange(selected);
          }}
          onDismiss={() => setShow(false)}
          minimumDate={minDate}
          maximumDate={maxDate}
        />
      )}

      {/* iOS: bottom sheet spinner */}
      {Platform.OS === 'ios' && (
        <Modal visible={show} transparent animationType="fade" onRequestClose={() => setShow(false)}>
          <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setShow(false)} />
          <View style={[styles.iosSheet, { backgroundColor: t.card }]}>
            <View style={[styles.iosHeader, { borderBottomColor: t.border }]}>
              {nullable ? (
                <TouchableOpacity onPress={() => { onChange(null); setShow(false); }}>
                  <Text style={[styles.iosBtn, { color: Colors.expense }]}>Clear</Text>
                </TouchableOpacity>
              ) : <View style={{ width: 60 }} />}
              <Text style={[styles.iosTitle, { color: t.text }]}>Select Date</Text>
              <TouchableOpacity onPress={() => { onChange(tempDate); setShow(false); }}>
                <Text style={[styles.iosBtn, { color: Colors.primary }]}>Done</Text>
              </TouchableOpacity>
            </View>
            <DateTimePicker
              value={tempDate}
              mode="date"
              display="spinner"
              onChange={handleIOSChange}
              minimumDate={minDate}
              maximumDate={maxDate}
              style={{ height: 216 }}
            />
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 16,
  },
  value: { fontSize: 15 },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  iosSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingBottom: 34,
  },
  iosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iosTitle: { fontSize: 16, fontWeight: '600' },
  iosBtn: { fontSize: 15, fontWeight: '500' },
});
