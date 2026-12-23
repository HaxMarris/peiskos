/* Ashwood's gear. Plain data: the server reads this file too (server/src/ashwood.ts), to check saves
   and drops against the same list. rar: 0 common, 1 fine, 2 rare, 3 ember. drop: where it can drop. */
var ASHWOOD_ITEMS = {
  hatchet: { name: 'Birch hatchet', slot: 'weapon', kind: 'melee', dmg: 10, cd: 0.42, reach: 20, rar: 0, drop: 'start' },
  spear: { name: 'Antler spear', slot: 'weapon', kind: 'melee', dmg: 13, cd: 0.55, reach: 28, rar: 1, drop: 'any' },
  staff: { name: 'Ember staff', slot: 'weapon', kind: 'ranged', dmg: 9, cd: 0.45, reach: 130, rar: 1, drop: 'any' },
  frostaxe: { name: 'Frost-iron axe', slot: 'weapon', kind: 'melee', dmg: 19, cd: 0.5, reach: 22, rar: 2, drop: 'any' },
  hushbreaker: { name: 'Hushbreaker', slot: 'weapon', kind: 'melee', dmg: 26, cd: 0.42, reach: 26, rar: 3, drop: 'warden' },
  cloak: { name: 'Wool cloak', slot: 'charm', hp: 25, rar: 0, drop: 'start' },
  boots: { name: 'Fox-fur boots', slot: 'charm', speed: 0.18, rar: 1, drop: 'any' },
  resin: { name: 'Pine resin charm', slot: 'charm', heal: 1, rar: 1, drop: 'any' },
  stone: { name: 'Warm stone', slot: 'charm', hp: 50, rar: 2, drop: 'any' },
  crown: { name: 'Frost antler crown', slot: 'look', rar: 3, drop: 'warden' },
};
// The story's steps, in the order the quest list shows them.
var ASHWOOD_STEPS = ['birch', 'lantern', 'gloam', 'warden'];
