import * as THREE from 'three';
import { CONFIG } from './config.js';

const KMH_TO_MS = 1 / 3.6;

/**
 * Builds a simple box-based car mesh and returns the car state object.
 * Forward direction is local -Z when heading is 0.
 */
export function createCar() {
  const c = CONFIG.car;
  const group = new THREE.Group();

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: c.bodyColor,
    roughness: 0.45,
    metalness: 0.2,
  });
  const cabinMaterial = new THREE.MeshStandardMaterial({
    color: c.cabinColor,
    roughness: 0.25,
    metalness: 0.1,
  });
  const wheelMaterial = new THREE.MeshStandardMaterial({
    color: c.wheelColor,
    roughness: 0.85,
  });

  // Raise chassis slightly so the bottom of the wheels sits cleanly at y = 0
  const wheelRadius = c.wheelHeight * 0.5;
  const chassisCenterY = wheelRadius + c.bodyHeight * 0.35;

  const bodyGeometry = new THREE.BoxGeometry(c.bodyWidth, c.bodyHeight, c.bodyLength);
  const bodyMesh = new THREE.Mesh(bodyGeometry, bodyMaterial);
  bodyMesh.position.y = chassisCenterY;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Cabin sits slightly toward the rear so it's easy to tell front from back
  const cabinGeometry = new THREE.BoxGeometry(c.cabinWidth, c.cabinHeight, c.cabinLength);
  const cabinMesh = new THREE.Mesh(cabinGeometry, cabinMaterial);
  cabinMesh.position.set(0, chassisCenterY + c.bodyHeight * 0.5 + c.cabinHeight * 0.5, 0.25);
  cabinMesh.castShadow = true;
  cabinMesh.receiveShadow = true;
  group.add(cabinMesh);

  const wheelGeometry = new THREE.BoxGeometry(c.wheelWidth, c.wheelHeight, c.wheelLength);
  const wheels = createWheelMeshes(wheelGeometry, wheelMaterial, c, wheelRadius);
  for (const wheel of wheels) {
    group.add(wheel.pivot);
  }

  const { cockpitGroup, steeringWheel } = createCockpitInterior();
  group.add(cockpitGroup);

  return {
    mesh: group,
    cabinMesh,
    cockpitMesh: cockpitGroup,
    steeringWheel,
    wheels,
    position: new THREE.Vector3(0, 0, 0),
    prevPosition: new THREE.Vector3(0, 0, 0),
    heading: 0, // radians around +Y; 0 points toward -Z
    prevHeading: 0,
    speed: 0, // signed forward speed in m/s (negative = reverse)
    steerInput: 0, // smoothed steering in [-1, 1]
    wheelSpinAngle: 0,
  };
}

function createCockpitInterior() {
  const camCfg = CONFIG.camera;
  const cockpitGroup = new THREE.Group();
  cockpitGroup.visible = false;

  const dashGeo = new THREE.BoxGeometry(
    camCfg.dashboardWidth,
    camCfg.dashboardHeight,
    camCfg.dashboardDepth
  );
  const dashMat = new THREE.MeshStandardMaterial({
    color: camCfg.dashboardColor,
    roughness: 0.85,
  });
  const dashMesh = new THREE.Mesh(dashGeo, dashMat);
  dashMesh.position.set(...camCfg.dashboardPosition);
  cockpitGroup.add(dashMesh);

  // Tilt steering column slightly toward the driver
  const wheelColumn = new THREE.Group();
  wheelColumn.position.set(...camCfg.steeringWheelPosition);
  wheelColumn.rotation.x = camCfg.steeringWheelTiltRad;
  cockpitGroup.add(wheelColumn);

  const steeringWheel = new THREE.Group();
  wheelColumn.add(steeringWheel);

  const wheelMat = new THREE.MeshStandardMaterial({
    color: camCfg.steeringWheelColor,
    roughness: 0.6,
  });
  const rimGeo = new THREE.TorusGeometry(
    camCfg.steeringWheelRadius,
    camCfg.steeringWheelTube,
    12,
    28
  );
  steeringWheel.add(new THREE.Mesh(rimGeo, wheelMat));

  // Crossbar + bottom spoke + top stripe make wheel rotation immediately readable
  const horizSpoke = new THREE.Mesh(
    new THREE.BoxGeometry(camCfg.steeringWheelRadius * 1.9, 0.032, 0.025),
    wheelMat
  );
  const vertSpoke = new THREE.Mesh(
    new THREE.BoxGeometry(0.032, camCfg.steeringWheelRadius * 0.9, 0.025),
    wheelMat
  );
  vertSpoke.position.y = -camCfg.steeringWheelRadius * 0.45;

  const topMarker = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.055, 0.055),
    new THREE.MeshStandardMaterial({ color: camCfg.steeringWheelMarkerColor, roughness: 0.5 })
  );
  topMarker.position.y = camCfg.steeringWheelRadius;

  steeringWheel.add(horizSpoke, vertSpoke, topMarker);

  return { cockpitGroup, steeringWheel };
}

function createWheelMeshes(geometry, material, c, wheelRadius) {
  const placements = [
    { x: -c.wheelTrackHalfWidth, z: -c.wheelBaseHalfLength, isFront: true },
    { x: c.wheelTrackHalfWidth, z: -c.wheelBaseHalfLength, isFront: true },
    { x: -c.wheelTrackHalfWidth, z: c.wheelBaseHalfLength, isFront: false },
    { x: c.wheelTrackHalfWidth, z: c.wheelBaseHalfLength, isFront: false },
  ];

  return placements.map(({ x, z, isFront }) => {
    // Pivot rotates left/right for steering; child wheel mesh spins forward/backward
    const pivot = new THREE.Group();
    pivot.position.set(x, wheelRadius, z);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    pivot.add(mesh);

    return { pivot, mesh, isFront };
  });
}

/**
 * Advances car physics by one fixed timestep (dt in seconds).
 */
export function updateCar(car, input, dt) {
  car.prevPosition.copy(car.position);
  car.prevHeading = car.heading;

  updateLongitudinalSpeed(car, input, dt);
  updateSteeringAndHeading(car, input, dt);
  moveCarForward(car, dt);
  animateWheels(car, dt);
}

/**
 * Applies car position and heading to the Three.js mesh.
 * alpha in [0, 1] blends between the previous and current physics step
 * so movement stays silky smooth on monitors faster than 60 Hz.
 */
export function syncCarMesh(car, alpha = 1) {
  car.mesh.position.lerpVectors(car.prevPosition, car.position, alpha);
  const blendedHeading = lerpAngle(car.prevHeading, car.heading, alpha);
  car.mesh.rotation.y = blendedHeading;
}

/**
 * Returns the car's world-space forward unit vector (at current physics heading).
 */
export function getCarForward(heading, target = new THREE.Vector3()) {
  return target.set(-Math.sin(heading), 0, -Math.cos(heading));
}

function updateLongitudinalSpeed(car, input, dt) {
  const c = CONFIG.car;
  const maxForward = c.maxForwardSpeedKmh * KMH_TO_MS;
  const maxReverse = c.maxReverseSpeedKmh * KMH_TO_MS;

  if (input.handbrake) {
    car.speed = moveTowardZero(car.speed, c.handbrakeDeceleration * dt);
    return;
  }

  if (input.throttle) {
    if (car.speed < 0) {
      // Pressing gas while reversing acts as braking first for snappy control
      car.speed = moveTowardZero(car.speed, c.brakeDeceleration * dt);
    } else {
      // Ease acceleration down smoothly as we approach top speed
      const speedRatio = Math.min(car.speed / maxForward, 1);
      const accelScale = 1 - speedRatio * (1 - c.topEndAccelFactor);
      car.speed = Math.min(maxForward, car.speed + c.acceleration * accelScale * dt);
    }
    return;
  }

  if (input.brake) {
    if (car.speed > 0.2) {
      car.speed = Math.max(0, car.speed - c.brakeDeceleration * dt);
    } else {
      car.speed = Math.max(-maxReverse, car.speed - c.reverseAcceleration * dt);
    }
    return;
  }

  // No throttle or brake pressed: coast smoothly to a stop
  car.speed = moveTowardZero(car.speed, c.coastDeceleration * dt);
}

function updateSteeringAndHeading(car, input, dt) {
  const c = CONFIG.car;
  const targetSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

  // Smooth steering angle so keyboard taps don't snap instantly
  const steerBlend = 1 - Math.exp(-c.steerResponseRate * dt);
  car.steerInput += (targetSteer - car.steerInput) * steerBlend;

  const absSpeed = Math.abs(car.speed);
  if (absSpeed < c.minSteerSpeedMs) {
    return;
  }

  // Ramp steering authority up from standstill so low-speed turns aren't twitchy
  const lowSpeedFactor = Math.min(
    (absSpeed - c.minSteerSpeedMs) / (c.fullSteerSpeedMs - c.minSteerSpeedMs),
    1
  );

  // Make steering gentler at high speeds so the car feels stable on straights
  const maxForward = c.maxForwardSpeedKmh * KMH_TO_MS;
  const speedRatio = Math.min(absSpeed / maxForward, 1);
  const highSpeedFactor = 1 - speedRatio * (1 - c.highSpeedSteerFactor);

  // Reverse steering direction when driving backward
  const reverseSign = car.speed < 0 ? -1 : 1;

  const turnRate =
    car.steerInput *
    c.maxTurnRateRadPerSec *
    lowSpeedFactor *
    highSpeedFactor *
    reverseSign;

  car.heading += turnRate * dt;
}

function moveCarForward(car, dt) {
  const forwardX = -Math.sin(car.heading);
  const forwardZ = -Math.cos(car.heading);
  car.position.x += forwardX * car.speed * dt;
  car.position.z += forwardZ * car.speed * dt;
}

function animateWheels(car, dt) {
  const c = CONFIG.car;
  const wheelRadius = c.wheelHeight * 0.5;
  // Rolling forward (-Z) rotates wheels negatively around local X
  car.wheelSpinAngle -= (car.speed * dt) / wheelRadius;

  const visualSteer = car.steerInput * c.maxFrontWheelVisualAngle;
  for (const wheel of car.wheels) {
    if (wheel.isFront) {
      wheel.pivot.rotation.y = visualSteer;
    }
    wheel.mesh.rotation.x = car.wheelSpinAngle;
  }

  if (car.steeringWheel) {
    car.steeringWheel.rotation.z =
      car.steerInput * CONFIG.camera.steeringWheelMaxTurnRad;
  }
}

function moveTowardZero(value, amount) {
  if (Math.abs(value) <= amount) {
    return 0;
  }
  return value - Math.sign(value) * amount;
}

function lerpAngle(from, to, t) {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + diff * t;
}
