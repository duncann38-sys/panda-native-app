import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Venue } from '@/data/venues';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { useColors } from '@/hooks/useColors';
import {
  loadPlannerRouteMatrix,
  PLANNER_LEG_MAX_TRANSIT_MINUTES,
  PLANNER_LEG_MAX_UBER_MINUTES,
  PLANNER_LEG_MAX_WALK_MINUTES,
  choosePlannerItineraryLegs,
  type PlannerLegOptions,
  type PlannerRouteOrigin,
} from '@/utils/planner-route-matrix';
import { buildPlannerTransitLink, buildPlannerWalkingLink } from '@/utils/planner-transit-link';
import { buildPlannerUberLink } from '@/utils/planner-uber-link';

export type PlannerRouteLeg = {
  key: string;
  stopNumber: number;
  originName: string;
  origin: PlannerRouteOrigin;
  destination: Venue;
};

type Props = {
  visible: boolean;
  plan: Venue[];
  locationOrigin: { latitude: number; longitude: number } | null;
  locationName: string;
  initialOptions: Record<string, PlannerLegOptions | null>;
  onClose: () => void;
};

function minutes(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)} min` : null;
}

function safeCoordinates(value: PlannerRouteOrigin) {
  if (typeof value === 'string') return null;
  if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) return null;
  return value;
}

async function openExternal(url: string | null, failureTitle: string) {
  if (!url) {
    Alert.alert(failureTitle, 'This stop does not have usable route details yet.');
    return;
  }
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert(failureTitle, 'Check your connection and try again.');
  }
}

export function createPlannerRouteLegs(
  plan: Venue[],
  locationOrigin: { latitude: number; longitude: number } | null,
  locationName: string,
): PlannerRouteLeg[] {
  const legs: PlannerRouteLeg[] = [];
  if (plan[0] && locationOrigin) {
    legs.push({
      key: `${locationOrigin.latitude.toFixed(4)},${locationOrigin.longitude.toFixed(4)}|${plan[0].id}`,
      stopNumber: 1,
      originName: locationName,
      origin: locationOrigin,
      destination: plan[0],
    });
  }
  for (let index = 1; index < plan.length; index += 1) {
    const previous = plan[index - 1];
    const destination = plan[index];
    if (!Number.isFinite(previous.latitude) || !Number.isFinite(previous.longitude)) continue;
    const origin = { latitude: previous.latitude!, longitude: previous.longitude! };
    legs.push({
      key: `${origin.latitude.toFixed(4)},${origin.longitude.toFixed(4)}|${destination.id}`,
      stopNumber: index + 1,
      originName: previous.name,
      origin,
      destination,
    });
  }
  return legs;
}

export default function PlannerRouteCard({
  visible,
  plan,
  locationOrigin,
  locationName,
  initialOptions,
  onClose,
}: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const legs = useMemo(
    () => createPlannerRouteLegs(plan, locationOrigin, locationName),
    [locationName, locationOrigin?.latitude, locationOrigin?.longitude, plan],
  );
  const [optionsByLeg, setOptionsByLeg] = useState<Record<string, PlannerLegOptions | null>>(initialOptions);
  const [loadingByLeg, setLoadingByLeg] = useState<Record<string, number>>({});
  const optionsRef = useRef(optionsByLeg);
  optionsRef.current = optionsByLeg;
  const requestedModes = useRef(new Set<string>());
  const inFlightModes = useRef(new Set<string>());
  const legsKey = legs.map((leg) => leg.key).join('|');

  useEffect(() => {
    setOptionsByLeg((current) => {
      const merged = { ...current };
      for (const [key, value] of Object.entries(initialOptions)) {
        if (!value) continue;
        merged[key] = {
          walking: value.walking ?? current[key]?.walking ?? null,
          transit: value.transit ?? current[key]?.transit ?? null,
          driving: value.driving ?? current[key]?.driving ?? null,
        };
      }
      return merged;
    });
  }, [initialOptions]);

  useEffect(() => {
    if (!visible || !legs.length) return undefined;
    const controller = new AbortController();
    let active = true;
    void Promise.all(legs.flatMap((leg) => {
      const walking = optionsRef.current[leg.key]?.walking ?? initialOptions[leg.key]?.walking;
      const modes = walking == null
        ? ['walking', 'transit', 'driving'] as const
        : ['transit', 'driving'] as const;
      return modes.map(async (mode) => {
      const requestKey = `${leg.key}|${mode}`;
      if (requestedModes.current.has(requestKey) || inFlightModes.current.has(requestKey)) return;
      inFlightModes.current.add(requestKey);
      setLoadingByLeg((current) => ({ ...current, [leg.key]: (current[leg.key] ?? 0) + 1 }));
      try {
        const result = await loadPlannerRouteMatrix(
          PANDA_RUNTIME_API,
          leg.origin,
          [leg.destination.id],
          mode,
          controller.signal,
        );
        if (!active) return;
        requestedModes.current.add(requestKey);
        setOptionsByLeg((current) => ({
          ...current,
          [leg.key]: {
            walking: mode === 'walking' ? result[leg.destination.id] ?? null : current[leg.key]?.walking ?? initialOptions[leg.key]?.walking ?? null,
            transit: mode === 'transit' ? result[leg.destination.id] ?? null : current[leg.key]?.transit ?? null,
            driving: mode === 'driving' ? result[leg.destination.id] ?? null : current[leg.key]?.driving ?? null,
          },
        }));
      } catch {
        if (active) {
          setOptionsByLeg((current) => ({
            ...current,
            [leg.key]: { ...(current[leg.key] ?? initialOptions[leg.key] ?? { walking: null, transit: null, driving: null }) },
          }));
        }
      } finally {
        inFlightModes.current.delete(requestKey);
        setLoadingByLeg((current) => {
          const remaining = Math.max(0, (current[leg.key] ?? 1) - 1);
          return { ...current, [leg.key]: remaining };
        });
      }
    });
    }));
    return () => {
      active = false;
      controller.abort();
    };
  // `legsKey` covers every route origin and destination without recreating requests for new option objects.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, legsKey]);

  const totalWalk = legs.reduce((sum, leg) => {
    const value = optionsByLeg[leg.key]?.walking;
    return typeof value === 'number' && Number.isFinite(value) ? sum + value : sum;
  }, 0);
  const knownWalkCount = legs.filter((leg) => typeof optionsByLeg[leg.key]?.walking === 'number').length;
  const routeChecksPending = legs.some((leg) => (loadingByLeg[leg.key] ?? 0) > 0);
  const totalWalkSummary = routeChecksPending
    ? 'Checking route options…'
    : knownWalkCount === legs.length && legs.length
      ? `${Math.round(totalWalk)} min walk`
      : knownWalkCount
        ? `${Math.round(totalWalk)} min verified · some walks unavailable`
        : 'No verified walking route';
  const primaryOrigin = safeCoordinates(legs[0]?.origin ?? locationOrigin ?? '');

  const openUberForLeg = (leg: PlannerRouteLeg) => {
    const pickup = safeCoordinates(leg.origin);
    void openExternal(buildPlannerUberLink(leg.destination, pickup), 'Could not open Uber');
  };
  const openTransitForLeg = (leg: PlannerRouteLeg) => {
    const origin = safeCoordinates(leg.origin);
    void openExternal(origin ? buildPlannerTransitLink(origin, leg.destination) : null, 'Could not open transit directions');
  };
  const openWalkingForLeg = (leg: PlannerRouteLeg) => {
    const origin = safeCoordinates(leg.origin);
    void openExternal(origin ? buildPlannerWalkingLink(origin, leg.destination) : null, 'Could not open walking directions');
  };
  const openFullTrip = () => {
    const first = plan[0];
    if (!first) return;
    Alert.alert(
      'Continue the full trip in Uber',
      'Uber opens with Stop 1. Add the next Planner stops in Uber when you set up the ride.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Open Uber',
          onPress: () => void openExternal(buildPlannerUberLink(first, primaryOrigin), 'Could not open Uber'),
        },
      ],
    );
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={[styles.overlay, { backgroundColor: colors.overlay }]}>
        <Pressable
          accessibilityLabel="Close View Route"
          accessibilityRole="button"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.mint100,
              borderColor: colors.goldLine,
              paddingBottom: Math.max(12, insets.bottom + 8),
            },
          ]}
        >
          <View style={[styles.grip, { backgroundColor: colors.goldLine }]} />
          <View style={styles.header}>
            <Pressable
              accessibilityLabel="Back to Planner"
              accessibilityRole="button"
              testID="planner-route-back"
              onPress={onClose}
              style={[styles.backButton, { backgroundColor: colors.card }]}
            >
              <Ionicons name="arrow-back" size={18} color={colors.green800} />
              <Text style={[styles.backText, { color: colors.green800 }]}>Back to Planner</Text>
            </Pressable>
            <View style={styles.headerCopy}>
              <Text style={[styles.title, { color: colors.foreground }]}>Your route</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Walking first · transit under 25 minutes
              </Text>
            </View>
          </View>

          <View style={[styles.summary, { backgroundColor: colors.green900 }]}>
            <View style={[styles.summaryIcon, { backgroundColor: colors.honey }]}>
              <Ionicons name="walk-outline" size={21} color={colors.honeyInk} />
            </View>
            <View style={styles.summaryCopy}>
              <Text style={[styles.summaryKicker, { color: colors.mint300 }]}>TOTAL WALKING</Text>
              <Text style={[styles.summaryValue, { color: colors.primaryForeground }]}>
                {totalWalkSummary}
              </Text>
            </View>
            <View style={[styles.stopCount, { backgroundColor: colors.green800 }]}>
              <Text style={[styles.stopCountText, { color: colors.primaryForeground }]}>
                {plan.length} {plan.length === 1 ? 'stop' : 'stops'}
              </Text>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {!legs.length ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="location-outline" size={21} color={colors.green700} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Route details unavailable</Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  Choose a Google location or allow current location to see travel times.
                </Text>
              </View>
            ) : null}

            {legs.map((leg) => {
              const options = optionsByLeg[leg.key];
              const walk = minutes(options?.walking);
              const transit = typeof options?.transit === 'number'
                && options.transit <= PLANNER_LEG_MAX_TRANSIT_MINUTES
                ? minutes(options.transit) : null;
              const uber = typeof options?.driving === 'number'
                && options.driving <= PLANNER_LEG_MAX_UBER_MINUTES
                ? minutes(options.driving) : null;
              const pending = (loadingByLeg[leg.key] ?? 0) > 0;
              const recommendation = choosePlannerItineraryLegs([leg.key], optionsByLeg)[leg.key];
              const recommendedMode = pending || recommendation?.pending
                ? 'Checking route options…'
                : recommendation?.mode === 'walking'
                  ? 'Recommended: walk'
                  : recommendation?.mode === 'transit'
                    ? 'Recommended: transit'
                    : recommendation?.mode === 'driving'
                      ? 'Recommended: Uber'
                      : 'No verified route within the limits';
              return (
                <View key={leg.key} style={[styles.legCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.legHeader}>
                    <View style={[styles.stopNumber, { backgroundColor: colors.secondary }]}>
                      <Text style={[styles.stopNumberText, { color: colors.green800 }]}>
                        {String(leg.stopNumber).padStart(2, '0')}
                      </Text>
                    </View>
                    <View style={styles.legNames}>
                      <Text numberOfLines={1} style={[styles.legOrigin, { color: colors.mutedForeground }]}>{leg.originName}</Text>
                      <Text numberOfLines={1} style={[styles.legDestination, { color: colors.foreground }]}>{leg.destination.name}</Text>
                    </View>
                    <Ionicons name="arrow-forward" size={17} color={colors.goldDeep} />
                  </View>
                  <View style={styles.routeOptions}>
                    {typeof options?.walking === 'number' && options.walking <= PLANNER_LEG_MAX_WALK_MINUTES ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${walk} walking directions to ${leg.destination.name}`}
                        onPress={() => openWalkingForLeg(leg)}
                        style={[styles.routeOption, { backgroundColor: colors.secondary }]}
                      >
                        <Ionicons name="walk-outline" size={15} color={colors.green800} />
                        <Text style={[styles.routeOptionText, { color: colors.green800 }]}>{walk}</Text>
                      </Pressable>
                    ) : (
                      <View style={[styles.routeOption, { backgroundColor: colors.secondary }]}>
                        <Ionicons name="walk-outline" size={15} color={colors.green800} />
                        <Text style={[styles.routeOptionText, { color: colors.green800 }]}>
                          {walk || (pending ? 'Checking walk' : 'Walk unavailable')}
                        </Text>
                      </View>
                    )}
                    {transit ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${transit} transit directions to ${leg.destination.name}`}
                        testID={`planner-route-transit-${leg.stopNumber}`}
                        onPress={() => openTransitForLeg(leg)}
                        style={[styles.routeOption, { backgroundColor: colors.goldSoft }]}
                      >
                        <Ionicons name="train-outline" size={15} color={colors.goldDeep} />
                        <Text style={[styles.routeOptionText, { color: colors.goldDeep }]}>{transit}</Text>
                      </Pressable>
                    ) : null}
                    {uber ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Uber to stop ${leg.stopNumber}`}
                        testID={`planner-route-uber-${leg.stopNumber}`}
                        onPress={() => openUberForLeg(leg)}
                        style={[styles.routeOption, { backgroundColor: colors.green800 }]}
                      >
                        <MaterialCommunityIcons name="taxi" size={15} color={colors.primaryForeground} />
                        <Text style={[styles.routeOptionText, { color: colors.primaryForeground }]}>{uber}</Text>
                      </Pressable>
                    ) : null}
                    {pending ? <ActivityIndicator size="small" color={colors.green700} /> : null}
                  </View>
                  <Text style={[styles.recommendationText, { color: colors.mutedForeground }]}>
                    {recommendedMode}
                  </Text>
                  {typeof options?.walking === 'number' && options.walking > PLANNER_LEG_MAX_WALK_MINUTES ? (
                    <Text style={[styles.limitNote, { color: colors.goldDeep }]}>
                      This walk is over the 25-minute Planner limit.
                    </Text>
                  ) : null}
                </View>
              );
            })}

            <View style={[styles.fullTripCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <View style={styles.fullTripHeading}>
                <MaterialCommunityIcons name="taxi" size={18} color={colors.green800} />
                <Text style={[styles.fullTripTitle, { color: colors.foreground }]}>Uber options</Text>
              </View>
              <Text style={[styles.fullTripBody, { color: colors.mutedForeground }]}>
                Choose a stop, or start at Stop 1 and add the remaining stops in Uber.
              </Text>
              <View style={styles.uberStops}>
                {legs.map((leg) => (
                  <Pressable
                    key={leg.key}
                    accessibilityRole="button"
                    accessibilityLabel={`Uber to stop ${leg.stopNumber}`}
                    onPress={() => openUberForLeg(leg)}
                    style={[styles.uberStopButton, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <Text style={[styles.uberStopText, { color: colors.green800 }]}>Stop {leg.stopNumber}</Text>
                  </Pressable>
                ))}
              </View>
              {plan.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Uber for the full multi-stop trip"
                  testID="planner-route-uber-full-trip"
                  onPress={openFullTrip}
                  style={[styles.fullTripButton, { backgroundColor: colors.green900 }]}
                >
                  <MaterialCommunityIcons name="taxi" size={17} color={colors.primaryForeground} />
                  <Text style={[styles.fullTripButtonText, { color: colors.primaryForeground }]}>Full multi-stop trip</Text>
                  <Ionicons name="arrow-forward" size={15} color={colors.primaryForeground} />
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderColor: 'transparent', borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, maxHeight: '94%', paddingHorizontal: 17, paddingTop: 9 },
  grip: { alignSelf: 'center', borderRadius: 999, height: 5, marginBottom: 11, width: 44 },
  header: { alignItems: 'center', flexDirection: 'row', gap: 12, marginBottom: 13 },
  backButton: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, minHeight: 37, paddingHorizontal: 11 },
  backText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  headerCopy: { flex: 1 },
  title: { fontFamily: 'serif', fontSize: 25, letterSpacing: -0.5 },
  subtitle: { fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 3 },
  summary: { alignItems: 'center', borderRadius: 18, flexDirection: 'row', gap: 11, marginBottom: 11, padding: 12 },
  summaryIcon: { alignItems: 'center', borderRadius: 12, height: 39, justifyContent: 'center', width: 39 },
  summaryCopy: { flex: 1 },
  summaryKicker: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1 },
  summaryValue: { fontFamily: 'Inter_700Bold', fontSize: 17, marginTop: 3 },
  stopCount: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  stopCountText: { fontFamily: 'Inter_700Bold', fontSize: 9 },
  content: { gap: 10, paddingBottom: 8 },
  legCard: { borderRadius: 17, borderWidth: 1, padding: 12 },
  legHeader: { alignItems: 'center', flexDirection: 'row', gap: 9 },
  stopNumber: { alignItems: 'center', borderRadius: 999, height: 26, justifyContent: 'center', width: 26 },
  stopNumberText: { fontFamily: 'Inter_700Bold', fontSize: 8 },
  legNames: { flex: 1, minWidth: 0 },
  legOrigin: { fontFamily: 'Inter_500Medium', fontSize: 9 },
  legDestination: { fontFamily: 'Inter_700Bold', fontSize: 12, marginTop: 2 },
  routeOptions: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 11 },
  routeOption: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, minHeight: 30, paddingHorizontal: 10 },
  routeOptionText: { fontFamily: 'Inter_700Bold', fontSize: 9 },
  recommendationText: { fontFamily: 'Inter_600SemiBold', fontSize: 9, marginTop: 8 },
  limitNote: { fontFamily: 'Inter_600SemiBold', fontSize: 9, marginTop: 7 },
  emptyCard: { alignItems: 'center', borderRadius: 16, borderWidth: 1, gap: 6, padding: 17 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  emptyBody: { fontFamily: 'Inter_500Medium', fontSize: 10, lineHeight: 15, textAlign: 'center' },
  fullTripCard: { borderRadius: 18, borderWidth: 1, padding: 13 },
  fullTripHeading: { alignItems: 'center', flexDirection: 'row', gap: 7 },
  fullTripTitle: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  fullTripBody: { fontFamily: 'Inter_500Medium', fontSize: 10, lineHeight: 15, marginTop: 5 },
  uberStops: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  uberStopButton: { borderRadius: 999, borderWidth: 1, minHeight: 33, justifyContent: 'center', paddingHorizontal: 12 },
  uberStopText: { fontFamily: 'Inter_700Bold', fontSize: 9 },
  fullTripButton: { alignItems: 'center', borderRadius: 12, flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 10, minHeight: 42, paddingHorizontal: 14 },
  fullTripButtonText: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 10, textAlign: 'center' },
});
