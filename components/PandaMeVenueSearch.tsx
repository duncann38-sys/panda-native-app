import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { DiscoverVenueCard } from '@/components/DiscoverVenueCard';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { searchPandaMeVenues, type VenueSearchLocation } from '@/utils/panda-me-venue-search';

export function PandaMeVenueSearch({
  value,
  area,
  location,
  selectedVenue,
  inputRef,
  savedIds,
  children,
  onChangeText,
  onSelect,
  onToggleSaved,
  onShareVenue,
}: {
  value: string;
  area: string;
  location: VenueSearchLocation;
  selectedVenue: Venue | null;
  inputRef?: React.RefObject<TextInput | null>;
  savedIds: string[];
  children?: React.ReactNode;
  onChangeText: (value: string) => void;
  onSelect: (venue: Venue) => void;
  onToggleSaved: (venue: Venue) => void;
  onShareVenue: (venue: Venue) => void;
}) {
  const colors = useColors();
  const query = value.trim();
  const hasSelectedVenue = Boolean(
    selectedVenue && selectedVenue.name.toLocaleLowerCase() === query.toLocaleLowerCase(),
  );
  const [results, setResults] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [pageToken, setPageToken] = useState<string | undefined>();
  const [visibleResultCount, setVisibleResultCount] = useState(5);
  const searchKey = `${query}|${area.trim()}|${location?.latitude ?? ''}|${location?.longitude ?? ''}`;
  const activeSearchKey = useRef(searchKey);
  activeSearchKey.current = searchKey;

  useEffect(() => {
    if (query.length < 3 || hasSelectedVenue) {
      setResults([]);
      setPageToken(undefined);
      setError('');
      setLoading(false);
      setVisibleResultCount(5);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setResults([]);
    setPageToken(undefined);
    setError('');
    setVisibleResultCount(5);
    setLoading(true);
    const timer = setTimeout(() => {
      void searchPandaMeVenues({ query, area, location, signal: controller.signal })
        .then((page) => {
          if (!active) return;
          setResults(page.venues);
          setPageToken(page.nextPageToken);
        })
        .catch((failure: unknown) => {
          if (!active || controller.signal.aborted) return;
          setError(failure instanceof Error ? failure.message : 'Could not search venues. Try again.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 500);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, area, location?.latitude, location?.longitude, hasSelectedVenue]);

  const loadMore = async () => {
    if (!pageToken || loadingMore) return;
    const requestKey = searchKey;
    setLoadingMore(true);
    setError('');
    try {
      const page = await searchPandaMeVenues({
        query,
        area,
        location,
        pageToken,
      });
      if (activeSearchKey.current !== requestKey) return;
      setResults((current) => {
        const merged = new Map(current.map((venue) => [venue.id, venue]));
        for (const venue of page.venues) merged.set(venue.id, venue);
        return [...merged.values()];
      });
      setPageToken(page.nextPageToken);
    } catch (failure) {
      if (activeSearchKey.current === requestKey) {
        setError(failure instanceof Error ? failure.message : 'Could not load more venues.');
      }
    } finally {
      if (activeSearchKey.current === requestKey) setLoadingMore(false);
    }
  };

  const chooseVenue = (venue: Venue) => {
    onSelect(venue);
    Keyboard.dismiss();
  };

  return (
    <View>
      <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Ionicons name="search-outline" size={18} color={colors.green700} />
        <TextInput
          ref={inputRef}
          testID="plan-venue-search"
          accessibilityLabel="Search live restaurant, pub or bar venues"
          value={value}
          onChangeText={onChangeText}
          placeholder="Search restaurants, pubs or bars"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.searchInput, { color: colors.foreground }]}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => Keyboard.dismiss()}
        />
        {value.length > 0 ? (
          <Pressable
            testID="plan-venue-search-clear"
            accessibilityRole="button"
            accessibilityLabel="Clear venue search"
            hitSlop={8}
            onPress={() => onChangeText('')}
            style={styles.clearButton}
          >
            <Ionicons name="close-circle" size={19} color={colors.mutedForeground} />
          </Pressable>
        ) : null}
      </View>
      <Text style={[styles.searchHint, { color: colors.mutedForeground }]}>
        {query.length < 3
          ? 'Type at least 3 characters to search live Google venues.'
          : `Live Google venue results${area.trim() ? ` near ${area.trim()}` : ' near your location'}`}
      </Text>
      {children}

      {hasSelectedVenue && selectedVenue ? (
        <View
          testID="plan-selected-venue"
          style={[styles.selectedVenue, { backgroundColor: colors.mint100, borderColor: colors.border }]}
        >
          <Ionicons name="checkmark-circle" size={18} color={colors.green700} />
          <View style={styles.selectedCopy}>
            <Text numberOfLines={1} style={[styles.selectedName, { color: colors.green900 }]}>
              {selectedVenue.name}
            </Text>
            <Text numberOfLines={1} style={[styles.selectedAddress, { color: colors.mutedForeground }]}>
              {selectedVenue.fullAddress}
            </Text>
          </View>
          <Text style={[styles.selectedLabel, { color: colors.green800 }]}>Selected</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.statusRow}>
          <ActivityIndicator size="small" color={colors.green700} />
          <Text style={[styles.statusText, { color: colors.mutedForeground }]}>Searching live venues…</Text>
        </View>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={[styles.statusText, { color: colors.closedForeground }]}>
          {error}
        </Text>
      ) : null}
      {!loading && !error && query.length >= 3 && !hasSelectedVenue && results.length === 0 ? (
        <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
          No matching venues. Try a different name or area.
        </Text>
      ) : null}

      {results.slice(0, visibleResultCount).map((venue) => (
        <DiscoverVenueCard
          key={venue.id}
          venue={venue}
          saved={savedIds.includes(venue.id)}
          onPress={() => chooseVenue(venue)}
          onToggleSaved={() => onToggleSaved(venue)}
          onShare={() => onShareVenue(venue)}
          activitySurface="saved"
        />
      ))}

      {pageToken ? (
        <Pressable
          testID="plan-venue-load-more"
          accessibilityRole="button"
          disabled={loadingMore}
          onPress={() => {
            if (visibleResultCount < results.length) {
              setVisibleResultCount((count) => Math.min(count + 5, results.length));
            } else {
              void loadMore();
            }
          }}
          style={[styles.moreButton, { borderColor: colors.border }]}
        >
          {loadingMore ? (
            <ActivityIndicator size="small" color={colors.green700} />
          ) : (
            <Text style={[styles.moreButtonText, { color: colors.green800 }]}>
              {visibleResultCount < results.length ? 'Show more venues' : 'Load more venues'}
            </Text>
          )}
        </Pressable>
      ) : null}
      {!pageToken && visibleResultCount < results.length ? (
        <Pressable
          testID="plan-venue-show-more"
          accessibilityRole="button"
          onPress={() => setVisibleResultCount((count) => Math.min(count + 5, results.length))}
          style={[styles.moreButton, { borderColor: colors.border }]}
        >
          <Text style={[styles.moreButtonText, { color: colors.green800 }]}>Show more venues</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginTop: 9,
    minHeight: 50,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    minHeight: 48,
    paddingVertical: 10,
  },
  clearButton: { alignItems: 'center', justifyContent: 'center', minHeight: 36, width: 30 },
  searchHint: { fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15, marginTop: 5 },
  selectedVenue: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  selectedCopy: { flex: 1, minWidth: 0 },
  selectedName: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  selectedAddress: { fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 2 },
  selectedLabel: { fontFamily: 'Inter_700Bold', fontSize: 9 },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingVertical: 10 },
  statusText: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, paddingVertical: 8 },
  moreButton: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    marginBottom: 8,
    minHeight: 42,
  },
  moreButtonText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
});
