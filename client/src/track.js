import * as THREE from 'three';
import { getMapDefinition } from './maps.js';

export const TRACK_HALF_WIDTH = 13.5;
export const TOTAL_LAPS = 3;

function createAsphaltTexture(baseHex) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Fine asphalt grain
  for (let i = 0; i < 12000; i += 1) {
    const v = 14 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgba(${v + 12},${v + 14},${v + 18},0.55)`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Subtle tire wear ruts
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(88, 0, 74, 512);
  ctx.fillRect(350, 0, 74, 512);

  // Realistic weathered road lane markings
  ctx.fillStyle = 'rgba(245, 158, 11, 0.72)';
  ctx.fillRect(252, 24, 8, 180);
  ctx.fillRect(252, 280, 8, 180);

  // Shoulder lines
  ctx.fillStyle = 'rgba(226, 232, 240, 0.5)';
  ctx.fillRect(14, 0, 8, 512);
  ctx.fillRect(490, 0, 8, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createConcreteTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 800; i += 1) {
    const shade = 55 + Math.floor(Math.random() * 35);
    ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 8})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 3, 3);
  }
  // Reflective safety stripe along concrete Jersey barrier
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 22, 128, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createBuildingTexture(accentHex) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0b101b';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 10; y < 246; y += 14) {
    for (let x = 8; x < 120; x += 14) {
      const lit = Math.random() > 0.54;
      if (lit) {
        ctx.fillStyle = Math.random() > 0.82 ? accentHex : 'rgba(226, 232, 240, 0.65)';
        ctx.fillRect(x, y, 7, 8);
      } else {
        ctx.fillStyle = '#141b29';
        ctx.fillRect(x, y, 7, 8);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCheckerTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      ctx.fillStyle = (x / sq + y / sq) % 2 === 0 ? '#e2e8f0' : '#0f172a';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  return new THREE.CanvasTexture(c);
}

export function createStreetTrack(scene, mapId = 'bayview') {
  const mapDef = getMapDefinition(mapId);
  const trackGroup = new THREE.Group();
  scene.add(trackGroup);

  scene.background = new THREE.Color(mapDef.skyColor);
  scene.fog = new THREE.FogExp2(mapDef.fogColor, mapDef.fogDensity);

  const curve = new THREE.CatmullRomCurve3(mapDef.waypoints, true, 'catmullrom', 0.45);
  const sampleCount = 460;
  const samples = [];

  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / sampleCount;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).setY(0).normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    samples.push({ t, point, tangent, right });
  }

  // Ground terrain
  const groundColor =
    mapDef.id === 'redrock' ? 0x3a2117 : mapDef.id === 'harbor' ? 0x0a0f16 : 0x080c14;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(2600, 2600),
    new THREE.MeshStandardMaterial({ color: groundColor, roughness: 0.94, metalness: 0.05 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  trackGroup.add(ground);

  // Asphalt Ribbon + Realistic Concrete / Steel Guardrails
  const roadVerts = [];
  const roadUvs = [];
  const roadIndices = [];
  const leftWallVerts = [];
  const leftWallUvs = [];
  const rightWallVerts = [];
  const rightWallUvs = [];
  const wallIndices = [];

  for (let i = 0; i <= sampleCount; i += 1) {
    const s = samples[i % sampleCount];
    const p = s.point;
    const r = s.right;
    const vCoord = i * 0.44;

    const leftOuter = p.clone().addScaledVector(r, -TRACK_HALF_WIDTH);
    const rightOuter = p.clone().addScaledVector(r, TRACK_HALF_WIDTH);

    roadVerts.push(leftOuter.x, 0.02, leftOuter.z);
    roadVerts.push(rightOuter.x, 0.02, rightOuter.z);
    roadUvs.push(0, vCoord, 1, vCoord);

    const wallH = mapDef.barrierStyle === 'guardrail' ? 0.85 : 1.05;
    const lIn = p.clone().addScaledVector(r, -TRACK_HALF_WIDTH - 0.05);
    const lOut = p.clone().addScaledVector(r, -TRACK_HALF_WIDTH - 0.55);
    leftWallVerts.push(lIn.x, wallH, lIn.z, lOut.x, 0.02, lOut.z);
    leftWallUvs.push(0, vCoord, 1, vCoord);

    const rIn = p.clone().addScaledVector(r, TRACK_HALF_WIDTH + 0.05);
    const rOut = p.clone().addScaledVector(r, TRACK_HALF_WIDTH + 0.55);
    rightWallVerts.push(rIn.x, wallH, rIn.z, rOut.x, 0.02, rOut.z);
    rightWallUvs.push(0, vCoord, 1, vCoord);

    if (i < sampleCount) {
      const base = i * 2;
      roadIndices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      wallIndices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const roadMat = new THREE.MeshStandardMaterial({
    map: createAsphaltTexture(mapDef.asphaltBase),
    roughness: mapDef.id === 'redrock' ? 0.72 : 0.34,
    metalness: mapDef.id === 'redrock' ? 0.08 : 0.32,
  });
  trackGroup.add(new THREE.Mesh(roadGeo, roadMat));

  const barrierMat =
    mapDef.barrierStyle === 'guardrail'
      ? new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.75, roughness: 0.32, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ map: createConcreteTexture(), roughness: 0.85, side: THREE.DoubleSide });

  const lwGeo = new THREE.BufferGeometry();
  lwGeo.setAttribute('position', new THREE.Float32BufferAttribute(leftWallVerts, 3));
  lwGeo.setAttribute('uv', new THREE.Float32BufferAttribute(leftWallUvs, 2));
  lwGeo.setIndex(wallIndices);
  lwGeo.computeVertexNormals();
  trackGroup.add(new THREE.Mesh(lwGeo, barrierMat));

  const rwGeo = new THREE.BufferGeometry();
  rwGeo.setAttribute('position', new THREE.Float32BufferAttribute(rightWallVerts, 3));
  rwGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rightWallUvs, 2));
  rwGeo.setIndex(wallIndices);
  rwGeo.computeVertexNormals();
  trackGroup.add(new THREE.Mesh(rwGeo, barrierMat));

  // Street Lights / Highway Poles
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 9.5, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.35 });
  const lampGeo = new THREE.BoxGeometry(1.4, 0.22, 0.65);
  const lampMat = new THREE.MeshBasicMaterial({ color: mapDef.lampColor });

  for (let i = 0; i < sampleCount; i += 18) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    const side = i % 36 === 0 ? 1 : -1;
    const polePos = s.point.clone().addScaledVector(s.right, side * (TRACK_HALF_WIDTH + 1.8));
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(polePos.x, 4.75, polePos.z);
    trackGroup.add(pole);

    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(
      polePos.x - s.right.x * side * 0.85,
      9.4,
      polePos.z - s.right.z * side * 0.85
    );
    lamp.rotation.y = yaw;
    trackGroup.add(lamp);
  }

  // Start / Finish Steel Truss Gantry
  const startSample = samples[0];
  const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  const gantry = new THREE.Group();
  gantry.position.copy(startSample.point);
  gantry.rotation.y = startYaw;

  const trussMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.3 });
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 10.5, 1.0), trussMat);
  leftPillar.position.set(-TRACK_HALF_WIDTH - 1.0, 5.25, 0);
  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 10.5, 1.0), trussMat);
  rightPillar.position.set(TRACK_HALF_WIDTH + 1.0, 5.25, 0);

  const banner = new THREE.Mesh(new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 3.0, 2.1, 1.1), trussMat);
  banner.position.set(0, 9.8, 0);
  const bannerTrim = new THREE.Mesh(
    new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 2.8, 0.25, 1.16),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b })
  );
  bannerTrim.position.set(0, 8.85, 0);

  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2, 3.6),
    new THREE.MeshBasicMaterial({ map: createCheckerTexture(), side: THREE.DoubleSide })
  );
  startStrip.rotation.x = -Math.PI / 2;
  startStrip.position.y = 0.05;
  gantry.add(leftPillar, rightPillar, banner, bannerTrim, startStrip);
  trackGroup.add(gantry);

  // Environment Scenery per Map
  if (mapDef.id === 'bayview') {
    const bMats = [
      new THREE.MeshStandardMaterial({ map: createBuildingTexture('#f59e0b'), roughness: 0.65 }),
      new THREE.MeshStandardMaterial({ map: createBuildingTexture('#bae6fd'), roughness: 0.65 }),
    ];
    for (let i = 0; i < 78; i += 1) {
      const s = samples[(i * 6) % sampleCount];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = TRACK_HALF_WIDTH + 18 + ((i * 17) % 44);
      const pos = s.point.clone().addScaledVector(s.right, side * dist);
      if (findNearestTrackPoint(samples, pos.x, pos.z).absDist < TRACK_HALF_WIDTH + 12) continue;
      const w = 14 + ((i * 7) % 14);
      const d = 14 + ((i * 11) % 14);
      const h = 30 + ((i * 23) % 80);
      const bMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bMats[i % bMats.length]);
      bMesh.position.set(pos.x, h / 2, pos.z);
      bMesh.rotation.y = (i * 0.4) % Math.PI;
      trackGroup.add(bMesh);
    }
  } else if (mapDef.id === 'redrock') {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c3f2c, roughness: 0.92, flatShading: true });
    for (let i = 0; i < 90; i += 1) {
      const s = samples[(i * 5) % sampleCount];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = TRACK_HALF_WIDTH + 16 + ((i * 19) % 48);
      const pos = s.point.clone().addScaledVector(s.right, side * dist);
      if (findNearestTrackPoint(samples, pos.x, pos.z).absDist < TRACK_HALF_WIDTH + 12) continue;
      const r = 10 + ((i * 9) % 18);
      const h = 16 + ((i * 17) % 46);
      const mesa = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.65, r, h, 7), rockMat);
      mesa.position.set(pos.x, h / 2, pos.z);
      mesa.rotation.y = i * 0.7;
      trackGroup.add(mesa);
    }
  } else if (mapDef.id === 'harbor') {
    const containerColors = [0x991b1b, 0x1e3a8a, 0x065f46, 0x92400e, 0x334155];
    for (let i = 0; i < 82; i += 1) {
      const s = samples[(i * 5) % sampleCount];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = TRACK_HALF_WIDTH + 12 + ((i * 13) % 30);
      const pos = s.point.clone().addScaledVector(s.right, side * dist);
      if (findNearestTrackPoint(samples, pos.x, pos.z).absDist < TRACK_HALF_WIDTH + 10) continue;
      const stack = 1 + (i % 3);
      for (let st = 0; st < stack; st += 1) {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(5.5, 4.2, 13.5),
          new THREE.MeshStandardMaterial({
            color: containerColors[(i + st) % containerColors.length],
            roughness: 0.65,
            metalness: 0.35,
          })
        );
        box.position.set(pos.x, 2.1 + st * 4.2, pos.z);
        box.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
        trackGroup.add(box);
      }
    }
  }

  return {
    mapDef,
    curve,
    samples,
    sampleCount,
    dispose() {
      scene.remove(trackGroup);
    },
    getGridSlotPose(slotIndex) {
      const row = Math.floor(slotIndex / 2);
      const col = slotIndex % 2 === 0 ? -1 : 1;
      const idx = (sampleCount - 8 - row * 7 + sampleCount) % sampleCount;
      const s = samples[idx];
      const pos = s.point.clone().addScaledVector(s.right, col * 4.2);
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      return { x: pos.x, z: pos.z, yaw, trackIdx: idx };
    },
  };
}

export function findNearestTrackPoint(samples, x, z, hintIdx = null) {
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIdx !== null && hintIdx >= 0 && hintIdx < n) {
    for (let offset = -32; offset <= 32; offset += 1) {
      const idx = (hintIdx + offset + n) % n;
      const p = samples[idx].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    if (bestDistSq < 1800) {
      const s = samples[bestIdx];
      const dx = x - s.point.x;
      const dz = z - s.point.z;
      const signedDist = dx * s.right.x + dz * s.right.z;
      return { idx: bestIdx, t: s.t, sample: s, signedDist, absDist: Math.sqrt(bestDistSq) };
    }
  }

  for (let i = 0; i < n; i += 1) {
    const p = samples[i].point;
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  const s = samples[bestIdx];
  const dx = x - s.point.x;
  const dz = z - s.point.z;
  const signedDist = dx * s.right.x + dz * s.right.z;
  return { idx: bestIdx, t: s.t, sample: s, signedDist, absDist: Math.sqrt(bestDistSq) };
}
