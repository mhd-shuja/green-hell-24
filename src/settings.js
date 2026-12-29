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
  const racingLineStyleSelect = document.getElementById('setting-line-style');
  const racingLineOpacityInput = document.getElementById('setting-line-opacity');
  const racingLineOpacityValue = document.getElementById('setting-line-opacity-value');
  const racingLineLengthInput = document.getElementById('setting-line-length');
  const racingLineLengthValue = document.getElementById('setting-line-length-value');
  const arrowSpacingInput = document.getElementById('setting-arrow-spacing');
  const arrowSpacingValue = document.getElementById('setting-arrow-spacing-value');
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

  racingLineStyleSelect.addEventListener('change', () => {
    state.racingLineStyle =
      racingLineStyleSelect.value === 'ribbon' ? 'ribbon' : 'arrows';
    syncArrowSpacingEnabled();
    saveSettings(cfg, state);
  });

  racingLineOpacityInput.addEventListener('input', () => {
    const pct = Number(racingLineOpacityInput.value);
    state.racingLineOpacity = pct / 100;
    racingLineOpacityValue.textContent = `${pct}%`;
    saveSettings(cfg, state);
  });

  racingLineLengthInput.addEventListener('input', () => {
    state.racingLineLength = Number(racingLineLengthInput.value);
    racingLineLengthValue.textContent = `${state.racingLineLength} m`;
    saveSettings(cfg, state);
  });

  arrowSpacingInput.addEventListener('input', () => {
    state.arrowSpacing = Number(arrowSpacingInput.value);
    arrowSpacingValue.textContent = `${state.arrowSpacing} m`;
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

  function syncArrowSpacingEnabled() {
    arrowSpacingInput.disabled = state.racingLineStyle === 'ribbon';
  }

  function syncControlsFromState() {
    const rlCfg = CONFIG.racingLine;
    racingLineToggle.checked = state.racingLineEnabled;
    racingLineStyleSelect.value = state.racingLineStyle;

    const opacityPct = Math.round(state.racingLineOpacity * 100);
    racingLineOpacityInput.min = String(Math.round(rlCfg.arrowMinOpacity * 100));
    racingLineOpacityInput.max = String(Math.round(rlCfg.arrowMaxOpacity * 100));
    racingLineOpacityInput.value = String(opacityPct);
    racingLineOpacityValue.textContent = `${opacityPct}%`;

    racingLineLengthInput.min = String(rlCfg.minLengthMeters);
    racingLineLengthInput.max = String(rlCfg.maxLengthMeters);
    racingLineLengthInput.step = String(rlCfg.lengthStepMeters);
    racingLineLengthInput.value = String(state.racingLineLength);
    racingLineLengthValue.textContent = `${state.racingLineLength} m`;

    arrowSpacingInput.min = String(rlCfg.minArrowSpacing);
    arrowSpacingInput.max = String(rlCfg.maxArrowSpacing);
    arrowSpacingInput.step = String(rlCfg.arrowSpacingStep);
    arrowSpacingInput.value = String(state.arrowSpacing);
    arrowSpacingValue.textContent = `${state.arrowSpacing} m`;
    syncArrowSpacingEnabled();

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
  const rlCfg = CONFIG.racingLine;
  const defaults = { ...cfg.defaults };
  try {
    const raw = window.localStorage.getItem(cfg.storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);

    if (typeof parsed.racingLineEnabled === 'boolean') {
      defaults.racingLineEnabled = parsed.racingLineEnabled;
    }
    if (parsed.racingLineStyle === 'arrows' || parsed.racingLineStyle === 'ribbon') {
      defaults.racingLineStyle = parsed.racingLineStyle;
    }
    if (
      typeof parsed.racingLineOpacity === 'number' &&
      Number.isFinite(parsed.racingLineOpacity)
    ) {
      defaults.racingLineOpacity = Math.min(
        rlCfg.arrowMaxOpacity,
        Math.max(rlCfg.arrowMinOpacity, parsed.racingLineOpacity)
      );
    }
    if (
      typeof parsed.racingLineLength === 'number' &&
      Number.isFinite(parsed.racingLineLength)
    ) {
      defaults.racingLineLength = Math.min(
        rlCfg.maxLengthMeters,
        Math.max(rlCfg.minLengthMeters, parsed.racingLineLength)
      );
    }
    if (typeof parsed.arrowSpacing === 'number' && Number.isFinite(parsed.arrowSpacing)) {
      defaults.arrowSpacing = Math.min(
        rlCfg.maxArrowSpacing,
        Math.max(rlCfg.minArrowSpacing, parsed.arrowSpacing)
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
