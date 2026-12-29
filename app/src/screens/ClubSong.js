import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { SONG_SECONDS, TUNES } from '../../../shared/songs';
import { useApp } from '../context';
import { errorText } from '../format';
import { canPlay, cutClip, decode, fromBase64, playClip, playSong, stopSong } from '../sound';
import { C } from '../theme';
import { Button, Card, Muted, Row, T } from '../ui';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// The browser's own file picker. Phone builds do not have it, so there the tunes are the choice.
function pickSong(onFile) {
  const input = globalThis.document.createElement('input');
  input.type = 'file'; input.accept = 'audio/*';
  input.onchange = () => { if (input.files[0]) onFile(input.files[0]); };
  input.click();
}

// What plays while your team walks out: five seconds of your own music, or one of the ready tunes
export default function ClubSong({ clubId, saved, onSaved }) {
  const { api, notify } = useApp();
  const [track, setTrack] = useState(null); // { name, buffer } while choosing the five seconds
  const [from, setFrom] = useState(0);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSong(); }; }, []);

  const work = async (job, done) => {
    setBusy(true);
    try { await job(); if (done) notify(done); } catch (e) { notify(errorText(e.code ?? 'SONG_FILE')); }
    if (alive.current) setBusy(false);
  };
  const open = (file) => work(async () => {
    const buffer = await decode(await file.arrayBuffer());
    if (buffer.duration < 1) throw new Error('too short');
    setTrack({ name: file.name.replace(/\.[^.]+$/, ''), buffer }); setFrom(0); playClip(buffer);
  });
  const last = track ? Math.max(0, track.buffer.duration - SONG_SECONDS) : 0;
  const move = (by) => { const next = Math.min(last, Math.max(0, from + by)); setFrom(next); playClip(track.buffer, 0, next); };
  const keep = () => work(async () => {
    await api('/settings/song', { method: 'PUT', body: { clip: await cutClip(track.buffer, from) } });
    stopSong(); setTrack(null); await onSaved();
  }, 'Your club walks out to this song now.');
  const hear = () => work(async () => { const { clip } = await api(`/clubs/${clubId}/song`); playClip(await decode(fromBase64(clip))); });
  const useTune = (tune) => work(async () => {
    playSong(tune);
    await api('/settings/club', { method: 'PUT', body: { song: tune } });
    if (saved.ownSong) await api('/settings/song', { method: 'PUT', body: { clip: null } });
    await onSaved();
  }, 'Tune saved.');

  return (
    <Card>
      <T style={{ fontWeight: '700', fontSize: 16 }}>Club song</T>
      <Muted>Plays for {SONG_SECONDS} seconds while your team walks out. Your opponent hears it too.</Muted>
      {track ? (
        <>
          <T numberOfLines={2} style={{ fontWeight: '600' }}>♪ {track.name}</T>
          <Muted>Playing from {clock(from)} to {clock(Math.min(track.buffer.duration, from + SONG_SECONDS))} of {clock(track.buffer.duration)}</Muted>
          <View style={s.track}><View style={[s.part, { left: `${from / track.buffer.duration * 100}%`, width: `${Math.max(2, Math.min(100, SONG_SECONDS / track.buffer.duration * 100))}%` }]} /></View>
          <Row style={{ gap: 6 }}>
            {[[-10, '−10s'], [-1, '−1s'], [0, '▶ Play'], [1, '+1s'], [10, '+10s']].map(([by, label]) => (
              <Pressable key={label} accessibilityRole="button" onPress={() => move(by)} style={s.step}><T style={{ fontSize: 13, fontWeight: '700' }}>{label}</T></Pressable>
            ))}
          </Row>
          <Button label={busy ? 'SAVING…' : 'USE THESE 5 SECONDS'} disabled={busy} onPress={keep} />
          <Button label="CANCEL" kind="quiet" onPress={() => { stopSong(); setTrack(null); }} />
        </>
      ) : (
        <>
          {saved.ownSong ? <Row><T style={{ flex: 1, color: C.lime, fontWeight: '700' }}>✓ Your own song is on</T><Pressable accessibilityRole="button" onPress={hear} style={s.step}><T style={{ fontWeight: '700' }}>▶ Play</T></Pressable></Row> : null}
          {Platform.OS === 'web' && canPlay ? <Button label={busy ? 'ONE MOMENT…' : saved.ownSong ? 'CHOOSE ANOTHER SONG' : 'CHOOSE A SONG FROM MY PHONE'} disabled={busy} onPress={() => pickSong(open)} /> : null}
          <Muted>Or use a ready tune:</Muted>
          <View style={s.tunes}>
            {TUNES.map(([name, tune]) => {
              const on = !saved.ownSong && saved.song === tune;
              return <Pressable key={name} accessibilityRole="radio" accessibilityState={{ checked: on }} disabled={busy} onPress={() => useTune(tune)} style={[s.tune, on && { borderColor: C.lime }]}><T style={{ fontSize: 13, fontWeight: '600', color: on ? C.lime : C.white }}>♪ {name}</T></Pressable>;
            })}
          </View>
        </>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  track: { height: 12, borderRadius: 6, backgroundColor: C.border, overflow: 'hidden' },
  part: { position: 'absolute', top: 0, bottom: 0, backgroundColor: C.lime, borderRadius: 6 },
  step: { flexGrow: 1, minHeight: 44, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1, borderColor: C.violet, alignItems: 'center', justifyContent: 'center' },
  tunes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tune: { flexGrow: 1, flexBasis: '45%', minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: C.border },
});
