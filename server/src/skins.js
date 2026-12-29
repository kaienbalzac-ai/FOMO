'use strict';
const { SKINS, isSkin } = require('../../shared/stadiumSkins');
const { HttpError } = require('./db');

async function chooseSkin(pool, userId, { skin } = {}) {
  if (!isSkin(skin)) throw new HttpError(400, 'BAD_SKIN');
  const { rows } = await pool.query('UPDATE clubs SET stadium_skin=$2 WHERE user_id=$1 RETURNING stadium_skin AS skin', [userId, skin]);
  if (!rows[0]) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return { ...rows[0], skins: SKINS };
}

module.exports = { chooseSkin };
