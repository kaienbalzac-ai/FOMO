import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { when } from '../format';
import { FILTERS, describe, filterMessages } from '../inbox';
import { C } from '../theme';
import { Button, Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';
import { SavedReport } from './MatchReport';

export default function Inbox() {
  const { api, go } = useApp();
  const state = useLoad('/inbox');
  const [filter, setFilter] = useState('ALL');
  const [open, setOpen] = useState(null);
  const [report, setReport] = useState(null);
  const marked = useRef(false);
  const messages = state.data?.messages;
  // Seen once is read, but the dots stay for this visit so you can see what was new
  useEffect(() => {
    if (!messages?.length || marked.current) return;
    marked.current = true;
    const newest = messages.reduce((a, m) => (BigInt(m.id) > BigInt(a) ? m.id : a), '0');
    api('/inbox/read', { body: { upToId: newest } }).catch(() => { marked.current = false; });
  }, [messages, api]);
  const shown = filterMessages(messages ?? [], filter);
  return (
    <Screen>
      <Title>Inbox</Title>
      <Tabs small value={filter} onChange={setFilter} items={FILTERS} />
      {!messages ? <Waiting {...state} /> : !shown.length ? <Empty>Nothing here yet. Results, board news and challenges arrive here.</Empty> : shown.map((m) => {
        const text = describe(m);
        const isOpen = open === m.id;
        return (
          <Pressable key={m.id} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={() => setOpen(isOpen ? null : m.id)}>
            <Card style={[!m.read && { borderColor: C.violet }]}>
              <Row style={{ alignItems: 'flex-start' }}>
                <T style={{ fontSize: 18, width: 28 }}>{text.icon}</T>
                <View style={{ flex: 1, gap: 3 }}>
                  <T style={{ fontWeight: m.read ? '600' : '800' }}>{text.title}</T>
                  <Muted>{when(m.atUtc)}</Muted>
                  {isOpen ? <T style={{ marginTop: 4, lineHeight: 21 }}>{text.body}</T> : null}
                </View>
                {m.read ? null : <View accessibilityLabel="New" style={s.dot} />}
              </Row>
              {isOpen && text.action ? <Button label={text.action.label} onPress={() => (text.action.fixtureId ? setReport(text.action.fixtureId) : go(...text.action.go))} /> : null}
            </Card>
          </Pressable>
        );
      })}
      {report ? <SavedReport fixtureId={report} onClose={() => setReport(null)} backLabel="‹ Inbox" /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({ dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5, backgroundColor: C.lime } });
