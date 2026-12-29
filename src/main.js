import './style.css';
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createCar, resetCarDynamics, syncCarMesh, updateCar } from './car.js';
import { createCameraSystem, setCameraMode, snapCamera, toggleCameraMode, updateCamera } from './cameras.js';
import { createHud } from './hud.js';
import { createTrack } from './track.js';
import { createLapTimer } from './lapTimer.js';
import { createRacingLine } from './racingLine.js';
import { createSettingsMenu } from './settings.js';

function createRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  document.body.appendChild(renderer.domElement);
  return renderer;
}

function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CONFIG.world.skyColor);
  scene.fog = new THREE.Fog(
    CONFIG.world.fogColor,
    CONFIG.world.fogNear,
    CONFIG.world.fogFar
  );
  return scene;
}

function createLighting(scene) {
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x2d6a32, 0.9);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.5);
  sunLight.position.set(30, 50, 20);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 140;
  sunLight.shadow.camera.left = -25;
  sunLight.shadow.camera.right = 25;
  sunLight.shadow.camera.top = 25;
  sunLight.shadow.camera.bottom = -25;

  scene.add(sunLight);
  scene.add(sunLight.target);
  return sunLight;
}

/**
 * Generates a subtle procedural grass grain texture in code so the ground
 * looks like grass around the circuit without external art files.
 */
function createGrassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = CONFIG.world.grassBaseColor;
  ctx.fillRect(0, 0, 128, 128);

  // Deterministic grass flecks so movement across grass is still readable
  ctx.fillStyle = CONFIG.world.grassAccentColor;
  for (let i = 0; i < 240; i++) {
    const x = (i * 53) % 128;
    const y = (i * 97) % 128;
    ctx.fillRect(x, y, 2, 4);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    CONFIG.world.grassTextureRepeat,
    CONFIG.world.grassTextureRepeat
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createGround(scene) {
  const size = CONFIG.world.groundSize;
  const geometry = new THREE.PlaneGeometry(size, size);
  const material = new THREE.MeshStandardMaterial({
    map: createGrassTexture(),
    roughness: 0.95,
  });

  const ground = new THREE.Mesh(geometry, material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  return ground;
}

function placeCarAtDistance(car, track, distance) {
  const point = track.getPointAt(distance);
  const tangent = track.getTangentAt(distance);
  const heading = Math.atan2(-tangent.x, -tangent.z);

  car.position.copy(point);
  car.prevPosition.copy(point);
  car.heading = heading;
  car.prevHeading = heading;
  resetCarDynamics(car);
  syncCarMesh(car, 1);
}

function createInputController({
  onToggleCamera,
  onToggleMinimap,
  onToggleDebug,
  onToggleRacingLineMode,
  onToggleSettings,
  onResetCar,
  isPaused,
}) {
  const pressed = new Set();

  function handleKeyChange(event, isDown) {
    if (
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight' ||
      event.code === 'Space' ||
      event.code === 'F3'
    ) {
      event.preventDefault();
    }

    if (isDown && !event.repeat) {
      if (event.code === 'Escape') {
        pressed.clear();
        onToggleSettings();
        return;
      }

      if (isPaused()) {
        return;
      }

      if (event.code === 'KeyC') {
        onToggleCamera();
      } else if (event.code === 'KeyM') {
        onToggleMinimap();
      } else if (event.code === 'KeyL') {
        onToggleRacingLineMode();
      } else if (event.code === 'F3') {
        onToggleDebug();
      } else if (event.code === 'KeyR') {
        onResetCar();
      }
    }

    if (isDown && !isPaused()) {
      pressed.add(event.code);
    } else if (!isDown) {
      pressed.delete(event.code);
    }
  }

  window.addEventListener('keydown', (event) => handleKeyChange(event, true));
  window.addEventListener('keyup', (event) => handleKeyChange(event, false));
  // Release keys if the tab loses focus so inputs never get stuck
  window.addEventListener('blur', () => pressed.clear());

  return {
    clear() {
      pressed.clear();
    },
    get state() {
      return {
        throttle: pressed.has('KeyW') || pressed.has('ArrowUp'),
        brake: pressed.has('KeyS') || pressed.has('ArrowDown'),
        left: pressed.has('KeyA') || pressed.has('ArrowLeft'),
        right: pressed.has('KeyD') || pressed.has('ArrowRight'),
        handbrake: pressed.has('Space'),
      };
    },
  };
}

function startGame() {
  const renderer = createRenderer();
  const scene = createScene();
  const sunLight = createLighting(scene);
  createGround(scene);

  const track = createTrack();
  scene.add(track.mesh);

  const racingLine = createRacingLine(track);
  scene.add(racingLine.mesh);

  const car = createCar();
  placeCarAtDistance(car, track, 0);
  scene.add(car.mesh);

  let cameras = null;
  const settings = createSettingsMenu({
    onDefaultCameraChange: (mode) => {
      if (cameras) {
        setCameraMode(cameras, car, mode);
      }
    },
  });

  cameras = createCameraSystem(
    window.innerWidth / window.innerHeight,
    car,
    settings.get().defaultCamera
  );
  const lapTimer = createLapTimer(track, car.position);
  const hud = createHud(track);

  let latestLapState = lapTimer.getState();

  function resetCarToRoad() {
    const nearestDist = track.getNearestDistance(car.position);
    placeCarAtDistance(car, track, nearestDist);
    snapCamera(cameras, car);
    lapTimer.syncPosition(car.position);
  }

  const input = createInputController({
    onToggleCamera: () => toggleCameraMode(cameras, car),
    onToggleMinimap: () => hud.toggleMinimap(),
    onToggleDebug: () => hud.toggleDebug(),
    onToggleRacingLineMode: () => racingLine.toggleMode(),
    onToggleSettings: () => settings.toggle(),
    onResetCar: resetCarToRoad,
    isPaused: () => settings.isOpen(),
  });

  window.addEventListener('resize', () => {
    cameras.camera.aspect = window.innerWidth / window.innerHeight;
    cameras.camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const fixedStep = CONFIG.simulation.fixedStepSeconds;
  let accumulator = 0;
  let lastTime = performance.now();

  function frame(now) {
    const frameDelta = Math.min(
      (now - lastTime) / 1000,
      CONFIG.simulation.maxFrameDeltaSeconds
    );
    lastTime = now;

    if (!settings.isOpen()) {
      accumulator += frameDelta;

      const inputState = input.state;
      // Step physics in fixed chunks so driving behaves identically at any FPS
      while (accumulator >= fixedStep) {
        updateCar(car, inputState, fixedStep, track);
        latestLapState = lapTimer.update(car.position, car.speed, fixedStep);
        accumulator -= fixedStep;
      }

      const alpha = accumulator / fixedStep;
      syncCarMesh(car, alpha);
      updateCamera(cameras, car, frameDelta);
    } else {
      accumulator = 0;
    }

    const currentSettings = settings.get();
    racingLine.update(car, {
      enabled: currentSettings.racingLineEnabled,
      style: currentSettings.racingLineStyle,
      opacity: currentSettings.racingLineOpacity,
      lengthMeters: currentSettings.racingLineLength,
      arrowSpacing: currentSettings.arrowSpacing,
    });
    const lineDebug = hud.isDebugVisible()
      ? {
          offsetMeters: racingLine.getOffsetAt(track.getNearestDistance(car.position)),
          mode: racingLine.getMode(),
        }
      : null;
    hud.update(car.speed, car, latestLapState, lineDebug);

    // Keep the sun shadow box centered on the car as it drives across the world
    sunLight.position.set(
      car.mesh.position.x + 30,
      50,
      car.mesh.position.z + 20
    );
    sunLight.target.position.copy(car.mesh.position);

    renderer.render(scene, cameras.camera);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

startGame();
