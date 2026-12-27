# GREEN HELL 24: NIGHT & RAIN: Project Bible

## What we're building
A browser-based 3D endurance racing game inspired by the Nürburgring
Nordschleife. A compressed 24-hour race (~25 real minutes) with a
day → dusk → night → dawn cycle and dynamic rain across the track.

## Tech rules
- Three.js + Vite, plain JavaScript (ES modules). No TypeScript, no heavy frameworks.
- No external art/model files at first: build everything from code
  (simple boxes, extruded shapes, procedural geometry) so the project
  stays self-contained. Pretty comes later.
- Keep each system in its own file under src/ (car, track, cameras,
  racingLine, tires, pitstop, weather, timeOfDay, ai, hud, settings).
- Code must be readable: short functions, comments explaining WHY.
- Put all tunable numbers (max speed, grip, wear rate, etc.) in
  src/config.js so I can tweak game feel without touching logic.

## The developer
I'm a beginner. Always explain what you changed in plain language, tell me
exactly how to test it, and never make huge rewrites without asking.
Work in small steps. After each step the game must still run.
For any task touching more than 2 files, show me a short plan first.

## Game design
- Track: closed loop defined by a spline of control points. Long straights,
  tight corner sequences, a few elevation changes (later).
- Driving: ARCADE-SIM physics. Satisfying, forgiving, not hardcore.
- Cameras: (1) cockpit view behind the steering wheel, (2) 3rd-person
  chase view above and behind the car. Switch with the C key.
- Tires: wear over distance and aggressive driving; grip drops as wear
  rises; compounds (soft/medium/wet) with different wear and wet grip.
- Pit stops: pit lane with a speed limit; a timed mini-game for tire
  change, fuel, and repair; limited "crew points" budget.
- Weather: rain cells appear at specific track sections, make the surface
  wet (less grip, depends on tire compound), and are visible on a radar
  widget showing the next few minutes.
- Time of day: sun position, sky color, fog, track lighting. At night,
  headlights are the main light and have limited range.
- Racing line (toggle in settings): a ribbon drawn on the track ahead of
  the car. RED where the player should brake, GREEN where they can be on
  throttle, with smooth blending (yellow/orange between). The color is
  computed from the car's CURRENT speed vs. the ideal speed for that
  section, so it updates live as you speed up or slow down.
- Controls: WASD/arrows, Space = handbrake, C = camera, P = pit request,
  Esc = settings. Gamepad support later.

## Current phase
(update this line as we progress)
Phases 1-6: DONE (drive, track, lap timing, cockpit + chase cameras, handling, racing line, settings).
Phase 7: not started