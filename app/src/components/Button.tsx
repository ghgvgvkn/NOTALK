// The only button in the app. Three intents, three sizes, one gradient —
// and that gradient appears exactly once per screen, on the primary action.

import React, { useRef } from 'react';
import { ActivityIndicator, Pressable, View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { control, motion, radius, space, TOUCH_MIN } from '../theme/tokens.ts';
import { Icon, type IconName } from '../theme/icons.tsx';
import { useTheme } from './Theme.tsx';
import { Text } from './Text.tsx';

interface Props {
  label: string;
  onPress?: () => void;
  intent?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  style?: ViewStyle;
}

const DOUBLE_TAP_GUARD_MS = 700;

export function Button({
  label, onPress, intent = 'primary', size = 'md',
  icon, iconRight, disabled, loading, full = true, style,
}: Props) {
  const { c } = useTheme();
  const h = Math.max(control.height[size], TOUCH_MIN);
  const isPrimary = intent === 'primary';

  const tone = intent === 'danger' ? c.danger : intent === 'ghost' ? c.textSecondary : c.textPrimary;
  const border = intent === 'danger' ? c.danger : intent === 'ghost' ? 'transparent' : c.border;

  const base: ViewStyle = {
    height: h,
    borderRadius: radius.md,
    paddingHorizontal: control.paddingX[size],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    alignSelf: full ? 'stretch' : 'flex-start',
    opacity: disabled ? 0.4 : 1,
  };

  const content = (
    <>
      {icon ? <Icon name={icon} size={18} color={isPrimary ? c.textOnAccent : tone} /> : null}
      {loading
        ? <ActivityIndicator size="small" color={isPrimary ? c.textOnAccent : tone} />
        : <Text role="body" weight="semibold" tone={isPrimary ? 'onAccent' : undefined}
            style={isPrimary ? undefined : { color: tone }}>{label}</Text>}
      {iconRight ? <Icon name={iconRight} size={18} color={isPrimary ? c.textOnAccent : tone} /> : null}
    </>
  );

  // A double tap on "Request your chauffeur" used to fire twice — two requests,
  // two screens pushed. Swallow anything inside one interaction window; the
  // guard lives here so no screen has to remember it.
  const lastPressAt = useRef(0);
  const guardedPress = () => {
    const now = Date.now();
    if (now - lastPressAt.current < DOUBLE_TAP_GUARD_MS) return;
    lastPressAt.current = now;
    onPress?.();
  };

  return (
    <Pressable
      onPress={disabled || loading ? undefined : guardedPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      style={({ pressed }) => [
        { transform: [{ scale: pressed && !disabled ? 0.985 : 1 }] },
        style,
      ]}
    >
      {isPrimary ? (
        <LinearGradient
          colors={c.accentGradient as readonly [string, string, ...string[]]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={base}
        >
          {content}
        </LinearGradient>
      ) : (
        <View style={[base, { borderWidth: intent === 'ghost' ? 0 : 1, borderColor: border }]}>
          {content}
        </View>
      )}
    </Pressable>
  );
}

export const BUTTON_PRESS_MS = motion.fast;
