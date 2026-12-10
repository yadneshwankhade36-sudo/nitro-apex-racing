export const CAR_CATALOG = [
  {
    id: 'apex_gt',
    name: 'Apex GT-R',
    tier: 'Street',
    price: 0,
    baseStats: {
      topSpeed: 74,
      accel: 34,
      handling: 2.85,
      nitroPower: 1.32,
    },
    defaultBodyColor: '#475569',
    defaultNeonColor: '#cbd5e1',
  },
  {
    id: 'viper_drift',
    name: 'Viper Drift R',
    tier: 'Pro Drift',
    price: 1500,
    baseStats: {
      topSpeed: 80,
      accel: 38,
      handling: 3.15,
      nitroPower: 1.36,
    },
    defaultBodyColor: '#881337',
    defaultNeonColor: '#cbd5e1',
  },
  {
    id: 'midnight_skyline',
    name: 'Midnight Spec-V',
    tier: 'Tuner',
    price: 3200,
    baseStats: {
      topSpeed: 87,
      accel: 42,
      handling: 3.25,
      nitroPower: 1.4,
    },
    defaultBodyColor: '#1e293b',
    defaultNeonColor: '#cbd5e1',
  },
  {
    id: 'phantom_hyper',
    name: 'Phantom Hyper-X',
    tier: 'Hyper',
    price: 6000,
    baseStats: {
      topSpeed: 96,
      accel: 47,
      handling: 3.4,
      nitroPower: 1.46,
    },
    defaultBodyColor: '#92400e',
    defaultNeonColor: '#cbd5e1',
  },
];

export const UPGRADE_KEYS = ['engine', 'turbo', 'nitro', 'handling', 'tires'];
export const MAX_UPGRADE_LEVEL = 5;

export function getUpgradeCost(currentLevel) {
  return 450 * currentLevel;
}

export function getCarById(carId) {
  return CAR_CATALOG.find((c) => c.id === carId) || CAR_CATALOG[0];
}
