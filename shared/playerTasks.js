'use strict';

const durations = [1, 3, 7];

function taskImpact(type, durationHours) {
  if (!['TRAINING', 'REST'].includes(type) || !durations.includes(durationHours)) {
    throw new RangeError('Invalid squad task');
  }
  if (type === 'TRAINING') {
    return {
      experience: durationHours * 10,
      ability: Math.ceil(durationHours / 3),
      morale: 0,
      condition: -durationHours * 5,
    };
  }
  return {
    experience: 0,
    ability: 0,
    morale: durationHours * 2,
    condition: durationHours * 8,
  };
}

module.exports = { durations, taskImpact };
