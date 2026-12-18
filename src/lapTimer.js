import { CONFIG } from './config.js';

/**
 * Tracks lap progress along the circuit using track.getNearestDistance,
 * enforces ordered checkpoints to block shortcuts, records best/last lap
 * times, and computes live delta vs. the best lap.
 */
export function createLapTimer(track, initialPosition) {
  const cfg = CONFIG.lapTimer;
  const totalLength = track.totalLength;
  const checkpointDistances = cfg.checkpointFractions.map((f) => f * totalLength);
  const bucketCount = cfg.deltaSampleCount;
  const maxForwardJump = totalLength * cfg.maxForwardStepFraction;

  let lapNumber = 1;
  let currentLapTime = 0;
  let lastLapTime = null;
  let bestLapTime = null;
  let deltaSeconds = null;
  let started = false;
  let nextCheckpointIndex = 0;
  let prevDistance = track.getNearestDistance(initialPosition);

  let currentProfile = createEmptyProfile(bucketCount);
  let bestProfile = null;

  function update(position, speedMs, dt) {
    const currDistance = track.getNearestDistance(position);

    if (!started) {
      if (Math.abs(speedMs) > cfg.startSpeedThresholdMs) {
        started = true;
      } else {
        prevDistance = currDistance;
        return getState(currDistance);
      }
    }

    currentLapTime += dt;
    const prevLapEndTime = currentLapTime - dt;
    const forwardDelta = (currDistance - prevDistance + totalLength) % totalLength;

    if (forwardDelta > 0 && forwardDelta <= maxForwardJump) {
      // Ignore pre-start-line area when the car backs behind distance 0 early in a lap
      const isBehindStartEarly =
        nextCheckpointIndex === 0 && currDistance > totalLength * 0.75;

      if (!isBehindStartEarly) {
        recordProfileSamples(
          currentProfile,
          bucketCount,
          totalLength,
          prevDistance,
          forwardDelta,
          prevLapEndTime,
          currentLapTime
        );
      }

      // Check ordered checkpoints (25%, 50%, 75%)
      while (nextCheckpointIndex < checkpointDistances.length) {
        const cpDist = checkpointDistances[nextCheckpointIndex];
        if (didCrossForward(prevDistance, forwardDelta, cpDist, totalLength)) {
          nextCheckpointIndex++;
        } else {
          break;
        }
      }

      // Start/finish line only counts a lap once all checkpoints were passed in order
      if (
        nextCheckpointIndex === checkpointDistances.length &&
        didCrossForward(prevDistance, forwardDelta, 0, totalLength)
      ) {
        const distToLine = (totalLength - prevDistance) % totalLength;
        const fraction = distToLine > 0 ? distToLine / forwardDelta : 1;
        const completedTime = prevLapEndTime + dt * fraction;

        lastLapTime = completedTime;
        if (bestLapTime === null || completedTime < bestLapTime) {
          bestLapTime = completedTime;
          bestProfile = finalizeProfile(currentProfile, bucketCount, completedTime);
        }

        lapNumber++;
        nextCheckpointIndex = 0;
        currentLapTime = dt * (1 - fraction);
        currentProfile = createEmptyProfile(bucketCount);
      }
    }

    deltaSeconds = computeDelta(
      bestProfile,
      bucketCount,
      totalLength,
      currDistance,
      currentLapTime,
      nextCheckpointIndex
    );

    prevDistance = currDistance;
    return getState(currDistance);
  }

  /**
   * Resets internal distance tracking after the player teleports back onto the road (R key)
   * without skipping checkpoints or falsely triggering a lap.
   */
  function syncPosition(position) {
    prevDistance = track.getNearestDistance(position);
  }

  function getState(distance = prevDistance) {
    return {
      lapNumber,
      currentLapTime,
      lastLapTime,
      bestLapTime,
      deltaSeconds,
      checkpointsCleared: nextCheckpointIndex,
      totalCheckpoints: checkpointDistances.length,
      progressFraction: distance / totalLength,
    };
  }

  return {
    update,
    syncPosition,
    getState,
  };
}

function didCrossForward(prevDistance, forwardDelta, targetDistance, totalLength) {
  const distToTarget = (targetDistance - prevDistance + totalLength) % totalLength;
  return distToTarget > 0 && distToTarget <= forwardDelta;
}

function createEmptyProfile(bucketCount) {
  const profile = new Array(bucketCount + 1).fill(null);
  profile[0] = 0;
  return profile;
}

function recordProfileSamples(
  profile,
  bucketCount,
  totalLength,
  prevDistance,
  forwardDelta,
  startTime,
  endTime
) {
  const bucketLength = totalLength / bucketCount;
  const maxSteps = Math.ceil(forwardDelta / bucketLength) + 1;
  const startBucket = Math.floor(prevDistance / bucketLength);

  for (let offset = 1; offset <= maxSteps; offset++) {
    const bucketIdx = (startBucket + offset) % bucketCount;
    const bucketDist = bucketIdx * bucketLength;
    const distFromPrev = (bucketDist - prevDistance + totalLength) % totalLength;
    if (distFromPrev > 0 && distFromPrev <= forwardDelta) {
      const t = distFromPrev / forwardDelta;
      if (profile[bucketIdx] === null) {
        profile[bucketIdx] = startTime + (endTime - startTime) * t;
      }
    }
  }
}

/**
 * Fills any skipped buckets linearly so delta lookups always interpolate smoothly.
 */
function finalizeProfile(rawProfile, bucketCount, totalLapTime) {
  const filled = rawProfile.slice();
  filled[0] = 0;
  filled[bucketCount] = totalLapTime;

  let lastValid = 0;
  for (let i = 1; i <= bucketCount; i++) {
    if (filled[i] !== null) {
      const gap = i - lastValid;
      if (gap > 1) {
        const startVal = filled[lastValid];
        const endVal = filled[i];
        for (let j = 1; j < gap; j++) {
          filled[lastValid + j] = startVal + ((endVal - startVal) * j) / gap;
        }
      }
      lastValid = i;
    }
  }
  return filled;
}

function computeDelta(
  bestProfile,
  bucketCount,
  totalLength,
  distance,
  currentLapTime,
  nextCheckpointIndex
) {
  if (!bestProfile) {
    return null;
  }

  // If the car reversed behind the start line on a fresh lap, clamp lookup to start
  if (nextCheckpointIndex === 0 && distance > totalLength * 0.75) {
    return currentLapTime;
  }

  const exactBucket = (distance / totalLength) * bucketCount;
  const i0 = Math.min(Math.floor(exactBucket), bucketCount - 1);
  const i1 = i0 + 1;
  const frac = exactBucket - i0;
  const bestAtDistance = bestProfile[i0] + (bestProfile[i1] - bestProfile[i0]) * frac;
  return currentLapTime - bestAtDistance;
}
