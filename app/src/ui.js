import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { C } from './theme';

export const T = ({ style, children, ...rest }) => <Text style={[s.text, style]} {...rest}>{children}</Text>;
export const Muted = ({ style, children }) => <T style={[s.muted, style]}>{children}</T>;
export const Title = ({ children }) => <T style={s.title} accessibilityRole="header">{children}</T>;
export const Row = ({ style, children }) => <View style={[s.row, style]}>{children}</View>;
export const Card = ({ style, children }) => <View style={[s.card, style]}>{children}</View>;

export const Screen = ({ children }) => (
  <ScrollView style={s.fill} contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">{children}</ScrollView>
);

export function Button({ label, onPress, disabled, reason, kind = 'primary' }) {
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
        style={[s.button, kind === 'quiet' && s.quiet, disabled && s.disabled]}>
        <T style={[s.buttonText, kind === 'primary' && !disabled && s.onLime, disabled && s.muted]}>{label}</T>
      </Pressable>
      {disabled && reason ? <Muted style={s.center}>{reason}</Muted> : null}
    </View>
  );
}

export function Link({ label, onPress }) {
  return <Pressable accessibilityRole="link" onPress={onPress} style={s.link}><T style={s.linkText}>{label}</T></Pressable>;
}

export function Tabs({ items, value, onChange, small }) {
  return (
    <Row style={s.tabs}>
      {items.map(([id, label]) => (
        <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: id === value }} onPress={() => onChange(id)}
          style={[s.tab, id === value && (small ? s.tabSmallOn : s.tabOn)]}>
          <T style={small ? s.tabSmallText : s.tabText} numberOfLines={1}>{label}</T>
        </Pressable>
      ))}
    </Row>
  );
}

export function Field({ label, hint, ...input }) {
  return (
    <View style={s.field}>
      <T style={s.label}>{label}{hint ? <T style={s.muted}>  {hint}</T> : null}</T>
      <TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} placeholderTextColor={C.faint} style={s.input} {...input} />
    </View>
  );
}

// Grey blocks while loading; a retry line if the first load failed.
export function Waiting({ error, reload }) {
  if (error) return <Card><T>{error}</T><Button label="TRY AGAIN" kind="quiet" onPress={reload} /></Card>;
  return <View accessibilityLabel="Loading">{[0, 1, 2].map((i) => <View key={i} style={s.shimmer} />)}</View>;
}

export const Empty = ({ children }) => <Card><Muted style={s.center}>{children}</Muted></Card>;

const s = StyleSheet.create({
  fill: { flex: 1 },
  screen: { padding: 16, gap: 12 },
  text: { color: C.white, fontSize: 14, fontVariant: ['tabular-nums'] },
  muted: { color: C.muted, fontSize: 12 },
  center: { textAlign: 'center' },
  title: { fontSize: 22, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { backgroundColor: C.charcoal, borderColor: C.border, borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  button: { minHeight: 48, borderRadius: 12, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  quiet: { backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.violet },
  disabled: { backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.border },
  buttonText: { fontSize: 15, fontWeight: '600' },
  onLime: { color: C.black },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: C.violetSoft },
  tabs: { gap: 6 },
  tab: { flex: 1, minHeight: 44, borderRadius: 10, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.charcoal },
  tabOn: { backgroundColor: C.violet, borderColor: C.violet },
  tabSmallOn: { borderColor: C.lime },
  tabText: { fontSize: 12, fontWeight: '600' },
  tabSmallText: { fontSize: 10, fontWeight: '600' },
  field: { gap: 6 },
  label: { fontWeight: '600' },
  input: { minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, color: C.white, paddingHorizontal: 12, fontSize: 16 },
  shimmer: { height: 72, borderRadius: 14, backgroundColor: C.charcoal, marginBottom: 12 },
});
