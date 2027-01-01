import { Fragment, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { attackSummary, cornerDefenceSummary, cornerSummary, defenceSummary } from '../tacticAdvice';
import { C } from '../theme';
import { Button, Card, Muted, Row, T } from '../ui';

const LINE = '#2C5140';
const YELLOW = '#FACC15';

// A row of choices that always shows every option in full
export function Segments({ label, options, value, onChange, perRow = options.length, dense }) {
  const active = (id) => (Array.isArray(value) ? value.includes(id) : value === id);
  const rows = [];
  for (let i = 0; i < options.length; i += perRow) rows.push(options.slice(i, i + perRow));
  return (
    <View style={{ gap: 6 }}>
      {label ? <T style={{ fontWeight: '700', fontSize: 13 }}>{label}</T> : null}
      {rows.map((row) => (
        <Row key={row[0][0]} style={{ gap: 6 }}>
          {row.map(([id, text]) => (
            <Pressable key={String(id)} accessibilityRole="button" accessibilityState={{ selected: active(id) }} onPress={() => onChange(id)}
              style={[s.segment, dense && { minHeight: 34 }, active(id) && s.segmentOn]}>
              <T style={{ fontSize: 12, fontWeight: '600', textAlign: 'center' }}>{text}</T>
            </Pressable>
          ))}
        </Row>
      ))}
    </View>
  );
}

// The attacking direction is up. Children draw in percentages of the pitch; `size` helps with arrows.
export function MiniPitch({ children, half = false, label }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return (
    <View accessibilityLabel={label} onLayout={(e) => setSize(e.nativeEvent.layout)} style={[s.pitch, { aspectRatio: half ? 1.45 : 1.3 }]}>
      {half ? null : <View style={[s.mark, { top: '50%', left: 0, right: 0, height: 1 }]} />}
      {half ? null : <View style={[s.mark, { left: '38%', right: '38%', top: '38%', bottom: '38%', borderRadius: 999, borderWidth: 1, backgroundColor: 'transparent' }]} />}
      <View style={[s.box, { top: -1, height: half ? '44%' : '16%' }]} />
      <View style={[s.box, { top: -1, height: half ? '17%' : '6%', left: '37%', right: '37%' }]} />
      {half ? null : <View style={[s.box, { bottom: -1, height: '16%' }]} />}
      {size.width ? children(size) : null}
    </View>
  );
}

// From one point to another, both in percent
export function Arrow({ size, from, to, color, width = 7, tail = false }) {
  const [x1, y1, x2, y2] = [from[0] * size.width, from[1] * size.height, to[0] * size.width, to[1] * size.height].map((v) => v / 100);
  const length = Math.hypot(x2 - x1, y2 - y1);
  const head = width * 1.5;
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: (x1 + x2) / 2 - head, top: (y1 + y2) / 2 - length / 2, width: head * 2, height: length, alignItems: 'center',
      transform: [{ rotateZ: `${Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI + 90}deg` }],
    }}>
      {tail ? null : <View style={{ width: 0, height: 0, borderLeftWidth: head, borderRightWidth: head, borderBottomWidth: head * 1.3, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color }} />}
      <View style={{ flex: 1, width, backgroundColor: color, opacity: 0.55, borderBottomLeftRadius: width / 2, borderBottomRightRadius: width / 2 }} />
    </View>
  );
}
export const Dot = ({ at, color, size = 14 }) => (
  <View pointerEvents="none" style={{ position: 'absolute', left: `${at[0]}%`, top: `${at[1]}%`, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, borderRadius: size / 2, backgroundColor: color, borderWidth: 1, borderColor: C.black }} />
);
const Tag = ({ at, children, color = C.white }) => (
  <View pointerEvents="none" style={[s.tag, { left: `${at[0]}%`, top: `${at[1]}%` }]}><T style={{ fontSize: 10, fontWeight: '700', color }}>{children}</T></View>
);
export const Zone = ({ left, top, width, height, color }) => (
  <View pointerEvents="none" style={{ position: 'absolute', left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, borderRadius: 10, backgroundColor: color, opacity: 0.22 }} />
);

function Summary({ text, risk }) {
  return (
    <Card style={{ borderColor: C.violet, gap: 3, paddingVertical: 9, paddingHorizontal: 12 }}>
      <T style={{ fontWeight: '600', fontSize: 13 }}>{text}</T>
      {risk ? <T style={{ fontSize: 12, color: YELLOW }}>{risk}</T> : null}
    </Card>
  );
}

// The pitch stays in view while the choices below it scroll, so every tap shows its effect
const Board = ({ top, pitch, note, summary, children }) => (
  <View style={{ flex: 1, gap: 8 }}>
    {top}{pitch}{note ? <Muted>{note}</Muted> : null}{summary}
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>{children}</ScrollView>
  </View>
);

const BOARDS = [['DEFENCE', 'Defence'], ['ATTACK', 'Attack'], ['SET PIECES', 'Set pieces']];
// Full-screen page around the three boards
export function BoardPage({ section, onSection, orders, capacity, changed, saving, canSave, onSave, onClose, children }) {
  const over = orders > capacity;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.black }}>
        <View style={s.page}>
          <Row style={{ minHeight: 44 }}>
            <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center', width: 84 }}><T style={{ color: C.lime, fontWeight: '700' }}>‹ Tactics</T></Pressable>
            <T style={{ flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600', color: over ? YELLOW : C.muted }}>{orders}/{capacity} orders{over ? ' · too many' : ''}</T>
            <Pressable accessibilityRole="button" disabled={!changed || saving || !canSave} onPress={onSave} style={[s.save, changed && canSave && { backgroundColor: C.lime, borderColor: C.lime }]}>
              <T style={{ fontWeight: '700', color: changed && canSave ? C.black : C.muted }}>{saving ? 'SAVING…' : changed ? 'SAVE' : 'SAVED'}</T>
            </Pressable>
          </Row>
          <Segments value={section} onChange={onSection} options={BOARDS} />
          {children}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const YES_NO = [[false, 'No'], [true, 'Yes']];

export function DefenceFields({ value, onChange }) {
  return (
    <>
        <Segments label="Defensive line" value={value.defensiveLine} onChange={(v) => onChange('defensiveLine', v)} options={[['DEEP', 'Deep'], ['BALANCED', 'Balanced'], ['HIGH', 'High']]} />
        <Segments label="Closing down" value={value.lineEngagement} onChange={(v) => onChange('lineEngagement', v)} options={[['SIT_BACK', 'Sit back'], ['OWN_HALF', 'Own half'], ['ALL_OVER', 'All over']]} />
        <Segments label="Tackling" value={value.tackling} onChange={(v) => onChange('tackling', v)} options={[['CAUTIOUS', 'Cautious'], ['NORMAL', 'Normal'], ['COMMITTED', 'Committed']]} />
        <Segments label="Offside trap" value={value.offsideTrap} onChange={(v) => onChange('offsideTrap', v)} options={YES_NO} />
        <Segments label="Time wasting" value={value.timeWasting} onChange={(v) => onChange('timeWasting', v)} options={YES_NO} />
    </>
  );
}

export function DefencePanel({ value, backs, onChange }) {
  const line = { DEEP: 80, BALANCED: 69, HIGH: 57 }[value.defensiveLine];
  const reach = { SIT_BACK: line - 14, OWN_HALF: Math.min(line - 18, 46), ALL_OVER: 12 }[value.lineEngagement];
  const color = { CAUTIOUS: C.violetSoft, NORMAL: YELLOW, COMMITTED: C.red }[value.tackling];
  const spread = (i) => (backs === 1 ? 50 : 14 + (72 / (backs - 1)) * i);
  return (
    <Board summary={<Summary {...defenceSummary(value)} />} pitch={(
      <MiniPitch label="How we defend">
        {(size) => (
          <>
            <Zone left={6} top={reach} width={88} height={line - reach} color={color} />
            {[25, 50, 75].map((x) => <Arrow key={x} size={size} from={[x, line - 4]} to={[x, reach + 1]} color={color} />)}
            <View style={{ position: 'absolute', left: '6%', right: '6%', top: `${line}%`, height: 3, marginTop: -1, backgroundColor: value.offsideTrap ? C.white : C.lime }} />
            {Array.from({ length: backs }, (_, i) => <Dot key={i} at={[spread(i), line]} color={C.lime} size={18} />)}
            <Dot at={[50, 95]} color={C.white} size={16} />
            {value.offsideTrap ? <Tag at={[50, Math.min(line + 7, 89)]}>OFFSIDE TRAP</Tag> : null}
            {value.timeWasting ? <Tag at={[82, 95]} color={YELLOW}>⏱ SLOW</Tag> : null}
          </>
        )}
      </MiniPitch>
    )}>
        <DefenceFields value={value} onChange={onChange} />
    </Board>
  );
}

const FINAL_THIRD = [['WHIPPED_CROSSES', 'Whipped crosses'], ['EARLY_CROSSES', 'Early crosses'], ['LOOK_FOR_OVERLAP', 'Look for overlap'], ['SHOOT_ON_SIGHT', 'Shoot on sight'],
  ['WORK_INTO_BOX', 'Work into box'], ['RUN_AT_DEFENCE', 'Run at defence'], ['THROUGH_BALLS', 'Through balls']];

export function AttackFields({ value, onChange }) {
  return (
    <>
        <Segments label="Passing style" value={value.passingStyle} onChange={(v) => onChange('passingStyle', v)} options={[['SHORT', 'Short'], ['MIXED', 'Mixed'], ['DIRECT', 'Direct'], ['LONG', 'Long']]} />
        <Segments label="Passing focus" perRow={3} value={value.passingFocus} onChange={(v) => onChange('passingFocus', v)}
          options={[['LEFT', 'Left'], ['CENTRE', 'Centre'], ['RIGHT', 'Right'], ['BOTH_FLANKS', 'Both flanks'], ['MIXED', 'Mixed']]} />
        <Segments label="Width" value={value.width ?? 'BALANCED'} onChange={(v) => onChange('width', v)} options={[['NARROW', 'Narrow'], ['BALANCED', 'Balanced'], ['WIDE', 'Wide']]} />
        <Segments label="Near their goal · choose any" perRow={2} value={value.finalThird} onChange={(v) => onChange('finalThird', v)} options={FINAL_THIRD} />
        <Segments label="Goalkeeper distribution" value={value.gkDistribution} onChange={(v) => onChange('gkDistribution', v)} options={[['SHORT', 'Short'], ['MIXED', 'Mixed'], ['LONG', 'Long']]} />
    </>
  );
}

export function AttackPanel({ value, onChange }) {
  const lanes = { LEFT: [18], CENTRE: [50], RIGHT: [82], BOTH_FLANKS: [18, 82], MIXED: [18, 50, 82] }[value.passingFocus];
  const reach = { SHORT: 10, MIXED: 17, DIRECT: 26, LONG: 38 }[value.passingStyle];
  const kick = { SHORT: 10, MIXED: 22, LONG: 38 }[value.gkDistribution];
  const has = (id) => value.finalThird.includes(id);
  return (
    <Board summary={<Summary {...attackSummary(value)} />} pitch={(
      <MiniPitch label="How we attack">
        {(size) => (
          <>
            {lanes.map((x) => <Zone key={x} left={x - 13} top={20} width={26} height={50} color={YELLOW} />)}
            {lanes.map((x) => <Arrow key={x} size={size} from={[x, 66]} to={[x, 66 - reach]} color={YELLOW} width={9} />)}
            <Arrow size={size} from={[50, 94]} to={[kick > 30 ? 40 : 34, 94 - kick]} color="#FB923C" />
            <Dot at={[50, 95]} color={C.white} size={16} />
            {has('WORK_INTO_BOX') ? <Zone left={24} top={0} width={52} height={16} color={C.lime} /> : null}
            {has('LOOK_FOR_OVERLAP') ? [7, 93].map((x) => <Arrow key={x} size={size} from={[x, 44]} to={[x, 16]} color={C.lime} />) : null}
            {has('WHIPPED_CROSSES') ? [[13, 38], [87, 62]].map(([x, to]) => <Arrow key={x} size={size} from={[x, 8]} to={[to, 7]} color={C.lime} width={5} />) : null}
            {has('EARLY_CROSSES') ? [[13, 36], [87, 64]].map(([x, to]) => <Arrow key={x} size={size} from={[x, 26]} to={[to, 12]} color={C.lime} width={5} />) : null}
            {has('SHOOT_ON_SIGHT') ? <Arrow size={size} from={[58, 28]} to={[52, 3]} color={C.red} width={5} /> : null}
            {has('RUN_AT_DEFENCE') ? <Arrow size={size} from={[34, 36]} to={[42, 18]} color={C.violetSoft} /> : null}
            {has('THROUGH_BALLS') ? <Arrow size={size} from={[66, 44]} to={[62, 12]} color={C.violetSoft} width={4} /> : null}
          </>
        )}
      </MiniPitch>
    )}>
        <AttackFields value={value} onChange={onChange} />
    </Board>
  );
}

const last = (name) => name.split(' ').at(-1);

function TakerList({ label, attributes, players, value, onChange }) {
  const [open, setOpen] = useState(false);
  const score = (p) => Math.round(attributes.reduce((sum, key) => sum + Number(p.attributes?.[key] ?? p.ovr), 0) / attributes.length);
  const list = players.filter((p) => p.position !== 'GK').sort((a, b) => score(b) - score(a));
  const chosen = players.find((p) => p.id === value);
  const pick = (id) => { onChange(id); setOpen(false); };
  const line = (id, name, right) => (
    <Pressable key={id ?? 'auto'} accessibilityRole="radio" accessibilityState={{ checked: value === id }} onPress={() => pick(id)} style={s.listRow}>
      <T style={{ flex: 1, color: value === id ? C.lime : C.white }}>{name}</T><Muted>{right}</Muted>
    </Pressable>
  );
  return (
    <Card>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center' }}>
        <T style={{ flex: 1, fontWeight: '700' }}>{label}</T>
        <T style={{ color: C.lime }}>{chosen ? last(chosen.name) : 'Automatic'} {open ? '▴' : '▾'}</T>
      </Pressable>
      {open ? [line(null, 'Automatic', 'Best on the pitch'), ...list.map((p) => line(p.id, p.name, `${p.position} · ${score(p)}`))] : null}
    </Card>
  );
}

export function SetPiecePanel({ plan, players, onChange }) {
  const [view, setView] = useState('attack');
  const set = (part, key, value) => onChange({ ...plan, [part]: { ...plan[part], [key]: value } });
  const { corner, cornerDefence: guard } = plan;
  // The corner is taken from the right, so the near post is on the right
  const target = { NEAR_POST: [61, 13], CENTRAL: [50, 22], FAR_POST: [38, 13] }[corner.aim];
  const pushed = { DEFEND_TRANSITION: 84, BALANCED: 64, STAY_HIGH: 50 }[corner.commitment];
  const top = <Segments value={view} onChange={setView} options={[['attack', 'Our corners'], ['defence', 'Their corners'], ['takers', 'Takers']]} />;
  if (view === 'attack') {
    return (
        <Board top={top} summary={<Summary text={cornerSummary(corner)} />} pitch={(
          <MiniPitch half label="Our corner">
            {(size) => (
              <>
                <Zone left={target[0] - 11} top={target[1] - 11} width={22} height={24} color={C.lime} />
                <Arrow size={size} from={[98, 4]} to={[(98 + target[0]) / 2 - 2, corner.delivery === 'INSWINGER' ? 24 : 8]} color={C.violetSoft} width={5} tail />
                <Arrow size={size} from={[(98 + target[0]) / 2 - 2, corner.delivery === 'INSWINGER' ? 24 : 8]} to={corner.delivery === 'INSWINGER' ? [target[0] + 3, target[1] - 4] : [target[0] + 3, target[1] + 3]} color={C.violetSoft} width={5} />
                {[[44, 32], [55, 34], [66, 30]].map((at) => <Dot key={at.join()} at={at} color={C.lime} />)}
                <Dot at={target} color={C.lime} size={20} />
                {[22, 41, 59, 78].map((x) => <Dot key={x} at={[x, pushed]} color={C.lime} />)}
              </>
            )}
          </MiniPitch>
        )}>
            <Segments label="Aim" value={corner.aim} onChange={(v) => set('corner', 'aim', v)} options={[['NEAR_POST', 'Near post'], ['CENTRAL', 'Central'], ['FAR_POST', 'Far post']]} />
            <Segments label="Type" value={corner.delivery} onChange={(v) => set('corner', 'delivery', v)} options={[['INSWINGER', 'Inswinger'], ['OUTSWINGER', 'Outswinger']]} />
            <Segments label="Other players" value={corner.commitment} onChange={(v) => set('corner', 'commitment', v)} options={[['DEFEND_TRANSITION', 'Stay back'], ['BALANCED', 'Balanced'], ['STAY_HIGH', 'Push up']]} />
        </Board>
    );
  }
  if (view === 'defence') {
    return (
        <Board top={top} note="Red: them · green: us · yellow: on the posts" summary={<Summary text={cornerDefenceSummary(guard)} />} pitch={(
          <MiniPitch half label="Their corner">
            {(size) => (
              <>
                {guard.marking !== 'PLAYER' ? [[31, 14], [45, 14], [57, 14]].map(([x, y]) => <Zone key={x} left={x} top={y} width={12} height={16} color={C.lime} />) : null}
                {[[42, 24], [52, 28], [62, 22]].map((at, i) => (
                  <Fragment key={at.join()}>
                    <Dot at={at} color={C.redSoft} />
                    {guard.marking === 'PLAYER' || (guard.marking === 'HYBRID' && i !== 1) ? <Dot at={[at[0] + 4, at[1] - 4]} color={C.lime} /> : null}
                  </Fragment>
                ))}
                {guard.marking !== 'PLAYER' ? [[37, 21], [51, 20], [63, 14]].slice(0, guard.marking === 'ZONAL' ? 3 : 2).map((at) => <Dot key={`z${at[0]}`} at={at} color={C.lime} />) : null}
                {guard.posts !== 'NONE' ? <Dot at={[58, 3]} color={YELLOW} size={18} /> : null}
                {guard.posts === 'BOTH' ? <Dot at={[42, 3]} color={YELLOW} size={18} /> : null}
                {{ DEFEND_BOX: [[32, 36], [50, 40], [68, 36]], BALANCED: [[36, 46], [50, 58], [64, 46]], COUNTER: [[50, 46]] }[guard.commitment].map((at) => <Dot key={at.join()} at={at} color={C.lime} />)}
                {guard.commitment === 'COUNTER' ? [34, 66].map((x) => <Arrow key={x} size={size} from={[x, 72]} to={[x, 94]} color={C.lime} />) : null}
                <Dot at={[98, 4]} color={C.redSoft} />
              </>
            )}
          </MiniPitch>
        )}>
            <Segments label="Marking" value={guard.marking} onChange={(v) => set('cornerDefence', 'marking', v)} options={[['ZONAL', 'Zonal'], ['HYBRID', 'Hybrid'], ['PLAYER', 'Player']]} />
            <Segments label="Guard the posts" value={guard.posts} onChange={(v) => set('cornerDefence', 'posts', v)} options={[['NONE', 'None'], ['NEAR', 'Near'], ['BOTH', 'Both']]} />
            <Segments label="Other players" value={guard.commitment} onChange={(v) => set('cornerDefence', 'commitment', v)} options={[['DEFEND_BOX', 'Defend the box'], ['BALANCED', 'Balanced'], ['COUNTER', 'Counter']]} />
        </Board>
    );
  }
  return (
        <Board top={top}>
          <Muted>The player you choose takes it whenever he is on the pitch.</Muted>
          <TakerList label="Corners" attributes={['crossing', 'passing']} players={players} value={plan.takers.corner} onChange={(id) => set('takers', 'corner', id)} />
          <TakerList label="Free kicks" attributes={['shooting', 'technique']} players={players} value={plan.takers.freeKick} onChange={(id) => set('takers', 'freeKick', id)} />
          <TakerList label="Penalties" attributes={['shooting', 'decisions']} players={players} value={plan.takers.penalty} onChange={(id) => set('takers', 'penalty', id)} />
        </Board>
  );
}

export function CaptainPanel({ players, starters, value, onChange }) {
  const lead = (p) => Number(p.attributes?.leadership ?? 0);
  const ranked = [...players].sort((a, b) => Number(starters.has(b.id)) - Number(starters.has(a.id)) || lead(b) - lead(a));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id].slice(0, 4));
  return (
    <>
      <Muted>A captain with strong leadership helps the team press harder. If he is off the pitch, the next one takes over.</Muted>
      <Card>
        {[0, 1, 2, 3].map((i) => {
          const p = players.find((x) => x.id === value[i]);
          return (
            <Row key={i} style={{ minHeight: 42 }}>
              <View style={[s.armband, i > 1 && { backgroundColor: C.border }]}><T style={{ fontWeight: '800', color: i > 1 ? C.white : C.black }}>{['C', 'V', '3', '4'][i]}</T></View>
              <T style={{ flex: 1, color: p ? C.white : C.muted }}>{p ? p.name : 'Tap a player below'}</T>
              {p && i ? <Pressable accessibilityRole="button" accessibilityLabel={`Move ${p.name} up`} style={s.small}
                onPress={() => { const next = [...value]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; onChange(next); }}><T style={{ color: C.lime }}>↑</T></Pressable> : null}
              {p ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name}`} style={s.small} onPress={() => toggle(p.id)}><T style={{ color: C.redSoft }}>✕</T></Pressable> : null}
            </Row>
          );
        })}
        <Button label="AUTO PICK" kind="quiet" onPress={() => onChange(ranked.filter((p) => starters.has(p.id)).slice(0, 4).map((p) => p.id))} />
      </Card>
      <Card style={{ gap: 0 }}>
        <Row style={{ minHeight: 28 }}><Muted style={{ width: 30 }}>POS</Muted><Muted style={{ flex: 1 }}>PLAYER</Muted><Muted style={{ width: 34 }}>AGE</Muted><Muted style={{ width: 80 }}>LEADERSHIP</Muted></Row>
        {ranked.map((p) => {
          const on = value.includes(p.id);
          return (
            <Pressable key={p.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(p.id)} style={[s.listRow, on && { backgroundColor: '#1E2A0B' }]}>
              <T style={{ width: 30, fontSize: 12, fontWeight: '700' }}>{p.position}</T>
              <T style={{ flex: 1, color: starters.has(p.id) ? C.white : C.muted }} numberOfLines={1}>{p.name}</T>
              <Muted style={{ width: 34 }}>{p.age}</Muted>
              <View style={{ width: 80, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' }}><View style={{ width: `${lead(p)}%`, height: '100%', backgroundColor: C.lime }} /></View>
                <T style={{ fontSize: 12, fontWeight: '700' }}>{lead(p)}</T>
              </View>
            </Pressable>
          );
        })}
      </Card>
    </>
  );
}

const s = StyleSheet.create({
  pitch: { width: '100%', borderRadius: 12, borderWidth: 1, borderColor: C.violet, backgroundColor: '#10251B', overflow: 'hidden' },
  mark: { position: 'absolute', backgroundColor: LINE, borderColor: LINE },
  box: { position: 'absolute', left: '24%', right: '24%', borderWidth: 1, borderColor: LINE },
  tag: { position: 'absolute', width: 110, marginLeft: -55, marginTop: -9, alignItems: 'center' },
  page: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 14, gap: 8 },
  save: { width: 84, minHeight: 38, borderRadius: 9, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  segment: { flex: 1, minHeight: 42, paddingHorizontal: 4, borderRadius: 9, borderWidth: 1, borderColor: C.border, backgroundColor: C.black, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { borderColor: C.lime, backgroundColor: C.violet },
  listRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.border },
  armband: { width: 30, height: 26, borderRadius: 6, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  small: { width: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
});
