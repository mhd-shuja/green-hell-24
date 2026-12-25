import { CONFIG } from './config.js';

const STORAGE_KEY = 'greenHell24.handlingTuning';

const TUNING_FIELDS = [
  { key: 'baseLateralG', label: 'Base Lateral (g)', min: 0.6, max: 3.0, step: 0.05, decimals: 2 },
  { key: 'downforceLateralG', label: 'DF Lateral (g)', min: 0, max: 2.5, step: 0.05, decimals: 2 },
  { key: 'baseBrakingG', label: 'Base Brake (g)', min: 0.6, max: 3.0, step: 0.05, decimals: 2 },
  { key: 'downforceBrakingG', label: 'DF Brake (g)', min: 0, max: 2.0, step: 0.05, decimals: 2 },
  { key: 'acceleration', label: 'Accel (m/s²)', min: 8, max: 35, step: 0.5, decimals: 1 },
  { key: 'steerRampUpRate', label: 'Steer Ramp (/s)', min: 1.5, max: 12, step: 0.25, decimals: 2 },
  { key: 'steerReturnRate', label: 'Steer Return (/s)', min: 2, max: 14, step: 0.25, decimals: 2 },
  { key: 'highSpeedSteerFactor', label: 'Hi-Spd Steer', min: 0.1, max: 0.8, step: 0.02, decimals: 2 },
  { key: 'brakeRampSeconds', label: 'Brake Ramp (s)', min: 0.02, max: 0.5, step: 0.01, decimals: 2 },
  { key: 'throttleRampSeconds', label: 'Throttle Ramp (s)', min: 0.02, max: 0.5, step: 0.01, decimals: 2 },
  { key: 'stabilityAssist', label: 'Stability Assist', min: 0, max: 1, step: 0.05, decimals: 2 },
  { key: 'trailBrakeMaxRearLoss', label: 'Trail-Brake Loss', min: 0, max: 0.3, step: 0.01, decimals: 2 },
  { key: 'peakSlipAngleDeg', label: 'Peak Slip (°)', min: 3, max: 16, step: 0.5, decimals: 1 },
  { key: 'minSlideGripFactor', label: 'Slide Grip Floor', min: 0.5, max: 1, step: 0.02, decimals: 2 },
  { key: 'surfaceGrip.grass', label: 'Grass Grip', min: 0.2, max: 1, step: 0.05, decimals: 2 },
  { key: 'grassDragDeceleration', label: 'Grass Drag', min: 2, max: 22, step: 0.5, decimals: 1 },
];

/**
 * Creates the live handling tuning panel (toggled with F4).
 * Applies slider edits directly to CONFIG.car and persists them in localStorage.
 */
export function createTuningPanel() {
  const panel = document.getElementById('tuning-panel');
  const list = document.getElementById('tuning-list');
  const copyButton = document.getElementById('tuning-copy');
  const resetButton = document.getElementById('tuning-reset');

  const defaults = captureDefaults();
  loadSavedValues();

  let visible = false;
  panel.hidden = true;

  const controls = [];

  for (const field of TUNING_FIELDS) {
    const row = document.createElement('label');
    row.className = 'tuning-row';

    const header = document.createElement('div');
    header.className = 'tuning-row-header';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = field.label;

    const valueSpan = document.createElement('span');
    valueSpan.className = 'tuning-val';

    header.append(nameSpan, valueSpan);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(field.min);
    slider.max = String(field.max);
    slider.step = String(field.step);

    const initialValue = getConfigValue(field.key);
    slider.value = String(initialValue);
    valueSpan.textContent = initialValue.toFixed(field.decimals);

    slider.addEventListener('input', () => {
      const nextValue = Number(slider.value);
      setConfigValue(field.key, nextValue);
      valueSpan.textContent = nextValue.toFixed(field.decimals);
      saveValues();
    });

    row.append(header, slider);
    list.appendChild(row);
    controls.push({ field, slider, valueSpan });
  }

  copyButton.addEventListener('click', async () => {
    const text = formatConfigSnippet();
    const copied = await copyToClipboard(text);
    const original = copyButton.textContent;
    copyButton.textContent = copied ? 'Copied!' : 'See console';
    if (!copied) {
      console.log(text);
    }
    setTimeout(() => {
      copyButton.textContent = original;
    }, 1500);
  });

  resetButton.addEventListener('click', () => {
    for (const { field, slider, valueSpan } of controls) {
      const defVal = defaults[field.key];
      setConfigValue(field.key, defVal);
      slider.value = String(defVal);
      valueSpan.textContent = defVal.toFixed(field.decimals);
    }
    clearSavedValues();
  });

  return {
    toggle() {
      visible = !visible;
      panel.hidden = !visible;
    },
    isVisible() {
      return visible;
    },
  };
}

function captureDefaults() {
  const snapshot = {};
  for (const field of TUNING_FIELDS) {
    snapshot[field.key] = getConfigValue(field.key);
  }
  return snapshot;
}

function getConfigValue(path) {
  const parts = path.split('.');
  let obj = CONFIG.car;
  for (let i = 0; i < parts.length - 1; i++) {
    obj = obj[parts[i]];
  }
  return obj[parts[parts.length - 1]];
}

function setConfigValue(path, value) {
  const parts = path.split('.');
  let obj = CONFIG.car;
  for (let i = 0; i < parts.length - 1; i++) {
    obj = obj[parts[i]];
  }
  obj[parts[parts.length - 1]] = value;
}

function loadSavedValues() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    for (const field of TUNING_FIELDS) {
      if (typeof saved[field.key] === 'number' && Number.isFinite(saved[field.key])) {
        setConfigValue(field.key, saved[field.key]);
      }
    }
  } catch {
    // Ignore invalid or blocked localStorage
  }
}

function saveValues() {
  try {
    const data = {};
    for (const field of TUNING_FIELDS) {
      data[field.key] = getConfigValue(field.key);
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

function clearSavedValues() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function formatConfigSnippet() {
  const c = CONFIG.car;
  return [
    `acceleration: ${c.acceleration},`,
    `steerRampUpRate: ${c.steerRampUpRate},`,
    `steerReturnRate: ${c.steerReturnRate},`,
    `highSpeedSteerFactor: ${c.highSpeedSteerFactor},`,
    `brakeRampSeconds: ${c.brakeRampSeconds},`,
    `throttleRampSeconds: ${c.throttleRampSeconds},`,
    `baseLateralG: ${c.baseLateralG},`,
    `downforceLateralG: ${c.downforceLateralG},`,
    `baseBrakingG: ${c.baseBrakingG},`,
    `downforceBrakingG: ${c.downforceBrakingG},`,
    `peakSlipAngleDeg: ${c.peakSlipAngleDeg},`,
    `minSlideGripFactor: ${c.minSlideGripFactor},`,
    `trailBrakeMaxRearLoss: ${c.trailBrakeMaxRearLoss},`,
    `stabilityAssist: ${c.stabilityAssist},`,
    `grassDragDeceleration: ${c.grassDragDeceleration},`,
    `surfaceGrip: { road: ${c.surfaceGrip.road}, curb: ${c.surfaceGrip.curb}, grass: ${c.surfaceGrip.grass} },`,
  ].join('\n');
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  return false;
}
