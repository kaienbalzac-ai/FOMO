// Turns the 200 numbered talent nodes into named skills with levels. No React, so it can be tested alone.
// The server's rules are unchanged: one point per node, and each node needs the one before it in its branch.
const NAMES = {
  SQUAD_SLOT: ['Squad Slots', 'squad places'], WATCHLIST_SLOT: ['Watchlist', 'watchlist places'], SCOUT_TIME: ['Fast Scouting', 'scouting time'],
  RELEASE_CLAUSE: ['Release Clause', 'release clause cost'], RENEWAL: ['Negotiator', 'contract bonus cost'],
  EARLY_TERMINATION: ['Early Exit', 'contract termination cost'],
  TRANSFER_FEE: ['Transfer Fees', 'transfer fees'], WAGE_BILL: ['Wage Control', 'wages of new signings'], SPONSOR: ['Sponsors', 'sponsor income'],
  STADIUM_UPGRADE: ['Stadium', 'stand upgrade cost'], FACILITY_BUILD: ['Facilities', 'facility cost'], MAINTENANCE: ['Upkeep', 'maintenance cost'],
  LOSS_MORALE: ['Team Spirit', 'morale lost after a defeat'], STAMINA: ['Fitness', 'energy saved in matches'],
  CHEMISTRY: ['Chemistry', 'team chemistry'], ADAPTATION: ['Adaptation', 'time to settle in'], SYNDICATE: ['Syndicate', ''],
};
export const BRANCHES = ['SQUAD & SCOUTING', 'CONTRACTS', 'MONEY', 'STADIUM', 'TEAM'];
// Only these change anything in the game today; the rest are saved but wait for their feature
const ACTIVE = new Set(['SQUAD_SLOT', 'LOSS_MORALE', 'STADIUM_UPGRADE', 'RENEWAL', 'TRANSFER_FEE', 'WAGE_BILL', 'SCOUT_TIME', 'CHEMISTRY', 'STAMINA']);

// Levels that open something besides their own number; the server's list is in config/balance.json
const HINT = 'one more hint in scout reports';
export const EXTRA = { 2: HINT, 8: HINT, 16: HINT, 41: 'shows fair prices and recommended offers' };

const tidy = (n) => Number(n.toFixed(2));

export function skillBranches(tree) {
  return tree.roots.map((root, i) => {
    const last = (tree.roots[i + 1] ?? tree.count + 1) - 1;
    const skills = new Map();
    for (let node = root; node <= last; node++) {
      const effects = tree.effects.filter((e) => e.nodes.includes(node));
      const id = effects[0]?.effect ?? 'SYNDICATE';
      if (!skills.has(id)) skills.set(id, { id, name: NAMES[id]?.[0] ?? id, active: ACTIVE.has(id), levels: [], totals: new Map() });
      const skill = skills.get(id);
      for (const e of effects) skill.totals.set(e.effect, (skill.totals.get(e.effect) ?? 0) + e.perNode);
      skill.levels.push({
        level: skill.levels.length + 1, node, needs: node === root ? null : node - 1,
        text: [...effects.map((e) => {
          const total = tidy(skill.totals.get(e.effect));
          return `${total > 0 ? '+' : ''}${total}${e.unit === 'percent' ? '%' : ''} ${NAMES[e.effect]?.[1] ?? e.effect}`;
        }), ...(EXTRA[node] ? [EXTRA[node]] : [])].join(' · ') || 'Opens the syndicate',
      });
    }
    return { root, name: BRANCHES[i] ?? `BRANCH ${i + 1}`, skills: [...skills.values()].map(({ totals, ...s }) => s) };
  });
}

// What a player sees for one skill: level reached, the next level, and what blocks it
export function skillState(branch, skill, unlocked, points) {
  const reached = skill.levels.filter((l) => unlocked.has(l.node)).length;
  const next = skill.levels[reached] ?? null;
  let blocked = null;
  if (next?.needs && !unlocked.has(next.needs)) {
    const owner = branch.skills.find((s) => s.levels.some((l) => l.node === next.needs));
    blocked = `Upgrade ${owner.name} to level ${owner.levels.find((l) => l.node === next.needs).level} first`;
  } else if (next && points < 1) blocked = 'No talent points available';
  return { reached, next, blocked, canUpgrade: !!next && !blocked };
}
