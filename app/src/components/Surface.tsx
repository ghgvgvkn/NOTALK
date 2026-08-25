// Card · ListRow · Chip · Badge · Field · Stat · Divider.
// Flat surfaces separated by hairlines. No gradients here — those belong to
// the primary button alone.

import React from 'react';
import { Pressable, TextInput, View, type ViewStyle } from 'react-native';
import { control, elevation, radius, space, TOUCH_MIN, type as typeScale } from '../theme/tokens.ts';
import { Icon, type IconName } from '../theme/icons.tsx';
import { useTheme } from './Theme.tsx';
import { Text } from './Text.tsx';

export function Card({ children, style, padded = true, raised }: {
  children: React.ReactNode; style?: ViewStyle; padded?: boolean; raised?: boolean;
}) {
  const { c } = useTheme();
  return (
    <View style={[{
      backgroundColor: c.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      padding: padded ? space[4] : 0,
      ...(raised ? elevation.raised : elevation.flat),
    }, style]}>
      {children}
    </View>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme();
  return <View style={{ height: 1, backgroundColor: c.divider, marginLeft: inset }} />;
}

/** The workhorse row: icon · title/subtitle · trailing value or chevron. */
export function ListRow({
  icon, title, subtitle, value, onPress, danger, last,
}: {
  icon?: IconName; title: string; subtitle?: string; value?: string;
  onPress?: () => void; danger?: boolean; last?: boolean;
}) {
  const { c, rtl } = useTheme();
  const body = (
    <View style={{
      minHeight: TOUCH_MIN + space[2],
      flexDirection: rtl ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: space[3],
      paddingVertical: space[3],
    }}>
      {icon ? (
        <View style={{
          width: 36, height: 36, borderRadius: radius.sm,
          backgroundColor: danger ? c.dangerSoft : c.accentSoft,
          alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon name={icon} size={18} color={danger ? c.danger : c.accent} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text role="body" tone={danger ? 'danger' : 'primary'}>{title}</Text>
        {subtitle ? <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {value ? <Text role="callout" tone="secondary" mono>{value}</Text> : null}
      {onPress ? <Icon name="chevronRight" size={16} color={c.textTertiary} /> : null}
    </View>
  );
  return (
    <View>
      {onPress
        ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{body}</Pressable>
        : body}
      {last ? null : <Divider inset={icon ? 36 + space[3] : 0} />}
    </View>
  );
}

/** Selectable pill. Meets the touch minimum — the old 30pt chips did not. */
export function Chip({ label, selected, onPress, tone = 'accent', icon }: {
  label: string; selected?: boolean; onPress?: () => void;
  tone?: 'accent' | 'info' | 'positive' | 'danger'; icon?: IconName;
}) {
  const { c } = useTheme();
  const color = { accent: c.accent, info: c.info, positive: c.positive, danger: c.danger }[tone];
  const soft = { accent: c.accentSoft, info: c.infoSoft, positive: c.positiveSoft, danger: c.dangerSoft }[tone];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        minHeight: TOUCH_MIN - 4,
        paddingHorizontal: space[4],
        paddingVertical: space[2] + 2,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: selected ? color : c.border,
        backgroundColor: selected ? soft : 'transparent',
        flexDirection: 'row', alignItems: 'center', gap: space[2],
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={15} color={selected ? color : c.textSecondary} /> : null}
      <Text role="callout" style={{ color: selected ? color : c.textSecondary }}>{label}</Text>
    </Pressable>
  );
}

/** Read-only status marker. Never tappable — that is what Chip is for. */
export function Badge({ label, tone = 'neutral' }: {
  label: string; tone?: 'neutral' | 'positive' | 'info' | 'warning' | 'danger' | 'accent';
}) {
  const { c } = useTheme();
  const color = {
    neutral: c.textSecondary, positive: c.positive, info: c.info,
    warning: c.warning, danger: c.danger, accent: c.accent,
  }[tone];
  return (
    <View style={{
      paddingHorizontal: space[2] + 2, paddingVertical: space[1],
      borderRadius: radius.pill, borderWidth: 1, borderColor: color + '55',
    }}>
      <Text role="micro" upper mono style={{ color }}>{label}</Text>
    </View>
  );
}

export function Field({
  label, value, placeholder, onChangeText, icon, keyboardType, secure,
  editable = true, multiline,
}: {
  label?: string; value?: string; placeholder?: string;
  onChangeText?: (t: string) => void; icon?: IconName;
  keyboardType?: 'default' | 'phone-pad' | 'email-address' | 'number-pad';
  secure?: boolean; editable?: boolean; multiline?: boolean;
}) {
  const { c, rtl } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      {label ? <Text role="micro" upper tone="secondary">{label}</Text> : null}
      <View style={{
        minHeight: multiline ? control.height.lg * 2 : control.height.lg,
        flexDirection: rtl ? 'row-reverse' : 'row',
        alignItems: multiline ? 'flex-start' : 'center', gap: space[3],
        paddingHorizontal: space[4],
        paddingVertical: multiline ? space[3] : 0,
        borderRadius: radius.md,
        borderWidth: 1, borderColor: c.border,
        backgroundColor: c.surface,
      }}>
        {icon ? <Icon name={icon} size={18} color={c.textTertiary} /> : null}
        <TextInput
          value={value}
          placeholder={placeholder}
          placeholderTextColor={c.textTertiary}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          secureTextEntry={secure}
          editable={editable}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          accessibilityLabel={label ?? placeholder}
          style={{
            flex: 1, color: c.textPrimary,
            ...typeScale.body,
            textAlign: rtl ? 'right' : 'left',
            ...(multiline ? { minHeight: control.height.lg * 1.6 } : null),
          }}
        />
      </View>
    </View>
  );
}

/** One number with its label. The number is mono so columns align. */
export function Stat({ value, label, tone = 'primary', note }: {
  value: string; label: string;
  tone?: 'primary' | 'positive' | 'accent' | 'danger' | 'info'; note?: string;
}) {
  const { c } = useTheme();
  const color = {
    primary: c.textPrimary, positive: c.positive,
    accent: c.accent, danger: c.danger, info: c.info,
  }[tone];
  return (
    <View style={{
      flex: 1, minWidth: 0,
      padding: space[4], borderRadius: radius.md,
      borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
    }}>
      <Text role="heading" mono weight="medium" style={{ color }}>{value}</Text>
      <Text role="micro" upper tone="secondary" style={{ marginTop: space[2] }}>{label}</Text>
      {note ? <Text role="caption" tone="tertiary" style={{ marginTop: space[1] }}>{note}</Text> : null}
    </View>
  );
}

export function Row({ children, gap = space[2], style }: {
  children: React.ReactNode; gap?: number; style?: ViewStyle;
}) {
  const { rtl } = useTheme();
  return (
    <View style={[{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap }, style]}>
      {children}
    </View>
  );
}

export function Stack({ children, gap = space[4], style }: {
  children: React.ReactNode; gap?: number; style?: ViewStyle;
}) {
  return <View style={[{ gap }, style]}>{children}</View>;
}
