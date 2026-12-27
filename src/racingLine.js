import * as THREE from 'three';
import { CONFIG } from './config.js';

const KMH_TO_MS = 1 / 3.6;

// Unlit RGB colors (linear-friendly vibrant values for day & night visibility)
const COLOR_GREEN = new THREE.Color(0x22c55e);
const COLOR_YELLOW = new THREE.Color(0xfacc15);
const COLOR_ORANGE = new THREE.Color(0xf97316);
const COLOR_RED = new THREE.Color(0xef4444);

/**
 * Computes an optimal racing line around the closed circuit using iterative
 * shortest-path relaxation, builds its ideal speed profile, and renders a
 * dynamic colored ribbon ahead of the car.
 */
export function createRacingLine(track) {
  const cfg = CONFIG.racingLine;
  const {
    count,
    stepMeters,
    offsets,
    racingPoints,
    racingSpeeds,
    centerSpeeds,
  } = buildRacingLineData(track, cfg);

  const maxSegments = Math.ceil(cfg.maxLengthMeters / cfg.sampleStepMeters);
  const maxVertices = (maxSegments + 1) * 2;
  const positions = new Float32Array(maxVertices * 3);
  const colors = new Float32Array(maxVertices * 4);
  const indices = [];

  for (let i = 0; i < maxSegments; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colorAttr = new THREE.BufferAttribute(colors, 4);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colorAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('color', colorAttr);
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);

  // Unlit, self-illuminated vertex-colored material so it reads clearly day & night
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // dynamic vertex bounds move with the car
  mesh.renderOrder = 2;

  let lineMode = 'racing'; // 'racing' or 'center' (toggled with L for comparison)

  const tempCenter = new THREE.Vector3();
  const tempPrev = new THREE.Vector3();
  const tempNext = new THREE.Vector3();
  const tempTangent = new THREE.Vector3();
  const tempColor = new THREE.Color();
  const totalLength = track.totalLength;
  const halfWidth = cfg.ribbonWidth * 0.5;

  function sampleArrayAt(arr, distance) {
    const wrapped = ((distance % totalLength) + totalLength) % totalLength;
    const exactIndex = wrapped / stepMeters;
    const i0 = Math.floor(exactIndex) % count;
    const i1 = (i0 + 1) % count;
    const t = exactIndex - Math.floor(exactIndex);
    return arr[i0] + (arr[i1] - arr[i0]) * t;
  }

  function samplePointAt(points, distance, target) {
    const wrapped = ((distance % totalLength) + totalLength) % totalLength;
    const exactIndex = wrapped / stepMeters;
    const i0 = Math.floor(exactIndex) % count;
    const i1 = (i0 + 1) % count;
    const t = exactIndex - Math.floor(exactIndex);
    return target.lerpVectors(points[i0], points[i1], t);
  }

  function getOffsetAt(distance) {
    if (lineMode === 'center') {
      return 0;
    }
    return sampleArrayAt(offsets, distance);
  }

  function getIdealSpeedAt(distance) {
    const arr = lineMode === 'center' ? centerSpeeds : racingSpeeds;
    return sampleArrayAt(arr, distance);
  }

  function toggleMode() {
    lineMode = lineMode === 'racing' ? 'center' : 'racing';
    return lineMode;
  }

  function update(car, { enabled, lengthMeters }) {
    if (!enabled) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;

    const clampedLength = THREE.MathUtils.clamp(
      lengthMeters,
      cfg.minLengthMeters,
      cfg.maxLengthMeters
    );
    const activeSegments = Math.min(
      Math.max(1, Math.round(clampedLength / cfg.sampleStepMeters)),
      maxSegments
    );
    const activeStep = clampedLength / activeSegments;
    const startDist = track.getNearestDistance(car.position);
    const carSpeedMs = Math.abs(car.speed);
    const useRacing = lineMode === 'racing';

    for (let i = 0; i <= activeSegments; i++) {
      const distAhead = i * activeStep;
      const sampleDist = startDist + distAhead;

      if (useRacing) {
        samplePointAt(racingPoints, sampleDist, tempCenter);
        samplePointAt(racingPoints, sampleDist - stepMeters, tempPrev);
        samplePointAt(racingPoints, sampleDist + stepMeters, tempNext);
        tempTangent.subVectors(tempNext, tempPrev).normalize();
      } else {
        track.getPointAt(sampleDist, tempCenter);
        track.getTangentAt(sampleDist, tempTangent);
      }

      const rightX = -tempTangent.z;
      const rightZ = tempTangent.x;

      const leftVert = i * 2;
      const rightVert = leftVert + 1;

      positions[leftVert * 3] = tempCenter.x - rightX * halfWidth;
      positions[leftVert * 3 + 1] = cfg.elevation;
      positions[leftVert * 3 + 2] = tempCenter.z - rightZ * halfWidth;

      positions[rightVert * 3] = tempCenter.x + rightX * halfWidth;
      positions[rightVert * 3 + 1] = cfg.elevation;
      positions[rightVert * 3 + 2] = tempCenter.z + rightZ * halfWidth;

      const idealSpeed = getIdealSpeedAt(sampleDist);
      computeSpeedColor(carSpeedMs - idealSpeed, cfg, tempColor);

      const distFraction = distAhead / clampedLength;
      const alpha =
        Math.pow(Math.max(0, 1 - distFraction), cfg.fadeExponent) * cfg.maxOpacity;

      for (const vert of [leftVert, rightVert]) {
        colors[vert * 4] = tempColor.r;
        colors[vert * 4 + 1] = tempColor.g;
        colors[vert * 4 + 2] = tempColor.b;
        colors[vert * 4 + 3] = alpha;
      }
    }

    posAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
    geometry.setDrawRange(0, activeSegments * 6);
  }

  return {
    mesh,
    idealSpeeds: racingSpeeds,
    centerSpeeds,
    offsets,
    getIdealSpeedAt,
    getOffsetAt,
    toggleMode,
    getMode: () => lineMode,
    update,
  };
}

function buildRacingLineData(track, cfg) {
  const count = Math.max(16, Math.round(track.totalLength / cfg.sampleStepMeters));
  const stepMeters = track.totalLength / count;

  const centers = new Array(count);
  const rights = new Array(count);
  for (let i = 0; i < count; i++) {
    const dist = i * stepMeters;
    centers[i] = track.getPointAt(dist);
    const tan = track.getTangentAt(dist);
    rights[i] = new THREE.Vector3(-tan.z, 0, tan.x);
  }

  const maxOffset = Math.max(
    0.5,
    CONFIG.track.roadWidth * 0.5 - CONFIG.car.bodyWidth * 0.5 - cfg.marginMeters
  );
  const offsets = computeRelaxedOffsets(centers, rights, count, maxOffset, cfg);

  const racingPoints = new Array(count);
  for (let i = 0; i < count; i++) {
    racingPoints[i] = centers[i].clone().addScaledVector(rights[i], offsets[i]);
  }

  const racingSpeeds = computePathSpeedProfile(racingPoints, count, cfg);
  const centerSpeeds = computePathSpeedProfile(centers, count, cfg);

  return {
    count,
    stepMeters,
    offsets,
    racingPoints,
    racingSpeeds,
    centerSpeeds,
  };
}

/**
 * Runs closed-loop multi-scale relaxation on lateral offsets, minimizing path
 * curvature with a slight shortest-path blend so the line swings outside before
 * corners, clips the inside apex, and tracks out cleanly with no straight wobble.
 */
function computeRelaxedOffsets(centers, rights, count, maxOffset, cfg) {
  const offsets = new Float64Array(count);
  const aggression = THREE.MathUtils.clamp(cfg.racingLineAggression, 0, 1);
  if (aggression <= 0) {
    return offsets;
  }

  const maxAllowed = maxOffset * aggression;
  const chordBlend = cfg.shortestPathBlend;
  const cubicBlend = 1 - chordBlend;
  const weight = cfg.relaxationWeight;
  const stages = [
    [12, 120],
    [6, 120],
    [3, 120],
    [1, 400],
  ];

  for (const [stride, passCount] of stages) {
    for (let pass = 0; pass < passCount; pass++) {
      for (let i = 0; i < count; i++) {
        const iM2 = (i - 2 * stride + count) % count;
        const iM1 = (i - stride + count) % count;
        const iP1 = (i + stride) % count;
        const iP2 = (i + 2 * stride) % count;

        const xM2 = centers[iM2].x + rights[iM2].x * offsets[iM2];
        const zM2 = centers[iM2].z + rights[iM2].z * offsets[iM2];
        const xM1 = centers[iM1].x + rights[iM1].x * offsets[iM1];
        const zM1 = centers[iM1].z + rights[iM1].z * offsets[iM1];
        const xP1 = centers[iP1].x + rights[iP1].x * offsets[iP1];
        const zP1 = centers[iP1].z + rights[iP1].z * offsets[iP1];
        const xP2 = centers[iP2].x + rights[iP2].x * offsets[iP2];
        const zP2 = centers[iP2].z + rights[iP2].z * offsets[iP2];

        const cubicX = (4 * (xM1 + xP1) - (xM2 + xP2)) / 6;
        const cubicZ = (4 * (zM1 + zP1) - (zM2 + zP2)) / 6;
        const chordX = 0.5 * (xM1 + xP1);
        const chordZ = 0.5 * (zM1 + zP1);

        const targetX = cubicBlend * cubicX + chordBlend * chordX;
        const targetZ = cubicBlend * cubicZ + chordBlend * chordZ;
        const targetOffset =
          (targetX - centers[i].x) * rights[i].x +
          (targetZ - centers[i].z) * rights[i].z;

        const updated = offsets[i] + weight * (targetOffset - offsets[i]);
        offsets[i] = THREE.MathUtils.clamp(updated, -maxAllowed, maxAllowed);
      }
    }
  }

  return offsets;
}

/**
 * Computes the ideal speed profile (m/s) along an arbitrary closed 2D path
 * using actual segment lengths and 3-point Menger curvature.
 */
function computePathSpeedProfile(points, count, cfg) {
  const topSpeedMs = CONFIG.car.maxForwardSpeedKmh * KMH_TO_MS;
  const speeds = new Float64Array(count);
  const segLengths = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    segLengths[i] = points[i].distanceTo(points[(i + 1) % count]);
  }

  const w = cfg.curvatureSmoothWindow;
  for (let i = 0; i < count; i++) {
    const pPrev = points[(i - w + count) % count];
    const pCurr = points[i];
    const pNext = points[(i + w) % count];
    const curv = Math.max(mengerCurvature(pPrev, pCurr, pNext), cfg.minCurvature);
    speeds[i] = Math.min(topSpeedMs, Math.sqrt(cfg.maxLateralAccel / curv));
  }

  // Backward braking pass
  for (let k = count * 2 - 1; k >= 0; k--) {
    const i = k % count;
    const next = (i + 1) % count;
    const maxEntry = Math.sqrt(
      speeds[next] * speeds[next] + 2 * cfg.brakingDecel * segLengths[i]
    );
    if (speeds[i] > maxEntry) {
      speeds[i] = maxEntry;
    }
  }

  // Forward acceleration pass
  for (let k = 0; k < count * 2; k++) {
    const i = k % count;
    const prev = (i - 1 + count) % count;
    const maxExit = Math.sqrt(
      speeds[prev] * speeds[prev] + 2 * cfg.acceleration * segLengths[prev]
    );
    if (speeds[i] > maxExit) {
      speeds[i] = maxExit;
    }
  }

  return speeds;
}

function mengerCurvature(a, b, c) {
  const area2 = Math.abs(
    (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)
  );
  const d1 = a.distanceTo(b);
  const d2 = b.distanceTo(c);
  const d3 = a.distanceTo(c);
  const denom = d1 * d2 * d3;
  return denom > 1e-6 ? (2 * area2) / denom : 0;
}

function computeSpeedColor(overspeedMs, cfg, targetColor) {
  if (overspeedMs <= cfg.greenOverspeedMs) {
    return targetColor.copy(COLOR_GREEN);
  }
  if (overspeedMs <= cfg.yellowOverspeedMs) {
    const t =
      (overspeedMs - cfg.greenOverspeedMs) /
      (cfg.yellowOverspeedMs - cfg.greenOverspeedMs);
    return targetColor.copy(COLOR_GREEN).lerp(COLOR_YELLOW, t);
  }
  if (overspeedMs <= cfg.orangeOverspeedMs) {
    const t =
      (overspeedMs - cfg.yellowOverspeedMs) /
      (cfg.orangeOverspeedMs - cfg.yellowOverspeedMs);
    return targetColor.copy(COLOR_YELLOW).lerp(COLOR_ORANGE, t);
  }
  if (overspeedMs <= cfg.redOverspeedMs) {
    const t =
      (overspeedMs - cfg.orangeOverspeedMs) /
      (cfg.redOverspeedMs - cfg.orangeOverspeedMs);
    return targetColor.copy(COLOR_ORANGE).lerp(COLOR_RED, t);
  }
  return targetColor.copy(COLOR_RED);
}
