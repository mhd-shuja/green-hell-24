import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getCarForward } from './car.js';

const KMH_TO_MS = 1 / 3.6;
const VALID_MODES = new Set(['chase', 'cockpit']);

/**
 * Creates the camera controller managing both 3rd-person chase view
 * and 1st-person cockpit view, remembering the player's last choice.
 */
export function createCameraSystem(aspectRatio, car = null, fallbackMode = null) {
  const camCfg = CONFIG.camera;
  const mode = loadSavedMode(camCfg, fallbackMode);
  const initialFov =
    mode === 'cockpit' ? camCfg.cockpitFovDegrees : camCfg.fovDegrees;

  const camera = new THREE.PerspectiveCamera(
    initialFov,
    aspectRatio,
    camCfg.nearClip,
    camCfg.farClip
  );

  const system = {
    camera,
    mode,
    shakeTime: 0,
    lookTarget: new THREE.Vector3(),
    desiredPosition: new THREE.Vector3(),
    desiredLookTarget: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    right: new THREE.Vector3(),
    seatWorldOffset: new THREE.Vector3(),
    shakeOffset: new THREE.Vector3(),
  };

  if (car) {
    applyCarVisibilityForMode(car, mode);
    snapCamera(system, car);
  }

  return system;
}

export function setCameraMode(system, car, mode) {
  const nextMode = VALID_MODES.has(mode) ? mode : CONFIG.camera.defaultMode;
  system.mode = nextMode;
  saveMode(CONFIG.camera, nextMode);

  if (car) {
    applyCarVisibilityForMode(car, nextMode);
    snapCamera(system, car);
  }

  return nextMode;
}

/**
 * Switches between 'chase' and 'cockpit', updates car geometry visibility,
 * snaps the camera to the new viewpoint, and persists the choice.
 */
export function toggleCameraMode(system, car) {
  const nextMode = system.mode === 'chase' ? 'cockpit' : 'chase';
  return setCameraMode(system, car, nextMode);
}

/**
 * Immediately aligns the active camera to the car without smoothing
 * (used on spawn, R-key reset, and camera mode changes).
 */
export function snapCamera(system, car) {
  const camCfg = CONFIG.camera;
  const speedRatio = getSpeedRatio(car);

  if (system.mode === 'cockpit') {
    updateCockpitPose(system, car, camCfg, 0, true);
    setCameraFov(system.camera, camCfg.cockpitFovDegrees);
    return;
  }

  computeChaseTargets(system, car, camCfg, speedRatio);
  system.camera.position.copy(system.desiredPosition);
  system.lookTarget.copy(system.desiredLookTarget);
  system.camera.lookAt(system.lookTarget);
  setCameraFov(system.camera, camCfg.fovDegrees);
}

/**
 * Updates the active camera each frame.
 */
export function updateCamera(system, car, dt) {
  const camCfg = CONFIG.camera;
  const speedRatio = getSpeedRatio(car);
  system.shakeTime += dt;

  if (system.mode === 'cockpit') {
    updateCockpitPose(system, car, camCfg, speedRatio, false);
    const targetFov =
      camCfg.cockpitFovDegrees + speedRatio * camCfg.cockpitSpeedFovBoost;
    smoothCameraFov(system.camera, targetFov, camCfg.fovSmoothness, dt);
    return;
  }

  computeChaseTargets(system, car, camCfg, speedRatio);
  const posBlend = 1 - Math.exp(-camCfg.positionSmoothness * dt);
  const lookBlend = 1 - Math.exp(-camCfg.lookSmoothness * dt);

  system.camera.position.lerp(system.desiredPosition, posBlend);
  system.lookTarget.lerp(system.desiredLookTarget, lookBlend);

  applySurfaceAndImpactShake(system, car, camCfg);
  system.camera.lookAt(system.lookTarget);
  smoothCameraFov(system.camera, camCfg.fovDegrees, camCfg.fovSmoothness, dt);
}

function applyCarVisibilityForMode(car, mode) {
  const isCockpit = mode === 'cockpit';
  // Hide cabin/roof in cockpit view so it never blocks the windshield
  if (car.cabinMesh) {
    car.cabinMesh.visible = !isCockpit;
  }
  if (car.cockpitMesh) {
    car.cockpitMesh.visible = isCockpit;
  }
}

function computeChaseTargets(system, car, camCfg, speedRatio) {
  const carPos = car.mesh.position;
  const heading = car.mesh.rotation.y;
  getCarForward(heading, system.forward);
  system.right.set(-system.forward.z, 0, system.forward.x);

  // Pull camera slightly back at high speed to widen peripheral road view
  const dynamicDistance =
    camCfg.chaseDistance + speedRatio * camCfg.chaseSpeedPullback;

  system.desiredPosition
    .copy(carPos)
    .addScaledVector(system.forward, -dynamicDistance);
  system.desiredPosition.y += camCfg.chaseHeight;

  system.desiredLookTarget
    .copy(carPos)
    .addScaledVector(system.forward, camCfg.lookAheadDistance);
  system.desiredLookTarget.y += camCfg.lookHeight;
}

function updateCockpitPose(system, car, camCfg, speedRatio, skipShake) {
  const carPos = car.mesh.position;
  const heading = car.mesh.rotation.y;

  getCarForward(heading, system.forward);
  system.right.set(-system.forward.z, 0, system.forward.x);

  const [seatX, seatY, seatZ] = camCfg.cockpitSeatOffset;
  system.seatWorldOffset
    .set(0, seatY, 0)
    .addScaledVector(system.right, seatX)
    .addScaledVector(system.forward, -seatZ);

  system.camera.position.copy(carPos).add(system.seatWorldOffset);

  if (!skipShake) {
    const baseShakeStrength =
      Math.pow(speedRatio, 1.5) * camCfg.cockpitShakeMaxOffset;
    const baseX = Math.sin(system.shakeTime * camCfg.cockpitShakeFreqX) * baseShakeStrength;
    const baseY = Math.cos(system.shakeTime * camCfg.cockpitShakeFreqY) * baseShakeStrength;
    system.camera.position.addScaledVector(system.right, baseX);
    system.camera.position.y += baseY;
  }

  system.lookTarget
    .copy(system.camera.position)
    .addScaledVector(system.forward, camCfg.cockpitLookAheadDistance);
  system.lookTarget.y += camCfg.cockpitLookHeightOffset;

  if (!skipShake) {
    applySurfaceAndImpactShake(system, car, camCfg);
  }

  system.camera.lookAt(system.lookTarget);
}

function applySurfaceAndImpactShake(system, car, camCfg) {
  const moveScale = Math.min(Math.abs(car.speed) / 22, 1);
  let amp = 0;
  let freq = 24;

  if (car.surface === 'curb') {
    amp += camCfg.curbCameraShakeAmp * moveScale;
    freq = camCfg.curbCameraShakeFreq;
  } else if (car.surface === 'grass') {
    amp += camCfg.grassCameraShakeAmp * moveScale;
    freq = camCfg.grassCameraShakeFreq;
  }

  if (car.collisionShakeTimer > 0) {
    const impactScale = car.collisionShakeTimer / CONFIG.car.barrierShakeDuration;
    amp += camCfg.barrierCameraShakeAmp * impactScale;
    freq = camCfg.barrierCameraShakeFreq;
  }

  if (amp <= 0) {
    return;
  }

  const sx = Math.sin(system.shakeTime * freq) * amp;
  const sy = Math.cos(system.shakeTime * freq * 1.27) * amp * 0.75;
  system.camera.position.addScaledVector(system.right, sx);
  system.camera.position.y += sy;
  system.lookTarget.addScaledVector(system.right, sx * 0.35);
  system.lookTarget.y += sy * 0.35;
}

function getSpeedRatio(car) {
  const maxMs = CONFIG.car.maxForwardSpeedKmh * KMH_TO_MS;
  return Math.min(Math.abs(car.speed) / maxMs, 1);
}

function smoothCameraFov(camera, targetFov, smoothness, dt) {
  const blend = 1 - Math.exp(-smoothness * dt);
  const nextFov = camera.fov + (targetFov - camera.fov) * blend;
  setCameraFov(camera, nextFov);
}

function setCameraFov(camera, fov) {
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

function loadSavedMode(camCfg, fallbackMode = null) {
  try {
    const saved = window.localStorage.getItem(camCfg.storageKey);
    if (saved && VALID_MODES.has(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  if (fallbackMode && VALID_MODES.has(fallbackMode)) {
    return fallbackMode;
  }
  return camCfg.defaultMode;
}

function saveMode(camCfg, mode) {
  try {
    window.localStorage.setItem(camCfg.storageKey, mode);
  } catch {
    // Ignore storage errors in restricted environments
  }
}
