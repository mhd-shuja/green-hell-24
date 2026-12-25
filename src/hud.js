import { CONFIG } from './config.js';

/**
 * Formats a duration in seconds as m:ss.mmm (e.g. 1:04.285).
 */
export function formatLapTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return '--:--.---';
  }
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const minutes = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${minutes}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Formats a signed delta in seconds as +m:ss.mmm or -m:ss.mmm.
 */
export function formatDeltaTime(deltaSeconds) {
  if (
    deltaSeconds === null ||
    deltaSeconds === undefined ||
    !Number.isFinite(deltaSeconds)
  ) {
    return '--:--.---';
  }
  const sign = deltaSeconds < 0 ? '-' : '+';
  return `${sign}${formatLapTime(Math.abs(deltaSeconds))}`;
}

/**
 * Controls the HUD overlays: speed readout, lap timing panel, and toggleable minimap.
 */
export function createHud(track) {
  const speedElement = document.getElementById('speed-value');
  const lapNumberElement = document.getElementById('lap-number');
  const lapCurrentElement = document.getElementById('lap-current');
  const lapDeltaElement = document.getElementById('lap-delta');
  const lapLastElement = document.getElementById('lap-last');
  const lapBestElement = document.getElementById('lap-best');
  const minimapContainer = document.getElementById('minimap-panel');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const debugPanel = document.getElementById('debug-panel');
  const debugSpeedElement = document.getElementById('debug-speed');
  const debugSlipElement = document.getElementById('debug-slip');
  const debugLatGElement = document.getElementById('debug-lat-g');
  const debugLongGElement = document.getElementById('debug-long-g');
  const debugGripUseElement = document.getElementById('debug-grip-use');
  const debugSurfaceElement = document.getElementById('debug-surface');
  const debugGripElement = document.getElementById('debug-grip');

  let lastDisplayedSpeed = -1;
  let lastLapNumber = -1;
  let lastLapTimeValue = null;
  let bestLapTimeValue = null;
  let minimapVisible = CONFIG.minimap.visibleByDefault;
  let debugVisible = false;

  const minimapState = setupMinimap(minimapCanvas, track);
  minimapContainer.hidden = !minimapVisible;
  debugPanel.hidden = !debugVisible;

  return {
    toggleMinimap() {
      minimapVisible = !minimapVisible;
      minimapContainer.hidden = !minimapVisible;
    },

    toggleDebug() {
      debugVisible = !debugVisible;
      debugPanel.hidden = !debugVisible;
    },

    update(speedMs, car, lapState) {
      const speedKmh = Math.round(Math.abs(speedMs) * 3.6);
      // Skip DOM updates when the integer readout hasn't changed
      if (speedKmh !== lastDisplayedSpeed) {
        speedElement.textContent = String(speedKmh);
        lastDisplayedSpeed = speedKmh;
      }

      if (lapState) {
        updateTimingElements(lapState);
      }

      if (debugVisible && car) {
        updateDebugElements(car);
      }

      if (minimapVisible && minimapState && car) {
        drawMinimap(minimapState, car);
      }
    },
  };

  function updateDebugElements(car) {
    const exactKmh = (Math.abs(car.speed) * 3.6).toFixed(1);
    debugSpeedElement.textContent = `${exactKmh} km/h`;
    debugSlipElement.textContent = `${car.slipAngleDeg.toFixed(1)}°`;
    debugLatGElement.textContent = `${car.lateralG.toFixed(2)} g`;
    debugLongGElement.textContent = `${car.longitudinalG.toFixed(2)} g`;
    debugGripUseElement.textContent = `${car.gripUsagePct}%`;
    debugSurfaceElement.textContent = car.surface;
    debugSurfaceElement.className = `timing-value surface-${car.surface}`;
    debugGripElement.textContent = car.gripMultiplier.toFixed(2);
  }

  function updateTimingElements(lapState) {
    if (lapState.lapNumber !== lastLapNumber) {
      lapNumberElement.textContent = String(lapState.lapNumber);
      lastLapNumber = lapState.lapNumber;
    }

    lapCurrentElement.textContent = formatLapTime(lapState.currentLapTime);

    if (lapState.lastLapTime !== lastLapTimeValue) {
      lapLastElement.textContent = formatLapTime(lapState.lastLapTime);
      lastLapTimeValue = lapState.lastLapTime;
    }

    if (lapState.bestLapTime !== bestLapTimeValue) {
      lapBestElement.textContent = formatLapTime(lapState.bestLapTime);
      bestLapTimeValue = lapState.bestLapTime;
    }

    if (lapState.deltaSeconds === null) {
      lapDeltaElement.textContent = '--:--.---';
      lapDeltaElement.className = 'timing-value delta-neutral';
    } else {
      lapDeltaElement.textContent = formatDeltaTime(lapState.deltaSeconds);
      if (lapState.deltaSeconds < -0.0005) {
        lapDeltaElement.className = 'timing-value delta-ahead';
      } else if (lapState.deltaSeconds > 0.0005) {
        lapDeltaElement.className = 'timing-value delta-behind';
      } else {
        lapDeltaElement.className = 'timing-value delta-neutral';
      }
    }
  }
}

function setupMinimap(canvas, track) {
  if (!canvas || !track) {
    return null;
  }

  const size = CONFIG.minimap.size;
  const padding = CONFIG.minimap.padding;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Compute world-space bounding box of the circuit so it fits centered in the square
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const s of track.samples) {
    if (s.point.x < minX) minX = s.point.x;
    if (s.point.x > maxX) maxX = s.point.x;
    if (s.point.z < minZ) minZ = s.point.z;
    if (s.point.z > maxZ) maxZ = s.point.z;
  }

  const worldWidth = Math.max(maxX - minX, 1);
  const worldHeight = Math.max(maxZ - minZ, 1);
  const drawSize = size - padding * 2;
  const scale = Math.min(drawSize / worldWidth, drawSize / worldHeight);
  const offsetX = (size - worldWidth * scale) * 0.5 - minX * scale;
  const offsetY = (size - worldHeight * scale) * 0.5 - minZ * scale;

  function toMapCoords(x, z) {
    return {
      x: x * scale + offsetX,
      y: z * scale + offsetY,
    };
  }

  // Pre-render the static track loop onto an offscreen canvas for fast per-frame redraws
  const staticLayer = document.createElement('canvas');
  staticLayer.width = size;
  staticLayer.height = size;
  const staticCtx = staticLayer.getContext('2d');

  staticCtx.lineJoin = 'round';
  staticCtx.lineCap = 'round';
  staticCtx.beginPath();
  track.samples.forEach((s, index) => {
    const pt = toMapCoords(s.point.x, s.point.z);
    if (index === 0) {
      staticCtx.moveTo(pt.x, pt.y);
    } else {
      staticCtx.lineTo(pt.x, pt.y);
    }
  });
  staticCtx.closePath();

  staticCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  staticCtx.lineWidth = 7;
  staticCtx.stroke();

  staticCtx.strokeStyle = '#94a3b8';
  staticCtx.lineWidth = 3.5;
  staticCtx.stroke();

  // Draw a small tick mark across the start/finish line
  const startSample = track.samples[0];
  const startPt = toMapCoords(startSample.point.x, startSample.point.z);
  staticCtx.strokeStyle = '#22c55e';
  staticCtx.lineWidth = 3;
  staticCtx.beginPath();
  staticCtx.moveTo(
    startPt.x - startSample.right.x * 6,
    startPt.y - startSample.right.z * 6
  );
  staticCtx.lineTo(
    startPt.x + startSample.right.x * 6,
    startPt.y + startSample.right.z * 6
  );
  staticCtx.stroke();

  return { ctx, size, staticLayer, toMapCoords };
}

function drawMinimap(state, car) {
  const { ctx, size, staticLayer, toMapCoords } = state;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(staticLayer, 0, 0);

  const carPt = toMapCoords(car.position.x, car.position.z);
  const forwardX = -Math.sin(car.heading);
  const forwardZ = -Math.cos(car.heading);
  const angle = Math.atan2(forwardZ, forwardX);

  ctx.save();
  ctx.translate(carPt.x, carPt.y);
  ctx.rotate(angle);

  // Draw a bright directional triangle for the player's car
  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(7, 0);
  ctx.lineTo(-5, -4.5);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-5, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}
