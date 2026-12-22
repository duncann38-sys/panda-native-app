import React, { useEffect, useRef, useState } from 'react';
    import { ActivityIndicator, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
    import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
    import { Ionicons } from '@expo/vector-icons';
    import { PANDA_RUNTIME_API } from '@/constants/services';
    import { useColors } from '@/hooks/useColors';
    import { createPlannerLocationSessionToken, parsePlannerLocationSelection, parsePlannerLocationSuggestions, plannerLocationRequestUrl, type PlannerLocationCoordinates, type PlannerLocationSelection, type PlannerLocationSuggestion } from '@/utils/planner-location-search';

    export type StaySearchInput = {
      checkin: string;
      checkout: string;
      adults: number;
      location?: string;
      latitude?: number;
      longitude?: number;
      countryCode?: string;
    };

    type StaySearchLocation = PlannerLocationCoordinates & { name: string; countryCode?: string };

    type StaySearchPanelProps = {
      locationLabel: string;
      initialSearchLocation?: string;
      currentCoordinates?: PlannerLocationCoordinates | null;
      currentCountryCode?: string;
      onLocationChange?: (location: string) => void;
      onSearchContextChange?: (search: StaySearchInput) => void;
      loading: boolean;
      message: string | null;
      fallbackUrl: string | null;
      onSearch: (search: StaySearchInput) => void;
      onOpenFallback: () => void;
    };

    function toDateInput(date: Date) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return year + '-' + month + '-' + day;
    }

    function fromDateInput(value: string) {
      const [year, month, day] = value.split('-').map(Number);
      return new Date(year, month - 1, day);
    }

    function formatDate(value: string) {
      return fromDateInput(value).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    }

    function initialDates() {
      const checkin = new Date();
      checkin.setDate(checkin.getDate() + 1);
      const checkout = new Date(checkin);
      checkout.setDate(checkout.getDate() + 1);
      return { checkin: toDateInput(checkin), checkout: toDateInput(checkout) };
    }

    export function StaySearchPanel({
      locationLabel,
      initialSearchLocation = '',
      currentCoordinates = null,
      currentCountryCode = 'GB',
      onLocationChange,
      onSearchContextChange,
      loading,
      message,
      fallbackUrl,
      onSearch,
      onOpenFallback,
    }: StaySearchPanelProps) {
      const colors = useColors();
      const dates = useRef(initialDates());
      const [checkin, setCheckin] = useState(dates.current.checkin);
      const [checkout, setCheckout] = useState(dates.current.checkout);
      const [adults, setAdults] = useState(2);
      const [picker, setPicker] = useState<'checkin' | 'checkout' | null>(null);
      const [locationQuery, setLocationQuery] = useState(initialSearchLocation || locationLabel);
      const [locationFocused, setLocationFocused] = useState(false);
      const [locationSelected, setLocationSelected] = useState<PlannerLocationSelection | null>(null);
      const [suggestions, setSuggestions] = useState<PlannerLocationSuggestion[]>([]);
      const [locationSearchState, setLocationSearchState] = useState<'idle' | 'loading' | 'error'>('idle');
      const [locationError, setLocationError] = useState('');
      const [resolvingSearch, setResolvingSearch] = useState(false);
      const [sessionToken, setSessionToken] = useState(() => createPlannerLocationSessionToken());
      const locationEdited = useRef(false);

      useEffect(() => {
        if (!locationEdited.current) setLocationQuery(initialSearchLocation || locationLabel);
      }, [initialSearchLocation, locationLabel]);


      useEffect(() => {
        const input = locationQuery.trim();
        if (!locationFocused || input.length < 3 || input.toLowerCase() === locationLabel.trim().toLowerCase()) {
          setSuggestions([]);
          setLocationSearchState('idle');
          return;
        }
        let active = true;
        const controller = new AbortController();
        const timer = setTimeout(() => {
          setLocationSearchState('loading');
          void fetch(plannerLocationRequestUrl(PANDA_RUNTIME_API, {
            input,
            sessionToken,
            global: true,
          }), { headers: { Accept: 'application/json' }, signal: controller.signal })
            .then(async response => {
              if (!response.ok) throw new Error('Location suggestions are unavailable');
              return parsePlannerLocationSuggestions(await response.json());
            })
            .then(items => {
              if (!active) return;
              setSuggestions(items);
              setLocationSearchState('idle');
            })
            .catch(() => {
              if (!active) return;
              setSuggestions([]);
              setLocationSearchState('error');
            });
        }, 250);
        return () => {
          active = false;
          clearTimeout(timer);
          controller.abort();
        };
      }, [locationFocused, locationLabel, locationQuery, sessionToken]);

      const fetchSelection = async (options: { placeId?: string; input?: string; geocode?: boolean }) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        try {
          const response = await fetch(plannerLocationRequestUrl(PANDA_RUNTIME_API, {
            ...options,
            sessionToken,
            global: true,
          }), { headers: { Accept: 'application/json' }, signal: controller.signal });
          if (!response.ok) throw new Error('Location could not be found');
          const selection = parsePlannerLocationSelection(await response.json());
          if (!selection) throw new Error('Location could not be found');
          return selection;
        } finally {
          clearTimeout(timer);
        }
      };

      const chooseSuggestion = async (suggestion: PlannerLocationSuggestion) => {
        setLocationError('');
        setLocationSearchState('loading');
        try {
          const selected = await fetchSelection({ placeId: suggestion.placeId });
          locationEdited.current = true;
          setLocationSelected(selected);
          setLocationQuery(selected.name);
          setSuggestions([]);
          setLocationFocused(false);
          setLocationSearchState('idle');
          setSessionToken(createPlannerLocationSessionToken());
          onLocationChange?.(selected.name);
          onSearchContextChange?.({ checkin, checkout, adults, location: selected.name });
          Keyboard.dismiss();
        } catch {
          setLocationSearchState('error');
          setLocationError('Could not load that place. Choose another suggestion.');
        }
      };

      const resolveLocation = async (): Promise<StaySearchLocation | null> => {
        const query = locationQuery.trim();
        const isCurrentLocation = !query || query.toLowerCase() === locationLabel.trim().toLowerCase();
        if (isCurrentLocation) {
          if (!currentCoordinates) {
            setLocationError('Turn on phone location or enter a city.');
            return null;
          }
          return {
            ...currentCoordinates,
            name: locationLabel.trim() || 'Current location',
            countryCode: currentCountryCode,
          };
        }
        if (locationSelected && locationSelected.name.trim().toLowerCase() === query.toLowerCase()) {
          return { ...locationSelected, countryCode: locationSelected.countryCode || currentCountryCode };
        }
        if (query.length < 2) {
          setLocationError('Enter a city, area or postcode.');
          return null;
        }
        setLocationSearchState('loading');
        try {
          const selected = await fetchSelection({ input: query, geocode: true });
          locationEdited.current = true;
          setLocationSelected(selected);
          setLocationQuery(selected.name);
          onLocationChange?.(selected.name);
          onSearchContextChange?.({ checkin, checkout, adults, location: selected.name });
          setSessionToken(createPlannerLocationSessionToken());
          setLocationSearchState('idle');
          return { ...selected, countryCode: selected.countryCode || currentCountryCode };
        } catch {
          setLocationSearchState('error');
          setLocationError('Could not find that location. Choose a suggestion or try a postcode.');
          return null;
        }
      };

      const handleSearch = async () => {
        if (loading || resolvingSearch) return;
        setLocationError('');
        setResolvingSearch(true);
        try {
          const location = await resolveLocation();
          if (!location) return;
          setLocationFocused(false);
          Keyboard.dismiss();
          onSearchContextChange?.({ checkin, checkout, adults, location: location.name });
          onSearch({
            checkin,
            checkout,
            adults,
            location: location.name,
            latitude: location.latitude,
            longitude: location.longitude,
            countryCode: location.countryCode || currentCountryCode,
          });
        } finally {
          setResolvingSearch(false);
        }
      };

      const changeDate = (_event: DateTimePickerEvent, selected?: Date) => {
        if (!selected) {
          setPicker(null);
          return;
        }
        const value = toDateInput(selected);
        let nextCheckin = checkin;
        let nextCheckout = checkout;
        if (picker === 'checkin') {
          nextCheckin = value;
          setCheckin(value);
          if (value >= checkout) {
            const nextDate = new Date(selected);
            nextDate.setDate(nextDate.getDate() + 1);
            nextCheckout = toDateInput(nextDate);
            setCheckout(nextCheckout);
          }
        } else {
          nextCheckout = value;
          setCheckout(value);
        }
        onSearchContextChange?.({ checkin: nextCheckin, checkout: nextCheckout, adults, location: locationQuery.trim() });
        setPicker(null);
      };

      const clearLocation = () => {
        locationEdited.current = true;
        setLocationQuery('');
        setLocationSelected(null);
        setSuggestions([]);
        setLocationFocused(false);
        setLocationError('');
        onLocationChange?.('');
        onSearchContextChange?.({ checkin, checkout, adults, location: '' });
        Keyboard.dismiss();
      };

      const locationPlaceholder = locationLabel ? 'Current: ' + locationLabel : 'Current phone location';
      const busy = loading || resolvingSearch;

      return (
        <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.shadow }]}>
          <View style={styles.heading}>
            <View style={[styles.headingIcon, { backgroundColor: colors.green100 }]}>
              <Ionicons name="bed-outline" size={17} color={colors.green700} />
            </View>
            <View style={styles.headingCopy}>
              <Text style={[styles.title, { color: colors.ink }]}>Find your stay</Text>
              <View style={styles.locationWrap}>
                <View style={[styles.locationInput, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Ionicons name="location-outline" size={13} color={colors.green700} />
                  <TextInput
                    testID="stay-location-input"
                    value={locationQuery}
                    onChangeText={value => {
                      locationEdited.current = true;
                      setLocationQuery(value);
                      setLocationSelected(null);
                      setLocationError('');
                      onLocationChange?.(value);
                      onSearchContextChange?.({ checkin, checkout, adults, location: value.trim() });
                    }}
                    onFocus={() => setLocationFocused(true)}
                    placeholder={locationPlaceholder}
                    placeholderTextColor={colors.muted}
                    autoCapitalize="words"
                    autoCorrect={false}
                    returnKeyType="search"
                    onSubmitEditing={() => { void handleSearch(); }}
                    accessibilityLabel="Search stays by city, area or postcode"
                    style={[styles.locationText, { color: colors.ink }]}
                  />
                  {locationSearchState === 'loading' ? <ActivityIndicator size="small" color={colors.green700} /> : null}
                  {locationQuery ? (
                    <Pressable onPress={clearLocation} accessibilityRole="button" accessibilityLabel="Use current phone location" hitSlop={8}>
                      <Ionicons name="close-circle" size={15} color={colors.muted} />
                    </Pressable>
                  ) : null}
                </View>
                {locationFocused && suggestions.length ? (
                  <View style={[styles.suggestions, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    {suggestions.map(suggestion => (
                      <Pressable
                        key={suggestion.placeId}
                        onPress={() => { void chooseSuggestion(suggestion); }}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.suggestionRow, pressed && { opacity: 0.7 }]}
                      >
                        <Ionicons name="location-outline" size={14} color={colors.green700} />
                        <View style={styles.suggestionCopy}>
                          <Text numberOfLines={1} style={[styles.suggestionPrimary, { color: colors.ink }]}>{suggestion.primaryText}</Text>
                          {suggestion.secondaryText ? <Text numberOfLines={1} style={[styles.suggestionSecondary, { color: colors.muted }]}>{suggestion.secondaryText}</Text> : null}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
              {locationError ? <Text style={[styles.locationError, { color: colors.muted }]}>{locationError}</Text> : null}
            </View>
            <Ionicons name="sparkles-outline" size={17} color={colors.gold700} />
          </View>

          <View style={styles.dateRow}>
            <Pressable style={[styles.dateField, { backgroundColor: colors.green50 }]} onPress={() => setPicker('checkin')} accessibilityRole="button" accessibilityLabel="Choose check in date">
              <Text style={[styles.fieldLabel, { color: colors.goldDeep }]}>CHECK IN</Text>
              <Text style={[styles.fieldValue, { color: colors.ink }]}>{formatDate(checkin)}</Text>
            </Pressable>
            <Ionicons name="arrow-forward" size={14} color={colors.green700} />
            <Pressable style={[styles.dateField, { backgroundColor: colors.green50 }]} onPress={() => setPicker('checkout')} accessibilityRole="button" accessibilityLabel="Choose check out date">
              <Text style={[styles.fieldLabel, { color: colors.goldDeep }]}>CHECK OUT</Text>
              <Text style={[styles.fieldValue, { color: colors.ink }]}>{formatDate(checkout)}</Text>
            </Pressable>
          </View>

          <View style={styles.bottomRow}>
            <View style={styles.guests}>
              <Text style={[styles.fieldLabel, { color: colors.goldDeep }]}>GUESTS</Text>
              <View style={styles.guestControls}>
                <Text style={[styles.fieldValue, { color: colors.ink }]}>{adults} adults</Text>
                <Pressable onPress={() => { const next = Math.max(1, adults - 1); setAdults(next); onSearchContextChange?.({ checkin, checkout, adults: next, location: locationQuery.trim() }); }} accessibilityRole="button" accessibilityLabel="Remove adult guest">
                  <Ionicons name="remove" size={19} color={colors.ink} />
                </Pressable>
                <Pressable onPress={() => { const next = Math.min(8, adults + 1); setAdults(next); onSearchContextChange?.({ checkin, checkout, adults: next, location: locationQuery.trim() }); }} accessibilityRole="button" accessibilityLabel="Add adult guest">
                  <Ionicons name="add" size={19} color={colors.ink} />
                </Pressable>
              </View>
            </View>
            <Pressable
              testID="search-stays-button"
              accessibilityRole="button"
              accessibilityLabel="Search stays"
              disabled={busy}
              onPress={() => { void handleSearch(); }}
              style={({ pressed }) => [styles.searchButton, { backgroundColor: colors.green700 }, pressed && styles.pressed, busy && styles.disabled]}
            >
              {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="search" size={15} color="#FFFFFF" />}
              <Text style={styles.searchText}>{resolvingSearch ? 'Finding place' : loading ? 'Searching' : 'Search stays'}</Text>
            </Pressable>
          </View>

          <View style={styles.footer}>
            <Ionicons name="shield-checkmark-outline" size={13} color={colors.goldDeep} />
            <Text style={[styles.footerText, { color: colors.goldDeep }]}>Search in Panda · checkout with Expedia</Text>
          </View>
          {message ? <Text style={[styles.message, { color: colors.ink }]}>{message}</Text> : null}
          {message && fallbackUrl ? (
            <Pressable onPress={onOpenFallback} accessibilityRole="button" style={[styles.fallbackButton, { borderColor: colors.goldLine }]}>
              <Text style={[styles.fallbackText, { color: colors.goldDeep }]}>Check dates on Expedia</Text>
              <Ionicons name="open-outline" size={14} color={colors.goldDeep} />
            </Pressable>
          ) : null}
          {picker ? (
            <DateTimePicker
              value={fromDateInput(picker === 'checkin' ? checkin : checkout)}
              mode="date"
              minimumDate={picker === 'checkout' ? fromDateInput(checkin) : new Date()}
              onChange={changeDate}
            />
          ) : null}
        </View>
      );
    }

    const styles = {
      panel: { alignSelf: 'stretch' as const, borderRadius: 19, borderWidth: 1, elevation: 3, gap: 8, marginBottom: 8, padding: 10, shadowOpacity: 0.1, shadowRadius: 8 },
      heading: { alignItems: 'center' as const, flexDirection: 'row' as const, gap: 9 },
      headingIcon: { alignItems: 'center' as const, borderRadius: 12, height: 34, justifyContent: 'center' as const, width: 34 },
      headingCopy: { flex: 1, gap: 3, minWidth: 0 },
      title: { fontFamily: 'Inter_700Bold', fontSize: 14 },
      locationWrap: { position: 'relative' as const, zIndex: 5 },
      locationInput: { alignItems: 'center' as const, borderRadius: 10, borderWidth: 1, flexDirection: 'row' as const, gap: 5, height: 31, paddingHorizontal: 7 },
      locationText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, minWidth: 0, paddingVertical: 0 },
      suggestions: { borderRadius: 11, borderWidth: 1, elevation: 8, left: 0, position: 'absolute' as const, right: 0, top: 34, zIndex: 20 },
      suggestionRow: { alignItems: 'center' as const, flexDirection: 'row' as const, gap: 7, minHeight: 38, paddingHorizontal: 9, paddingVertical: 6 },
      suggestionCopy: { flex: 1, gap: 1, minWidth: 0 },
      suggestionPrimary: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
      suggestionSecondary: { fontFamily: 'Inter_400Regular', fontSize: 9 },
      locationError: { fontFamily: 'Inter_500Medium', fontSize: 9 },
      dateRow: { alignItems: 'center' as const, flexDirection: 'row' as const, gap: 6 },
      dateField: { borderRadius: 13, flex: 1, gap: 2, minHeight: 46, justifyContent: 'center' as const, paddingHorizontal: 9, paddingVertical: 6 },
      fieldLabel: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.05 },
      fieldValue: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
      bottomRow: { alignItems: 'center' as const, flexDirection: 'row' as const, justifyContent: 'space-between' as const, minHeight: 38 },
      guests: { gap: 2 },
      guestControls: { alignItems: 'center' as const, flexDirection: 'row' as const, gap: 9 },
      searchButton: { alignItems: 'center' as const, borderRadius: 13, flexDirection: 'row' as const, gap: 6, justifyContent: 'center' as const, minHeight: 37, paddingHorizontal: 11 },
      searchText: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 11 },
      disabled: { opacity: 0.7 },
      pressed: { opacity: 0.82 },
      footer: { alignItems: 'center' as const, flexDirection: 'row' as const, gap: 5, marginTop: 1 },
      footerText: { fontFamily: 'Inter_500Medium', fontSize: 9 },
      message: { fontFamily: 'Inter_500Medium', fontSize: 10, lineHeight: 14 },
      fallbackButton: { alignItems: 'center' as const, borderRadius: 10, borderWidth: 1, flexDirection: 'row' as const, justifyContent: 'space-between' as const, paddingHorizontal: 10, paddingVertical: 7 },
      fallbackText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    };