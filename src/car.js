import * as THREE from 'three';
import { CONFIG } from './config.js';

const KMH_TO_MS = 1 / 3.6;
const RAD_TO_DEG = 180 / Math.PI;
const GRAVITY = 9.81;

/**
 * Builds a simple box-based car mesh and returns the car state object.
 * Forward direction is local -Z when heading is 0.
 */
export function createCar() {
  const c = CONFIG.car;
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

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
  bodyPivot.add(bodyMesh);

  // Cabin sits slightly toward the rear so it's easy to tell front from back
  const cabinGeometry = new THREE.BoxGeometry(c.cabinWidth, c.cabinHeight, c.cabinLength);
  const cabinMesh = new THREE.Mesh(cabinGeometry, cabinMaterial);
  cabinMesh.position.set(0, chassisCenterY + c.bodyHeight * 0.5 + c.cabinHeight * 0.5, 0.25);
  cabinMesh.castShadow = true;
  cabinMesh.receiveShadow = true;
  bodyPivot.add(cabinMesh);

  const wheelGeometry = new THREE.BoxGeometry(c.wheelWidth, c.wheelHeight, c.wheelLength);
  const wheels = createWheelMeshes(wheelGeometry, wheelMaterial, c, wheelRadius);
  for (const wheel of wheels) {
    group.add(wheel.pivot);
  }

  const { cockpitGroup, steeringWheel } = createCockpitInterior();
  group.add(cockpitGroup);

  return {
    mesh: group,
    bodyPivot,
    cabinMesh,
    cockpitMesh: cockpitGroup,
    steeringWheel,
    wheels,
    position: new THREE.Vector3(0, 0, 0),
    prevPosition: new THREE.Vector3(0, 0, 0),
    velocity: new THREE.Vector3(0, 0, 0),
    heading: 0, // radians around +Y; 0 points toward -Z
    prevHeading: 0,
    speed: 0, // signed ground speed in m/s (negative = reverse)
    forwardSpeed: 0,
    lateralSpeed: 0,
    slipAngleDeg: 0,
    lateralG: 0,
    longitudinalG: 0,
    gripUsagePct: 0,
    surface: 'road',
    gripMultiplier: c.defaultGripMultiplier, // multiplied into ALL grip calculations
    steerInput: 0, // smoothed steering in [-1, 1]
    effectiveSteer: 0, // speed-limited steering angle ratio
    throttleInput: 0, // smoothed throttle in [0, 1]
    brakeInput: 0, // smoothed brake in [0, 1]
    wheelSpinAngle: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    targetPitch: 0,
    targetRoll: 0,
    collisionShakeTimer: 0,
    vibrationTime: 0,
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
 * Combines smooth input ramping, speed-squared downforce, a friction circle,
 * progressive slip-angle grip, stability assist, and barrier collisions.
 */
export function updateCar(car, input, dt, track = null) {
  const c = CONFIG.car;
  car.prevPosition.copy(car.position);
  car.prevHeading = car.heading;
  car.vibrationTime += dt;
  car.collisionShakeTimer = Math.max(0, car.collisionShakeTimer - dt);

  updateSmoothedInputs(car, input, dt, c);

  const lateralInfo = track ? track.getLateralInfo(car.position) : null;
  car.surface = track ? track.getSurfaceAt(car.position, lateralInfo) : 'road';
  const offRoadFactor = track
    ? track.getOffRoadFactor(car.position, c.bodyWidth * 0.5, lateralInfo)
    : 0;

  const surfaceGrip = c.surfaceGrip[car.surface] ?? 1.0;
  // Every grip calculation in the car multiplies by car.gripMultiplier
  const totalGrip = surfaceGrip * Math.max(0, car.gripMultiplier);

  const maxForwardMs = c.maxForwardSpeedKmh * KMH_TO_MS;
  const groundSpeed = car.velocity.length();
  const speedRatio = Math.min(groundSpeed / maxForwardMs, 1);
  const speedRatioSq = speedRatio * speedRatio;

  const maxLateralAccel =
    (c.baseLateralG + c.downforceLateralG * speedRatioSq) * GRAVITY * totalGrip;
  const maxBrakingAccel =
    (c.baseBrakingG + c.downforceBrakingG * speedRatioSq) * GRAVITY * totalGrip;

  const forward = getCarForward(car.heading);
  const right = getCarRight(forward);

  let vForward = car.velocity.dot(forward);
  let vLateral = car.velocity.dot(right);
  const prevForward = vForward;

  vForward = applyLongitudinalForces(
    vForward,
    input,
    car,
    maxBrakingAccel,
    offRoadFactor,
    dt,
    c
  );

  const actualLongAccel = (vForward - prevForward) / dt;
  // Friction circle: heavy braking/accel leaves lateral grip that shrinks via sqrt(1 - use^2)
  const rawLongUse = Math.min(
    Math.abs(actualLongAccel) / Math.max(maxBrakingAccel, 0.01),
    1
  );
  const maxLongUse = Math.sqrt(
    Math.max(0, 1 - c.minLongitudinalLeftoverLateral * c.minLongitudinalLeftoverLateral)
  );
  const effectiveLongUse = Math.min(rawLongUse, maxLongUse);
  const frictionCircleFactor = Math.sqrt(
    Math.max(0, 1 - effectiveLongUse * effectiveLongUse)
  );

  const prevSlipDeg =
    groundSpeed > c.minSteerSpeedMs
      ? Math.atan2(vLateral, Math.abs(vForward)) * RAD_TO_DEG
      : 0;

  updateHeadingAndAssist(
    car,
    vForward,
    speedRatio,
    input,
    totalGrip,
    frictionCircleFactor,
    prevSlipDeg,
    dt,
    c
  );

  // Rotate velocity into the car's updated heading frame to create natural lateral demand
  const newForward = getCarForward(car.heading);
  const newRight = getCarRight(newForward);
  const worldVel = new THREE.Vector3()
    .addScaledVector(forward, vForward)
    .addScaledVector(right, vLateral);

  vForward = worldVel.dot(newForward);
  vLateral = worldVel.dot(newRight);

  const slipCurveFactor = computeProgressiveSlipFactor(Math.abs(prevSlipDeg), c);
  const availableLateralAccel =
    maxLateralAccel * frictionCircleFactor * slipCurveFactor;
  const rearLateralAccel = computeRearLateralGrip(
    car,
    input,
    vForward,
    availableLateralAccel,
    maxLateralAccel,
    c
  );

  const maxLateralDelta = rearLateralAccel * dt;
  const actualLateralDelta = Math.min(Math.abs(vLateral), maxLateralDelta);
  const actualLateralAccel =
    vLateral !== 0 ? (actualLateralDelta / dt) * -Math.sign(vLateral) : 0;

  vLateral = moveTowardZero(vLateral, maxLateralDelta);

  // Bleed forward speed gently only when sliding past the peak slip angle
  if (Math.abs(prevSlipDeg) > c.peakSlipAngleDeg) {
    vForward = moveTowardZero(vForward, Math.abs(vLateral) * c.slideSpeedBleed * dt);
  }

  if (car.surface === 'grass') {
    const dragScale =
      c.grassPartialDragFloor + (1 - c.grassPartialDragFloor) * offRoadFactor;
    vLateral = moveTowardZero(
      vLateral,
      c.grassDragDeceleration * 0.45 * dragScale * dt
    );
  }

  car.velocity
    .set(0, 0, 0)
    .addScaledVector(newForward, vForward)
    .addScaledVector(newRight, vLateral);

  car.position.addScaledVector(car.velocity, dt);

  if (track) {
    resolveBarrierCollisions(car, track, c);
  }

  updateTelemetryAndVisualTilt(
    car,
    newForward,
    newRight,
    actualLongAccel,
    actualLateralAccel,
    actualLateralDelta,
    maxBrakingAccel,
    maxLateralAccel,
    dt,
    c
  );
  animateWheelsAndSteering(car, dt, c);
}

/**
 * Resets velocity, smoothed inputs, and tilt state cleanly on spawn or R-key reset.
 */
export function resetCarDynamics(car) {
  car.velocity.set(0, 0, 0);
  car.speed = 0;
  car.forwardSpeed = 0;
  car.lateralSpeed = 0;
  car.slipAngleDeg = 0;
  car.lateralG = 0;
  car.longitudinalG = 0;
  car.gripUsagePct = 0;
  car.steerInput = 0;
  car.effectiveSteer = 0;
  car.throttleInput = 0;
  car.brakeInput = 0;
  car.bodyPitch = 0;
  car.bodyRoll = 0;
  car.targetPitch = 0;
  car.targetRoll = 0;
  car.collisionShakeTimer = 0;
}

/**
 * Applies car position, heading, and visual body pitch/roll to the Three.js mesh.
 * alpha in [0, 1] blends between the previous and current physics step.
 */
export function syncCarMesh(car, alpha = 1) {
  car.mesh.position.lerpVectors(car.prevPosition, car.position, alpha);
  const blendedHeading = lerpAngle(car.prevHeading, car.heading, alpha);
  car.mesh.rotation.y = blendedHeading;

  if (car.bodyPivot) {
    car.bodyPivot.rotation.x = car.bodyPitch;
    car.bodyPivot.rotation.z = car.bodyRoll;
  }
}

/**
 * Returns the car's world-space forward unit vector (at the given heading).
 */
export function getCarForward(heading, target = new THREE.Vector3()) {
  return target.set(-Math.sin(heading), 0, -Math.cos(heading));
}

function getCarRight(forward, target = new THREE.Vector3()) {
  return target.set(-forward.z, 0, forward.x);
}

function updateSmoothedInputs(car, input, dt, c) {
  const targetSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const isReturning =
    targetSteer === 0 ||
    (car.steerInput !== 0 && Math.sign(targetSteer) !== Math.sign(car.steerInput));
  const steerRate = isReturning ? c.steerReturnRate : c.steerRampUpRate;
  car.steerInput = moveToward(car.steerInput, targetSteer, steerRate * dt);

  const targetThrottle = input.throttle && !input.handbrake ? 1 : 0;
  const throttleRate =
    targetThrottle > car.throttleInput
      ? 1 / Math.max(c.throttleRampSeconds, 0.01)
      : c.inputReleaseRate;
  car.throttleInput = moveToward(car.throttleInput, targetThrottle, throttleRate * dt);

  const targetBrake = input.brake && !input.handbrake ? 1 : 0;
  const brakeRate =
    targetBrake > car.brakeInput
      ? 1 / Math.max(c.brakeRampSeconds, 0.01)
      : c.inputReleaseRate;
  car.brakeInput = moveToward(car.brakeInput, targetBrake, brakeRate * dt);
}

function applyLongitudinalForces(
  vForward,
  input,
  car,
  maxBrakingAccel,
  offRoadFactor,
  dt,
  c
) {
  const maxForward = c.maxForwardSpeedKmh * KMH_TO_MS;
  const maxReverse = c.maxReverseSpeedKmh * KMH_TO_MS;
  let nextForward = vForward;

  if (input.handbrake) {
    nextForward = moveTowardZero(nextForward, c.handbrakeDeceleration * dt);
  } else if (car.throttleInput > 0.001) {
    if (nextForward < -0.2) {
      nextForward = moveTowardZero(nextForward, maxBrakingAccel * car.throttleInput * dt);
    } else {
      const speedRatio = Math.min(nextForward / maxForward, 1);
      const accelScale = 1 - speedRatio * (1 - c.topEndAccelFactor);
      nextForward = Math.min(
        maxForward,
        nextForward + c.acceleration * accelScale * car.throttleInput * dt
      );
    }
  } else if (car.brakeInput > 0.001) {
    if (nextForward > 0.2) {
      nextForward = Math.max(
        0,
        nextForward - maxBrakingAccel * car.brakeInput * dt
      );
    } else {
      nextForward = Math.max(
        -maxReverse,
        nextForward - c.reverseAcceleration * car.brakeInput * dt
      );
    }
  } else {
    nextForward = moveTowardZero(nextForward, c.coastDeceleration * dt);
  }

  if (car.surface === 'grass') {
    const dragScale =
      c.grassPartialDragFloor + (1 - c.grassPartialDragFloor) * offRoadFactor;
    nextForward = moveTowardZero(nextForward, c.grassDragDeceleration * dragScale * dt);
  }

  return nextForward;
}

function updateHeadingAndAssist(
  car,
  vForward,
  speedRatio,
  input,
  totalGrip,
  frictionCircleFactor,
  prevSlipDeg,
  dt,
  c
) {
  // Max steering angle shrinks smoothly as speed rises (1.0 at 0 km/h -> 0.25 at 220 km/h)
  const steerSpeedScale = 1 - speedRatio * (1 - c.highSpeedSteerFactor);
  car.effectiveSteer = car.steerInput * steerSpeedScale;

  const absSpeed = Math.abs(vForward);
  if (absSpeed < c.minSteerSpeedMs) {
    return;
  }

  const lowSpeedFactor = Math.min(
    (absSpeed - c.minSteerSpeedMs) / (c.fullSteerSpeedMs - c.minSteerSpeedMs),
    1
  );
  const reverseSign = vForward < 0 ? -1 : 1;

  // Heavy braking trims available front cornering grip via friction circle -> gentle push wide
  const frontGripScale =
    Math.min(totalGrip, 1.2) * (0.4 + 0.6 * frictionCircleFactor);
  const turnBoost = input.handbrake ? c.handbrakeTurnBoost : 1.0;

  let yawRate =
    car.effectiveSteer *
    c.maxTurnRateRadPerSec *
    lowSpeedFactor *
    frontGripScale *
    turnBoost *
    reverseSign;

  // Stability assist gently straightens oversteer above ~6 degrees (bypassed by handbrake)
  if (
    !input.handbrake &&
    c.stabilityAssist > 0 &&
    vForward > c.minSteerSpeedMs &&
    Math.abs(prevSlipDeg) > c.stabilityThresholdDeg
  ) {
    const excessDeg = Math.abs(prevSlipDeg) - c.stabilityThresholdDeg;
    const assistStrength = Math.min(excessDeg / 18, 1.5) * c.stabilityAssist;
    yawRate += -Math.sign(prevSlipDeg) * assistStrength * c.stabilityAssistMaxYawRate;
  }

  car.heading += yawRate * dt;
}

/**
 * Progressive slip-angle curve: peaks around 8 degrees and eases gently
 * to >= 85% at larger angles so slides remain catchable without a hard cliff.
 */
function computeProgressiveSlipFactor(absSlipDeg, c) {
  const peak = Math.max(c.peakSlipAngleDeg, 0.5);
  if (absSlipDeg <= peak) {
    return 0.95 + 0.05 * (absSlipDeg / peak);
  }
  const span = Math.max(c.slideGripDropoffSpanDeg, 1);
  const t = Math.min((absSlipDeg - peak) / span, 1);
  const smooth = t * t * (3 - 2 * t);
  return 1.0 - smooth * (1.0 - c.minSlideGripFactor);
}

function computeRearLateralGrip(
  car,
  input,
  vForward,
  availableLateralAccel,
  maxLateralAccel,
  c
) {
  if (input.handbrake) {
    // Handbrake locks rear grip to 0.3 for intentional drifts
    return maxLateralAccel * c.handbrakeRearGripFactor;
  }

  // Trail-braking reduces rear grip by at most 10%, and only above 50% steering
  const absSteer = Math.abs(car.steerInput);
  if (
    car.brakeInput > 0.1 &&
    vForward > c.minSteerSpeedMs &&
    absSteer > c.trailBrakeMinSteer
  ) {
    const steerExcess =
      (absSteer - c.trailBrakeMinSteer) / Math.max(1 - c.trailBrakeMinSteer, 0.01);
    const rearLoss = c.trailBrakeMaxRearLoss * steerExcess * car.brakeInput;
    return availableLateralAccel * (1 - rearLoss);
  }

  return availableLateralAccel;
}

function resolveBarrierCollisions(car, track, c) {
  const info = track.getLateralInfo(car.position);
  const wallLimit = track.barrierInnerOffset - c.collisionRadius;
  const absLateral = Math.abs(info.signedLateral);

  if (absLateral <= wallLimit) {
    return;
  }

  const wallSide = Math.sign(info.signedLateral);
  const penetration = absLateral - wallLimit;
  // Push the car cleanly back inside the wall
  car.position.addScaledVector(info.right, -wallSide * penetration);

  const preImpactSpeed = car.velocity.length();
  const outwardSpeed = car.velocity.dot(info.right) * wallSide;

  // Remove most of the speed on impact and bounce back off the barrier
  car.velocity.multiplyScalar(c.barrierSpeedRetain);
  if (outwardSpeed > 0) {
    car.velocity.addScaledVector(
      info.right,
      -wallSide * outwardSpeed * (c.barrierSpeedRetain + c.barrierBounceRestitution)
    );
  }

  if (preImpactSpeed >= c.minCollisionImpactSpeedMs) {
    car.collisionShakeTimer = c.barrierShakeDuration;
  }
}

function updateTelemetryAndVisualTilt(
  car,
  forward,
  right,
  actualLongAccel,
  actualLateralAccel,
  actualLateralDelta,
  maxBrakingAccel,
  maxLateralAccel,
  dt,
  c
) {
  const vForward = car.velocity.dot(forward);
  const vLateral = car.velocity.dot(right);
  const groundSpeed = car.velocity.length();

  car.forwardSpeed = vForward;
  car.lateralSpeed = vLateral;
  car.speed = vForward < -0.2 ? -groundSpeed : groundSpeed;

  if (groundSpeed > c.minSteerSpeedMs) {
    car.slipAngleDeg = Math.atan2(vLateral, Math.abs(vForward)) * RAD_TO_DEG;
  } else {
    car.slipAngleDeg = 0;
  }

  car.longitudinalG = actualLongAccel / GRAVITY;
  car.lateralG = actualLateralAccel / GRAVITY;

  const longUse = Math.abs(actualLongAccel) / Math.max(maxBrakingAccel, 0.01);
  const latUse = actualLateralDelta / Math.max(maxLateralAccel * dt, 0.001);
  car.gripUsagePct = Math.round(Math.min(Math.hypot(longUse, latUse), 1.5) * 100);

  // Visual weight transfer: accel squats nose up (+X), braking dives nose down (-X)
  const pitchNorm = THREE.MathUtils.clamp(
    actualLongAccel / Math.max(maxBrakingAccel, 1),
    -1,
    1
  );
  car.targetPitch =
    pitchNorm >= 0 ? pitchNorm * c.bodyPitchAccelRad : pitchNorm * c.bodyPitchBrakeRad;

  // Body rolls outward during cornering (driven by effective steering & lateral g)
  const speedFactor = Math.min(groundSpeed / 25, 1);
  const rollDrive = THREE.MathUtils.clamp(
    car.effectiveSteer * speedFactor * 0.7 - car.lateralG * 0.25,
    -1,
    1
  );
  car.targetRoll = -rollDrive * c.bodyRollMaxRad;

  const tiltBlend = 1 - Math.exp(-c.bodyTiltSmoothness * dt);
  car.bodyPitch += (car.targetPitch - car.bodyPitch) * tiltBlend;
  car.bodyRoll += (car.targetRoll - car.bodyRoll) * tiltBlend;
}

function animateWheelsAndSteering(car, dt, c) {
  const wheelRadius = c.wheelHeight * 0.5;
  car.wheelSpinAngle -= (car.forwardSpeed * dt) / wheelRadius;

  const visualSteer = car.effectiveSteer * c.maxFrontWheelVisualAngle;
  for (const wheel of car.wheels) {
    if (wheel.isFront) {
      wheel.pivot.rotation.y = visualSteer;
    }
    wheel.mesh.rotation.x = car.wheelSpinAngle;
  }

  if (car.steeringWheel) {
    let curbJitter = 0;
    if (car.surface === 'curb' && Math.abs(car.speed) > c.minSteerSpeedMs) {
      curbJitter = Math.sin(car.vibrationTime * 45) * c.curbSteerVibrationAmp;
    }
    car.steeringWheel.rotation.z =
      car.steerInput * CONFIG.camera.steeringWheelMaxTurnRad + curbJitter;
  }
}

function moveToward(current, target, maxStep) {
  const diff = target - current;
  if (Math.abs(diff) <= maxStep) {
    return target;
  }
  return current + Math.sign(diff) * maxStep;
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
