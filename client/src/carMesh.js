import * as THREE from 'three';

let sharedShadowTex = null;
let sharedUnderglowTex = null;

function getShadowTexture() {
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(64, 128, 18, 64, 128, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.88)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.48)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  sharedShadowTex = new THREE.CanvasTexture(c);
  return sharedShadowTex;
}

function getUnderglowTexture() {
  if (sharedUnderglowTex) return sharedUnderglowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  sharedUnderglowTex = new THREE.CanvasTexture(c);
  return sharedUnderglowTex;
}

// Taper vertices in X along Z so the car nose & tail curve sleekly instead of looking like a flat-sided box
function taperCarGeometry(geo, widthHalf) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let xScale = 1.0;
    if (z > 1.35) {
      const t = Math.min(1, (z - 1.35) / 1.15);
      xScale -= t * 0.18; // sleek tapered nose
    } else if (z < -1.4) {
      const t = Math.min(1, (-1.4 - z) / 1.0);
      xScale -= t * 0.08;
    }
    // Narrow greenhouse roof toward the top
    if (y > 0.85) {
      xScale *= 1.0 - Math.min(0.24, (y - 0.85) * 0.48);
    }
    // Slight hip flare over rear axle
    if (z < -0.7 && z > -1.7 && y < 0.85 && Math.abs(x) > widthHalf * 0.5) {
      xScale += 0.05;
    }
    pos.setX(i, x * xScale);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildWedgeSupercarGeo() {
  // Low, aggressive Lamborghini-inspired wedge silhouette
  const shape = new THREE.Shape();
  shape.moveTo(-2.24, 0.24);
  shape.lineTo(2.36, 0.21);
  shape.quadraticCurveTo(2.46, 0.34, 2.28, 0.45);
  shape.quadraticCurveTo(1.55, 0.68, 0.72, 0.78);
  shape.lineTo(0.05, 1.12); // low-slung cabin peak
  shape.quadraticCurveTo(-0.55, 1.16, -1.35, 0.96);
  shape.lineTo(-2.22, 0.84);
  shape.lineTo(-2.32, 0.56);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.88,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.11,
    bevelSegments: 5,
    curveSegments: 14,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-0.94, 0, 0);
  return taperCarGeometry(geo, 0.94);
}

function buildGtCoupeGeo() {
  // Long-hood grand tourer (AMG GT / Skyline inspired)
  const shape = new THREE.Shape();
  shape.moveTo(-2.22, 0.25);
  shape.lineTo(2.3, 0.23);
  shape.quadraticCurveTo(2.42, 0.42, 2.26, 0.58); // sculpted front grille nose
  shape.quadraticCurveTo(1.45, 0.82, 0.65, 0.86); // long power hood
  shape.lineTo(0.08, 1.24);
  shape.quadraticCurveTo(-0.55, 1.28, -1.25, 1.1); // fastback slope
  shape.lineTo(-2.05, 0.9);
  shape.lineTo(-2.28, 0.72);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.84,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.11,
    bevelSegments: 5,
    curveSegments: 14,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-0.92, 0, 0);
  return taperCarGeometry(geo, 0.92);
}

function buildCanopyGeo(isWedge) {
  const shape = new THREE.Shape();
  if (isWedge) {
    shape.moveTo(0.7, 0.79);
    shape.lineTo(0.05, 1.13);
    shape.quadraticCurveTo(-0.55, 1.17, -1.28, 0.97);
    shape.lineTo(-0.85, 0.8);
  } else {
    shape.moveTo(0.64, 0.87);
    shape.lineTo(0.08, 1.25);
    shape.quadraticCurveTo(-0.55, 1.29, -1.2, 1.1);
    shape.lineTo(-0.78, 0.86);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.46,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-0.73, 0, 0);
  return taperCarGeometry(geo, 0.73);
}

const geoCache = {};

export function createCarMesh({
  carId = 'apex_gt',
  bodyColor = '#00d2ff',
  neonColor = '#f59e0b',
  label = '',
}) {
  const root = new THREE.Group();
  const isWedge = carId === 'phantom_hyper' || carId === 'viper_drift';
  const key = isWedge ? 'wedge' : 'gt';

  if (!geoCache[key]) {
    geoCache[key] = {
      body: isWedge ? buildWedgeSupercarGeo() : buildGtCoupeGeo(),
      canopy: buildCanopyGeo(isWedge),
    };
  }

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(bodyColor),
    metalness: 0.72,
    roughness: 0.2,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.15,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x11141a,
    metalness: 0.35,
    roughness: 0.48,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x06080d,
    metalness: 0.9,
    roughness: 0.06,
    clearcoat: 1.0,
    envMapIntensity: 1.35,
  });

  const chassis = new THREE.Mesh(geoCache[key].body, bodyMat);
  const canopy = new THREE.Mesh(geoCache[key].canopy, glassMat);
  root.add(chassis, canopy);

  // Sculpted Wheel Arch Flares + Side Air Intakes
  const archGeo = new THREE.TorusGeometry(0.47, 0.08, 8, 16, Math.PI);
  archGeo.rotateY(Math.PI / 2);
  const wheelCoords = [
    [-1.0, 0.41, 1.38],
    [1.0, 0.41, 1.38],
    [-1.02, 0.42, -1.38],
    [1.02, 0.42, -1.38],
  ];

  // Multi-spoke Alloy Wheels + Brake Discs + Calipers
  const tireGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.34, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.35, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0a0d14, roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.92, roughness: 0.18 });
  const spokeMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.85, roughness: 0.25 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 });

  const wheels = [];
  for (const [wx, wy, wz] of wheelCoords) {
    const arch = new THREE.Mesh(archGeo, bodyMat);
    arch.position.set(wx * 0.98, wy, wz);
    root.add(arch);

    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const spokeA = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.06, 0.5), spokeMat);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.5, 0.06), spokeMat);
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.14), caliperMat);
    caliper.position.set(wx > 0 ? -0.05 : 0.05, 0.06, -0.14);
    wGroup.add(tire, rim, spokeA, spokeB, caliper);
    root.add(wGroup);
    wheels.push(wGroup);
  }

  // Carbon Front Splitter, Side Intakes & Rear Diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.06, 0.38), carbonMat);
  splitter.position.set(0, 0.2, 2.26);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 0.24), carbonMat);
  diffuser.position.set(0, 0.26, -2.26);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 0.08), carbonMat);
  grille.position.set(0, 0.36, 2.34);
  root.add(splitter, diffuser, grille);

  // Swept GT Wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.06, 0.36), carbonMat);
  wing.position.set(0, isWedge ? 1.14 : 1.18, -2.02);
  wing.rotation.x = 0.11;
  const strutGeo = new THREE.BoxGeometry(0.06, 0.3, 0.2);
  const strutL = new THREE.Mesh(strutGeo, carbonMat);
  strutL.position.set(-0.54, isWedge ? 0.98 : 1.02, -1.96);
  const strutR = new THREE.Mesh(strutGeo, carbonMat);
  strutR.position.set(0.54, isWedge ? 0.98 : 1.02, -1.96);
  root.add(wing, strutL, strutR);

  // Sharp Headlight Blades + Asphalt Headlight Projection
  const headMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.07, 0.1), headMat);
  hlL.position.set(-0.58, 0.48, 2.25);
  hlL.rotation.y = -0.26;
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.07, 0.1), headMat);
  hlR.position.set(0.58, 0.48, 2.25);
  hlR.rotation.y = 0.26;

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.ConeGeometry(3.2, 16, 16, 1, true), beamMat);
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0.34, 10.2);
  root.add(hlL, hlR, beam);

  // Recessed LED Taillights
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xe11d48 });
  const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.08), tailMat);
  tailL.position.set(-0.56, 0.68, -2.31);
  const tailR = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.08), tailMat);
  tailR.position.set(0.56, 0.68, -2.31);
  root.add(tailL, tailR);

  // Ground Contact Shadow + Subtle Optional Accent Glow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 5.6),
    new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  const underglowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(neonColor),
    map: getUnderglowTexture(),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.2), underglowMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.035;
  underglow.visible = false;
  root.add(underglow);

  // Quad/Dual Exhausts + Nitro Flames
  const exGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.18, 10);
  exGeo.rotateX(Math.PI / 2);
  const exL = new THREE.Mesh(exGeo, rimMat);
  exL.position.set(-0.44, 0.28, -2.32);
  const exR = new THREE.Mesh(exGeo, rimMat);
  exR.position.set(0.44, 0.28, -2.32);
  root.add(exL, exR);

  const flameGeo = new THREE.ConeGeometry(0.16, 1.35, 12);
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
  });
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.44, 0.28, -3.0);
  flameL.visible = false;
  const flameR = flameL.clone();
  flameR.position.x = 0.44;
  root.add(flameL, flameR);

  // Drift Tire Smoke
  const smokeGroup = new THREE.Group();
  const smokeGeo = new THREE.SphereGeometry(0.3, 6, 6);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const smokePuffs = [];
  for (let i = 0; i < 6; i += 1) {
    const puff = new THREE.Mesh(smokeGeo, smokeMat);
    puff.visible = false;
    smokeGroup.add(puff);
    smokePuffs.push({ mesh: puff, phase: i / 6 });
  }
  root.add(smokeGroup);

  let nameSprite = null;
  if (label) {
    nameSprite = createNameSprite(label);
    nameSprite.position.set(0, 2.2, 0);
    root.add(nameSprite);
  }

  return {
    root,
    bodyMat,
    underglowMat,
    tailMat,
    wheels,
    flameL,
    flameR,
    setColors(newBody, newNeon) {
      if (newBody) bodyMat.color.set(newBody);
      if (newNeon) underglowMat.color.set(newNeon);
    },
    updateVisuals({ speed, steer, braking, nitroActive, drifting = false, dt }) {
      for (let i = 0; i < wheels.length; i += 1) {
        for (let c = 0; c < 4; c += 1) {
          wheels[i].children[c].rotation.x += speed * dt * 1.45;
        }
        if (i < 2) {
          wheels[i].rotation.y = steer * 0.4;
        }
      }
      tailMat.color.setHex(braking ? 0xff4d6d : 0x991b1b);
      flameL.visible = nitroActive;
      flameR.visible = nitroActive;
      if (nitroActive) {
        const flicker = 0.8 + Math.random() * 0.65;
        flameL.scale.set(1, 1, flicker);
        flameR.scale.set(1, 1, flicker);
      }
      for (let i = 0; i < smokePuffs.length; i += 1) {
        const p = smokePuffs[i];
        p.phase = (p.phase + dt * 2.4) % 1;
        if (drifting && Math.abs(speed) > 18) {
          p.mesh.visible = true;
          const side = i % 2 === 0 ? -0.95 : 0.95;
          p.mesh.position.set(
            side + (Math.random() - 0.5) * 0.22,
            0.22 + p.phase * 0.8,
            -1.6 - p.phase * 2.1
          );
          const s = 0.65 + p.phase * 1.3;
          p.mesh.scale.set(s, s, s);
        } else {
          p.mesh.visible = false;
        }
      }
    },
  };
}

function createNameSprite(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(7, 9, 13, 0.82)';
  ctx.fillRect(10, 8, 236, 40);
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 8, 236, 40);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 16), 128, 29);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.72, 1);
  return sprite;
}
