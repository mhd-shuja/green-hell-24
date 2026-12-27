import { CONFIG } from './config.js';

/**
 * Manages the Esc-toggled pause & settings overlay, persisting user choices
 * to localStorage so they survive page refreshes.
 */
export function createSettingsMenu({ onDefaultCameraChange, onResume } = {}) {
  const cfg = CONFIG.settings;
  const state = loadSettings(cfg);

  const overlay = document.getElementById('settings-overlay');
  const racingLineToggle = document.getElementById('setting-racing-line');
  const racingLineLengthInput = document.getElementById('setting-line-length');
  const racingLineLengthValue = document.getElementById('setting-line-length-value');
  const cameraDefaultSelect = document.getElementById('setting-camera-default');
  const masterVolumeInput = document.getElementById('setting-master-volume');
  const masterVolumeValue = document.getElementById('setting-master-volume-value');
  const resumeButton = document.getElementById('setting-resume');

  let open = false;
  overlay.hidden = true;

  syncControlsFromState();

  racingLineToggle.addEventListener('change', () => {
    state.racingLineEnabled = racingLineToggle.checked;
    saveSettings(cfg, state);
  });

  racingLineLengthInput.addEventListener('input', () => {
    state.racingLineLength = Number(racingLineLengthInput.value);
    racingLineLengthValue.textContent = `${state.racingLineLength} m`;
    saveSettings(cfg, state);
  });

  cameraDefaultSelect.addEventListener('change', () => {
    state.defaultCamera = cameraDefaultSelect.value === 'cockpit' ? 'cockpit' : 'chase';
    saveSettings(cfg, state);
    if (onDefaultCameraChange) {
      onDefaultCameraChange(state.defaultCamera);
    }
  });

  masterVolumeInput.addEventListener('input', () => {
    state.masterVolume = Number(masterVolumeInput.value);
    masterVolumeValue.textContent = `${state.masterVolume}%`;
    saveSettings(cfg, state);
  });

  resumeButton.addEventListener('click', () => {
    closeMenu();
  });

  function syncControlsFromState() {
    racingLineToggle.checked = state.racingLineEnabled;
    racingLineLengthInput.min = String(CONFIG.racingLine.minLengthMeters);
    racingLineLengthInput.max = String(CONFIG.racingLine.maxLengthMeters);
    racingLineLengthInput.step = String(CONFIG.racingLine.lengthStepMeters);
    racingLineLengthInput.value = String(state.racingLineLength);
    racingLineLengthValue.textContent = `${state.racingLineLength} m`;

    cameraDefaultSelect.value = state.defaultCamera;
    masterVolumeInput.value = String(state.masterVolume);
    masterVolumeValue.textContent = `${state.masterVolume}%`;
  }

  function openMenu() {
    open = true;
    overlay.hidden = false;
  }

  function closeMenu() {
    if (!open) return;
    open = false;
    overlay.hidden = true;
    if (onResume) {
      onResume();
    }
  }

  function toggleMenu() {
    if (open) {
      closeMenu();
    } else {
      openMenu();
    }
    return open;
  }

  return {
    open: openMenu,
    close: closeMenu,
    toggle: toggleMenu,
    isOpen: () => open,
    get: () => state,
  };
}

function loadSettings(cfg) {
  const defaults = { ...cfg.defaults };
  try {
    const raw = window.localStorage.getItem(cfg.storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);

    if (typeof parsed.racingLineEnabled === 'boolean') {
      defaults.racingLineEnabled = parsed.racingLineEnabled;
    }
    if (
      typeof parsed.racingLineLength === 'number' &&
      Number.isFinite(parsed.racingLineLength)
    ) {
      defaults.racingLineLength = Math.min(
        CONFIG.racingLine.maxLengthMeters,
        Math.max(CONFIG.racingLine.minLengthMeters, parsed.racingLineLength)
      );
    }
    if (parsed.defaultCamera === 'chase' || parsed.defaultCamera === 'cockpit') {
      defaults.defaultCamera = parsed.defaultCamera;
    }
    if (typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)) {
      defaults.masterVolume = Math.min(100, Math.max(0, parsed.masterVolume));
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return defaults;
}

function saveSettings(cfg, state) {
  try {
    window.localStorage.setItem(cfg.storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage errors in restricted environments
  }
}
