'use strict';
// A manager can walk out to five seconds of his own music, or to one of these tunes. A tune is 16 steps, each a note from 1 (low) to 8 (high) or 0 to hold the last one.
// Saved as text, for example "BRASS:1035103556531000". Every tune here was written for FOMO.
const SONG_SECONDS = 5;
const STEPS = 16;
const SOUNDS = [['BRASS', 'Brass band'], ['ORGAN', 'Organ'], ['SYNTH', 'Synth'], ['CHOIR', 'Crowd choir']];
const TUNES = [
  ['March In', 'BRASS:1133505535315080'], ['Floodlights', 'SYNTH:1515262637378080'],
  ['Old Terrace', 'CHOIR:5003020110205000'], ['Harbour Bells', 'ORGAN:8053805367856080'],
  ['Final Whistle', 'BRASS:5055608050553010'], ['Night Bus', 'SYNTH:3035306065031010'],
  ['Hands Up', 'CHOIR:1010305055506080'], ['Morning Kick-off', 'ORGAN:1324354657688080'],
];
const validSong = (text) => typeof text === 'string' && new RegExp(`^(${SOUNDS.map(([id]) => id).join('|')}):[0-8]{${STEPS}}$`).test(text) && /[1-8]/.test(text.split(':')[1]);

// A club that has not chosen a song always gets the same one
function songFor(clubId) {
  const sum = [...String(clubId)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);
  return TUNES[sum % TUNES.length][1];
}

// [{ at, seconds, note }] with `at` in seconds from the start of the song
function songNotes(text) {
  if (!validSong(text)) return [];
  const step = SONG_SECONDS / STEPS, notes = [];
  [...text.split(':')[1]].forEach((c, i) => {
    if (c !== '0') notes.push({ at: i * step, seconds: step, note: Number(c) });
    else if (notes.length) notes.at(-1).seconds += step;
  });
  return notes;
}

// The app sends his music as one plain WAV: mono, 16-bit, 16 kHz. Returns true only for exactly that.
const CLIP_RATE = 16000;
function validClip(bytes) {
  if (bytes.length < 44 + CLIP_RATE || bytes.length > 44 + CLIP_RATE * 2 * SONG_SECONDS + 2) return false;
  const text = (at) => bytes.toString('latin1', at, at + 4);
  return text(0) === 'RIFF' && text(8) === 'WAVE' && text(12) === 'fmt ' && text(36) === 'data'
    && bytes.readUInt16LE(20) === 1 && bytes.readUInt16LE(22) === 1 && bytes.readUInt32LE(24) === CLIP_RATE
    && bytes.readUInt16LE(34) === 16 && bytes.readUInt32LE(40) === bytes.length - 44;
}

module.exports = { CLIP_RATE, validClip, SONG_SECONDS, STEPS, SOUNDS, TUNES, validSong, songFor, songNotes };
