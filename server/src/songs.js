'use strict';
// The music a club walks out to: a tune from shared/songs.js, or the manager's own five seconds.
const { HttpError } = require('./db');
const { songFor, validClip } = require('../../shared/songs');

async function saveClip(pool, userId, clip) {
  const club = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [userId])).rows[0];
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  if (clip === null) await pool.query('DELETE FROM club_song_clips WHERE club_id=$1', [club.id]);
  else {
    if (typeof clip !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(clip) || !validClip(Buffer.from(clip, 'base64'))) throw new HttpError(400, 'BAD_SONG_CLIP');
    await pool.query(`INSERT INTO club_song_clips(club_id, clip) VALUES ($1,$2)
      ON CONFLICT (club_id) DO UPDATE SET clip=EXCLUDED.clip`, [club.id, clip]);
  }
  return { ownSong: clip !== null };
}

// Any manager may hear it: it plays for both teams before kick-off
async function getClip(pool, clubId) {
  const row = (await pool.query('SELECT clip FROM club_song_clips WHERE club_id=$1', [clubId])).rows[0];
  if (!row) throw new HttpError(404, 'NO_SONG_CLIP');
  return row;
}

// { clubId, tune, own } for each club, in the order asked
async function clubSongs(db, ids) {
  const { rows } = await db.query(
    'SELECT c.id, c.song, s.club_id IS NOT NULL AS own FROM clubs c LEFT JOIN club_song_clips s ON s.club_id=c.id WHERE c.id = ANY($1::uuid[])', [ids]);
  return ids.map((id) => {
    const row = rows.find((r) => r.id === id);
    return { clubId: id, tune: row?.song ?? songFor(id), own: !!row?.own };
  });
}

module.exports = { saveClip, getClip, clubSongs };
