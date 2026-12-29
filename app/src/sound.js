// Every sound is made here with the browser's own audio, so there are no files to download and no music
// rights to clear. Phone builds have no Web Audio yet: there each function quietly does nothing.
import { CLIP_RATE, SONG_SECONDS, songNotes } from '../../shared/songs';

const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
export const canPlay = !!Context;
let ctx = null, master = null, noise = null, crowd = null, playing = null;

function ready() {
  if (!Context) return false;
  if (!ctx) {
    ctx = new Context();
    master = ctx.createGain();
    const limit = ctx.createDynamicsCompressor(); // a goal roar over a song must not distort
    master.connect(limit); limit.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Browsers keep sound off until the person touches the page
    const wake = () => { if (master.gain.value > 0) ctx.resume(); };
    globalThis.addEventListener?.('pointerdown', wake);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return true;
}

// Volume that rises, holds and fades
function envelope(at, attack, hold, release, level, out = master) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(level, at + attack);
  g.gain.setValueAtTime(level, at + attack + hold);
  g.gain.linearRampToValueAtTime(0.0001, at + attack + hold + release);
  g.connect(out);
  return g;
}

function hiss(at, type, frequency, q, shape) {
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
  source.buffer = noise; source.loop = true;
  filter.type = type; filter.frequency.value = frequency; filter.Q.value = q;
  source.connect(filter); filter.connect(envelope(at, ...shape));
  source.start(at, Math.random() * 2); source.stop(at + shape[0] + shape[1] + shape[2] + 0.05);
  return filter;
}

function tone(at, seconds, frequency, type, level, out) {
  const o = ctx.createOscillator();
  o.type = type; o.frequency.value = frequency;
  o.connect(envelope(at, 0.02, Math.max(0, seconds - 0.08), 0.06, level, out));
  o.start(at); o.stop(at + seconds + 0.1);
  return o;
}

// A referee's whistle: clean high notes that chirp up, flutter as the pea spins, and drop when he stops,
// with some breath in it and a short echo from the stands
function blow(at, seconds) {
  const out = ctx.createGain(), flutter = ctx.createGain(), pea = ctx.createOscillator(), depth = ctx.createGain(), end = at + seconds;
  flutter.gain.value = 0.72;
  pea.type = 'triangle'; pea.frequency.value = 31; depth.gain.setValueAtTime(0, at); depth.gain.linearRampToValueAtTime(0.28, at + 0.07);
  pea.connect(depth); depth.connect(flutter.gain); pea.start(at); pea.stop(end + 0.2);
  flutter.connect(out); out.connect(master);
  for (const [wait, level] of [[0.12, 0.2], [0.26, 0.09]]) {
    const echo = ctx.createDelay(0.5), quiet = ctx.createGain();
    echo.delayTime.value = wait; quiet.gain.value = level; out.connect(echo); echo.connect(quiet); quiet.connect(master);
  }
  for (const [f, level] of [[2890, 0.13], [3060, 0.09], [5790, 0.018]]) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f * 0.86, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.035);
    o.frequency.setValueAtTime(f, end - 0.02); o.frequency.exponentialRampToValueAtTime(f * 0.9, end + 0.05);
    o.connect(envelope(at, 0.012, Math.max(0.02, seconds - 0.02), 0.05, level, flutter)); o.start(at); o.stop(end + 0.15);
  }
  hiss(at, 'bandpass', 3000, 7, [0.01, seconds, 0.04, 0.09]);
}

function thump(level, high) {
  const at = ctx.currentTime, o = ctx.createOscillator();
  o.frequency.setValueAtTime(high, at);
  o.frequency.exponentialRampToValueAtTime(50, at + 0.09);
  o.connect(envelope(at, 0.002, 0.02, 0.09, level)); o.start(at); o.stop(at + 0.15);
  hiss(at, 'lowpass', 1800, 0.7, [0.001, 0.005, 0.03, level * 0.5]);
}

const EFFECTS = {
  kick: () => thump(0.22, 170),
  shot: () => thump(0.6, 240),
  whistle: () => blow(ctx.currentTime, 0.75), // kick-off
  foul: () => blow(ctx.currentTime, 0.26),
  penalty: () => blow(ctx.currentTime, 1.05),
  whistle2: () => { blow(ctx.currentTime, 0.3); blow(ctx.currentTime + 0.48, 0.95); },
  whistle3: () => { blow(ctx.currentTime, 0.28); blow(ctx.currentTime + 0.46, 0.28); blow(ctx.currentTime + 0.92, 1.35); },
  goal: () => {
    const at = ctx.currentTime;
    const roar = hiss(at, 'bandpass', 650, 0.6, [0.15, 2.2, 2.6, 0.9]);
    roar.frequency.linearRampToValueAtTime(1100, at + 0.6);
    hiss(at + 0.05, 'bandpass', 1700, 0.8, [0.2, 1.4, 2.2, 0.35]);
  },
  net: () => { hiss(ctx.currentTime + 0.02, 'highpass', 3200, 0.7, [0.01, 0.05, 0.3, 0.5]); hiss(ctx.currentTime + 0.12, 'bandpass', 5200, 1, [0.02, 0.03, 0.25, 0.3]); },
  ready: () => {},
  coin: () => { for (const [f, d] of [[2100, 0], [3150, 0.03], [4200, 0.05]]) tone(ctx.currentTime + d, 0.5, f, 'sine', 0.06); },
  gasp: () => { const f = hiss(ctx.currentTime, 'bandpass', 500, 1.2, [0.12, 0.25, 0.7, 0.5]); f.frequency.linearRampToValueAtTime(1000, ctx.currentTime + 0.4); },
  groan: () => { const f = hiss(ctx.currentTime, 'bandpass', 800, 1.2, [0.12, 0.3, 0.9, 0.45]); f.frequency.linearRampToValueAtTime(330, ctx.currentTime + 0.9); },
};
export function effect(name) { if (ready()) EFFECTS[name]?.(); }

// The murmur of the stadium: one endless loop whose volume follows the play
export function startCrowd() {
  if (crowd || !ready()) return;
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  source.buffer = noise; source.loop = true;
  filter.type = 'bandpass'; filter.frequency.value = 520; filter.Q.value = 0.5;
  gain.gain.value = 0.0001;
  source.connect(filter); filter.connect(gain); gain.connect(master); source.start();
  crowd = { source, gain };
}
export function setCrowd(level) { crowd?.gain.gain.setTargetAtTime(level * 0.16, ctx.currentTime, 0.6); }

const SCALE = [0, 261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25]; // C major, notes 1 to 8
const VOICES = {
  BRASS: [['sawtooth', 1, 0.1], ['sawtooth', 1.004, 0.08], ['square', 0.5, 0.04]],
  ORGAN: [['sine', 1, 0.16], ['sine', 2, 0.08], ['sine', 3, 0.04]],
  SYNTH: [['square', 1, 0.07], ['square', 1.01, 0.05]],
  CHOIR: [['triangle', 1, 0.14], ['triangle', 0.993, 0.12], ['triangle', 1.008, 0.12], ['triangle', 0.5, 0.1]],
};
// Plays a club song from `offset` seconds in, so someone who joins halfway hears the rest
export function playSong(song, offset = 0) {
  stopSong();
  const notes = songNotes(song);
  if (!notes.length || !ready()) return;
  const out = ctx.createGain(), soft = ctx.createBiquadFilter();
  soft.type = 'lowpass'; soft.frequency.value = 2600;
  out.connect(soft); soft.connect(master);
  playing = out;
  const start = ctx.currentTime + 0.05 - offset;
  for (const n of notes) {
    if (n.at + 0.05 < offset) continue;
    for (const [type, ratio, level] of VOICES[song.split(':')[0]]) tone(start + n.at, n.seconds * 0.95, SCALE[n.note] * ratio, type, level, out);
  }
  for (let beat = 0; beat < SONG_SECONDS; beat += SONG_SECONDS / 8) { // a drum to march to
    if (beat < offset) continue;
    const o = tone(start + beat, 0.12, 95, 'sine', 0.35, out);
    o.frequency.exponentialRampToValueAtTime(45, start + beat + 0.12);
  }
}
// Plays recorded sound: a manager's own five seconds
export function playClip(buffer, offset = 0, from = 0) {
  stopSong();
  if (!buffer || !ready()) return;
  const source = ctx.createBufferSource(), out = envelope(ctx.currentTime, 0.05, Math.max(0, SONG_SECONDS - offset - 0.5), 0.4, 0.75);
  source.buffer = buffer; source.connect(out);
  source.start(ctx.currentTime, from + offset, SONG_SECONDS - offset);
  playing = out;
}
export async function decode(bytes) { return ready() ? ctx.decodeAudioData(bytes) : null; }
export function fromBase64(text) { return Uint8Array.from(globalThis.atob(text), (c) => c.charCodeAt(0)).buffer; }

// Cuts five seconds out of a song and packs them as a small mono WAV, as base64
export async function cutClip(buffer, from) {
  const length = Math.floor(Math.min(SONG_SECONDS, buffer.duration - from) * CLIP_RATE);
  const offline = new globalThis.OfflineAudioContext(1, length, CLIP_RATE), source = offline.createBufferSource();
  source.buffer = buffer; source.connect(offline.destination); source.start(0, from);
  const samples = (await offline.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const word = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); word(8, 'WAVE'); word(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, CLIP_RATE, true);
  view.setUint32(28, CLIP_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, 'data'); view.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  const bytes = new Uint8Array(view.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return globalThis.btoa(text);
}

export function stopSong() {
  if (playing) { try { playing.disconnect(); } catch { /* already gone */ } }
  playing = null;
}
export function stopAll() {
  stopSong();
  if (crowd) { crowd.source.stop(); crowd.gain.disconnect(); crowd = null; }
}
