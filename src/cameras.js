import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getCarForward } from './car.js';

/**
 * Creates a chase camera controller that smoothly follows behind and above the car.
 */
export function createChaseCamera(aspectRatio) {
  const camCfg = CONFIG.camera;
  const camera = new THREE.PerspectiveCamera(
    camCfg.fovDegrees,
    aspectRatio,
    camCfg.nearClip,
    camCfg.farClip
  );

  // Start behind the origin facing -Z
  camera.position.set(0, camCfg.chaseHeight, camCfg.chaseDistance);
  const lookTarget = new THREE.Vector3(0, camCfg.lookHeight, -camCfg.lookAheadDistance);
  camera.lookAt(lookTarget);

  return {
    camera,
    lookTarget,
    desiredPosition: new THREE.Vector3(),
    desiredLookTarget: new THREE.Vector3(),
    forward: new THREE.Vector3(),
  };
}

/**
 * Smoothly moves the chase camera toward its target spot behind the car.
 * Uses exponential smoothing so camera feel doesn't depend on frame rate.
 */
export function updateChaseCamera(chase, car, dt) {
  const camCfg = CONFIG.camera;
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

  const posBlend = 1 - Math.exp(-camCfg.positionSmoothness * dt);
  const lookBlend = 1 - Math.exp(-camCfg.lookSmoothness * dt);

  chase.camera.position.lerp(chase.desiredPosition, posBlend);
  chase.lookTarget.lerp(chase.desiredLookTarget, lookBlend);
  chase.camera.lookAt(chase.lookTarget);
}
