'use strict';
const crypto = require('node:crypto');

// One independent stream per (seed, matchId, label). Label is the tick number.
function stream(seed, matchId, label) {
  let block = null, offset = 32, counter = 0;
  const next = () => {
    if (offset >= 32) {
      block = crypto.createHash('sha256').update(`${seed}:${matchId}:${label}:${counter++}`).digest();
      offset = 0;
    }
    const v = block.readUInt32BE(offset) / 2 ** 32;
    offset += 4;
    return v;
  };
  next.range = (a, b) => a + next() * (b - a);
  next.chance = (p) => next() < p;
  return next;
}

module.exports = { stream };
