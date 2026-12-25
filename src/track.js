import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * Builds the closed racing circuit from CONFIG.track.controlPoints,
 * generates its 3D meshes, and exposes track-query helpers for gameplay.
 */
export function createTrack() {
  const cfg = CONFIG.track;
  const controlVectors = cfg.controlPoints.map(
    ([x, z]) => new THREE.Vector3(x, 0, z)
  );
  const curve = new THREE.CatmullRomCurve3(controlVectors, true, 'centripetal');

  const { samples, totalLength } = sampleEvenly(curve, cfg.samples);
  const sampleStep = totalLength / samples.length;

  const group = new THREE.Group();
  group.add(buildRoadMesh(samples, cfg));
  group.add(buildEdgeLinesMesh(samples, cfg));
  group.add(buildCenterDashedMesh(samples, sampleStep, cfg));
  group.add(buildCurbsMesh(samples, sampleStep, cfg));
  group.add(buildBarrierMesh(samples, -1, cfg));
  group.add(buildBarrierMesh(samples, 1, cfg));
  group.add(buildStartFinishLine(samples[0], cfg));
  group.add(buildStartGantry(samples[0], cfg));

  function wrapDistance(distance) {
    const wrapped = distance % totalLength;
    return wrapped < 0 ? wrapped + totalLength : wrapped;
  }

  function getPointAt(distance, target = new THREE.Vector3()) {
    const { a, b, t } = getBracketSamples(samples, wrapDistance(distance), sampleStep);
    return target.lerpVectors(a.point, b.point, t);
  }

  function getTangentAt(distance, target = new THREE.Vector3()) {
    const { a, b, t } = getBracketSamples(samples, wrapDistance(distance), sampleStep);
    return target.lerpVectors(a.tangent, b.tangent, t).normalize();
  }

  function getCurvatureAt(distance) {
    const { a, b, t } = getBracketSamples(samples, wrapDistance(distance), sampleStep);
    return a.curvature + (b.curvature - a.curvature) * t;
  }

  function getNearestDistance(position) {
    let bestIndex = 0;
    let bestDistSq = Infinity;

    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].point;
      const dx = position.x - p.x;
      const dz = position.z - p.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestIndex = i;
      }
    }

    // Refine between the nearest sample and its two neighbors along the loop
    const prevIndex = (bestIndex - 1 + samples.length) % samples.length;
    const nextIndex = (bestIndex + 1) % samples.length;
    const candA = projectOntoSegment(position, samples[prevIndex].point, samples[bestIndex].point);
    const candB = projectOntoSegment(position, samples[bestIndex].point, samples[nextIndex].point);

    if (candA.distSq < candB.distSq) {
      return wrapDistance((prevIndex + candA.t) * sampleStep);
    }
    return wrapDistance((bestIndex + candB.t) * sampleStep);
  }

  function isOnRoad(position) {
    const nearestDist = getNearestDistance(position);
    const nearestPoint = getPointAt(nearestDist);
    const dx = position.x - nearestPoint.x;
    const dz = position.z - nearestPoint.z;
    const halfWidth = cfg.roadWidth * 0.5;
    return dx * dx + dz * dz <= halfWidth * halfWidth;
  }

  /**
   * Computes track-relative coordinates at the nearest point to `position`.
   * signedLateral is positive to the right of centerline, negative to the left.
   */
  function getLateralInfo(position) {
    const distance = getNearestDistance(position);
    const centerPoint = getPointAt(distance);
    const tangent = getTangentAt(distance);
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const dx = position.x - centerPoint.x;
    const dz = position.z - centerPoint.z;
    const signedLateral = dx * right.x + dz * right.z;
    const curvature = getCurvatureAt(distance);
    return { distance, centerPoint, tangent, right, signedLateral, curvature };
  }

  /**
   * Detects the surface under the car ('road', 'curb', or 'grass')
   * using isOnRoad() together with the inside corner curb bands.
   */
  function getSurfaceAt(position, lateralInfo = null) {
    const info = lateralInfo || getLateralInfo(position);
    const onRoad = isOnRoad(position);
    const halfWidth = cfg.roadWidth * 0.5;

    if (Math.abs(info.curvature) >= cfg.curbCurvatureThreshold) {
      const curbSide = Math.sign(info.curvature);
      const sideLateral = info.signedLateral * curbSide;
      const curbInner = halfWidth - cfg.curbWidth * 0.35 - cfg.curbDetectionMargin;
      const curbOuter = halfWidth + cfg.curbWidth * 0.65 + cfg.curbDetectionMargin * 0.5;
      if (sideLateral >= curbInner && sideLateral <= curbOuter) {
        return 'curb';
      }
    }

    return onRoad ? 'road' : 'grass';
  }

  /**
   * Returns 0 when inside the road edge, ramps smoothly from 0 to 1 while
   * straddling the edge (one wheel on grass), and reaches 1 when fully off-road.
   */
  function getOffRoadFactor(position, carHalfWidth, lateralInfo = null) {
    const info = lateralInfo || getLateralInfo(position);
    const roadHalfWidth = cfg.roadWidth * 0.5;
    const beyondEdge = Math.abs(info.signedLateral) - roadHalfWidth;
    if (beyondEdge <= 0) {
      return 0;
    }
    return THREE.MathUtils.clamp(beyondEdge / Math.max(carHalfWidth, 0.1), 0, 1);
  }

  const barrierInnerOffset = cfg.roadWidth * 0.5 + cfg.barrierOffset;

  return {
    mesh: group,
    samples,
    totalLength,
    barrierInnerOffset,
    getPointAt,
    getTangentAt,
    getCurvatureAt,
    getNearestDistance,
    isOnRoad,
    getLateralInfo,
    getSurfaceAt,
    getOffRoadFactor,
  };
}

/**
 * Resamples the spline at uniform arc-length intervals so every segment
 * has consistent width, curb spacing, and curvature calculations.
 */
function sampleEvenly(curve, targetCount) {
  const denseCount = targetCount * 4;
  const densePoints = [];
  const cumulativeLengths = [0];

  for (let i = 0; i <= denseCount; i++) {
    const pt = curve.getPoint(i / denseCount);
    pt.y = 0;
    densePoints.push(pt);
    if (i > 0) {
      cumulativeLengths.push(
        cumulativeLengths[i - 1] + pt.distanceTo(densePoints[i - 1])
      );
    }
  }

  const totalLength = cumulativeLengths[denseCount];
  const samples = [];
  let cursor = 0;

  for (let i = 0; i < targetCount; i++) {
    const targetDist = (i / targetCount) * totalLength;
    while (cursor < denseCount - 1 && cumulativeLengths[cursor + 1] < targetDist) {
      cursor++;
    }
    const segStart = cumulativeLengths[cursor];
    const segEnd = cumulativeLengths[cursor + 1];
    const segLen = segEnd - segStart;
    const alpha = segLen > 0 ? (targetDist - segStart) / segLen : 0;

    const point = new THREE.Vector3().lerpVectors(
      densePoints[cursor],
      densePoints[cursor + 1],
      alpha
    );
    samples.push({
      point,
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      curvature: 0,
    });
  }

  const step = totalLength / targetCount;
  for (let i = 0; i < targetCount; i++) {
    const prev = samples[(i - 1 + targetCount) % targetCount].point;
    const next = samples[(i + 1) % targetCount].point;
    const tangent = samples[i].tangent.subVectors(next, prev).normalize();
    // Cross product of horizontal tangent (tx, 0, tz) with +Y up gives right vector
    samples[i].right.set(-tangent.z, 0, tangent.x);
  }

  // Smooth signed curvature over a small neighbor window to avoid single-sample jitter
  const window = 3;
  for (let i = 0; i < targetCount; i++) {
    const tPrev = samples[(i - window + targetCount) % targetCount].tangent;
    const tNext = samples[(i + window) % targetCount].tangent;
    const crossY = tPrev.x * tNext.z - tPrev.z * tNext.x;
    const dot = THREE.MathUtils.clamp(tPrev.dot(tNext), -1, 1);
    const turnAngle = Math.atan2(crossY, dot);
    // Positive turnAngle = turning right (+right is inside of corner)
    samples[i].curvature = turnAngle / (2 * window * step);
  }

  return { samples, totalLength };
}

function getBracketSamples(samples, wrappedDistance, sampleStep) {
  const exactIndex = wrappedDistance / sampleStep;
  const i0 = Math.floor(exactIndex) % samples.length;
  const i1 = (i0 + 1) % samples.length;
  const t = exactIndex - Math.floor(exactIndex);
  return { a: samples[i0], b: samples[i1], t };
}

function projectOntoSegment(p, a, b) {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const lenSq = abx * abx + abz * abz;
  if (lenSq === 0) {
    const dx = p.x - a.x;
    const dz = p.z - a.z;
    return { t: 0, distSq: dx * dx + dz * dz };
  }
  const t = THREE.MathUtils.clamp(
    ((p.x - a.x) * abx + (p.z - a.z) * abz) / lenSq,
    0,
    1
  );
  const projX = a.x + abx * t;
  const projZ = a.z + abz * t;
  const dx = p.x - projX;
  const dz = p.z - projZ;
  return { t, distSq: dx * dx + dz * dz };
}

function buildRoadMesh(samples, cfg) {
  const halfWidth = cfg.roadWidth * 0.5;
  const geometry = createContinuousRibbonGeometry(
    samples,
    -halfWidth,
    halfWidth,
    cfg.roadElevation
  );
  const material = new THREE.MeshStandardMaterial({
    color: cfg.roadColor,
    roughness: 0.9,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildEdgeLinesMesh(samples, cfg) {
  const halfWidth = cfg.roadWidth * 0.5;
  const outerOffset = halfWidth - cfg.edgeLineInset;
  const innerOffset = outerOffset - cfg.lineWidth;

  const leftGeo = createContinuousRibbonGeometry(
    samples,
    -outerOffset,
    -innerOffset,
    cfg.lineElevation
  );
  const rightGeo = createContinuousRibbonGeometry(
    samples,
    innerOffset,
    outerOffset,
    cfg.lineElevation
  );

  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.7,
  });
  const leftMesh = new THREE.Mesh(leftGeo, material);
  const rightMesh = new THREE.Mesh(rightGeo, material);
  leftMesh.receiveShadow = true;
  rightMesh.receiveShadow = true;
  group.add(leftMesh, rightMesh);
  return group;
}

function buildCenterDashedMesh(samples, sampleStep, cfg) {
  const halfLine = cfg.lineWidth * 0.5;
  const patternLength = cfg.centerDashLength + cfg.centerDashGap;
  const positions = [];
  const indices = [];
  let vertexCount = 0;

  for (let i = 0; i < samples.length; i++) {
    const dist = i * sampleStep;
    if (dist % patternLength >= cfg.centerDashLength) {
      continue;
    }
    const s0 = samples[i];
    const s1 = samples[(i + 1) % samples.length];
    vertexCount = appendQuad(
      positions,
      indices,
      vertexCount,
      offsetPoint(s0, -halfLine, cfg.lineElevation),
      offsetPoint(s0, halfLine, cfg.lineElevation),
      offsetPoint(s1, -halfLine, cfg.lineElevation),
      offsetPoint(s1, halfLine, cfg.lineElevation)
    );
  }

  const geometry = createPositionOnlyGeometry(positions, indices);
  const material = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.75,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildCurbsMesh(samples, sampleStep, cfg) {
  const halfWidth = cfg.roadWidth * 0.5;
  const positions = [];
  const colors = [];
  const indices = [];
  let vertexCount = 0;

  for (let i = 0; i < samples.length; i++) {
    const s0 = samples[i];
    if (Math.abs(s0.curvature) < cfg.curbCurvatureThreshold) {
      continue;
    }
    const s1 = samples[(i + 1) % samples.length];
    // Place curbs along the inside edge of the corner
    const side = Math.sign(s0.curvature);
    const innerEdge = side * (halfWidth - cfg.curbWidth * 0.35);
    const outerEdge = side * (halfWidth + cfg.curbWidth * 0.65);
    const leftOff = Math.min(innerEdge, outerEdge);
    const rightOff = Math.max(innerEdge, outerEdge);

    const isRed = Math.floor((i * sampleStep) / cfg.curbSegmentLength) % 2 === 0;
    const r = isRed ? 0.86 : 0.97;
    const g = isRed ? 0.15 : 0.98;
    const b = isRed ? 0.15 : 0.99;

    vertexCount = appendQuad(
      positions,
      indices,
      vertexCount,
      offsetPoint(s0, leftOff, cfg.curbElevation),
      offsetPoint(s0, rightOff, cfg.curbElevation),
      offsetPoint(s1, leftOff, cfg.curbElevation),
      offsetPoint(s1, rightOff, cfg.curbElevation)
    );
    for (let k = 0; k < 4; k++) {
      colors.push(r, g, b);
    }
  }

  const geometry = createPositionOnlyGeometry(positions, indices);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildBarrierMesh(samples, sideSign, cfg) {
  const centerOffset =
    sideSign * (cfg.roadWidth * 0.5 + cfg.barrierOffset + cfg.barrierWidth * 0.5);
  const halfThick = cfg.barrierWidth * 0.5;
  const innerOffset = centerOffset - halfThick;
  const outerOffset = centerOffset + halfThick;
  const h = cfg.barrierHeight;

  const positions = [];
  const indices = [];
  let vertexCount = 0;

  for (let i = 0; i < samples.length; i++) {
    const s0 = samples[i];
    const s1 = samples[(i + 1) % samples.length];

    const i0Bot = offsetPoint(s0, innerOffset, 0);
    const i1Bot = offsetPoint(s1, innerOffset, 0);
    const i0Top = offsetPoint(s0, innerOffset, h);
    const i1Top = offsetPoint(s1, innerOffset, h);
    const o0Bot = offsetPoint(s0, outerOffset, 0);
    const o1Bot = offsetPoint(s1, outerOffset, 0);
    const o0Top = offsetPoint(s0, outerOffset, h);
    const o1Top = offsetPoint(s1, outerOffset, h);

    // Top face
    vertexCount = appendQuad(positions, indices, vertexCount, i0Top, o0Top, i1Top, o1Top);
    // Inner face (facing -right)
    vertexCount = appendQuad(positions, indices, vertexCount, i0Bot, i0Top, i1Bot, i1Top);
    // Outer face (facing +right)
    vertexCount = appendQuad(positions, indices, vertexCount, o0Top, o0Bot, o1Top, o1Bot);
  }

  const geometry = createPositionOnlyGeometry(positions, indices);
  const material = new THREE.MeshStandardMaterial({
    color: cfg.barrierColor,
    roughness: 0.6,
    metalness: 0.15,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildStartFinishLine(startSample, cfg) {
  let texture;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const cols = 16;
    const rows = 2;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }

    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
  } else {
    const data = new Uint8Array([248, 250, 252, 255]);
    texture = new THREE.DataTexture(data, 1, 1);
    texture.needsUpdate = true;
  }

  const geometry = new THREE.PlaneGeometry(cfg.roadWidth, cfg.startLineDepth);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.8,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(startSample.point);
  mesh.position.y = cfg.lineElevation + 0.005;
  mesh.rotation.y = Math.atan2(-startSample.tangent.x, -startSample.tangent.z);
  mesh.receiveShadow = true;
  return mesh;
}

function buildStartGantry(startSample, cfg) {
  const gantry = new THREE.Group();
  gantry.position.copy(startSample.point);
  gantry.rotation.y = Math.atan2(-startSample.tangent.x, -startSample.tangent.z);

  const spanWidth = cfg.roadWidth + cfg.gantrySideMargin * 2;
  const pillarX = spanWidth * 0.5;

  const metalMaterial = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
    metalness: 0.4,
  });
  const bannerMaterial = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    roughness: 0.45,
  });

  const pillarGeo = new THREE.BoxGeometry(
    cfg.gantryPillarWidth,
    cfg.gantryPillarHeight,
    cfg.gantryPillarWidth
  );

  for (const sign of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, metalMaterial);
    pillar.position.set(sign * pillarX, cfg.gantryPillarHeight * 0.5, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    gantry.add(pillar);
  }

  const beamGeo = new THREE.BoxGeometry(
    spanWidth + cfg.gantryPillarWidth,
    cfg.gantryCrossbarHeight,
    0.8
  );
  const beam = new THREE.Mesh(beamGeo, bannerMaterial);
  beam.position.set(0, cfg.gantryPillarHeight - cfg.gantryCrossbarHeight * 0.5, 0);
  beam.castShadow = true;
  beam.receiveShadow = true;
  gantry.add(beam);

  return gantry;
}

/**
 * Builds a closed loop ribbon mesh using signed lateral offsets from center.
 */
function createContinuousRibbonGeometry(samples, leftOffset, rightOffset, y) {
  const count = samples.length;
  const positions = [];
  const indices = [];

  for (let i = 0; i < count; i++) {
    const pLeft = offsetPoint(samples[i], leftOffset, y);
    const pRight = offsetPoint(samples[i], rightOffset, y);
    positions.push(pLeft.x, pLeft.y, pLeft.z);
    positions.push(pRight.x, pRight.y, pRight.z);

    const next = (i + 1) % count;
    const a = i * 2;
    const b = i * 2 + 1;
    const c = next * 2;
    const d = next * 2 + 1;
    indices.push(a, b, c, b, d, c);
  }

  return createPositionOnlyGeometry(positions, indices);
}

function offsetPoint(sample, lateralOffset, y) {
  return {
    x: sample.point.x + sample.right.x * lateralOffset,
    y,
    z: sample.point.z + sample.right.z * lateralOffset,
  };
}

function appendQuad(positions, indices, baseVertex, a, b, c, d) {
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
  indices.push(
    baseVertex,
    baseVertex + 1,
    baseVertex + 2,
    baseVertex + 1,
    baseVertex + 3,
    baseVertex + 2
  );
  return baseVertex + 4;
}

function createPositionOnlyGeometry(positions, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
