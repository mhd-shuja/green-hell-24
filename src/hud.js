/**
 * Controls the top-left HUD speed readout (km/h).
 */
export function createHud() {
  const speedElement = document.getElementById('speed-value');
  let lastDisplayedSpeed = -1;

  return {
    update(speedMs) {
      const speedKmh = Math.round(Math.abs(speedMs) * 3.6);
      // Skip DOM updates when the integer readout hasn't changed
      if (speedKmh !== lastDisplayedSpeed) {
        speedElement.textContent = String(speedKmh);
        lastDisplayedSpeed = speedKmh;
      }
    },
  };
}
