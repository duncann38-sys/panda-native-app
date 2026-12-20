import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useVenueCardDesign } from '@/hooks/useVenueCardDesign';

export type StaySearchInput = { checkin: string; checkout: string; adults: number };

type StaySearchPanelProps = {
  locationLabel: string;
  loading: boolean;
  message?: string | null;
  fallbackUrl?: string | null;
  onSearch: (input: StaySearchInput) => void;
  onOpenFallback?: () => void;
};

type PickerTarget = 'checkin' | 'checkout' | null;

function addDays(value: Date, days: number) {
  const result = new Date(value);
  result.setDate(result.getDate() + days);
  return result;
}

function toIsoDate(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function dateLabel(value: Date) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' }).format(value);
}

export function StaySearchPanel({ locationLabel, loading, message, fallbackUrl, onSearch, onOpenFallback }: StaySearchPanelProps) {
  const colors = useColors();
  const { cardColors, fonts } = useVenueCardDesign();
  const [checkin, setCheckin] = useState(() => addDays(new Date(), 1));
  const [checkout, setCheckout] = useState(() => addDays(new Date(), 2));
  const [adults, setAdults] = useState(2);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const pickerValue = pickerTarget === 'checkout' ? checkout : checkin;
  const pickerMinimum = pickerTarget === 'checkout' ? addDays(checkin, 1) : new Date();

  const handleDateChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setPickerTarget(null);
    if (!selected || !pickerTarget) return;
    if (pickerTarget === 'checkin') {
      setCheckin(selected);
      if (selected >= checkout) setCheckout(addDays(selected, 1));
      return;
    }
    if (selected > checkin) setCheckout(selected);
  };

  const submit = () => onSearch({ checkin: toIsoDate(checkin), checkout: toIsoDate(checkout), adults });

  return (
    <View testID="stay-search-panel" style={[styles.panel, { backgroundColor: cardColors.surface, borderColor: cardColors.border, shadowColor: cardColors.ink }]}>
      <View style={styles.heading}>
        <View style={[styles.headingIcon, { backgroundColor: colors.mint100 }]}>
          <Ionicons name="bed-outline" size={18} color={colors.green800} />
        </View>
        <View style={styles.headingCopy}>
          <Text style={[styles.title, { color: cardColors.ink, fontFamily: fonts.bold }]}>Find your stay</Text>
          <Text numberOfLines={1} style={[styles.location, { color: cardColors.muted, fontFamily: fonts.medium }]}>Near {locationLabel || 'your location'}</Text>
        </View>
        <Ionicons name="sparkles-outline" size={17} color={colors.gold} />
      </View>

      <View style={styles.dateRow}>
        <Pressable testID="stay-checkin" accessibilityRole="button" accessibilityLabel={'Check in ' + dateLabel(checkin)} onPress={() => setPickerTarget('checkin')} style={[styles.dateField, { backgroundColor: cardColors.soft }]}>
          <Text style={[styles.fieldLabel, { color: cardColors.muted, fontFamily: fonts.bold }]}>CHECK IN</Text>
          <Text numberOfLines={1} style={[styles.fieldValue, { color: cardColors.ink, fontFamily: fonts.bold }]}>{dateLabel(checkin)}</Text>
        </Pressable>
        <View style={styles.dateArrow}><Ionicons name="arrow-forward" size={15} color={colors.green800} /></View>
        <Pressable testID="stay-checkout" accessibilityRole="button" accessibilityLabel={'Check out ' + dateLabel(checkout)} onPress={() => setPickerTarget('checkout')} style={[styles.dateField, { backgroundColor: cardColors.soft }]}>
          <Text style={[styles.fieldLabel, { color: cardColors.muted, fontFamily: fonts.bold }]}>CHECK OUT</Text>
          <Text numberOfLines={1} style={[styles.fieldValue, { color: cardColors.ink, fontFamily: fonts.bold }]}>{dateLabel(checkout)}</Text>
        </Pressable>
      </View>

      <View style={styles.bottomRow}>
        <View style={styles.guestControl}>
          <View>
            <Text style={[styles.fieldLabel, { color: cardColors.muted, fontFamily: fonts.bold }]}>GUESTS</Text>
            <Text style={[styles.guestValue, { color: cardColors.ink, fontFamily: fonts.bold }]}>{adults} {adults === 1 ? 'adult' : 'adults'}</Text>
          </View>
          <Pressable testID="stay-guests-decrease" accessibilityRole="button" accessibilityLabel="Remove one adult" disabled={adults <= 1} onPress={() => setAdults(value => Math.max(1, value - 1))} style={styles.stepperButton}>
            <Ionicons name="remove" size={18} color={adults <= 1 ? colors.mutedForeground : colors.green800} />
          </Pressable>
          <Pressable testID="stay-guests-increase" accessibilityRole="button" accessibilityLabel="Add one adult" disabled={adults >= 8} onPress={() => setAdults(value => Math.min(8, value + 1))} style={styles.stepperButton}>
            <Ionicons name="add" size={18} color={adults >= 8 ? colors.mutedForeground : colors.green800} />
          </Pressable>
        </View>
        <Pressable testID="stay-search" accessibilityRole="button" accessibilityLabel="Search stays for these dates" disabled={loading} onPress={submit} style={({ pressed }) => [styles.searchButton, { backgroundColor: colors.green800 }, pressed && styles.pressed, loading && styles.disabled]}>
          {loading ? <ActivityIndicator size="small" color={colors.background} /> : <Ionicons name="search" size={16} color={colors.background} />}
          <Text style={[styles.searchText, { color: colors.background, fontFamily: fonts.bold }]}>{loading ? 'Searching' : 'Search stays'}</Text>
        </Pressable>
      </View>

      <View style={styles.footer}>
        <Ionicons name="shield-checkmark-outline" size={13} color={colors.green800} />
        <Text style={[styles.footerText, { color: cardColors.muted, fontFamily: fonts.medium }]}>Search in Panda · checkout with Expedia</Text>
      </View>
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.message, { color: cardColors.muted, fontFamily: fonts.medium }]}>{message}</Text> : null}
      {fallbackUrl ? (
        <Pressable testID="stay-expedia-fallback" accessibilityRole="button" onPress={onOpenFallback} style={({ pressed }) => [styles.fallbackButton, { borderColor: cardColors.border }, pressed && styles.pressed]}>
          <Text style={[styles.fallbackText, { color: colors.green800, fontFamily: fonts.bold }]}>Check dates on Expedia</Text>
          <Ionicons name="open-outline" size={14} color={colors.green800} />
        </Pressable>
      ) : null}

      {Platform.OS === 'android' && pickerTarget ? (
        <DateTimePicker value={pickerValue} mode="date" display="default" minimumDate={pickerMinimum} onChange={handleDateChange} />
      ) : null}
      {Platform.OS === 'ios' ? (
        <Modal transparent animationType="slide" visible={pickerTarget !== null} onRequestClose={() => setPickerTarget(null)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setPickerTarget(null)}>
            <Pressable style={[styles.dateSheet, { backgroundColor: cardColors.surface }]} onPress={event => event.stopPropagation()}>
              <View style={styles.sheetHeading}>
                <Text style={[styles.sheetTitle, { color: cardColors.ink, fontFamily: fonts.bold }]}>{pickerTarget === 'checkout' ? 'Choose check-out' : 'Choose check-in'}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Done choosing date" onPress={() => setPickerTarget(null)} style={styles.doneButton}>
                  <Ionicons name="checkmark" size={20} color={colors.green800} />
                </Pressable>
              </View>
              {pickerTarget ? <DateTimePicker value={pickerValue} mode="date" display="spinner" minimumDate={pickerMinimum} onChange={handleDateChange} /> : null}
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: 21, borderWidth: 1, elevation: 3, gap: 12, marginBottom: 12, padding: 13, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.07, shadowRadius: 10 },
  heading: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  headingIcon: { alignItems: 'center', borderRadius: 13, height: 38, justifyContent: 'center', width: 38 },
  headingCopy: { flex: 1, gap: 2, minWidth: 0 },
  title: { fontSize: 16 },
  location: { fontSize: 11 },
  dateRow: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  dateField: { borderRadius: 13, flex: 1, gap: 5, minHeight: 58, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8 },
  fieldLabel: { fontSize: 8, letterSpacing: 1.1 },
  fieldValue: { fontSize: 12 },
  dateArrow: { alignItems: 'center', width: 16 },
  bottomRow: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  guestControl: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 7 },
  guestValue: { fontSize: 12, marginTop: 3 },
  stepperButton: { alignItems: 'center', height: 35, justifyContent: 'center', width: 30 },
  searchButton: { alignItems: 'center', borderRadius: 13, flexDirection: 'row', gap: 7, justifyContent: 'center', minHeight: 43, paddingHorizontal: 13 },
  searchText: { fontSize: 12 },
  footer: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  footerText: { fontSize: 10 },
  message: { fontSize: 10.5, lineHeight: 15 },
  fallbackButton: { alignItems: 'center', alignSelf: 'flex-start', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 6, paddingHorizontal: 11, paddingVertical: 7 },
  fallbackText: { fontSize: 10.5 },
  modalBackdrop: { backgroundColor: 'rgba(0,0,0,0.35)', flex: 1, justifyContent: 'flex-end' },
  dateSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 24, paddingHorizontal: 18, paddingTop: 14 },
  sheetHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 16 },
  doneButton: { alignItems: 'center', height: 40, justifyContent: 'center', width: 40 },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.65 },
});
