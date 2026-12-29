import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import { Card, Muted, Row, T } from '../ui';
import { Meter } from './MatchPrep';

const YELLOW = '#FACC15';
export const AREA_NAMES = {
  SHAPE_IP: 'Shape with the ball', PASSING: 'Passing style', BUILD_UP: 'Playing out from the goalkeeper', CHANCES: 'Creating chances',
  SHAPE_OOP: 'Shape without the ball', LINE: 'Defensive line', PRESSING: 'Pressing', TRAP: 'Offside trap',
};
const word = (n) => (n >= 80 ? 'Second nature' : n >= 60 ? 'Knows it well' : n >= 45 ? 'Getting there' : 'New to them');

// How well the squad knows the saved tactic, part by part, with one drill a day
export default function Understanding({ value, saved, onDrilled }) {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  if (!value) return null;
  const drill = async (area) => {
    setBusy(true);
    try {
      const result = await api('/tactics/drill', { body: { area } });
      await onDrilled();
      notify(`${AREA_NAMES[area]}: ${Math.round(result.before)} → ${Math.round(result.after)}`);
    } catch (e) {
      notify(errorText(e.code));
    } finally {
      setBusy(false);
    }
  };
  const ready = value.canDrill && saved && !busy;
  return (
    <Card style={{ gap: 12 }}>
      <Row><View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700' }}>TACTICAL UNDERSTANDING</T><Muted>{word(value.mean)}. Playing the same way teaches it. Changing often costs you a little in every match.</Muted></View>
        <T style={{ fontSize: 22, fontWeight: '800', color: value.mean >= 45 ? C.lime : YELLOW }}>{value.mean}%</T></Row>
      {value.areas.map(({ area, level }) => (
        <Row key={area} style={{ gap: 10 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Row style={{ justifyContent: 'space-between' }}><T style={{ fontSize: 13 }}>{AREA_NAMES[area]}</T><T style={{ fontSize: 13, fontWeight: '700' }}>{Math.round(level)}</T></Row>
            <Meter value={level} color={level >= 45 ? C.lime : YELLOW} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Drill ${AREA_NAMES[area]}`} disabled={!ready} onPress={() => drill(area)}
            style={{ minHeight: 40, minWidth: 58, borderRadius: 9, borderWidth: 1, borderColor: ready ? C.lime : C.border, alignItems: 'center', justifyContent: 'center' }}>
            <T style={{ fontSize: 12, fontWeight: '700', color: ready ? C.lime : C.muted }}>DRILL</T>
          </Pressable>
        </Row>
      ))}
      <Muted>{!value.canDrill ? 'Today’s drill is done. Come back tomorrow.' : saved ? 'You can run one drill a day.' : 'Save this as your primary tactic to run a drill.'}</Muted>
    </Card>
  );
}
