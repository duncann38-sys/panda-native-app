import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GestureHandlerRootView, Swipeable } from 'react-native-gesture-handler';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  type ViewToken,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { PandaPlanReminderControl } from '@/components/PandaPlanReminderControl';
import { VenuePhotoCarousel } from '@/components/VenuePhotoCarousel';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { derivePandaMeArea } from '@/utils/panda-me-area';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import type { VenuePhotoItem } from '@/components/VenuePhoto';
import {
  subscribePandaBookingGuests,
  type PandaFriend,
  type PandaGuest,
  type PandaMessage,
  type PandaSharedVenue,
  type PandaTable,
  type PandaThread,
} from '@/utils/panda-me-firestore';

const QUICK_REACTIONS = ['❤️', '🔥', '🥂', '😂', '🙌'];
const EMOJI_CATEGORIES = [
  { label: 'Faces', items: ['😀', '😂', '🥹', '😍', '😊', '😎', '😌', '😉', '🙃', '😢', '🤔', '😮'] },
  { label: 'Hands', items: ['👋', '👏', '🙌', '🤝', '👍', '👎', '🙏', '💪', '🤌', '🫶', '✌️', '🤞'] },
  { label: 'Hearts', items: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🤍', '💖', '💘', '💝', '💞', '💓'] },
  { label: 'Food', items: ['🍽️', '🍕', '🍣', '🍝', '🍔', '🥗', '🍰', '🍷', '🍸', '🥂', '☕', '🍻'] },
  { label: 'Celebration', items: ['🎉', '🎊', '✨', '🎂', '🎁', '🎶', '💐', '🌹', '🥳', '🎈', '🪩', '🌟'] },
];

type PandaMessagesSheetProps = {
  visible: boolean;
  accountUid?: string;
  senderProfiles: Array<Pick<PandaFriend, 'uid' | 'name' | 'avatar'>>;
  activeThread: PandaThread | null;
  threads: PandaThread[];
  hiddenThreads: Record<string, number>;
  messages: PandaMessage[];
  messageStatus: 'loading' | 'ready' | 'error';
  onRetryMessages: () => void;
  tables: PandaTable[];
  shareableVenues: Venue[];
  guestStatuses: Record<string, string>;
  selectionMode: boolean;
  selectedMessageIds: string[];
  messageInput: string;
  sendingMessage: boolean;
  onClose: () => void;
  onBackToInbox: () => void;
  onOpenThread: (thread: PandaThread) => void;
  onHideThread: (thread: PandaThread) => void;
  onSetSelectionMode: (selected: boolean) => void;
  onToggleMessageSelection: (messageId: string) => void;
  onDeleteSelected: () => void;
  onClearConversation: () => void;
  onChangeMessage: (value: string) => void;
  onSendMessage: () => void;
  onShareVenue: (venue: Venue) => void;
  onPlanTable: () => void;
  onOpenVenue: (venue: NonNullable<PandaMessage['venue']>) => void;
  onOpenDirections: (table: PandaTable) => void;
  onReact: (messageId: string, emoji: string) => void;
  onRespondToInvite: (bookingId: string, status: 'going' | 'declined') => void;
  onOpenBookings: () => void;
  onOpenBookingsHistory: () => void;
};

function toDate(value: unknown): Date | null {
  if (value && typeof value === 'object' && 'toDate' in value
    && typeof (value as { toDate?: unknown }).toDate === 'function') {
    const date = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function formatSharedVenueType(value: string) {
  return value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function relativeTime(value: unknown): string {
  const date = toDate(value);
  if (!date) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function messageTime(value: unknown): string {
  return toDate(value)?.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }) ?? '';
}

function tableDate(value: unknown): string {
  return toDate(value)?.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }) ?? 'Date to be confirmed';
}

export function PandaMessagesSheet({
  visible,
  accountUid,
  senderProfiles,
  activeThread,
  threads,
  hiddenThreads,
  messages,
  messageStatus,
  onRetryMessages,
  tables,
  shareableVenues,
  guestStatuses,
  selectionMode,
  selectedMessageIds,
  messageInput,
  sendingMessage,
  onClose,
  onBackToInbox,
  onOpenThread,
  onHideThread,
  onSetSelectionMode,
  onToggleMessageSelection,
  onDeleteSelected,
  onClearConversation,
  onChangeMessage,
  onSendMessage,
  onShareVenue,
  onPlanTable,
  onOpenVenue,
  onOpenDirections,
  onReact,
  onRespondToInvite,
  onOpenBookings,
  onOpenBookingsHistory,
}: PandaMessagesSheetProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const senderProfilesByUid = useMemo(
    () => new Map(senderProfiles.map((person) => [person.uid, person])),
    [senderProfiles],
  );
  const sheetHeight = Math.max(
    320,
    Math.min(windowHeight * 0.94, windowHeight - insets.top - 8),
  );
  const sheetHorizontalPadding = Math.min(22, Math.max(16, windowWidth * 0.055));
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [activeInboxTab, setActiveInboxTab] = useState<'friends' | 'venues'>('friends');
  const [quickReactionMessageId, setQuickReactionMessageId] = useState<string | null>(null);
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [activeEmojiCategory, setActiveEmojiCategory] = useState(0);
  const [venuePickerOpen, setVenuePickerOpen] = useState(false);
  const [venueFilter, setVenueFilter] = useState('');
  const [planGuests, setPlanGuests] = useState<PandaGuest[]>([]);
  const [planGuestsReady, setPlanGuestsReady] = useState(false);
  const [visibleMessageIds, setVisibleMessageIds] = useState<Set<string>>(() => new Set());
  const [visibleShareVenueIds, setVisibleShareVenueIds] = useState<Set<string>>(() => new Set());
  const messageViewabilityConfig = useRef({ itemVisiblePercentThreshold: 15 }).current;
  const shareVenueViewabilityConfig = useRef({ itemVisiblePercentThreshold: 10 }).current;
  const onMessageViewableItemsChanged = useRef(({
    viewableItems,
  }: {
    viewableItems: ViewToken[];
  }) => {
    const nextVisibleIds = new Set(
      viewableItems
        .map((token) => (token.item as PandaMessage | undefined)?.id)
        .filter((id): id is string => Boolean(id)),
    );
    setVisibleMessageIds(nextVisibleIds);
  }).current;
  const onShareVenueViewableItemsChanged = useRef(({
    viewableItems,
  }: {
    viewableItems: ViewToken[];
  }) => {
    const nextVisibleIds = new Set(
      viewableItems
        .map((token) => (token.item as Venue | undefined)?.id)
        .filter((id): id is string => Boolean(id)),
    );
    setVisibleShareVenueIds((current) => (
      current.size === nextVisibleIds.size
      && [...current].every((id) => nextVisibleIds.has(id))
        ? current
        : nextVisibleIds
    ));
  }).current;
  const currentPlan = selectedPlanId ? tables.find((table) => table.id === selectedPlanId) : null;
  useEffect(() => {
    if (!currentPlan) {
      setPlanGuests([]);
      setPlanGuestsReady(false);
      return;
    }
    setPlanGuestsReady(false);
    try {
      return subscribePandaBookingGuests(
        currentPlan.id,
        (items) => {
          setPlanGuests(items);
          setPlanGuestsReady(true);
        },
        () => {
          setPlanGuests([]);
          setPlanGuestsReady(true);
        },
      );
    } catch {
      setPlanGuests([]);
      setPlanGuestsReady(true);
    }
  }, [currentPlan?.id]);
  const visibleMessages = messages.filter((message) => !message.deletedForUids?.includes(accountUid || ''));
  const visibleThreads = useMemo(
    () => threads.filter((thread) => {
      const hiddenAt = hiddenThreads[thread.id];
      if (hiddenAt === undefined) return true;
      const updatedAt = toDate(thread.updatedAt)?.getTime() ?? 0;
      return updatedAt > hiddenAt;
    }),
    [hiddenThreads, threads],
  );
  const filteredShareableVenues = useMemo(() => {
    const needle = venueFilter.trim().toLocaleLowerCase();
    return shareableVenues.filter((venue) => !needle
      || `${venue.name} ${venue.category} ${venue.neighborhood}`.toLocaleLowerCase().includes(needle));
  }, [shareableVenues, venueFilter]);
  const threadName = activeThread?.title ||
    activeThread?.participantProfiles?.filter((person) => person.uid !== accountUid)
      .map((person) => person.name).join(', ') ||
    'Your conversation';

  const close = () => {
    setSelectedPlanId(null);
    setQuickReactionMessageId(null);
    setReactionPickerMessageId(null);
    setEmojiPickerOpen(false);
    setVenuePickerOpen(false);
    onClose();
  };

  const openThread = (thread: PandaThread) => {
    setSelectedPlanId(null);
    setQuickReactionMessageId(null);
    setReactionPickerMessageId(null);
    setEmojiPickerOpen(false);
    setVenuePickerOpen(false);
    onOpenThread(thread);
  };

  const openPlanFromMessage = (bookingId?: string) => {
    if (!bookingId) {
      setSelectedPlanId('');
      return;
    }
    setSelectedPlanId(bookingId);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (venuePickerOpen) setVenuePickerOpen(false);
        else close();
      }}
      statusBarTranslucent
    >
      <View style={[styles.scrim, { paddingTop: Math.max(insets.top, 8) }]}>
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={0}
          style={[styles.sheetWrap, { height: sheetHeight, maxHeight: sheetHeight }]}
        >
          <View
            style={[
              styles.sheet,
              {
                height: '100%',
                paddingBottom: Math.max(insets.bottom, 18),
                paddingHorizontal: sheetHorizontalPadding,
              },
            ]}
          >
            <View style={styles.handle} />
            {selectedPlanId !== null ? (
              <View style={styles.flexContent}>
                <View style={styles.header}>
                  <View style={styles.titleCopy}>
                    <Text style={styles.eyebrow}>PANDA ME · SHARED PLAN</Text>
                    <Text style={styles.title}>A table together</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Back to conversation"
                    onPress={() => setSelectedPlanId(null)}
                    style={styles.closeButton}
                    testID="messages-plan-back"
                  >
                    <Ionicons name="close" size={20} color={colors.green900} />
                  </Pressable>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to messages"
                  onPress={() => setSelectedPlanId(null)}
                  style={styles.backLink}
                >
                  <Ionicons name="arrow-back" size={15} color={colors.green800} />
                  <Text style={styles.backLinkText}>Back to messages</Text>
                </Pressable>
                {currentPlan ? (
                  <ScrollView
                    style={styles.planDetailsScroll}
                    contentContainerStyle={styles.planDetailsContent}
                    showsVerticalScrollIndicator={false}
                  >
                  <View style={styles.planPreview}>
                    <PlanPhotoGallery
                      key={currentPlan.id}
                      table={currentPlan}
                      colors={colors}
                      styles={styles}
                    />
                    <View style={styles.planPreviewBody}>
                      <Text style={styles.planEyebrow}>
                        {currentPlan.occasionTitle
                          ? `${currentPlan.occasionTitle.toUpperCase()} · PLAN`
                          : 'DINNER INVITATION'}
                      </Text>
                      <Text style={styles.planName}>{currentPlan.venueName}</Text>
                      <Text style={styles.planDetails}>
                        {[tableDate(currentPlan.dateTime), currentPlan.neighborhood]
                          .filter(Boolean).join(' · ')}
                      </Text>
                      <Text style={styles.planAddress}>
                        {currentPlan.venueAddress || currentPlan.neighborhood || 'Address to be confirmed'}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open directions to ${currentPlan.venueName}`}
                        onPress={() => onOpenDirections(currentPlan)}
                        style={styles.planDirections}
                        testID="messages-plan-directions"
                      >
                        <Ionicons name="navigate-outline" size={16} color={colors.green800} />
                        <Text style={styles.planDirectionsText}>Directions</Text>
                      </Pressable>
                      <View style={styles.planGuestSection}>
                        <View style={styles.planGuestHeadingRow}>
                          <Text style={styles.planGuestHeading}>WHO’S GOING</Text>
                          <Text style={styles.planGuestCount}>
                            {planGuestsReady
                              ? `${planGuests.filter((guest) => guest.status === 'going').length} going · ${planGuests.filter((guest) => guest.status === 'invited').length} invited`
                              : 'Loading guest list'}
                          </Text>
                        </View>
                        {currentPlan.guestUids.map((uid) => {
                          const guest = planGuests.find((item) => item.uid === uid);
                          const current = senderProfilesByUid.get(uid);
                          const name = current?.name || guest?.name || (uid === accountUid ? 'You' : 'Panda guest');
                          const status = guest?.status || (uid === currentPlan.hostUid ? 'going' : 'invited');
                          return (
                            <View key={uid} style={styles.planGuestRow}>
                              <ProfileAvatar size={30} name={name} imageUri={current?.avatar ?? guest?.avatar} />
                              <Text style={styles.planGuestName} numberOfLines={1}>{name}</Text>
                              <Text style={styles.planGuestStatus}>
                                {status === 'going' ? 'Going' : status === 'declined' ? 'Declined' : 'Invited'}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                      <PandaPlanReminderControl table={currentPlan} />
                      {currentPlan.hostUid !== accountUid
                        && currentPlan.status === 'upcoming'
                        && guestStatuses[currentPlan.id] === 'invited' ? (
                        <View style={styles.planActions}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => onRespondToInvite(currentPlan.id, 'going')}
                            style={styles.planPrimary}
                            testID="messages-plan-going"
                          >
                            <Text style={styles.planPrimaryText}>I’m in</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => onRespondToInvite(currentPlan.id, 'declined')}
                            style={styles.planSecondary}
                            testID="messages-plan-decline"
                          >
                            <Text style={styles.planSecondaryText}>Can’t make it</Text>
                          </Pressable>
                        </View>
                      ) : currentPlan.hostUid !== accountUid
                        && guestStatuses[currentPlan.id] === 'going' ? (
                        <Text style={styles.planStatus}>You’re going</Text>
                      ) : currentPlan.hostUid !== accountUid
                        && guestStatuses[currentPlan.id] === 'declined' ? (
                        <Text style={styles.planStatus}>You declined this invitation</Text>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          close();
                          onOpenBookings();
                        }}
                        style={styles.planOpen}
                        testID="messages-open-bookings"
                      >
                        <Text style={styles.planOpenText}>Open my plans</Text>
                        <Ionicons name="arrow-forward" size={15} color={colors.ivory} />
                      </Pressable>
                    </View>
                  </View>
                  </ScrollView>
                ) : selectedPlanId ? (
                  <View style={styles.emptyState}>
                    <Ionicons name="calendar-outline" size={24} color={colors.green800} />
                    <Text style={styles.emptyTitle}>Plan unavailable</Text>
                    <Text style={styles.emptyBody}>
                      This invitation is not in your plans right now.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        close();
                        onOpenBookings();
                      }}
                      style={styles.planOpen}
                      testID="messages-open-bookings-fallback"
                    >
                      <Text style={styles.planOpenText}>Open my plans</Text>
                      <Ionicons name="arrow-forward" size={15} color={colors.ivory} />
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.emptyState}>
                    <Ionicons name="calendar-outline" size={24} color={colors.green800} />
                    <Text style={styles.emptyTitle}>Plan details unavailable</Text>
                    <Text style={styles.emptyBody}>
                      This older invitation does not include a plan link.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        close();
                        onOpenBookings();
                      }}
                      style={styles.planOpen}
                      testID="messages-open-bookings-legacy"
                    >
                      <Text style={styles.planOpenText}>Open my plans</Text>
                      <Ionicons name="arrow-forward" size={15} color={colors.ivory} />
                    </Pressable>
                  </View>
                )}
              </View>
            ) : activeThread ? (
              <View style={styles.flexContent}>
                <View style={styles.header}>
                  <View style={styles.titleCopy}>
                    <Text style={styles.eyebrow}>PANDA MESSAGES</Text>
                    <Text style={styles.title} numberOfLines={2}>{threadName}</Text>
                  </View>
                  <View style={styles.headerActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={selectionMode ? 'Cancel message selection' : 'Select messages'}
                      onPress={() => onSetSelectionMode(!selectionMode)}
                      style={[styles.selectButton, selectionMode && styles.selectButtonActive]}
                      testID="messages-select-mode"
                    >
                      <Text style={[styles.selectText, selectionMode && styles.selectTextActive]}>
                        {selectionMode ? 'Done' : 'Select'}
                      </Text>
                    </Pressable>
                    {visibleMessages.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Clear conversation for me"
                        accessibilityHint="Other participants keep their copies."
                        onPress={onClearConversation}
                        style={styles.clearChatButton}
                        testID="messages-clear-conversation"
                      >
                        <Ionicons name="trash-outline" size={14} color={colors.green800} />
                        <Text style={styles.clearChatText}>Clear</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close conversation"
                      onPress={close}
                      style={styles.closeButton}
                      testID="messages-close"
                    >
                      <Ionicons name="close" size={20} color={colors.green900} />
                    </Pressable>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to conversations"
                  onPress={() => {
                    setSelectedPlanId(null);
                    setQuickReactionMessageId(null);
                    setReactionPickerMessageId(null);
                    setEmojiPickerOpen(false);
                    onSetSelectionMode(false);
                    onBackToInbox();
                  }}
                  style={styles.backLink}
                  testID="messages-back-to-inbox"
                >
                  <Ionicons name="arrow-back" size={15} color={colors.green800} />
                  <Text style={styles.backLinkText}>Back to conversations</Text>
                </Pressable>
                {selectionMode ? (
                  <View style={styles.selectionToolbar}>
                    <Text style={styles.selectionCount}>
                      {selectedMessageIds.length
                        ? `${selectedMessageIds.length} selected`
                        : 'Tap messages to select'}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ disabled: selectedMessageIds.length === 0 }}
                      disabled={selectedMessageIds.length === 0}
                      onPress={onDeleteSelected}
                      style={[styles.deleteButton, selectedMessageIds.length === 0 && styles.disabled]}
                      testID="messages-delete-selected"
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.ivory} />
                      <Text style={styles.deleteButtonText}>Delete for me</Text>
                    </Pressable>
                  </View>
                ) : null}
                <FlatList
                  key={activeThread.id}
                  removeClippedSubviews={false}
                  data={[...visibleMessages].reverse()}
                  inverted
                  keyExtractor={(message) => message.id}
                  style={styles.messageList}
                  contentContainerStyle={[
                    styles.messageListContent,
                    visibleMessages.length === 0 && styles.messageListEmpty,
                  ]}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                  viewabilityConfig={messageViewabilityConfig}
                  onViewableItemsChanged={onMessageViewableItemsChanged}
                  renderItem={({ item: message }) => {
                    const isMine = message.senderUid === accountUid;
                    const sender = senderProfilesByUid.get(message.senderUid)
                      || activeThread?.participantProfiles?.find(
                        (person) => person.uid === message.senderUid,
                      );
                    const senderName = sender?.name || (isMine ? 'You' : threadName);
                    const selected = selectedMessageIds.includes(message.id);
                    const attachedPlan = message.bookingId
                      ? tables.find((table) => table.id === message.bookingId)
                      : undefined;
                    const reactionSummary = Object.entries(message.reactionByUid || {})
                      .reduce<Record<string, { count: number; mine: boolean }>>((summary, [uid, emoji]) => {
                        if (!emoji) return summary;
                        const current = summary[emoji] || { count: 0, mine: false };
                        current.count += 1;
                        if (uid === accountUid) current.mine = true;
                        summary[emoji] = current;
                        return summary;
                      }, {});
                    const canJoinPlan = Boolean(attachedPlan
                      && attachedPlan.hostUid !== accountUid
                      && attachedPlan.status === 'upcoming'
                      && guestStatuses[attachedPlan.id] === 'invited');
                    return (
                      <View style={[styles.messageRow, isMine && styles.messageRowMine]}>
                        {!isMine ? (
                          <View
                            accessible
                            accessibilityLabel={`${senderName} profile photo`}
                            style={styles.messageAvatar}
                          >
                            <ProfileAvatar size={28} name={senderName} imageUri={sender?.avatar} />
                          </View>
                        ) : null}
                        <Pressable
                          accessibilityRole={selectionMode ? 'button' : undefined}
                          accessibilityLabel={selectionMode
                            ? `${selected ? 'Deselect' : 'Select'} message`
                            : message.text || 'Message'}
                          accessibilityState={selectionMode ? { selected } : undefined}
                          onPress={() => {
                            if (selectionMode) onToggleMessageSelection(message.id);
                          }}
                          onLongPress={() => {
                            if (selectionMode) onToggleMessageSelection(message.id);
                            else {
                              setEmojiPickerOpen(false);
                              setReactionPickerMessageId(null);
                              setQuickReactionMessageId(message.id);
                            }
                          }}
                          delayLongPress={350}
                          style={[
                            styles.messageBubble,
                            isMine ? styles.messageOwn : styles.messageOther,
                            message.type === 'venue' && styles.messageBubbleWide,
                            selected && styles.messageSelected,
                          ]}
                          testID={`message-${message.id}`}
                        >
                          {quickReactionMessageId === message.id && !selectionMode ? (
                            <View style={styles.quickReactionBar}>
                              {QUICK_REACTIONS.map((emoji) => (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`React with ${emoji}`}
                                  key={emoji}
                                  onPress={() => {
                                    onReact(message.id, emoji);
                                    setQuickReactionMessageId(null);
                                  }}
                                  style={styles.quickReactionButton}
                                  testID={`message-react-${message.id}-${emoji}`}
                                >
                                  <Text style={styles.quickReactionEmoji}>{emoji}</Text>
                                </Pressable>
                              ))}
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="More reactions"
                                onPress={() => {
                                  setQuickReactionMessageId(null);
                                  setEmojiPickerOpen(false);
                                  setActiveEmojiCategory(0);
                                  setReactionPickerMessageId(message.id);
                                }}
                                style={styles.quickReactionButton}
                                testID={`message-more-reactions-${message.id}`}
                              >
                                <Ionicons name="add" size={22} color={colors.green800} />
                              </Pressable>
                            </View>
                          ) : null}
                          {message.text ? (
                            <Text style={[styles.messageText, isMine && styles.messageOwnText]}>
                              {message.text}
                            </Text>
                          ) : null}
                          {message.type === 'venue' && message.venue ? (
                            <SharedVenueMessageCard
                              venue={message.venue}
                              colors={colors}
                              styles={styles}
                              isVisible={visibleMessageIds.has(message.id)}
                              disabled={selectionMode}
                              onOpen={() => onOpenVenue(message.venue!)}
                              testID={`message-venue-${message.id}`}
                            />
                          ) : null}
                          {message.type === 'table_invite' ? (
                            <SharedPlanMessageCard
                              plan={attachedPlan}
                              canJoinPlan={canJoinPlan}
                              selectionMode={selectionMode}
                              isVisible={visibleMessageIds.has(message.id)}
                              colors={colors}
                              styles={styles}
                              testID={`message-plan-${message.id}`}
                              onAction={() => {
                                if (canJoinPlan && message.bookingId) {
                                  onRespondToInvite(message.bookingId, 'going');
                                } else {
                                  openPlanFromMessage(message.bookingId);
                                }
                              }}
                            />
                          ) : null}
                          {Object.keys(reactionSummary).length ? (
                            <View style={styles.reactionChips}>
                              {Object.entries(reactionSummary).map(([emoji, value]) => (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`${emoji}, ${value.count} reactions`}
                                  key={emoji}
                                  onPress={() => onReact(message.id, emoji)}
                                  style={[
                                    styles.reactionChip,
                                    value.mine && styles.reactionChipMine,
                                  ]}
                                  testID={`message-reaction-${message.id}-${emoji}`}
                                >
                                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                                  <Text style={styles.reactionCount}>{value.count}</Text>
                                </Pressable>
                              ))}
                            </View>
                          ) : null}
                          {message.createdAt ? (
                            <Text style={[styles.messageTime, isMine && styles.messageOwnTime]}>
                              {messageTime(message.createdAt)}
                            </Text>
                          ) : null}
                        </Pressable>
                        {isMine ? (
                          <View
                            accessible
                            accessibilityLabel={`${senderName} profile photo`}
                            style={[styles.messageAvatar, styles.messageAvatarMine]}
                          >
                            <ProfileAvatar size={28} name={senderName} imageUri={sender?.avatar} />
                          </View>
                        ) : null}
                      </View>
                    );
                  }}
                  ListEmptyComponent={
                    <View style={styles.emptyState}>
                      {messageStatus === 'error' ? (
                        <>
                          <Text style={styles.emptyTitle}>Couldn’t load messages</Text>
                          <Pressable accessibilityRole="button" testID="retry-conversation" onPress={onRetryMessages} hitSlop={12}>
                            <Text style={styles.backLinkText}>Try again</Text>
                          </Pressable>
                        </>
                      ) : messageStatus === 'loading' ? (
                        <Text style={styles.emptyBody}>Loading messages…</Text>
                      ) : activeThread.lastMessage ? (
                        <Text style={styles.emptyBody}>No visible messages in this conversation.</Text>
                      ) : (
                        <>
                          <Text style={styles.emptyTitle}>Start the conversation</Text>
                          <Text style={styles.emptyBody}>Send a message to your Panda circle.</Text>
                        </>
                      )}
                    </View>
                  }
                />
                {emojiPickerOpen || reactionPickerMessageId ? (
                  <View style={styles.emojiPicker}>
                    {reactionPickerMessageId ? (
                      <Text style={styles.reactionPickerLabel}>Add a reaction</Text>
                    ) : null}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.emojiCategories}
                    >
                      {EMOJI_CATEGORIES.map((category, index) => (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: activeEmojiCategory === index }}
                          key={category.label}
                          onPress={() => setActiveEmojiCategory(index)}
                          style={[
                            styles.emojiCategory,
                            activeEmojiCategory === index && styles.emojiCategoryActive,
                          ]}
                        >
                          <Text style={[
                            styles.emojiCategoryText,
                            activeEmojiCategory === index && styles.emojiCategoryTextActive,
                          ]}>
                            {category.label}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <View style={styles.emojiGrid}>
                      {EMOJI_CATEGORIES[activeEmojiCategory].items.map((emoji) => (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={reactionPickerMessageId
                            ? `React with ${emoji}`
                            : `Insert ${emoji}`}
                          key={emoji}
                          onPress={() => {
                            if (reactionPickerMessageId) {
                              onReact(reactionPickerMessageId, emoji);
                              setReactionPickerMessageId(null);
                            } else {
                              onChangeMessage(messageInput + emoji);
                              setEmojiPickerOpen(false);
                            }
                          }}
                          style={styles.emojiCell}
                          testID={`emoji-${emoji}`}
                        >
                          <Text style={styles.emojiCharacter}>{emoji}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Plan a table with this conversation"
                    disabled={sendingMessage || selectionMode}
                    onPress={() => {
                      Keyboard.dismiss();
                      setEmojiPickerOpen(false);
                      onPlanTable();
                    }}
                    style={[styles.planTableToggle, (sendingMessage || selectionMode) && styles.disabled]}
                    testID="messages-plan-table"
                  >
                    <Ionicons name="calendar-outline" size={19} color={colors.green800} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Share a venue"
                    disabled={sendingMessage}
                    onPress={() => {
                      Keyboard.dismiss();
                      setEmojiPickerOpen(false);
                      setVenueFilter('');
                      setVenuePickerOpen(true);
                    }}
                    style={[styles.shareVenueToggle, sendingMessage && styles.disabled]}
                    testID="messages-share-venue"
                  >
                    <Ionicons name="restaurant-outline" size={19} color={colors.green800} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={emojiPickerOpen || reactionPickerMessageId
                      ? 'Close emoji picker'
                      : 'Open emoji picker'}
                    onPress={() => {
                      Keyboard.dismiss();
                      if (reactionPickerMessageId) {
                        setReactionPickerMessageId(null);
                      } else {
                        setEmojiPickerOpen((current) => !current);
                      }
                    }}
                    style={styles.emojiToggle}
                    testID="messages-emoji-picker"
                  >
                    <Ionicons
                      name={emojiPickerOpen || reactionPickerMessageId ? 'close' : 'happy-outline'}
                      size={20}
                      color={colors.green800}
                    />
                  </Pressable>
                  <TextInput
                    value={messageInput}
                    onChangeText={onChangeMessage}
                    placeholder="Write a message"
                    maxLength={4000}
                    placeholderTextColor={colors.mutedForeground}
                    style={styles.composeInput}
                    returnKeyType="send"
                    blurOnSubmit={false}
                    onSubmitEditing={() => {
                      Keyboard.dismiss();
                      setEmojiPickerOpen(false);
                      setReactionPickerMessageId(null);
                      onSendMessage();
                    }}
                    accessibilityLabel="Write a message"
                    testID="messages-input"
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Send message"
                    accessibilityState={{ disabled: sendingMessage || !messageInput.trim() }}
                    disabled={sendingMessage || !messageInput.trim()}
                    onPress={() => {
                      setEmojiPickerOpen(false);
                      setReactionPickerMessageId(null);
                      onSendMessage();
                    }}
                    style={[styles.sendButton, (sendingMessage || !messageInput.trim()) && styles.disabled]}
                    testID="messages-send"
                  >
                    {sendingMessage ? (
                      <ActivityIndicator color={colors.ivory} />
                    ) : (
                      <Ionicons name="send" size={17} color={colors.ivory} />
                    )}
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.flexContent}>
                <View style={styles.header}>
                  <View style={styles.titleCopy}>
                    <Text style={styles.eyebrow}>PANDA MESSAGES</Text>
                    <Text style={styles.title}>Conversations</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close messages"
                    onPress={close}
                    style={styles.closeButton}
                    testID="messages-close"
                  >
                    <Ionicons name="close" size={20} color={colors.green900} />
                  </Pressable>
                </View>
                <Text style={styles.inboxSubtitle}>Good plans start with your circle.</Text>
                <View style={styles.inboxTabs}>
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: activeInboxTab === 'friends' }}
                    onPress={() => setActiveInboxTab('friends')}
                    style={[
                      styles.inboxTab,
                      activeInboxTab === 'friends' && styles.inboxTabActive,
                    ]}
                    testID="messages-tab-friends"
                  >
                    <Text style={[
                      styles.inboxTabText,
                      activeInboxTab === 'friends' && styles.inboxTabTextActive,
                    ]}>
                      Friends
                    </Text>
                    {visibleThreads.some((thread) => thread.unreadBy?.includes(accountUid || '')) ? (
                      <View style={styles.inboxUnreadDot} />
                    ) : null}
                  </Pressable>
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: activeInboxTab === 'venues' }}
                    onPress={() => setActiveInboxTab('venues')}
                    style={[
                      styles.inboxTab,
                      activeInboxTab === 'venues' && styles.inboxTabActive,
                    ]}
                    testID="messages-tab-venues"
                  >
                    <Text style={[
                      styles.inboxTabText,
                      activeInboxTab === 'venues' && styles.inboxTabTextActive,
                    ]}>
                      Venues
                    </Text>
                  </Pressable>
                </View>
                {activeInboxTab === 'friends' ? (
                  <GestureHandlerRootView style={styles.inboxGestureRoot}>
                    <FlatList
                      data={visibleThreads}
                      keyExtractor={(thread) => thread.id}
                      style={styles.inboxList}
                      keyboardShouldPersistTaps="handled"
                      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                      renderItem={({ item: thread }) => {
                        const storedPeople = thread.participantProfiles || [];
                        const threadPeople = thread.participantUids.flatMap((uid) => {
                          const stored = storedPeople.find((person) => person.uid === uid);
                          const current = senderProfilesByUid.get(uid);
                          if (!stored && !current) return [];
                          return [{ ...(stored || {}), ...(current || {}), uid }];
                        });
                        const otherPeople = threadPeople.filter((person) => person.uid !== accountUid);
                        const other = otherPeople[0];
                        const title = thread.title || otherPeople.map((person) => person.name).join(', ') || 'Panda friend';
                        const preview = thread.lastMessage?.text
                          || (thread.lastMessage?.type === 'venue'
                            ? `Shared ${thread.lastMessage.venueName || 'a place'}`
                            : thread.lastMessage?.type === 'table_invite'
                              ? 'Shared a table invitation'
                              : 'Start a conversation');
                        const unread = Boolean(accountUid && thread.unreadBy?.includes(accountUid));
                        return (
                          <Swipeable
                            friction={1}
                            overshootRight={false}
                            rightThreshold={32}
                            renderRightActions={() => (
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Delete conversation with ${title} for me`}
                                onPress={() => onHideThread(thread)}
                                style={styles.swipeDelete}
                                testID={`thread-delete-${thread.id}`}
                              >
                                <Ionicons name="trash-outline" size={17} color={colors.ivory} />
                                <Text style={styles.swipeDeleteText}>Delete</Text>
                                <Text style={styles.swipeDeleteHint}>for me</Text>
                              </Pressable>
                            )}
                          >
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Open conversation with ${title}`}
                              accessibilityHint="Swipe left to reveal the delete action"
                              onPress={() => openThread(thread)}
                              style={styles.threadRow}
                              testID={`thread-${thread.id}`}
                            >
                              <View style={styles.threadAvatarWrap}>
                                {thread.title && otherPeople.length > 1 ? (
                                  <View style={styles.groupAvatarStack}>
                                    {otherPeople.slice(0, 2).map((person, index) => (
                                      <View
                                        key={person.uid}
                                        style={[
                                          styles.groupAvatarItem,
                                          index === 0 ? styles.groupAvatarFirst : styles.groupAvatarSecond,
                                        ]}
                                      >
                                        <ProfileAvatar
                                          size={31}
                                          name={person.name}
                                          imageUri={person.avatar}
                                        />
                                      </View>
                                    ))}
                                  </View>
                                ) : (
                                  <ProfileAvatar
                                    size={48}
                                    name={title}
                                    imageUri={other?.avatar}
                                  />
                                )}
                                {unread ? <View style={styles.threadUnreadDot} /> : null}
                              </View>
                              <View style={styles.threadCopy}>
                                <View style={styles.threadTitleRow}>
                                  <Text style={[styles.threadName, unread && styles.threadNameUnread]} numberOfLines={1}>
                                    {title}
                                  </Text>
                                  <Text style={styles.threadTime}>{relativeTime(thread.updatedAt)}</Text>
                                </View>
                                <Text style={[styles.threadPreview, unread && styles.threadPreviewUnread]} numberOfLines={1}>
                                  {preview}
                                </Text>
                              </View>
                              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                            </Pressable>
                          </Swipeable>
                        );
                      }}
                      ListEmptyComponent={
                        <View style={styles.emptyState}>
                          <Ionicons name="chatbubble-ellipses-outline" size={25} color={colors.green800} />
                          <Text style={styles.emptyTitle}>No conversations yet</Text>
                          <Text style={styles.emptyBody}>
                            Your friend conversations and table invitations will appear here.
                          </Text>
                        </View>
                      }
                    />
                  </GestureHandlerRootView>
                ) : (
                  <View style={styles.venuesComingSoon}>
                    <View style={styles.venuesComingSoonIcon}>
                      <Ionicons name="restaurant-outline" size={23} color={colors.green800} />
                    </View>
                    <View style={styles.comingSoonBadge}>
                      <Text style={styles.comingSoonBadgeText}>COMING SOON</Text>
                    </View>
                    <Text style={styles.emptyTitle}>Venue conversations</Text>
                    <Text style={styles.emptyBody}>
                      Direct concierge chat with partner venues. Your friend chats stay here.
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
        {venuePickerOpen ? (
          <View style={styles.shareOverlay}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close venue sharing"
              onPress={() => setVenuePickerOpen(false)}
              style={styles.shareBackdrop}
            />
            <View style={[styles.shareSheet, { paddingBottom: Math.max(insets.bottom, 18) }]}>
              <View style={styles.handle} />
              <View style={styles.shareHeader}>
                <View style={styles.titleCopy}>
                  <Text style={styles.eyebrow}>PANDA MESSAGES</Text>
                  <Text style={styles.shareTitle}>Share a place</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close venue sharing"
                  onPress={() => setVenuePickerOpen(false)}
                  style={styles.closeButton}
                  testID="messages-share-close"
                >
                  <Ionicons name="close" size={20} color={colors.green900} />
                </Pressable>
              </View>
              <Text style={styles.shareSubtitle}>Choose a saved venue to send in this chat.</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View plan and booking history"
                onPress={() => {
                  setVenuePickerOpen(false);
                  onOpenBookingsHistory();
                }}
                style={styles.shareViewPlansButton}
                testID="messages-share-view-plans"
              >
                <Ionicons name="calendar-outline" size={16} color={colors.green800} />
                <Text style={styles.shareViewPlansText}>View plans</Text>
                <Ionicons name="arrow-forward" size={14} color={colors.green800} />
              </Pressable>
              <View style={styles.shareSearchBox}>
                <Ionicons name="search-outline" size={17} color={colors.green800} />
                <TextInput
                  accessibilityLabel="Search saved venues to share"
                  onChangeText={setVenueFilter}
                  placeholder="Search your saved places"
                  placeholderTextColor={colors.mutedForeground}
                  style={styles.shareSearchInput}
                  value={venueFilter}
                  testID="messages-share-search"
                />
              </View>
              {shareableVenues.length ? filteredShareableVenues.length ? (
                <FlatList
                  data={filteredShareableVenues}
                  keyExtractor={(venue) => venue.id}
                  keyboardShouldPersistTaps="handled"
                  onViewableItemsChanged={onShareVenueViewableItemsChanged}
                  style={styles.shareList}
                  viewabilityConfig={shareVenueViewabilityConfig}
                  renderItem={({ item: venue }) => (
                    <ShareableVenuePickerRow
                      venue={venue}
                      isVisible={visibleShareVenueIds.has(venue.id)}
                      colors={colors}
                      styles={styles}
                      onPress={() => {
                        setVenuePickerOpen(false);
                        onShareVenue(venue);
                      }}
                    />
                  )}
                  ListEmptyComponent={
                    <Text style={styles.shareEmpty}>
                      No saved venues match that search.
                    </Text>
                  }
                />
              ) : (
                <Text style={styles.shareEmpty}>No saved venues match that search.</Text>
              ) : (
                <View style={styles.shareEmptyState}>
                  <Ionicons name="bookmark-outline" size={25} color={colors.green800} />
                  <Text style={styles.emptyTitle}>No saved places yet</Text>
                  <Text style={styles.emptyBody}>Save a venue in Panda Me, then share it here.</Text>
                </View>
              )}
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

type SharedVenuePhoto = { uri: string; attribution: string };

function resolveSharedVenuePhotoUri(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const uri = value.trim();
  if (/^(https?:|data:|file:)/i.test(uri)) return uri;
  if (uri.startsWith('/')) return `${PANDA_RUNTIME_API.replace(/\/+$/, '')}${uri}`;
  return undefined;
}

function formatPhotoAttribution(value: unknown, fallback: string) {
  const names = Array.isArray(value)
    ? value
      .map((item) => item && typeof item === 'object' && 'displayName' in item
        && typeof item.displayName === 'string'
        ? item.displayName.trim()
        : '')
      .filter(Boolean)
    : [];
  if (names.length) return names.join(', ');
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function ShareableVenuePickerRow({
  venue,
  isVisible,
  colors,
  styles,
  onPress,
}: {
  venue: Venue;
  isVisible: boolean;
  colors: ReturnType<typeof useColors>;
  styles: ReturnType<typeof createStyles>;
  onPress: () => void;
}) {
  const [resolvedPhotoUri, setResolvedPhotoUri] = useState<string | null>(null);
  const [photoRequestFinished, setPhotoRequestFinished] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const storedPhotoUri = resolveSharedVenuePhotoUri(
    venue.photoUris?.[0]?.uri || venue.primaryPhotoPath,
  );
  const photoUri = resolvedPhotoUri || storedPhotoUri;

  useEffect(() => {
    setImageFailed(false);
  }, [photoUri]);

  useEffect(() => {
    if (
      !isVisible
      || photoRequestFinished
      || venue.source !== 'google_places'
      || !venue.id
      || (storedPhotoUri && !imageFailed)
    ) return undefined;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    void fetch(
      `${PANDA_RUNTIME_API.replace(/\/+$/, '')}/api/partner/venues/${encodeURIComponent(venue.id)}/photos?limit=1`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) return undefined;
        const payload = await response.json() as {
          photos?: Array<{ path?: unknown }>;
        };
        const photo = payload.photos?.find((item) => resolveSharedVenuePhotoUri(item.path));
        return resolveSharedVenuePhotoUri(photo?.path) || undefined;
      })
      .then((uri) => {
        if (controller.signal.aborted) return;
        if (uri) setResolvedPhotoUri(uri);
        setPhotoRequestFinished(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhotoRequestFinished(true);
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [imageFailed, isVisible, photoRequestFinished, storedPhotoUri, venue.id, venue.source]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Send ${venue.name} to this conversation`}
      onPress={onPress}
      style={styles.shareVenueRow}
      testID={`messages-share-venue-${venue.id}`}
    >
      {photoUri && !imageFailed ? (
        <Image
          source={{ uri: photoUri }}
          cachePolicy="memory"
          contentFit="cover"
          transition={140}
          recyclingKey={venue.id}
          onError={() => setImageFailed(true)}
          style={styles.shareVenuePhoto}
          accessibilityLabel={`${venue.name} venue photo`}
        />
      ) : (
        <View style={[styles.shareVenuePhoto, styles.shareVenuePhotoFallback]}>
          <Ionicons name="restaurant-outline" size={20} color={colors.green800} />
        </View>
      )}
      <View style={styles.shareVenueCopy}>
        <Text style={styles.shareVenueName} numberOfLines={1}>{venue.name}</Text>
        <Text style={styles.shareVenueMeta} numberOfLines={1}>
          {[venue.category, venue.neighborhood].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Ionicons name="arrow-up-circle-outline" size={22} color={colors.green800} />
    </Pressable>
  );
}

function PlanPhotoGallery({
  table,
  colors,
  styles,
}: {
  table: PandaTable;
  colors: ReturnType<typeof useColors>;
  styles: ReturnType<typeof createStyles>;
}) {
  const savedUri = resolveSharedVenuePhotoUri(table.venuePhoto);
  const [photos, setPhotos] = useState<VenuePhotoItem[]>(() => savedUri
    ? [{ uri: savedUri, attribution: table.venuePhotoAttribution || table.venueName }]
    : []);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const apiBase = PANDA_RUNTIME_API.replace(/\/+$/, '');
  const photoSignature = photos.map((photo) => photo.uri).join('|');

  useEffect(() => {
    if (!table.venuePlaceId) return undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    void fetch(
      `${apiBase}/api/partner/venues/${encodeURIComponent(table.venuePlaceId)}/photos?limit=5`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) return [];
        const payload = await response.json() as {
          photos?: Array<{ path?: unknown; attribution?: unknown }>;
        };
        const unique = new Map<string, VenuePhotoItem>();
        for (const photo of payload.photos ?? []) {
          const uri = resolveSharedVenuePhotoUri(photo.path);
          if (!uri || unique.has(uri)) continue;
          unique.set(uri, {
            uri,
            attribution: formatPhotoAttribution(
              photo.attribution,
              table.venuePhotoAttribution || table.venueName,
            ),
          });
        }
        return [...unique.values()].slice(0, 5);
      })
      .then((nextPhotos) => {
        if (!controller.signal.aborted && nextPhotos.length) {
          setPhotos(nextPhotos);
          setSelectedIndex(0);
        }
      })
      .catch(() => {
        // Keep the saved cover or the branded fallback when photo lookup is unavailable.
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [apiBase, table.venueName, table.venuePhotoAttribution, table.venuePlaceId]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [photoSignature]);

  if (!photos.length) {
    return (
      <View style={[styles.planPhoto, styles.planPhotoFallback]}>
        <Ionicons name="restaurant-outline" size={28} color={colors.green800} />
      </View>
    );
  }

  const activePhoto = photos[Math.min(selectedIndex, photos.length - 1)];
  return (
    <>
      <VenuePhotoCarousel
        key={`${table.id}:${photoSignature}`}
        venueId={table.venuePlaceId || table.id}
        venueName={table.venueName}
        photos={photos}
        height={180}
        prefetchAdjacentPhotos
        showPagination
        onIndexChange={setSelectedIndex}
      />
      {activePhoto?.attribution ? (
        <Text style={[styles.planAttribution, styles.planPhotoCaption]} numberOfLines={1}>
          Photo: {activePhoto.attribution}
        </Text>
      ) : null}
    </>
  );
}

const sharedPlanPhotoCache = new Map<string, SharedVenuePhoto | null>();

function SharedPlanMessageCard({
  plan,
  canJoinPlan,
  selectionMode,
  isVisible,
  colors,
  styles,
  testID,
  onAction,
}: {
  plan?: PandaTable;
  canJoinPlan: boolean;
  selectionMode: boolean;
  isVisible: boolean;
  colors: ReturnType<typeof useColors>;
  styles: ReturnType<typeof createStyles>;
  testID: string;
  onAction: () => void;
}) {
  const initialUri = resolveSharedVenuePhotoUri(plan?.venuePhoto);
  const cacheKey = plan?.venuePlaceId || (plan?.venueName ? `name:${plan.venueName.toLowerCase()}` : '');
  const [hydratedPhoto, setHydratedPhoto] = useState<SharedVenuePhoto | null>(() => (
    cacheKey && sharedPlanPhotoCache.has(cacheKey) ? sharedPlanPhotoCache.get(cacheKey) ?? null : null
  ));
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
    if (!plan || initialUri || !cacheKey) return undefined;
    if (sharedPlanPhotoCache.has(cacheKey)) {
      setHydratedPhoto(sharedPlanPhotoCache.get(cacheKey) ?? null);
      return undefined;
    }
    if (!isVisible) return undefined;
    const controller = new AbortController();
    const apiBase = PANDA_RUNTIME_API.replace(/\/+$/, '');
    const fetchPhotoById = async (targetId: string): Promise<SharedVenuePhoto | null> => {
      const response = await fetch(
        `${apiBase}/api/partner/venues/${encodeURIComponent(targetId)}/photos?limit=1`,
        { signal: controller.signal },
      );
      if (!response.ok) return null;
      const payload = await response.json() as {
        photos?: Array<{ path?: unknown; attribution?: unknown }>;
      };
      const candidate = payload.photos?.find((item) => resolveSharedVenuePhotoUri(item.path));
      const uri = resolveSharedVenuePhotoUri(candidate?.path);
      if (!candidate || !uri) return null;
      const attribution = Array.isArray(candidate.attribution)
        ? candidate.attribution
          .map((item) => item && typeof item === 'object' && 'displayName' in item
            && typeof item.displayName === 'string'
            ? item.displayName.trim()
            : '')
          .filter(Boolean)
          .join(', ')
        : typeof candidate.attribution === 'string'
          ? candidate.attribution.trim()
          : '';
      return { uri, attribution: attribution || plan.venueName };
    };

    void (async () => {
      try {
        let found: SharedVenuePhoto | null = null;
        if (plan.venuePlaceId) {
          found = await fetchPhotoById(plan.venuePlaceId);
        }
        if (!found && plan.venueName.trim().length >= 3) {
          const query = [plan.venueName.trim(), plan.venueAddress?.trim()].filter(Boolean).join(' ');
          const searchRes = await fetch(
            `${apiBase}/api/partner/venues/search?q=${encodeURIComponent(query)}`,
            { signal: controller.signal },
          );
          if (searchRes.ok) {
            const searchPayload = await searchRes.json() as {
              venues?: Array<{ id?: unknown; placeId?: unknown }>;
              results?: Array<{ id?: unknown; placeId?: unknown }>;
            };
            const list = searchPayload.venues || searchPayload.results || [];
            const matchedId = list
              .map((item) => (typeof item.placeId === 'string' ? item.placeId : typeof item.id === 'string' ? item.id : ''))
              .find(Boolean);
            if (matchedId) {
              found = await fetchPhotoById(matchedId);
            }
          }
        }
        sharedPlanPhotoCache.set(cacheKey, found);
        setHydratedPhoto(found);
      } catch {
        // Ignore abort/network errors and keep fallback icon.
      }
    })();

    return () => controller.abort();
  }, [cacheKey, initialUri, isVisible, plan]);

  const photoUri = !imageFailed ? (initialUri || hydratedPhoto?.uri || null) : null;
  const attribution = plan?.venuePhotoAttribution || hydratedPhoto?.attribution || null;
  const areaLabel = plan ? derivePandaMeArea(plan.venueAddress, plan.neighborhood) : '';

  return (
    <View style={styles.sharedPlanCard}>
      {photoUri ? (
        <View style={styles.sharedPlanPhotoWrap}>
          <Image
            source={{ uri: photoUri }}
            cachePolicy="memory"
            contentFit="cover"
            transition={140}
            onError={() => setImageFailed(true)}
            style={styles.sharedPlanPhoto}
            accessibilityLabel={`${plan?.venueName || 'Shared plan'} venue photo`}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.28)']}
            style={styles.sharedPlanPhotoScrim}
          />
        </View>
      ) : (
        <View style={[styles.sharedPlanPhoto, styles.sharedPlanPhotoFallback]}>
          <Ionicons name="restaurant-outline" size={22} color={colors.green800} />
        </View>
      )}
      <View style={styles.sharedPlanCopy}>
        <Text style={styles.sharedPlanEyebrow}>SHARED PLAN</Text>
        <Text style={styles.sharedPlanName} numberOfLines={2}>
          {plan?.venueName || 'A table invitation'}
        </Text>
        <Text style={styles.sharedPlanMeta} numberOfLines={2}>
          {plan
            ? [areaLabel, tableDate(plan.dateTime)].filter(Boolean).join(' · ')
            : 'Open your Panda Me plans to view the invitation'}
        </Text>
        {plan?.venueAddress ? (
          <Text style={styles.sharedPlanAddress} numberOfLines={2}>
            {plan.venueAddress}
          </Text>
        ) : null}
        {attribution && photoUri ? (
          <Text style={styles.sharedAttribution} numberOfLines={1}>
            Photo: {attribution}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={canJoinPlan ? 'Join shared plan' : 'Open shared plan'}
          disabled={selectionMode}
          onPress={onAction}
          style={styles.sharedPlanAction}
          testID={testID}
        >
          <Text style={styles.sharedPlanActionText}>
            {canJoinPlan ? 'Join plan' : 'View plan'}
          </Text>
          <Ionicons name="arrow-forward" size={14} color={colors.ivory} />
        </Pressable>
      </View>
    </View>
  );
}

function SharedVenueMessageCard({
  venue,
  colors,
  styles,
  isVisible,
  disabled,
  onOpen,
  testID,
}: {
  venue: PandaSharedVenue;
  colors: ReturnType<typeof useColors>;
  styles: ReturnType<typeof createStyles>;
  isVisible: boolean;
  disabled: boolean;
  onOpen: () => void;
  testID: string;
}) {
  const [photo, setPhoto] = useState<SharedVenuePhoto | null>(null);
  const [photoRequestFinished, setPhotoRequestFinished] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    if (!isVisible || photoRequestFinished || venue.source !== 'google_places') return undefined;
    const controller = new AbortController();
    void fetch(
      `${PANDA_RUNTIME_API.replace(/\/+$/, '')}/api/partner/venues/${encodeURIComponent(venue.placeId)}/photos?limit=1`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) return null;
        const payload = await response.json() as {
          photos?: Array<{ path?: unknown; attribution?: unknown }>;
        };
        const candidate = payload.photos?.find((item) => resolveSharedVenuePhotoUri(item.path));
        const uri = resolveSharedVenuePhotoUri(candidate?.path);
        if (!candidate || !uri) return null;
        const attribution = Array.isArray(candidate.attribution)
          ? candidate.attribution
            .map((item) => item && typeof item === 'object' && 'displayName' in item
              && typeof item.displayName === 'string'
              ? item.displayName.trim()
              : '')
            .filter(Boolean)
            .join(', ')
          : typeof candidate.attribution === 'string'
            ? candidate.attribution.trim()
            : '';
        return { uri, attribution: attribution || venue.name };
      })
      .then((result) => {
        if (!controller.signal.aborted) {
          setPhoto(result);
          setPhotoRequestFinished(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhotoRequestFinished(true);
      });
    return () => controller.abort();
  }, [isVisible, photoRequestFinished, venue.name, venue.placeId, venue.source]);

  const legacyPhotoUri = resolveSharedVenuePhotoUri(venue.photoUri);
  const photoUri = photo?.uri || legacyPhotoUri;
  const attribution = photo?.attribution || (photoUri ? venue.photoAttribution : undefined);
  useEffect(() => setImageFailed(false), [photoUri]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${venue.name}`}
      disabled={disabled}
      onPress={onOpen}
      style={styles.sharedCard}
      testID={testID}
    >
      {photoUri && !imageFailed ? (
        <Image
          source={{ uri: photoUri }}
          cachePolicy="memory"
          contentFit="cover"
          transition={140}
          onError={() => setImageFailed(true)}
          style={styles.sharedPhoto}
        />
      ) : (
        <View style={[styles.sharedPhoto, styles.sharedPhotoFallback]}>
          <Ionicons name="restaurant-outline" size={27} color={colors.honeySoft} />
          <Text style={styles.sharedPhotoLabel}>A PLACE FOR YOUR CIRCLE</Text>
        </View>
      )}
      <View style={styles.sharedCopy}>
        <View style={styles.sharedTypePill}>
          <Text style={styles.sharedTypeText} numberOfLines={1}>
            {formatSharedVenueType(venue.type || venue.category)}
          </Text>
        </View>
        <Text style={styles.sharedName} numberOfLines={2}>{venue.name}</Text>
        <View style={styles.sharedFacts}>
          {venue.rating ? <Text style={styles.sharedFact}>★ {venue.rating}</Text> : null}
          {venue.price ? <Text style={styles.sharedFact}>{venue.price}</Text> : null}
          {typeof venue.openNow === 'boolean' ? (
            <Text style={[styles.sharedFact, venue.openNow ? styles.sharedOpen : styles.sharedClosed]}>
              {venue.openNow ? 'Open now' : 'Closed now'}
            </Text>
          ) : null}
        </View>
        <View style={styles.sharedAddressRow}>
          <Ionicons name="location-outline" size={13} color={colors.green800} />
          <Text style={styles.sharedAddressText} numberOfLines={2}>
            {venue.fullAddress || venue.neighborhood || 'Address unavailable'}
          </Text>
        </View>
        {venue.phone ? (
          <Text style={styles.sharedContact} numberOfLines={1}>Phone · {venue.phone}</Text>
        ) : null}
        {venue.website ? (
          <Text style={styles.sharedContact} numberOfLines={1}>
            Website · {venue.website.replace(/^https?:\/\//i, '')}
          </Text>
        ) : null}
        {attribution ? (
          <Text style={styles.sharedAttribution} numberOfLines={1}>Photo: {attribution}</Text>
        ) : null}
        <View style={styles.sharedAction}>
          <Text style={styles.sharedActionText}>Open venue</Text>
          <Ionicons name="arrow-forward" size={14} color={colors.green800} />
        </View>
      </View>
    </Pressable>
  );
}

function createStyles(c: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    inboxGestureRoot: { flex: 1 },
    scrim: { backgroundColor: c.overlay, flex: 1, justifyContent: 'flex-end' },
    sheetWrap: { maxHeight: '94%' },
    sheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingHorizontal: 22,
      paddingTop: 10,
    },
    flexContent: { flex: 1, minHeight: 0 },
    handle: {
      alignSelf: 'center',
      backgroundColor: c.border,
      borderRadius: 4,
      height: 4,
      marginBottom: 18,
      width: 40,
    },
    header: { alignItems: 'center', flexDirection: 'row', gap: 10, justifyContent: 'space-between' },
    titleCopy: { flex: 1, minWidth: 0 },
    eyebrow: {
      color: c.green800,
      fontFamily: 'Inter_700Bold',
      fontSize: 9,
      letterSpacing: 1.6,
    },
    title: {
      color: c.foreground,
      fontFamily: 'Georgia',
      fontSize: 24,
      letterSpacing: -0.6,
      marginTop: 5,
    },
    headerActions: { alignItems: 'center', flexDirection: 'row', gap: 7 },
    selectButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 14,
      justifyContent: 'center',
      minHeight: 38,
      paddingHorizontal: 12,
    },
    selectButtonActive: { backgroundColor: c.green800 },
    selectText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 11 },
    selectTextActive: { color: c.ivory },
    clearChatButton: {
      alignItems: 'center',
      backgroundColor: c.honeySoft,
      borderRadius: 14,
      flexDirection: 'row',
      gap: 4,
      justifyContent: 'center',
      minHeight: 38,
      paddingHorizontal: 9,
    },
    clearChatText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 10 },
    closeButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 20,
      height: 39,
      justifyContent: 'center',
      width: 39,
    },
    backLink: { alignItems: 'center', alignSelf: 'flex-start', flexDirection: 'row', gap: 5, paddingVertical: 12 },
    backLinkText: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    inboxSubtitle: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      marginBottom: 12,
      marginTop: 5,
    },
    inboxTabs: {
      backgroundColor: c.secondary,
      borderRadius: 14,
      flexDirection: 'row',
      gap: 5,
      marginBottom: 8,
      padding: 4,
    },
    inboxTab: {
      alignItems: 'center',
      borderRadius: 11,
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      height: 36,
      justifyContent: 'center',
    },
    inboxTabActive: { backgroundColor: c.card },
    inboxTabText: { color: c.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    inboxTabTextActive: { color: c.green900 },
    inboxUnreadDot: { backgroundColor: c.honey, borderRadius: 4, height: 7, width: 7 },
    inboxList: { flex: 1 },
    threadRow: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderBottomColor: c.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 12,
      minHeight: 76,
      paddingVertical: 11,
    },
    swipeDelete: {
      alignItems: 'center',
      backgroundColor: c.destructive,
      justifyContent: 'center',
      marginBottom: StyleSheet.hairlineWidth,
      minHeight: 76,
      width: 88,
    },
    swipeDeleteText: { color: c.ivory, fontFamily: 'Inter_700Bold', fontSize: 10, marginTop: 3 },
    swipeDeleteHint: { color: c.ivory, fontFamily: 'Inter_400Regular', fontSize: 8, marginTop: 1, opacity: 0.9 },
    threadAvatarWrap: { height: 50, width: 50 },
    groupAvatarStack: { height: 50, position: 'relative', width: 50 },
    groupAvatarItem: { position: 'absolute' },
    groupAvatarFirst: { left: 0, top: 0, zIndex: 2 },
    groupAvatarSecond: { bottom: 0, right: 0, zIndex: 1 },
    threadUnreadDot: {
      backgroundColor: c.honey,
      borderColor: c.card,
      borderRadius: 6,
      borderWidth: 2,
      height: 12,
      position: 'absolute',
      right: 0,
      top: 0,
      width: 12,
    },
    threadCopy: { flex: 1, minWidth: 0 },
    threadTitleRow: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
    threadName: { color: c.foreground, flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
    threadNameUnread: { fontFamily: 'Inter_700Bold' },
    threadTime: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 },
    threadPreview: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 5 },
    threadPreviewUnread: { color: c.green800, fontFamily: 'Inter_600SemiBold' },
    venuesComingSoon: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 20,
      borderWidth: 1,
      gap: 8,
      justifyContent: 'center',
      marginTop: 8,
      minHeight: 210,
      padding: 24,
    },
    venuesComingSoonIcon: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderRadius: 18,
      height: 54,
      justifyContent: 'center',
      marginBottom: 3,
      width: 54,
    },
    comingSoonBadge: {
      backgroundColor: c.honeySoft,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    comingSoonBadgeText: { color: c.goldDeep, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.8 },
    selectionToolbar: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 12,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 8,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },
    selectionCount: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    deleteButton: {
      alignItems: 'center',
      backgroundColor: c.destructive,
      borderRadius: 9,
      flexDirection: 'row',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 7,
    },
    deleteButtonText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    messageList: { flex: 1, minHeight: 0 },
    messageListContent: { paddingBottom: 16, paddingTop: 8 },
    messageListEmpty: { flexGrow: 1, justifyContent: 'center' },
    messageRow: { alignItems: 'flex-end', flexDirection: 'row', marginBottom: 9 },
    messageRowMine: { justifyContent: 'flex-end' },
    messageAvatar: { marginBottom: 2, marginRight: 7 },
    messageAvatarMine: { marginLeft: 7, marginRight: 0 },
    messageBubble: {
      borderRadius: 18,
      borderWidth: 1,
      maxWidth: '82%',
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    messageOther: {
      backgroundColor: c.secondary,
      borderBottomLeftRadius: 7,
      borderColor: c.border,
    },
    messageOwn: {
      backgroundColor: c.green800,
      borderBottomRightRadius: 7,
      borderColor: c.green800,
    },
    messageBubbleWide: { maxWidth: '86%', minWidth: '72%' },
    messageSelected: { borderColor: c.honey, borderWidth: 2 },
    messageText: { color: c.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
    messageOwnText: { color: c.ivory },
    messageTime: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9, marginTop: 5, textAlign: 'right' },
    messageOwnTime: { color: c.mint100 },
    quickReactionBar: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 18,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 3,
      marginBottom: 8,
      paddingHorizontal: 5,
      paddingVertical: 4,
    },
    quickReactionButton: { alignItems: 'center', height: 33, justifyContent: 'center', width: 34 },
    quickReactionEmoji: { fontSize: 19 },
    reactionChips: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7 },
    reactionChip: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 10,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    reactionChipMine: { backgroundColor: c.honeySoft, borderColor: c.goldLine },
    reactionEmoji: { fontSize: 12 },
    reactionCount: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 9 },
    sharedCard: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 14,
      borderWidth: 1,
      marginTop: 9,
      overflow: 'hidden',
    },
    sharedPhoto: { height: 142, width: '100%' },
    sharedPhotoFallback: {
      alignItems: 'center',
      backgroundColor: c.green800,
      gap: 7,
      justifyContent: 'center',
    },
    sharedPhotoLabel: { color: c.ivory, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.2 },
    sharedCopy: { gap: 3, padding: 12 },
    sharedTypePill: {
      alignSelf: 'flex-start',
      backgroundColor: c.honeySoft,
      borderRadius: 999,
      marginBottom: 3,
      maxWidth: '100%',
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    sharedTypeText: { color: c.green900, fontFamily: 'Inter_700Bold', fontSize: 9 },
    sharedName: { color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 13, lineHeight: 18 },
    sharedFacts: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
    sharedFact: { backgroundColor: c.secondary, borderRadius: 999, color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 9, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 4 },
    sharedOpen: { backgroundColor: c.mint100, color: c.green800 },
    sharedClosed: { backgroundColor: c.honeySoft, color: c.goldDeep },
    sharedAddressRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 5, marginTop: 3 },
    sharedAddressText: { color: c.mutedForeground, flex: 1, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 14 },
    sharedContact: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9, lineHeight: 14, marginTop: 3 },
    sharedAttribution: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 8, marginTop: 2 },
    sharedAction: {
      alignItems: 'center',
      borderTopColor: c.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 9,
      paddingTop: 8,
    },
    sharedActionText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 10 },
    sharedPlanCard: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 14,
      borderWidth: 1,
      marginTop: 9,
      overflow: 'hidden',
    },
    sharedPlanPhotoWrap: { height: 150, width: '100%', position: 'relative', overflow: 'hidden' },
    sharedPlanPhoto: { height: 150, width: '100%' },
    sharedPlanPhotoScrim: { bottom: 0, height: 52, left: 0, position: 'absolute', right: 0 },
    sharedPlanPhotoFallback: { alignItems: 'center', backgroundColor: c.mint100, justifyContent: 'center' },
    sharedPlanCopy: { padding: 10 },
    sharedPlanEyebrow: { color: c.goldDeep, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.1 },
    sharedPlanName: { color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 12, marginTop: 4 },
    sharedPlanMeta: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9, lineHeight: 14, marginTop: 4 },
    sharedPlanAddress: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 9, lineHeight: 14, marginTop: 4 },
    sharedPlanAction: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 10,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 9,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    sharedPlanActionText: { color: c.ivory, fontFamily: 'Inter_700Bold', fontSize: 10 },
    shareOverlay: {
      ...StyleSheet.absoluteFillObject,
      justifyContent: 'flex-end',
      zIndex: 5,
    },
    shareBackdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: c.overlay,
    },
    shareSheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      maxHeight: '82%',
      minHeight: 300,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    shareHeader: { alignItems: 'center', flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
    shareTitle: { color: c.foreground, fontFamily: 'Georgia', fontSize: 22, marginTop: 5 },
    shareSubtitle: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginBottom: 12, marginTop: 6 },
    shareViewPlansButton: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 11,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 7,
      marginTop: -4,
      minHeight: 34,
      paddingHorizontal: 10,
    },
    shareViewPlansText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 10 },
    shareSearchBox: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 13,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 8,
      height: 42,
      paddingHorizontal: 11,
    },
    shareSearchInput: { color: c.foreground, flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12, minWidth: 0 },
    shareList: { flex: 1, marginTop: 8 },
    shareVenueRow: {
      alignItems: 'center',
      borderBottomColor: c.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 11,
      minHeight: 72,
      paddingVertical: 9,
    },
    shareVenuePhoto: { backgroundColor: c.secondary, borderRadius: 12, height: 52, width: 58 },
    shareVenuePhotoFallback: { alignItems: 'center', justifyContent: 'center' },
    shareVenueCopy: { flex: 1, minWidth: 0 },
    shareVenueName: { color: c.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    shareVenueMeta: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 4 },
    shareEmptyState: { alignItems: 'center', flex: 1, gap: 7, justifyContent: 'center', paddingHorizontal: 20 },
    shareEmpty: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, paddingVertical: 25, textAlign: 'center' },
    emojiPicker: {
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 15,
      borderWidth: 1,
      marginBottom: 6,
      paddingBottom: 8,
      paddingTop: 6,
    },
    reactionPickerLabel: {
      color: c.green900,
      fontFamily: 'Inter_700Bold',
      fontSize: 10,
      marginBottom: 4,
      paddingHorizontal: 10,
    },
    emojiCategories: { gap: 6, paddingHorizontal: 8 },
    emojiCategory: { borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6 },
    emojiCategoryActive: { backgroundColor: c.card },
    emojiCategoryText: { color: c.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 9 },
    emojiCategoryTextActive: { color: c.green900 },
    emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 9, paddingTop: 5 },
    emojiCell: { alignItems: 'center', height: 36, justifyContent: 'center', width: '16.4%' },
    emojiCharacter: { fontSize: 21 },
    emojiToggle: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 14,
      height: 42,
      justifyContent: 'center',
      width: 42,
    },
    shareVenueToggle: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 14,
      height: 42,
      justifyContent: 'center',
      width: 42,
    },
    planTableToggle: {
      alignItems: 'center',
      backgroundColor: c.honeySoft,
      borderRadius: 14,
      height: 42,
      justifyContent: 'center',
      width: 42,
    },
    composer: { alignItems: 'center', flexDirection: 'row', gap: 9, paddingTop: 10 },
    composeInput: {
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 15,
      borderWidth: 1,
      color: c.foreground,
      flex: 1,
      fontFamily: 'Inter_400Regular',
      fontSize: 14,
      height: 52,
      minWidth: 0,
      paddingHorizontal: 14,
    },
    sendButton: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 15,
      height: 52,
      justifyContent: 'center',
      width: 52,
    },
    disabled: { opacity: 0.55 },
    planPreview: {
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 20,
      borderWidth: 1,
      marginTop: 14,
      overflow: 'hidden',
    },
    planDetailsScroll: { flex: 1, minHeight: 0 },
    planDetailsContent: { paddingBottom: 20 },
    planPhoto: { height: 180, width: '100%' },
    planPhotoFallback: { alignItems: 'center', backgroundColor: c.mint100, justifyContent: 'center' },
    planPhotoCaption: { marginTop: 0, paddingHorizontal: 12, paddingVertical: 5 },
    planPreviewBody: { padding: 16 },
    planEyebrow: { color: c.goldDeep, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.2 },
    planName: { color: c.foreground, fontFamily: 'Georgia', fontSize: 24, marginTop: 7 },
    planDetails: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 17, marginTop: 7 },
    planAddress: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 11, lineHeight: 16, marginTop: 7 },
    planAttribution: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 8, marginTop: 5 },
    planDirections: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: c.honeySoft,
      borderRadius: 10,
      flexDirection: 'row',
      gap: 6,
      marginTop: 12,
      minHeight: 36,
      paddingHorizontal: 11,
    },
    planDirectionsText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 10 },
    planGuestSection: { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth, gap: 8, marginTop: 14, paddingTop: 12 },
    planGuestHeadingRow: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
    planGuestHeading: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.1 },
    planGuestCount: { color: c.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 9 },
    planGuestRow: { alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 36 },
    planGuestName: { color: c.foreground, flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    planGuestStatus: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 9 },
    planActions: { flexDirection: 'row', gap: 8, marginTop: 15 },
    planStatus: {
      color: c.green800,
      fontFamily: 'Inter_600SemiBold',
      fontSize: 11,
      marginTop: 14,
    },
    planPrimary: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 12,
      flex: 1,
      justifyContent: 'center',
      minHeight: 42,
    },
    planPrimaryText: { color: c.ivory, fontFamily: 'Inter_700Bold', fontSize: 11 },
    planSecondary: {
      alignItems: 'center',
      borderColor: c.border,
      borderRadius: 12,
      borderWidth: 1,
      flex: 1,
      justifyContent: 'center',
      minHeight: 42,
    },
    planSecondaryText: { color: c.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    planOpen: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 12,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 10,
      minHeight: 42,
      paddingHorizontal: 12,
    },
    planOpenText: { color: c.ivory, fontFamily: 'Inter_700Bold', fontSize: 11 },
    emptyState: { alignItems: 'center', gap: 7, justifyContent: 'center', paddingHorizontal: 22, paddingVertical: 28 },
    emptyTitle: { color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 13, marginTop: 4, textAlign: 'center' },
    emptyBody: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, textAlign: 'center' },
  });
}
