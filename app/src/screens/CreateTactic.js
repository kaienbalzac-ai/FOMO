import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { placeOf } from '../lineupHelp';
import { recommended, shapeAdvice, shapes, styleAdvice } from '../tacticAdvice';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Tabs } from '../ui';
import { formation } from '../../../shared/tactics';

const Reasons = ({ list }) => list.map((r) => (
  <Row key={r.text} style={{ alignItems: 'flex-start' }}>
    <T style={{ width: 18, fontWeight: '800', color: r.good ? C.lime : C.redSoft }}>{r.good ? '✓' : '✕'}</T>
    <T style={{ flex: 1, fontSize: 13 }}>{r.text}</T>
  </Row>
));

const GROUP = { GK: '#FACC15', CB: C.lime, FB: C.lime, DM: '#60A5FA', CM: '#60A5FA', AM: '#60A5FA', W: C.redSoft, ST: C.redSoft };

function ShapePreview({ id }) {
  return (
    <View style={s.preview} accessibilityLabel={`${formation(id).name} shape`}>
      <View style={[s.mark, { top: '47%', left: 0, right: 0, height: 1 }]} />
      <View style={[s.mark, { left: '26%', right: '26%', bottom: 0, height: '14%', backgroundColor: 'transparent', borderWidth: 1 }]} />
      {formation(id).slots.map(([cell, position]) => {
        const place = placeOf(cell);
        return <View key={cell} style={[s.dot, { left: `${place.left}%`, top: `${place.top}%`, backgroundColor: GROUP[position] }]} />;
      })}
    </View>
  );
}

function Option({ name, starred, selected, right, onPress }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress} style={[s.option, selected && s.optionOn]}>
      <T style={{ width: 18, color: '#FACC15' }}>{starred ? '★' : ''}</T>
      <T style={{ flex: 1, fontWeight: selected ? '700' : '500' }}>{name}</T>
      {right}
    </Pressable>
  );
}

const APPROACH = [['PROACTIVE', 'PROACTIVE · we take the game to them', C.lime], ['BALANCED', 'BALANCED', C.muted], ['REACTIVE', 'REACTIVE · we wait and hit back', C.redSoft]];

// Two steps: how we want to play, then the shape. Confirming fills in instructions and the best eleven.
export default function CreateTactic({ styles, squad, styleId, shapeId, onConfirm, onClose }) {
  const [step, setStep] = useState('style');
  const [style, setStyle] = useState(styleId);
  const all = useMemo(shapes, []);
  const [shape, setShape] = useState(all.some((x) => x.id === shapeId) ? shapeId : all.find((x) => x.name === '4-3-3').id);
  const [back, setBack] = useState(all.find((x) => x.id === shape).back);
  const styleScores = useMemo(() => new Map(styles.map((x) => [x.id, styleAdvice(x, squad)])), [styles, squad]);
  const starStyles = useMemo(() => recommended(styles.filter((x) => x.id !== 'CLEAN_SLATE').map((x) => ({ id: x.id, score: styleScores.get(x.id).score }))), [styles, styleScores]);
  const shapeScores = useMemo(() => new Map(all.map((x) => [x.id, shapeAdvice(x.id, style, squad)])), [all, style, squad]);
  const starShapes = useMemo(() => {
    const scored = all.map((x) => ({ id: x.id, back: x.back, score: shapeScores.get(x.id).score }));
    const best = [3, 4, 5].map((n) => scored.filter((x) => x.back === n).sort((a, b) => b.score - a.score)[0].id);
    return new Set([...recommended(scored), ...best]); // the best three, and the best of each tab
  }, [all, shapeScores]);
  const picked = styles.find((x) => x.id === style);
  const chooseBack = (value) => { setBack(value); setShape(all.filter((x) => x.back === value).sort((a, b) => shapeScores.get(b.id).score - shapeScores.get(a.id).score)[0].id); };
  const styleStep = step === 'style';
  return (
    <Modal visible animationType="slide" onRequestClose={() => (styleStep ? onClose() : setStep('style'))}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.black }}>
        <View style={s.screen}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T style={{ fontSize: 22, fontWeight: '800' }}>Create Tactic</T>
            <Muted>★ suits our squad · {styleStep ? '1' : '2'} of 2</Muted>
          </Row>
          {styleStep ? (
            <>
              <Card style={{ borderColor: C.violet, gap: 6, minHeight: 148 }}>
                <T style={{ fontWeight: '800', fontSize: 16 }}>{picked.name}</T>
                <T style={{ fontSize: 13 }}>{picked.description}</T>
                <Reasons list={styleScores.get(style).reasons} />
              </Card>
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 4 }}>
                {APPROACH.map(([approach, label, color]) => (
                  <View key={approach} style={{ gap: 4 }}>
                    <T style={{ color, fontSize: 11, fontWeight: '700', marginTop: 6 }}>{label}</T>
                    {styles.filter((x) => x.approach === approach).map((x) => (
                      <Option key={x.id} name={x.name} starred={starStyles.has(x.id)} selected={x.id === style} onPress={() => setStyle(x.id)} />
                    ))}
                  </View>
                ))}
              </ScrollView>
              <Row>
                <View style={{ flex: 1 }}><Button label="CANCEL" kind="quiet" onPress={onClose} /></View>
                <View style={{ flex: 1 }}><Button label="NEXT: SHAPE" onPress={() => { setStep('shape'); setBack(all.find((x) => x.id === shape).back); }} /></View>
              </Row>
            </>
          ) : (
            <>
              <Tabs small value={back} onChange={chooseBack} items={[[3, '3 AT THE BACK'], [4, '4 AT THE BACK'], [5, '5 AT THE BACK']]} />
              <Row style={{ alignItems: 'stretch', gap: 12 }}>
                <ShapePreview id={shape} />
                <View style={{ flex: 1, gap: 8 }}>
                  <T style={{ fontWeight: '800', fontSize: 16 }}>{formation(shape).name}</T>
                  <Muted>{picked.name}</Muted>
                  <Reasons list={shapeScores.get(shape).reasons} />
                </View>
              </Row>
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 4 }}>
                {all.filter((x) => x.back === back).map((x) => (
                  <Option key={x.id} name={x.name} starred={starShapes.has(x.id)} selected={x.id === shape} onPress={() => setShape(x.id)} />
                ))}
              </ScrollView>
              <Muted>This fills in the best eleven and the team instructions. You can change everything afterwards.</Muted>
              <Row>
                <View style={{ flex: 1 }}><Button label="BACK" kind="quiet" onPress={() => setStep('style')} /></View>
                <View style={{ flex: 1 }}><Button label="CONFIRM" onPress={() => onConfirm(style, shape)} /></View>
              </Row>
            </>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', padding: 14, gap: 10 },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal },
  optionOn: { borderColor: C.lime, backgroundColor: '#2B1B4D' },
  preview: { width: 150, aspectRatio: 0.74, borderRadius: 10, borderWidth: 1, borderColor: C.violet, backgroundColor: '#10251B', overflow: 'hidden' },
  mark: { position: 'absolute', backgroundColor: '#2C5140', borderColor: '#2C5140' },
  dot: { position: 'absolute', width: 14, height: 14, marginLeft: -7, marginTop: -7, borderRadius: 7 },
});
