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
 * relaxation, builds its ideal speed profile, and renders either F1-style
 * chevron arrows (InstancedMesh) or a continuous solid ribbon ahead of the car.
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

  const group = new THREE.Group();
  const ribbon = createRibbonMesh(cfg);
  const arrows = createChevronInstancedMesh(cfg);
  group.add(ribbon.mesh, arrows.mesh);

  let lineMode = 'racing'; // 'racing' or 'center' (toggled with L for comparison)

  const tempCenter = new THREE.Vector3();
  const tempPrev = new THREE.Vector3();
  const tempNext = new THREE.Vector3();
  const tempTangent = new THREE.Vector3();
  const tempColor = new THREE.Color();
  const dummy = new THREE.Object3D();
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

  function sampleLinePose(distance, useRacing, outPos, outTangent) {
    if (useRacing) {
      samplePointAt(racingPoints, distance, outPos);
      samplePointAt(racingPoints, distance - stepMeters, tempPrev);
      samplePointAt(racingPoints, distance + stepMeters, tempNext);
      outTangent.subVectors(tempNext, tempPrev).normalize();
    } else {
      track.getPointAt(distance, outPos);
      track.getTangentAt(distance, outTangent);
    }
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

  function update(car, options = {}) {
    const {
      enabled = true,
      style = cfg.defaultStyle,
      opacity = cfg.arrowDefaultOpacity,
      lengthMeters = cfg.lookAheadMeters,
      arrowSpacing = cfg.arrowSpacing,
    } = options;

    if (!enabled) {
      group.visible = false;
      return;
    }
    group.visible = true;

    const clampedLength = THREE.MathUtils.clamp(
      lengthMeters,
      cfg.minLengthMeters,
      cfg.maxLengthMeters
    );
    const clampedOpacity = THREE.MathUtils.clamp(
      opacity,
      cfg.arrowMinOpacity,
      cfg.arrowMaxOpacity
    );
    const startDist = track.getNearestDistance(car.position);
    const carSpeedMs = Math.abs(car.speed);
    const useRacing = lineMode === 'racing';

    if (style === 'ribbon') {
      arrows.mesh.visible = false;
      ribbon.mesh.visible = true;
      updateRibbon(startDist, carSpeedMs, clampedLength, clampedOpacity, useRacing);
    } else {
      ribbon.mesh.visible = false;
      arrows.mesh.visible = true;
      updateArrows(
        startDist,
        carSpeedMs,
        clampedLength,
        clampedOpacity,
        arrowSpacing,
        useRacing
      );
    }
  }

  function updateArrows(
    startDist,
    carSpeedMs,
    clampedLength,
    baseOpacity,
    requestedSpacing,
    useRacing
  ) {
    const spacingInput = THREE.MathUtils.clamp(
      requestedSpacing,
      cfg.minArrowSpacing,
      cfg.maxArrowSpacing
    );
    // Divide the closed loop evenly so fixed arrows never jump at the start/finish seam
    const totalSlots = Math.max(1, Math.round(totalLength / spacingInput));
    const fixedSpacing = totalLength / totalSlots;

    const firstSlot = Math.floor(
      (startDist - cfg.arrowBehindFadeMeters) / fixedSpacing
    );
    let activeCount = 0;

    for (let k = 0; k < cfg.arrowMaxInstances; k++) {
      const slot = firstSlot + k;
      const arrowDist = slot * fixedSpacing;
      const relDist = arrowDist - startDist;
      if (relDist > clampedLength) {
        break;
      }

      const wrappedDist = ((arrowDist % totalLength) + totalLength) % totalLength;
      sampleLinePose(wrappedDist, useRacing, tempCenter, tempTangent);

      dummy.position.set(tempCenter.x, cfg.elevation, tempCenter.z);
      dummy.rotation.set(0, Math.atan2(-tempTangent.x, -tempTangent.z), 0);
      dummy.updateMatrix();
      arrows.mesh.setMatrixAt(activeCount, dummy.matrix);

      const idealSpeed = getIdealSpeedAt(wrappedDist);
      computeSpeedColor(carSpeedMs - idealSpeed, cfg, tempColor);
      arrows.mesh.setColorAt(activeCount, tempColor);

      const farFade =
        relDist <= 0
          ? 1
          : Math.pow(Math.max(0, 1 - relDist / clampedLength), cfg.fadeExponent);
      const nearFade = smoothstep(
        -cfg.arrowBehindFadeMeters,
        cfg.arrowNearFadeEndMeters,
        relDist
      );
      arrows.alphas[activeCount] = baseOpacity * farFade * nearFade;

      activeCount++;
    }

    arrows.mesh.count = activeCount;
    arrows.mesh.instanceMatrix.needsUpdate = true;
    if (arrows.mesh.instanceColor) {
      arrows.mesh.instanceColor.needsUpdate = true;
    }
    arrows.alphaAttr.needsUpdate = true;
  }

  function updateRibbon(startDist, carSpeedMs, clampedLength, baseOpacity, useRacing) {
    const activeSegments = Math.min(
      Math.max(1, Math.round(clampedLength / cfg.sampleStepMeters)),
      ribbon.maxSegments
    );
    const activeStep = clampedLength / activeSegments;

    for (let i = 0; i <= activeSegments; i++) {
      const distAhead = i * activeStep;
      const sampleDist = startDist + distAhead;
      sampleLinePose(sampleDist, useRacing, tempCenter, tempTangent);

      const rightX = -tempTangent.z;
      const rightZ = tempTangent.x;

      const leftVert = i * 2;
      const rightVert = leftVert + 1;

      ribbon.positions[leftVert * 3] = tempCenter.x - rightX * halfWidth;
      ribbon.positions[leftVert * 3 + 1] = cfg.elevation;
      ribbon.positions[leftVert * 3 + 2] = tempCenter.z - rightZ * halfWidth;

      ribbon.positions[rightVert * 3] = tempCenter.x + rightX * halfWidth;
      ribbon.positions[rightVert * 3 + 1] = cfg.elevation;
      ribbon.positions[rightVert * 3 + 2] = tempCenter.z + rightZ * halfWidth;

      const idealSpeed = getIdealSpeedAt(sampleDist);
      computeSpeedColor(carSpeedMs - idealSpeed, cfg, tempColor);

      const distFraction = distAhead / clampedLength;
      const alpha =
        Math.pow(Math.max(0, 1 - distFraction), cfg.fadeExponent) * baseOpacity;

      for (const vert of [leftVert, rightVert]) {
        ribbon.colors[vert * 4] = tempColor.r;
        ribbon.colors[vert * 4 + 1] = tempColor.g;
        ribbon.colors[vert * 4 + 2] = tempColor.b;
        ribbon.colors[vert * 4 + 3] = alpha;
      }
    }

    ribbon.posAttr.needsUpdate = true;
    ribbon.colorAttr.needsUpdate = true;
    ribbon.geometry.setDrawRange(0, activeSegments * 6);
  }

  return {
    mesh: group,
    arrowMesh: arrows.mesh,
    ribbonMesh: ribbon.mesh,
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

function createChevronInstancedMesh(cfg) {
  const halfW = cfg.arrowWidth * 0.5;
  const halfL = cfg.arrowLength * 0.5;

  // Build a ">" chevron pointing toward +Y in 2D shape space (which rotates to -Z forward)
  const shape = new THREE.Shape();
  shape.moveTo(0, halfL);
  shape.lineTo(halfW, -halfL * 0.45);
  shape.lineTo(halfW, -halfL);
  shape.lineTo(0, halfL * 0.15);
  shape.lineTo(-halfW, -halfL);
  shape.lineTo(-halfW, -halfL * 0.45);
  shape.closePath();

  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);

  const alphas = new Float32Array(cfg.arrowMaxInstances);
  const alphaAttr = new THREE.InstancedBufferAttribute(alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('instanceAlpha', alphaAttr);

  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Inject per-instance alpha + subtle soft wingtip edge feathering
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float instanceAlpha;\nvarying float vInstanceAlpha;\nvarying vec2 vChevronLocal;'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvInstanceAlpha = instanceAlpha;\nvChevronLocal = position.xz;'
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vInstanceAlpha;\nvarying vec2 vChevronLocal;'
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float edgeFade = 1.0 - smoothstep(${(halfW * 0.72).toFixed(3)}, ${halfW.toFixed(3)}, abs(vChevronLocal.x));
        diffuseColor.a *= vInstanceAlpha * mix(0.35, 1.0, edgeFade);`
      );
  };

  const mesh = new THREE.InstancedMesh(geometry, material, cfg.arrowMaxInstances);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Ensure instanceColor buffer is allocated immediately on init
  mesh.setColorAt(0, COLOR_GREEN);
  mesh.count = 0;

  return { mesh, alphas, alphaAttr };
}

function createRibbonMesh(cfg) {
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
  mesh.visible = false;

  return { mesh, geometry, positions, colors, posAttr, colorAttr, maxSegments };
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

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
