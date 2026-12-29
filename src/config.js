// All tunable game numbers live here so you can tweak how the car,
// track, and camera feel without editing physics or rendering logic.

export const CONFIG = {
  simulation: {
    // Run physics at a fixed 60 steps per second on every computer
    fixedStepSeconds: 1 / 60,
    // Cap elapsed frame time so switching browser tabs won't cause huge jumps
    maxFrameDeltaSeconds: 0.1,
  },

  world: {
    skyColor: 0x87ceeb,
    fogColor: 0x9fd6ef,
    fogNear: 180,
    fogFar: 950,
    groundSize: 3200,
    grassBaseColor: '#2d6a32',
    grassAccentColor: '#34763a',
    grassTextureRepeat: 240,
  },

  track: {
    roadWidth: 14,
    samples: 1200, // evenly spaced arc-length samples around the lap
    roadColor: 0x2b2d33,
    roadElevation: 0.02, // keeps asphalt slightly above grass to prevent z-fighting
    lineWidth: 0.24,
    lineElevation: 0.035,
    edgeLineInset: 0.45,
    centerDashLength: 6,
    centerDashGap: 6,
    curbWidth: 1.1,
    curbElevation: 0.04,
    curbSegmentLength: 3.0,
    curbCurvatureThreshold: 0.0085, // rad/m (~118m radius or tighter gets inside curbs)
    curbDetectionMargin: 0.55, // accounts for car wheel width touching apex curbs
    barrierOffset: 4.0, // meters outside road edges (leaves drivable grass shoulder)
    barrierWidth: 0.55,
    barrierHeight: 1.05,
    barrierColor: 0xd1d5db,
    startLineDepth: 2.6,
    gantryPillarWidth: 0.65,
    gantryPillarHeight: 6.2,
    gantryCrossbarHeight: 1.1,
    gantrySideMargin: 1.4,

    // Closed-loop [x, z] control points inspired by the Nürburgring Nordschleife:
    // start/finish straight -> Turn 1 & chicane -> fast sweepers -> tight hairpin
    // -> long back straight -> final kink back onto the start/finish straight.
    controlPoints: [
      [0, 60],
      [0, -60],
      [0, -185],
      [30, -255],
      [95, -275],
      [150, -230],
      [195, -270],
      [260, -240],
      [330, -190],
      [395, -115],
      [415, -20],
      [370, 65],
      [340, 145],
      [385, 225],
      [425, 295],
      [390, 340],
      [330, 315],
      [295, 250],
      [230, 215],
      [155, 250],
      [75, 285],
      [-30, 295],
      [-150, 295],
      [-270, 290],
      [-355, 245],
      [-365, 170],
      [-300, 125],
      [-190, 160],
      [-75, 180],
      [0, 145],
    ],
  },

  car: {
    // Dimensions in meters (1 Three.js unit = 1 meter)
    bodyWidth: 1.9,
    bodyHeight: 0.55,
    bodyLength: 4.3,
    bodyColor: 0xd62828,
    cabinWidth: 1.55,
    cabinHeight: 0.45,
    cabinLength: 2.0,
    cabinColor: 0x1e293b,
    wheelWidth: 0.34,
    wheelHeight: 0.62,
    wheelLength: 0.62,
    wheelColor: 0x111827,
    wheelTrackHalfWidth: 0.92,
    wheelBaseHalfLength: 1.35,

    // Speed & acceleration (speeds in km/h for easy tuning)
    maxForwardSpeedKmh: 220,
    maxReverseSpeedKmh: 45,
    acceleration: 20, // m/s^2 from standstill
    topEndAccelFactor: 0.35, // keeps acceleration smooth as speed nears max
    brakeDeceleration: 34, // m/s^2 when pressing S/Down while moving forward
    reverseAcceleration: 12, // m/s^2 when reversing
    handbrakeDeceleration: 24, // m/s^2 longitudinal drag when holding Space
    coastDeceleration: 6.5, // m/s^2 natural slowdown with no throttle

    // Steering & grip-based handling (ARCADE-SIM)
    defaultGripMultiplier: 1.0, // exposed as car.gripMultiplier for tires/rain
    minSteerSpeedMs: 0.6, // car won't turn while parked
    fullSteerSpeedMs: 6.0, // ramps steering smoothly from 0 up to this speed
    maxTurnRateRadPerSec: 2.35, // base yaw rate at low/medium speeds
    highSpeedSteerFactor: 0.42, // steering gentleness multiplier at max speed
    steerResponseRate: 10, // how quickly steering input reaches full lock
    maxFrontWheelVisualAngle: 0.42, // radians (~24 degrees) for wheel mesh turn
    maxLateralGripAccel: 26, // m/s^2 lateral cornering force at 1.0 grip
    slideSpeedBleed: 0.42, // forward speed scrubbed per m/s of lateral slide
    trailBrakeRearGripFactor: 0.72, // braking while steering trims rear grip slightly
    trailBrakeTurnBoost: 1.18, // gentle rotation assist during trail-braking
    handbrakeRearGripFactor: 0.3, // Space locks rear grip to 0.3 for drifting
    handbrakeTurnBoost: 1.32, // helps kick the tail out on handbrake
    grassDragDeceleration: 18.0, // strong drag slowing the car down on grass
    curbSteerVibrationAmp: 0.035, // subtle steering wheel jitter on curbs

    // Visual weight transfer (applied to body pivot, keeping wheels on road)
    bodyPitchAccelRad: 0.032, // nose pitches up when accelerating
    bodyPitchBrakeRad: 0.048, // nose dives forward when braking
    bodyRollMaxRad: 0.065, // body leans outward during cornering
    bodyTiltSmoothness: 10,

    // Surface grip multipliers & barrier collisions
    surfaceGrip: {
      road: 1.0,
      curb: 0.9,
      grass: 0.5,
    },
    collisionRadius: 1.05, // effective half-width for barrier wall hits
    barrierBounceRestitution: 0.35,
    barrierSpeedRetain: 0.25, // removes 75% of speed on wall impact
    barrierShakeDuration: 0.28,
    minCollisionImpactSpeedMs: 3.0,
  },

  camera: {
    defaultMode: 'chase', // 'chase' or 'cockpit'
    storageKey: 'greenHell24.cameraMode',
    chaseDistance: 7.5, // meters behind the car
    chaseSpeedPullback: 2.2, // extra pullback at max forward speed
    chaseHeight: 3.2, // meters above the ground
    lookAheadDistance: 6.0, // meters ahead of the car to aim the camera
    lookHeight: 1.1, // meters above ground at the look target
    positionSmoothness: 8.5, // higher = tighter follow
    lookSmoothness: 12.0, // higher = faster rotation tracking
    fovDegrees: 62,
    fovSmoothness: 8.0,
    nearClip: 0.1,
    farClip: 1200,

    // Cockpit camera & interior rig
    cockpitSeatOffset: [0, 1.12, 0.08], // local driver eye offset
    cockpitLookAheadDistance: 30,
    cockpitLookHeightOffset: -0.08, // slight downward tilt to frame road + dash
    cockpitFovDegrees: 68,
    cockpitSpeedFovBoost: 8.0, // FOV widens at high speed for speed sensation
    cockpitShakeMaxOffset: 0, // 0 keeps cockpit view rock-solid; raise slightly for vibration
    cockpitShakeFreqX: 23,
    cockpitShakeFreqY: 31,

    // Surface & barrier collision camera feedback
    curbCameraShakeAmp: 0.012,
    curbCameraShakeFreq: 38,
    grassCameraShakeAmp: 0.028,
    grassCameraShakeFreq: 24,
    barrierCameraShakeAmp: 0.16,
    barrierCameraShakeFreq: 46,

    dashboardWidth: 1.38,
    dashboardHeight: 0.24,
    dashboardDepth: 0.36,
    dashboardColor: 0x0f172a,
    dashboardPosition: [0, 0.84, -0.58],

    steeringWheelRadius: 0.16,
    steeringWheelTube: 0.024,
    steeringWheelColor: 0x1f2937,
    steeringWheelMarkerColor: 0xef4444,
    steeringWheelPosition: [0, 0.96, -0.36],
    steeringWheelTiltRad: 0.32,
    steeringWheelMaxTurnRad: 1.85,
  },

  minimap: {
    size: 210,
    padding: 16,
    visibleByDefault: true,
  },

  lapTimer: {
    checkpointFractions: [0.25, 0.5, 0.75],
    deltaSampleCount: 250, // buckets along the lap for live delta vs. best lap
    maxForwardStepFraction: 0.25, // ignores impossible jumps/reverse wraps across start
    startSpeedThresholdMs: 0.2, // begins Lap 1 clock once the car starts rolling
  },

  racingLine: {
    sampleStepMeters: 2.0, // ideal speed profile sampled every ~2 meters
    marginMeters: 1.2, // safety buffer from road edge in addition to half car width
    racingLineAggression: 0.8, // 0 = centerline, 1 = full road width corner cutting
    shortestPathBlend: 0.005, // small shortest-path pull blended with minimum-curvature smoothing
    relaxationWeight: 0.3, // per-pass relaxation step
    curvatureSmoothWindow: 3, // sample span for smooth 3-point Menger curvature
    maxLateralAccel: 22.0, // m/s^2 target cornering speed budget (comfortable inside max grip)
    brakingDecel: 24.0, // m/s^2 braking deceleration used for backward pass
    acceleration: 16.0, // m/s^2 acceleration used for forward pass
    minCurvature: 0.0001, // avoids divide-by-zero on dead-straight sections
    lookAheadMeters: 250, // default visible distance ahead of the car
    minLengthMeters: 100,
    maxLengthMeters: 400,
    lengthStepMeters: 25,
    ribbonWidth: 3.0, // narrower than 14 m road
    elevation: 0.05, // slightly above road & lane lines to avoid flickering
    maxOpacity: 0.85,
    fadeExponent: 1.35, // controls how quickly ribbon/arrows fade near the far end

    // F1-style chevron arrows
    defaultStyle: 'arrows', // 'arrows' or 'ribbon'
    arrowWidth: 2.5,
    arrowLength: 2.0,
    arrowSpacing: 6.0, // fixed spacing along track in meters
    minArrowSpacing: 4.0,
    maxArrowSpacing: 12.0,
    arrowSpacingStep: 1.0,
    arrowMaxInstances: 120,
    arrowDefaultOpacity: 0.55,
    arrowMinOpacity: 0.2,
    arrowMaxOpacity: 1.0,
    arrowBehindFadeMeters: 6.0, // fades out just behind the car so arrows don't pop
    arrowNearFadeEndMeters: 4.0, // reaches full opacity shortly ahead of car

    greenOverspeedMs: -1.5, // <= this below ideal speed is pure green
    yellowOverspeedMs: 2.5, // slightly fast -> yellow
    orangeOverspeedMs: 6.0, // faster -> orange
    redOverspeedMs: 10.5, // >= this above ideal speed is pure red (brake!)
  },

  settings: {
    storageKey: 'greenHell24.settings',
    defaults: {
      racingLineEnabled: true,
      racingLineStyle: 'arrows',
      racingLineOpacity: 0.55,
      racingLineLength: 250,
      arrowSpacing: 6,
      defaultCamera: 'chase',
      masterVolume: 80,
    },
  },
};
