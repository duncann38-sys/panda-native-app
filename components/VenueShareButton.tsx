import { Ionicons } from '@expo/vector-icons';
import {
  Alert,
  Pressable,
  Share,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import type { Venue } from '@/data/venues';
import { buildVenueShareContent } from '@/utils/venue-sharing';

type VenueShareButtonProps = {
  venue: Venue;
  backgroundColor: string;
  iconColor: string;
  borderColor?: string;
  label?: string;
  labelColor?: string;
  iconSize?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  onShare?: () => void;
};

export function VenueShareButton({
  venue,
  backgroundColor,
  iconColor,
  borderColor = 'transparent',
  label,
  labelColor,
  iconSize = 16,
  testID,
  style,
  textStyle,
  onShare,
}: VenueShareButtonProps) {
  const handleShare = async () => {
    if (onShare) {
      onShare();
      return;
    }

    try {
      await Share.share(buildVenueShareContent(venue), {
        dialogTitle: `Share ${venue.name}`,
      });
    } catch {
      Alert.alert('Unable to share', 'Please try again.');
    }
  };

  return (
    <Pressable
      testID={testID ?? `share-venue-${venue.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Share ${venue.name} with friends`}
      accessibilityHint="Opens your device share options with the venue address and map link."
      hitSlop={6}
      onPress={(event) => {
        event.stopPropagation();
        void handleShare();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor, borderColor },
        style,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name="share-social-outline" size={iconSize} color={iconColor} />
      {label ? <Text style={[styles.label, { color: labelColor ?? iconColor }, textStyle]}>{label}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    height: 38,
    justifyContent: 'center',
    minWidth: 38,
    paddingHorizontal: 9,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.62,
    transform: [{ scale: 0.96 }],
  },
});
