// Arcade ladder. Same data as src/levels/level0N.json (test/system/botplay-contract checks they match): the browser imports this,
// botplay/verify read the JSON. p1 is the default fighter (the menu's Fighter option overrides it), p2 the CPU opponent.
export const LADDER = Object.freeze([
  Object.freeze({ id: 'level01', title: 'Match 1: vs Blue', p1: 'red', p2: 'blue', stage: 'arena', cpuLevel: 3, rounds: 2, roundTime: 60 }),
  Object.freeze({ id: 'level02', title: 'Match 2: vs Red', p1: 'red', p2: 'red', stage: 'arena', cpuLevel: 5, rounds: 2, roundTime: 60 }),
]);
