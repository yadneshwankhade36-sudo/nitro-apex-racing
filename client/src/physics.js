import { TRACK_HALF_WIDTH, TOTAL_LAPS, findNearestTrackPoint } from './track.js';

export function createRacerState({ id, name, stats, pose, isAI = false, aiSkill = 0.9 }) {
  return {
    id,
    name,
    isAI,
    aiSkill,
    aiLaneOffset: ((Math.random() - 0.5) * 2) * (TRACK_HALF_WIDTH * 0.48),
    stats,
    x: pose.x,
    z: pose.z,
    yaw: pose.yaw,
    lateralVel: 0,
    driftSlip: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    speed: 0,
    steer: 0,
    nitro: 100,
    nitroActive: false,
    drifting: false,
    braking: false,
    driftScore: 0,
    lap: 1,
    sectorMask: 0,
    trackIdx: pose.trackIdx || 0,
    progress: 0,
    totalProgress: 0,
    finished: false,
    finishTimeMs: null,
  };
}

export function stepRacerPhysics(racer, input, samples, dt, raceElapsedMs) {
  if (racer.finished) {
    racer.speed *= Math.max(0, 1 - dt * 1.8);
    racer.lateralVel *= Math.max(0, 1 - dt * 4);
    racer.nitroActive = false;
    racer.drifting = false;
    racer.bodyRoll *= Math.max(0, 1 - dt * 6);
    racer.bodyPitch *= Math.max(0, 1 - dt * 6);
    racer.x += Math.sin(racer.yaw) * racer.speed * dt;
    racer.z += Math.cos(racer.yaw) * racer.speed * dt;
    return;
  }

  const { topSpeed, accel, handling, nitroPower, driftGrip = 0.93 } = racer.stats;

  const wantsNitro = Boolean(input.nitro && racer.nitro > 4 && racer.speed > 10);
  racer.nitroActive = wantsNitro;
  if (wantsNitro) {
    racer.nitro = Math.max(0, racer.nitro - dt * 26);
  } else {
    racer.nitro = Math.min(100, racer.nitro + dt * (racer.drifting ? 18 : 4.5));
  }

  const maxSpd = topSpeed * (racer.nitroActive ? nitroPower : 1);
  const accelForce = accel * (racer.nitroActive ? 1.58 : 1);

  const prevSpeed = racer.speed;
  if (input.gas) {
    racer.speed += accelForce * dt;
  } else if (input.brake) {
    racer.speed -= accel * 1.55 * dt;
  } else {
    racer.speed *= Math.max(0, 1 - dt * 0.65);
  }

  racer.braking = Boolean(input.brake && racer.speed > 2);
  racer.speed = Math.max(-22, Math.min(maxSpd, racer.speed));

  const targetSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  racer.steer += (targetSteer - racer.steer) * Math.min(1, dt * 11);

  const speedFactor = Math.min(1, Math.abs(racer.speed) / 17);
  const reverseFlip = racer.speed >= 0 ? 1 : -1;
  const highSpeedDrift = Boolean(input.drift && Math.abs(racer.speed) > 20 && Math.abs(racer.steer) > 0.08);
  racer.drifting = highSpeedDrift || Math.abs(racer.lateralVel) > 5.5;

  const turnRate = handling * (highSpeedDrift ? 1.36 : 1.0);
  racer.yaw += racer.steer * turnRate * speedFactor * reverseFlip * dt;

  const gripDamping = highSpeedDrift ? 2.4 : 7.5;
  const centrifugalPush = -racer.steer * Math.abs(racer.speed) * (highSpeedDrift ? 0.42 : 0.14);
  racer.lateralVel += (centrifugalPush - racer.lateralVel) * Math.min(1, dt * gripDamping);

  const targetSlip = highSpeedDrift
    ? racer.steer * 0.44
    : Math.atan2(racer.lateralVel, Math.max(12, Math.abs(racer.speed))) * 0.75;
  racer.driftSlip += (targetSlip - racer.driftSlip) * Math.min(1, dt * 8);

  if (racer.drifting) {
    racer.speed *= Math.pow(driftGrip, dt * 8);
    racer.driftScore += Math.floor((Math.abs(racer.speed) + Math.abs(racer.lateralVel)) * dt * 6.5);
  }

  const longAccel = (racer.speed - prevSpeed) / Math.max(0.001, dt);
  const targetPitch = Math.max(-0.065, Math.min(0.065, -longAccel * 0.0014));
  const targetRoll = Math.max(-0.085, Math.min(0.085, -racer.steer * (Math.abs(racer.speed) / topSpeed) * 0.08));
  racer.bodyPitch += (targetPitch - racer.bodyPitch) * Math.min(1, dt * 10);
  racer.bodyRoll += (targetRoll - racer.bodyRoll) * Math.min(1, dt * 10);

  const fx = Math.sin(racer.yaw);
  const fz = Math.cos(racer.yaw);
  const rx = Math.cos(racer.yaw);
  const rz = -Math.sin(racer.yaw);

  racer.x += (fx * racer.speed + rx * racer.lateralVel) * dt;
  racer.z += (fz * racer.speed + rz * racer.lateralVel) * dt;

  const nearest = findNearestTrackPoint(samples, racer.x, racer.z, racer.trackIdx);
  racer.trackIdx = nearest.idx;

  const wallLimit = TRACK_HALF_WIDTH - 1.35;
  if (Math.abs(nearest.signedDist) > wallLimit) {
    const sign = Math.sign(nearest.signedDist);
    const excess = Math.abs(nearest.signedDist) - wallLimit;
    racer.x -= nearest.sample.right.x * sign * excess;
    racer.z -= nearest.sample.right.z * sign * excess;
    racer.speed *= 0.78;
    racer.lateralVel *= -0.35;
    const trackYaw = Math.atan2(nearest.sample.tangent.x, nearest.sample.tangent.z);
    const diff = normalizeAngle(trackYaw - racer.yaw);
    racer.yaw += diff * 0.28;
  }

  const sector = Math.min(3, Math.floor(nearest.t * 4));
  if (sector === 1) racer.sectorMask |= 1;
  if (sector === 2 && (racer.sectorMask & 1)) racer.sectorMask |= 2;
  if (sector === 3 && (racer.sectorMask & 3) === 3) racer.sectorMask |= 4;

  if (racer.progress > 0.82 && nearest.t < 0.18 && (racer.sectorMask & 7) === 7) {
    racer.sectorMask = 0;
    if (racer.lap >= TOTAL_LAPS) {
      racer.finished = true;
      racer.finishTimeMs = raceElapsedMs;
    } else {
      racer.lap += 1;
    }
  }

  racer.progress = nearest.t;
  const effectiveT = racer.sectorMask === 0 && nearest.t > 0.85 ? nearest.t - 1 : nearest.t;
  racer.totalProgress = (racer.lap - 1) + Math.max(0, effectiveT);
}

// Solid car-to-car collision detection (oriented capsule / 2-circle hull per car)
// Prevents any two cars from passing through each other.
export function resolveCarCollisions(localRacers, remoteRacers = []) {
  const getCircles = (car) => {
    const fx = Math.sin(car.yaw) * 1.15;
    const fz = Math.cos(car.yaw) * 1.15;
    return [
      { x: car.x + fx, z: car.z + fz }, // front axle sphere
      { x: car.x - fx, z: car.z - fz }, // rear axle sphere
    ];
  };

  const radius = 1.18;
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;

  // Local vs Local (Player + AI rivals)
  for (let i = 0; i < localRacers.length; i += 1) {
    for (let j = i + 1; j < localRacers.length; j += 1) {
      const a = localRacers[i];
      const b = localRacers[j];
      const ca = getCircles(a);
      const cb = getCircles(b);

      for (let p = 0; p < 2; p += 1) {
        for (let q = 0; q < 2; q += 1) {
          const dx = b.x - a.x + (cb[q].x - b.x - (ca[p].x - a.x));
          const dz = b.z - a.z + (cb[q].z - b.z - (ca[p].z - a.z));
          const distSq = dx * dx + dz * dz;
          if (distSq > 0.0001 && distSq < minDistSq) {
            const dist = Math.sqrt(distSq);
            const overlap = (minDist - dist) * 0.55;
            const nx = dx / dist;
            const nz = dz / dist;

            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;

            const vaX = Math.sin(a.yaw) * a.speed;
            const vaZ = Math.cos(a.yaw) * a.speed;
            const vbX = Math.sin(b.yaw) * b.speed;
            const vbZ = Math.cos(b.yaw) * b.speed;
            const relDot = (vbX - vaX) * nx + (vbZ - vaZ) * nz;

            if (relDot < 0) {
              const impulse = -relDot * 0.58;
              a.speed = Math.max(-18, a.speed - impulse * (Math.sin(a.yaw) * nx + Math.cos(a.yaw) * nz));
              b.speed = Math.max(-18, b.speed + impulse * (Math.sin(b.yaw) * nx + Math.cos(b.yaw) * nz));
              a.lateralVel -= impulse * 0.35;
              b.lateralVel += impulse * 0.35;
            }
          }
        }
      }
    }
  }

  // Local player vs Remote WebSocket opponents
  if (localRacers.length > 0 && remoteRacers.length > 0) {
    const player = localRacers[0];
    const cp = getCircles(player);
    for (const remote of remoteRacers) {
      const cr = getCircles(remote);
      for (let p = 0; p < 2; p += 1) {
        for (let q = 0; q < 2; q += 1) {
          const dx = cr[q].x - cp[p].x;
          const dz = cr[q].z - cp[p].z;
          const distSq = dx * dx + dz * dz;
          if (distSq > 0.0001 && distSq < minDistSq) {
            const dist = Math.sqrt(distSq);
            const overlap = minDist - dist;
            const nx = dx / dist;
            const nz = dz / dist;
            player.x -= nx * overlap;
            player.z -= nz * overlap;
            player.speed *= 0.86;
          }
        }
      }
    }
  }
}

export function computeAIInput(racer, samples, playerTotalProgress) {
  const n = samples.length;
  const lookIdx = (racer.trackIdx + 12) % n;
  const targetSample = samples[lookIdx];
  const tx = targetSample.point.x + targetSample.right.x * racer.aiLaneOffset;
  const tz = targetSample.point.z + targetSample.right.z * racer.aiLaneOffset;

  const desiredYaw = Math.atan2(tx - racer.x, tz - racer.z);
  const angleDiff = normalizeAngle(desiredYaw - racer.yaw);

  const gap = playerTotalProgress - racer.totalProgress;
  const rubber = Math.max(-0.08, Math.min(0.14, gap * 0.28));
  const useNitro = Math.abs(angleDiff) < 0.14 && racer.nitro > 45 && gap > 0.04;

  return {
    gas: racer.speed < racer.stats.topSpeed * (racer.aiSkill + rubber),
    brake: Math.abs(angleDiff) > 0.72 && racer.speed > 42,
    left: angleDiff > 0.07,
    right: angleDiff < -0.07,
    drift: Math.abs(angleDiff) > 0.45 && racer.speed > 45,
    nitro: useNitro,
  };
}

export function normalizeAngle(a) {
  let res = a;
  while (res > Math.PI) res -= Math.PI * 2;
  while (res < -Math.PI) res += Math.PI * 2;
  return res;
}
