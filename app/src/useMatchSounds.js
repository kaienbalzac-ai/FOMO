import { useEffect, useRef, useState } from 'react';
import { ballKicked, crowdLevel, newSounds } from './matchSounds';
import { canPlay, decode, effect, fromBase64, playClip, playSong, setCrowd, startCrowd, stopAll, stopSong } from './sound';
import { loadChoice, saveChoice } from './storage';
import { songNow } from './walkout';

const KEY = 'fomo.sound';

// Plays the match. `api` fetches a manager's own song. Returns [on, toggle], or null where the device cannot play sound.
export function useMatchSounds(state, api) {
  const [on, setOn] = useState(true);
  const last = useRef({ seq: -1, frames: [], side: null });
  const clips = useRef({}); // the managers' own songs, once fetched
  const { frame, songs } = state;

  useEffect(() => { loadChoice(KEY).then((x) => { if (x === 'off') setOn(false); }); }, []);
  useEffect(() => {
    // Only worth fetching before kick-off; if it fails or comes late, the club's tune plays instead
    if (!songs || !canPlay || state.events.length) return;
    for (const { clubId, own } of Object.values(songs)) {
      if (own) api(`/clubs/${clubId}/song`).then(({ clip }) => decode(fromBase64(clip))).then((buffer) => { clips.current[clubId] = buffer; }).catch(() => {});
    }
  }, [songs]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!on) return undefined;
    startCrowd();
    last.current.side = null;
    return stopAll;
  }, [on]);

  useEffect(() => {
    const newest = state.events.reduce((n, e) => Math.max(n, e.seq), -1);
    if (newest < last.current.seq) last.current.seq = newest; // a replay was wound back
    const { sounds, lastSeq } = newSounds(state.events, last.current.seq, frame?.tick ?? 0);
    last.current.seq = lastSeq;
    if (on) sounds.forEach(effect);
  }, [state.events]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!frame) return;
    const seen = last.current;
    seen.frames = [...seen.frames.slice(-2), frame];
    if (!on) return;
    setCrowd(crowdLevel(frame));
    if (frame.phase === 'FIRST_HALF' || frame.phase === 'SECOND_HALF' || frame.phase === 'ET_FIRST' || frame.phase === 'ET_SECOND') {
      if (ballKicked(...seen.frames)) effect('kick');
    }
    const song = songNow(frame);
    if (song && song.side !== seen.side && songs) {
      const { clubId, tune, own } = songs[song.side];
      if (own && !clips.current[clubId] && song.offset < 1) return; // give his own song a moment to arrive
      if (clips.current[clubId]) playClip(clips.current[clubId], song.offset); else playSong(tune, song.offset);
    }
    else if (!song && seen.side) stopSong();
    seen.side = song?.side ?? null;
  }, [frame, on]); // eslint-disable-line react-hooks/exhaustive-deps

  return canPlay ? [on, () => { setOn(!on); saveChoice(KEY, on ? 'off' : 'on'); }] : null;
}
