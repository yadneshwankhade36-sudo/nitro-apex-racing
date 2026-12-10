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

export const UPGRADE_LABELS = {
  engine: 'Engine Block (Top Speed)',
  turbo: 'Twin Turbo (Acceleration)',
  nitro: 'Nitrous Oxide (Boost Power)',
  handling: 'Coilover Suspension (Grip)',
  tires: 'Semi-Slick Tires (Drift Control)',
};

export function getCarDefinition(carId) {
  return CAR_CATALOG.find((c) => c.id === carId) || CAR_CATALOG[0];
}

export function computeEffectiveStats(carId, upgrades = {}) {
  const car = getCarDefinition(carId);
  const eng = (upgrades.engine || 1) - 1;
  const trb = (upgrades.turbo || 1) - 1;
  const nit = (upgrades.nitro || 1) - 1;
  const hnd = (upgrades.handling || 1) - 1;
  const tir = (upgrades.tires || 1) - 1;

  return {
    topSpeed: car.baseStats.topSpeed + eng * 4.5,
    accel: car.baseStats.accel + trb * 3.2,
    handling: car.baseStats.handling + hnd * 0.16,
    nitroPower: car.baseStats.nitroPower + nit * 0.045,
    driftGrip: 0.92 + tir * 0.015,
  };
}
