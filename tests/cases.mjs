// The bundles the parity test compares, as settings the page could send.

const SEEDS = [1, 2, 3, 5, 7, 11, 23, 45, 92, 142];

const SETTINGS = [
  { defects: true, damage: 0, severity: 0.5 },
  { defects: true, damage: 2, severity: 0.5 },
  { defects: false, damage: 3, severity: 0.6 },
  { defects: true, damage: 4, severity: 1 },
];

export const CASES = SEEDS.flatMap((seed) => SETTINGS.map((settings) => ({ seed, ...settings })));
