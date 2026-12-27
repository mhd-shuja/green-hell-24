import * as THREE from 'three';
import { CONFIG } from './config.js';

const KMH_TO_MS = 1 / 3.6;

// Unlit RGB colors (linear-friendly vibrant values for day & night visibility)
const COLOR_GREEN = new THREE.Color(0x22c55e);
const COLOR_YELLOW = new THREE.Color(0xfacc15);
const COLOR_ORANGE = new THREE.Color(0xf97316);
const COLOR_RED = new THREE.Color(0xef4444);

/**
 * Precomputes an ideal speed profile around the track and renders a dynamic
 * racing line ribbon ahead of the car colored by current vs. ideal speed.
 */
export function createRacingLine(track) {
  const cfg = CONFIG.racingLine;
  const { idealSpeeds, stepMeters } = computeIdealSpeedProfile(track, cfg);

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

  const tempPoint = new THREE.Vector3();
  const tempTangent = new THREE.Vector3();
  const tempColor = new THREE.Color();
  const totalLength = track.totalLength;
  const halfWidth = cfg.ribbonWidth * 0.5;

  function getIdealSpeedAt(distance) {
    const wrapped = ((distance % totalLength) + totalLength) % totalLength;
    const exactIndex = wrapped / stepMeters;
    const i0 = Math.floor(exactIndex) % idealSpeeds.length;
    const i1 = (i0 + 1) % idealSpeeds.length;
    const t = exactIndex - Math.floor(exactIndex);
    return idealSpeeds[i0] + (idealSpeeds[i1] - idealSpeeds[i0]) * t;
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

    for (let i = 0; i <= activeSegments; i++) {
      const distAhead = i * activeStep;
      const sampleDist = startDist + distAhead;

      track.getPointAt(sampleDist, tempPoint);
      track.getTangentAt(sampleDist, tempTangent);
      const rightX = -tempTangent.z;
      const rightZ = tempTangent.x;

      const leftVert = i * 2;
      const rightVert = leftVert + 1;

      positions[leftVert * 3] = tempPoint.x - rightX * halfWidth;
      positions[leftVert * 3 + 1] = cfg.elevation;
      positions[leftVert * 3 + 2] = tempPoint.z - rightZ * halfWidth;

      positions[rightVert * 3] = tempPoint.x + rightX * halfWidth;
      positions[rightVert * 3 + 1] = cfg.elevation;
      positions[rightVert * 3 + 2] = tempPoint.z + rightZ * halfWidth;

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
    idealSpeeds,
    getIdealSpeedAt,
    update,
  };
}

/**
 * Computes an ideal speed (m/s) around the closed track in three passes:
 * 1) cornering curvature limit, 2) backward braking limit, 3) forward accel limit.
 */
function computeIdealSpeedProfile(track, cfg) {
  const count = Math.max(16, Math.round(track.totalLength / cfg.sampleStepMeters));
  const stepMeters = track.totalLength / count;
  const topSpeedMs = CONFIG.car.maxForwardSpeedKmh * KMH_TO_MS;
  const speeds = new Float64Array(count);

  // Pass 1: maximum safe cornering speed from local curvature
  for (let i = 0; i < count; i++) {
    const curv = Math.max(
      Math.abs(track.getCurvatureAt(i * stepMeters)),
      cfg.minCurvature
    );
    speeds[i] = Math.min(topSpeedMs, Math.sqrt(cfg.maxLateralAccel / curv));
  }

  // Pass 2 (backward): ensure braking starts early enough before slow corners
  for (let k = count * 2 - 1; k >= 0; k--) {
    const i = k % count;
    const next = (i + 1) % count;
    const maxEntry = Math.sqrt(
      speeds[next] * speeds[next] + 2 * cfg.brakingDecel * stepMeters
    );
    if (speeds[i] > maxEntry) {
      speeds[i] = maxEntry;
    }
  }

  // Pass 3 (forward): ensure speed out of corners is limited by acceleration
  for (let k = 0; k < count * 2; k++) {
    const i = k % count;
    const prev = (i - 1 + count) % count;
    const maxExit = Math.sqrt(
      speeds[prev] * speeds[prev] + 2 * cfg.acceleration * stepMeters
    );
    if (speeds[i] > maxExit) {
      speeds[i] = maxExit;
    }
  }

  return { idealSpeeds: speeds, stepMeters };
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
