import { CONFIG } from './config.js';

/**
 * Controls the HUD overlays: top-left speed readout (km/h) and toggleable minimap.
 */
export function createHud(track) {
  const speedElement = document.getElementById('speed-value');
  const minimapContainer = document.getElementById('minimap-panel');
  const minimapCanvas = document.getElementById('minimap-canvas');

  let lastDisplayedSpeed = -1;
  let minimapVisible = CONFIG.minimap.visibleByDefault;

  const minimapState = setupMinimap(minimapCanvas, track);
  minimapContainer.hidden = !minimapVisible;

  return {
    toggleMinimap() {
      minimapVisible = !minimapVisible;
      minimapContainer.hidden = !minimapVisible;
    },

    update(speedMs, car) {
      const speedKmh = Math.round(Math.abs(speedMs) * 3.6);
      // Skip DOM updates when the integer readout hasn't changed
      if (speedKmh !== lastDisplayedSpeed) {
        speedElement.textContent = String(speedKmh);
        lastDisplayedSpeed = speedKmh;
      }

      if (minimapVisible && minimapState && car) {
        drawMinimap(minimapState, car);
      }
    },
  };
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
