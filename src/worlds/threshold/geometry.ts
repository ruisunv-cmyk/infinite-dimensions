import * as THREE from 'three';
import { seededRandom } from '@/three/hooks';

/**
 * Builds an asymmetrical folded frame from an irregular outer polygon and a
 * non-concentric inner hole, extruded with a single crisp chamfer.
 */
export function createFoldedFrameGeometry(
  outer: Array<[number, number]>,
  innerScale: number | number[],
  innerOffset: [number, number],
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  outer.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();

  const holePts = outer.map(([x, y], i) => {
    const s = Array.isArray(innerScale) ? innerScale[i % innerScale.length] : innerScale;
    return new THREE.Vector2(x * s + innerOffset[0], y * s + innerOffset[1]);
  });
  const hole = new THREE.Path(holePts.reverse());
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: Math.min(depth * 0.28, 0.07),
    bevelSize: 0.055,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Irregular N-gon with controlled seed so frames feel carved, not mathematical. */
export function irregularPolygon(
  sides: number,
  radius: number,
  seed: number,
  stretchX = 1,
  stretchY = 1,
): Array<[number, number]> {
  const random = seededRandom(seed);
  const startAngle = random() * 0.8;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < sides; i += 1) {
    const base = startAngle + (i / sides) * Math.PI * 2;
    const jitter = (random() - 0.5) * (Math.PI * 2 / sides) * 0.32;
    const r = radius * (0.84 + random() * 0.3);
    pts.push([Math.cos(base + jitter) * r * stretchX, Math.sin(base + jitter) * r * stretchY]);
  }
  return pts;
}

/** Bevelled megalithic slab with an off-axis cut edge (not a plain box). */
export function createMegalithGeometry(
  width: number,
  height: number,
  depth: number,
  seed: number,
): THREE.ExtrudeGeometry {
  const random = seededRandom(seed);
  const cut = 0.12 + random() * 0.18;
  const skew = (random() - 0.5) * width * 0.3;
  const hw = width / 2;
  const hh = height / 2;
  const shape = new THREE.Shape();
  const pts: Array<[number, number]> = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh - height * cut],
    [hw * 0.55 + skew, hh],
    [-hw, hh - height * (0.05 + random() * 0.12)],
  ];
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Closed eccentric, gently rosette-perturbed orbital curve. */
export function createEccentricOrbitCurve(
  radius: number,
  eccentricity: number,
  harmonic: number,
  phase: number,
  segments = 220,
): THREE.CatmullRomCurve3 {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i += 1) {
    const t = (i / segments) * Math.PI * 2;
    const r = radius * (1 + eccentricity * Math.cos(2 * t + phase) + harmonic * Math.sin(3 * t + phase * 1.7));
    points.push(
      new THREE.Vector3(
        Math.cos(t) * r,
        Math.sin(t) * r,
        Math.sin(t * 2 + phase) * radius * 0.05,
      ),
    );
  }
  return new THREE.CatmullRomCurve3(points, true, 'centripetal');
}

/**
 * Parametric flowing ribbon geometry with tapered ends and curved spine.
 * Attributes `aUv` carries (along, across) for shader folds.
 */
export function createRibbonGeometry(
  length: number,
  maxWidth: number,
  arch: number,
  twist: number,
  uSegments: number,
  vSegments: number,
  seed: number,
): THREE.BufferGeometry {
  const random = seededRandom(seed);
  const phase = random() * Math.PI * 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= uSegments; i += 1) {
    const u = i / uSegments;
    const envelope = Math.pow(Math.sin(Math.PI * u), 0.62);
    const width = maxWidth * envelope;
    const cx = (u - 0.5) * length;
    const cy = Math.sin(u * Math.PI * 1.35 + phase) * arch * 0.35 + Math.sin(u * Math.PI) * arch;
    const cz = Math.cos(u * Math.PI * 2 + phase) * arch * 0.55;
    const angle = (u - 0.5) * twist + phase * 0.2;

    for (let j = 0; j <= vSegments; j += 1) {
      const v = j / vSegments;
      const s = v * 2 - 1;
      const localY = s * width * 0.5;
      const cup = (1 - s * s) * width * 0.16;
      positions.push(
        cx,
        cy + Math.cos(angle) * localY - Math.sin(angle) * cup,
        cz + Math.sin(angle) * localY + Math.cos(angle) * cup,
      );
      uvs.push(u, v);
    }
  }

  const row = vSegments + 1;
  for (let i = 0; i < uSegments; i += 1) {
    for (let j = 0; j < vSegments; j += 1) {
      const a = i * row + j;
      const b = a + row;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
