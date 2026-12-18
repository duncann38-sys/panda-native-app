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
  estimatePlannerDriveMinutes,
  estimatePlannerTransitMinutes,
  estimatePlannerWalkingMinutes,
  loadPlannerRouteMatrix,
  PLANNER_LEG_MAX_WALK_MINUTES,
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
  phoneOrigin: { latitude: number; longitude: number } | null;
  locationName: string;
  initialOptions: Record<string, PlannerLegOptions | null>;
  lockedTargets: Array<{ stopIndex: number; venue: Venue }>;
  selectedUberStopIndex: number;
  uberTarget: Venue | null;
  uberEstimate: {
    venueId: string;
    minutes: number | null;
    state: 'loading' | 'ready' | 'error' | 'location-unavailable';
  } | null;
  onSelectUberStop: (stopIndex: number) => void;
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
  phoneOrigin,
  locationName,
  initialOptions,
  lockedTargets,
  selectedUberStopIndex,
  uberTarget,
  uberEstimate,
  onSelectUberStop,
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
  const failedModes = useRef(new Set<string>());
  const inFlightModes = useRef(new Set<string>());
  const legsKey = legs.map((leg) => leg.key).join('|');

  useEffect(() => {
    if (!visible) {
      requestedModes.current.clear();
      failedModes.current.clear();
    }
  }, [visible]);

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
      const walking = optionsRef.current[leg.key]?.walking
        ?? initialOptions[leg.key]?.walking
        ?? estimatePlannerWalkingMinutes(leg.origin, leg.destination);
      const needsTransit = walking == null || walking > PLANNER_LEG_MAX_WALK_MINUTES;
      const modes = (optionsRef.current[leg.key]?.walking ?? initialOptions[leg.key]?.walking) == null
        ? (needsTransit ? (['walking', 'transit'] as const) : (['walking'] as const))
        : (needsTransit ? (['transit'] as const) : ([] as const));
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
        failedModes.current.delete(requestKey);
        setOptionsByLeg((current) => ({
          ...current,
          [leg.key]: {
            walking: mode === 'walking' ? result[leg.destination.id] ?? null : current[leg.key]?.walking ?? initialOptions[leg.key]?.walking ?? null,
            transit: mode === 'transit' ? result[leg.destination.id] ?? null : current[leg.key]?.transit ?? null,
            driving: current[leg.key]?.driving ?? null,
          },
        }));
      } catch {
        if (active) {
          requestedModes.current.add(requestKey);
          failedModes.current.add(requestKey);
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
    const value = optionsByLeg[leg.key]?.walking
      ?? estimatePlannerWalkingMinutes(leg.origin, leg.destination);
    return typeof value === 'number' && Number.isFinite(value) ? sum + value : sum;
  }, 0);
  const knownWalkCount = legs.filter((leg) => typeof (optionsByLeg[leg.key]?.walking
    ?? estimatePlannerWalkingMinutes(leg.origin, leg.destination)) === 'number').length;
  const estimatedWalkCount = legs.filter((leg) => optionsByLeg[leg.key]?.walking == null
    && estimatePlannerWalkingMinutes(leg.origin, leg.destination) != null).length;
  const routeChecksPending = legs.some((leg) => (loadingByLeg[leg.key] ?? 0) > 0);
  const totalWalkValue = knownWalkCount
    ? `${estimatedWalkCount ? '≈' : ''}${Math.round(totalWalk)} min${estimatedWalkCount ? ` · ${estimatedWalkCount} estimate${estimatedWalkCount === 1 ? '' : 's'}` : ' walk'}`
    : 'No walking estimate';
  const totalWalkSummary = routeChecksPending
    ? knownWalkCount ? `${totalWalkValue} · checking live routes` : 'Checking route options…'
    : knownWalkCount === legs.length && legs.length
      ? totalWalkValue
      : knownWalkCount
        ? `${totalWalkValue} · some estimates unavailable`
        : 'No walking estimate';

  const openTransitForLeg = (leg: PlannerRouteLeg) => {
    const origin = safeCoordinates(leg.origin);
    void openExternal(origin ? buildPlannerTransitLink(origin, leg.destination) : null, 'Could not open transit directions');
  };
  const openWalkingForLeg = (leg: PlannerRouteLeg) => {
    const origin = safeCoordinates(leg.origin);
    void openExternal(origin ? buildPlannerWalkingLink(origin, leg.destination) : null, 'Could not open walking directions');
  };
  const openUberForLeg = (leg: PlannerRouteLeg) => {
    const origin = safeCoordinates(leg.origin) ?? phoneOrigin;
    void openExternal(buildPlannerUberLink(leg.destination, origin), 'Could not open Uber');
  };
  const openUberForTarget = () => {
    if (!uberTarget) {
      Alert.alert('Uber destination unavailable', 'Choose a Planner stop first.');
      return;
    }
    void openExternal(buildPlannerUberLink(uberTarget, phoneOrigin), 'Could not open Uber');
  };
  const targetEstimate = uberEstimate?.venueId === uberTarget?.id ? uberEstimate : null;
  const fallbackUberMinutes = useMemo(() => {
    const origin = phoneOrigin ?? locationOrigin;
    if (!origin || !uberTarget) return null;
    return estimatePlannerDriveMinutes(origin, uberTarget);
  }, [locationOrigin, phoneOrigin, uberTarget]);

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
                Under 25 min: walk · Over 25 min: transit or Uber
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
              const walkingMinutes = options?.walking
                ?? estimatePlannerWalkingMinutes(leg.origin, leg.destination);
              const walkingIsEstimated = options?.walking == null && walkingMinutes != null;
              const walk = minutes(walkingMinutes);
              const overWalkLimit = typeof walkingMinutes === 'number' && walkingMinutes > PLANNER_LEG_MAX_WALK_MINUTES;
              const liveTransitMinutes = typeof options?.transit === 'number' && Number.isFinite(options.transit)
                ? options.transit
                : null;
              const estimatedTransitMinutes = liveTransitMinutes == null
                ? estimatePlannerTransitMinutes(leg.origin, leg.destination)
                : null;
              const transitLabel = liveTransitMinutes != null
                ? `Transit · ${minutes(liveTransitMinutes)}`
                : estimatedTransitMinutes != null
                  ? `Transit · ≈${minutes(estimatedTransitMinutes)} est.`
                  : 'Transit';
              const liveDriveMinutes = typeof options?.driving === 'number' && Number.isFinite(options.driving)
                ? options.driving
                : (leg.destination.id === uberTarget?.id && targetEstimate?.state === 'ready' && targetEstimate.minutes != null
                  ? targetEstimate.minutes
                  : null);
              const estimatedDriveMinutes = liveDriveMinutes == null
                ? estimatePlannerDriveMinutes(leg.origin, leg.destination)
                : null;
              const uberLabel = liveDriveMinutes != null
                ? `Uber · ${minutes(liveDriveMinutes)}`
                : estimatedDriveMinutes != null
                  ? `Uber · ≈${minutes(estimatedDriveMinutes)} est.`
                  : 'Uber';
              const pending = (loadingByLeg[leg.key] ?? 0) > 0;
              const recommendedMode = pending
                ? 'Checking route options…'
                : !overWalkLimit
                  ? (walkingIsEstimated
                    ? 'Recommended: walk (straight-line walk estimate)'
                    : 'Recommended: walk')
                  : 'Over 25 min walk · Choose transit or Uber';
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
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${walkingIsEstimated ? 'approximately ' : ''}${walk ?? ''} walking directions to ${leg.destination.name}`}
                      onPress={() => openWalkingForLeg(leg)}
                      style={[styles.routeOption, { backgroundColor: colors.secondary }]}
                    >
                      <Ionicons name="walk-outline" size={15} color={colors.green800} />
                      <Text style={[styles.routeOptionText, { color: colors.green800 }]}>
                        {walk
                          ? (walkingIsEstimated ? `≈${walk} estimate` : walk)
                          : pending ? 'Checking walk' : 'Walk'}
                      </Text>
                    </Pressable>
                    {overWalkLimit ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${transitLabel} directions to ${leg.destination.name}`}
                          testID={`planner-route-transit-${leg.stopNumber}`}
                          onPress={() => openTransitForLeg(leg)}
                          style={[styles.routeOption, { backgroundColor: colors.goldSoft }]}
                        >
                          <Ionicons name="train-outline" size={15} color={colors.goldDeep} />
                          <Text style={[styles.routeOptionText, { color: colors.goldDeep }]}>{transitLabel}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${uberLabel} to ${leg.destination.name}`}
                          testID={`planner-route-uber-option-${leg.stopNumber}`}
                          onPress={() => openUberForLeg(leg)}
                          style={[styles.routeOption, { backgroundColor: colors.green900 }]}
                        >
                          <MaterialCommunityIcons name="taxi" size={14} color={colors.primaryForeground} />
                          <Text style={[styles.routeOptionText, { color: colors.primaryForeground }]}>{uberLabel}</Text>
                        </Pressable>
                      </>
                    ) : null}
                    {pending ? <ActivityIndicator size="small" color={colors.green700} /> : null}
                  </View>
                  <Text style={[styles.recommendationText, { color: colors.mutedForeground }]}>
                    {recommendedMode}
                  </Text>
                </View>
              );
            })}

            <View style={[styles.fullTripCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <View style={styles.fullTripHeading}>
                <MaterialCommunityIcons name="taxi" size={18} color={colors.green800} />
                <Text style={[styles.fullTripTitle, { color: colors.foreground }]}>Uber to the selected stop</Text>
              </View>
              <Text style={[styles.fullTripBody, { color: colors.mutedForeground }]}>
                Pickup is your phone location. The drive time is a Google estimate, not an Uber fare.
              </Text>
              {lockedTargets.length > 1 ? (
                <View style={styles.uberStops}>
                  {lockedTargets.map(({ stopIndex, venue }) => (
                  <Pressable
                    key={`${stopIndex}-${venue.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: selectedUberStopIndex === stopIndex }}
                    accessibilityLabel={`Set Uber destination to locked Stop ${stopIndex + 1}, ${venue.name}`}
                    testID={`planner-route-uber-target-select-${stopIndex + 1}`}
                    onPress={() => onSelectUberStop(stopIndex)}
                    style={[
                      styles.uberStopButton,
                      {
                        backgroundColor: selectedUberStopIndex === stopIndex ? colors.honey : colors.card,
                        borderColor: selectedUberStopIndex === stopIndex ? colors.goldLine : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.uberStopText, { color: selectedUberStopIndex === stopIndex ? colors.honeyInk : colors.green800 }]}>
                      Stop {stopIndex + 1}
                    </Text>
                  </Pressable>
                  ))}
                </View>
              ) : null}
              <Text style={[styles.fullTripTitle, { color: colors.foreground, marginTop: 11 }]}>
                {uberTarget ? `Stop ${selectedUberStopIndex + 1} · ${uberTarget.name}` : 'No Planner destination'}
              </Text>
              <Text style={[styles.fullTripBody, { color: colors.mutedForeground }]}>
                {targetEstimate
                  ? targetEstimate.state === 'loading'
                    ? 'Checking drive time from your phone location…'
                    : targetEstimate.state === 'location-unavailable'
                      ? 'Allow phone location to calculate a drive estimate.'
                      : targetEstimate.state === 'ready' && targetEstimate.minutes != null
                        ? `About ${targetEstimate.minutes} min drive from your phone location.`
                        : fallbackUberMinutes != null
                          ? `Est. ≈${fallbackUberMinutes} min drive (distance estimate) · Uber will open at this exact destination.`
                          : 'Drive estimate unavailable; Uber will still open at this exact destination.'
                  : fallbackUberMinutes != null
                    ? `Est. ≈${fallbackUberMinutes} min drive (distance estimate) from your location.`
                    : phoneOrigin
                      ? 'Opening View Route checks the drive estimate from your phone location.'
                      : 'Phone location is unavailable. Enable it to see the pickup-to-venue estimate.'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={uberTarget ? `Open Uber to ${uberTarget.name} from the phone location` : 'Uber destination unavailable'}
                testID="planner-route-uber-target"
                disabled={!uberTarget}
                onPress={openUberForTarget}
                style={[
                  styles.fullTripButton,
                  { backgroundColor: colors.green900 },
                  !uberTarget && { opacity: 0.5 },
                ]}
              >
                <MaterialCommunityIcons name="taxi" size={17} color={colors.primaryForeground} />
                <Text style={[styles.fullTripButtonText, { color: colors.primaryForeground }]}>Open Uber to this stop</Text>
                <Ionicons name="arrow-forward" size={15} color={colors.primaryForeground} />
              </Pressable>
              {uberTarget && !phoneOrigin ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open phone location settings"
                  onPress={() => void Linking.openSettings().catch(() => {})}
                  style={[styles.fullTripButton, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
                >
                  <Ionicons name="location-outline" size={16} color={colors.green800} />
                  <Text style={[styles.fullTripButtonText, { color: colors.green800 }]}>Enable phone location</Text>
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
