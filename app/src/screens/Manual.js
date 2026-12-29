import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { MANUAL } from '../manual';
import { C } from '../theme';
import { Card, Muted, Row, Screen, T, Title } from '../ui';

export default function Manual() {
  const [open, setOpen] = useState(0);
  return (
    <Screen>
      <Title>How to play</Title>
      <Muted>Tap a subject to read it.</Muted>
      {MANUAL.map((x, i) => (
        <Pressable key={x.title} accessibilityRole="button" accessibilityState={{ expanded: open === i }} onPress={() => setOpen(open === i ? null : i)}>
          <Card style={open === i && { borderColor: C.violet }}>
            <Row style={{ minHeight: 32 }}>
              <T style={{ width: 28, fontSize: 18, color: C.lime }}>{x.icon}</T>
              <T style={{ flex: 1, fontSize: 15, fontWeight: '700' }}>{x.title}</T>
              <T style={{ color: C.muted, fontSize: 18 }}>{open === i ? '−' : '+'}</T>
            </Row>
            {open === i ? <View style={{ gap: 9 }}>{x.lines.map((line) => <Row key={line} style={{ alignItems: 'flex-start' }}><T style={{ color: C.lime }}>•</T><T style={{ flex: 1, lineHeight: 20 }}>{line}</T></Row>)}</View> : null}
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
