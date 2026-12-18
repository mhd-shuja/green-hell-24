import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getCarForward } from './car.js';

/**
 * Creates a chase camera controller that smoothly follows behind and above the car.
 */
export function createChaseCamera(aspectRatio, car = null) {
  const camCfg = CONFIG.camera;
  const camera = new THREE.PerspectiveCamera(
    camCfg.fovDegrees,
    aspectRatio,
    camCfg.nearClip,
    camCfg.farClip
  );

  const chase = {
    camera,
    lookTarget: new THREE.Vector3(0, camCfg.lookHeight, -camCfg.lookAheadDistance),
    desiredPosition: new THREE.Vector3(),
    desiredLookTarget: new THREE.Vector3(),
    forward: new THREE.Vector3(),
  };

  if (car) {
    snapChaseCamera(chase, car);
  } else {
    camera.position.set(0, camCfg.chaseHeight, camCfg.chaseDistance);
    camera.lookAt(chase.lookTarget);
  }

  return chase;
}

/**
 * Snaps the chase camera directly behind the car without smoothing
 * (useful on spawn or reset so the camera doesn't swing across the map).
 */
export function snapChaseCamera(chase, car) {
  const camCfg = CONFIG.camera;
  computeChaseTargets(chase, car, camCfg);
  chase.camera.position.copy(chase.desiredPosition);
  chase.lookTarget.copy(chase.desiredLookTarget);
  chase.camera.lookAt(chase.lookTarget);
}

/**
 * Smoothly moves the chase camera toward its target spot behind the car.
 * Uses exponential smoothing so camera feel doesn't depend on frame rate.
 */
export function updateChaseCamera(chase, car, dt) {
  const camCfg = CONFIG.camera;
  computeChaseTargets(chase, car, camCfg);

  const posBlend = 1 - Math.exp(-camCfg.positionSmoothness * dt);
  const lookBlend = 1 - Math.exp(-camCfg.lookSmoothness * dt);

  chase.camera.position.lerp(chase.desiredPosition, posBlend);
  chase.lookTarget.lerp(chase.desiredLookTarget, lookBlend);
  chase.camera.lookAt(chase.lookTarget);
}

function computeChaseTargets(chase, car, camCfg) {
  const carPos = car.mesh.position;
  const heading = car.mesh.rotation.y;

  getCarForward(heading, chase.forward);

  // Desired camera position sits behind (-forward) and above (+Y) the car
  chase.desiredPosition
    .copy(carPos)
    .addScaledVector(chase.forward, -camCfg.chaseDistance);
  chase.desiredPosition.y += camCfg.chaseHeight;

  // Look slightly ahead of the car so the player can see where they are going
  chase.desiredLookTarget
    .copy(carPos)
    .addScaledVector(chase.forward, camCfg.lookAheadDistance);
  chase.desiredLookTarget.y += camCfg.lookHeight;
}
