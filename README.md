# NEON RUSH: GRAVITY RACER

A 3D anti-gravity arcade racer. You drive inside a square "gravity tube" and can rotate gravity onto the floor, left wall, right wall or ceiling. One codebase runs in macOS browsers, on Android (Capacitor) and on mobile web.

Stack: React, TypeScript, Vite, Three.js, React Three Fiber, drei, Zustand, Howler, Tailwind, Capacitor. All art and audio are generated in code.

## Run on macOS

You need Node.js 18 or newer (`node -v` to check).

```bash
cd "Neon Rush"
npm install
npm run dev          # opens a local server, usually http://localhost:5173
```

Other commands:

```bash
npm run typecheck    # TypeScript check only
npm run build        # typecheck + production build into dist/
npm run preview      # serve the production build
npm test             # all headless test suites
npx tsx scripts/track-check.ts # track geometry report
```

## Android

There are three ways to play on Android. All of them use the same game code.

**1. APK built by GitHub (nothing to install on your computer).** Every push to `main` runs `.github/workflows/android.yml`. When it is green (Actions tab, a few minutes), the file is here:

`https://github.com/Sifat049/Neon-Rush/releases/download/android/NeonRush.apk`

Open that link on the phone, download, tap the file, allow "install unknown apps" for the browser, install.

**2. Install the website as an app.** Open https://sifat049.github.io/Neon-Rush/ in Chrome on the phone, menu (⋮) > **Add to Home screen** / **Install app**. It opens fullscreen in landscape. It needs internet for the first load.

**3. Build it on your Mac.** You need Android Studio (it installs the Android SDK and a JDK).

```bash
npm install
npm run apk      # web build + copy into the Android project + Gradle build
```

The APK is `android/app/build/outputs/apk/debug/app-debug.apk`. If Gradle cannot find Java or the SDK, run `npx cap open android` and use **Build > Build APK(s)** in Android Studio instead (Settings > Build Tools > Gradle > Gradle JDK: 17).

The APKs are signed with the shared test key `android/app/debug.keystore` (public, password `android`), so new versions install over old ones and keep the progress. For the Play Store make your own private key: **Build > Generate Signed App Bundle**.

App id: `com.neonrush.gravityracer`. Landscape only, system bars hidden, back button pauses the race, asks for the phone's highest refresh rate, vibrates on hits.

## Controls

| Key | Action |
| --- | --- |
| W / Up | Accelerate |
| S / Down | Brake |
| A / D or Left / Right | Steer |
| Space | Jump |
| Shift | Boost |
| Z / C / X / Ctrl | Drift |
| Q / E | Rotate gravity left / right |
| Esc or P | Pause |
| V | Camera: near / far / first person |
| Shift+R | Restart race |
| F | Fullscreen |

Bikes: hold DRIFT **without** steering for a wheelie.

On touch devices large on-screen buttons appear. Settings > Controls:
- **Touch steering:** buttons, slide stick (analog) or tilt the phone.
- **Auto gas:** on by default on touch devices; the GAS button disappears and BOOST moves under the thumb. BRAKE still works.
- Vibration, button size, opacity, position and left/right flip.

## Game contents

- Modes: Quick Race (3 AI), Time Trial, Gravity Challenge, Free Drive
- Tracks: Neon Tokyo, Sky District, Void Underground, Neon Wasteland (the last three unlock with credits)
- Cars: 5 cars, 8 paints, 4 upgrade types with 5 levels each
- Bikes: SPARK 150 (free), BOLT-9, TITAN CHOPPER, RAPTOR RR. When you ride a bike in a Quick Race, the rivals ride bikes too
- Progress (credits, XP, levels, unlocks, records, 21 achievements, daily missions) is saved in LocalStorage under `neonrush.save.v1`
- Quality presets LOW / MEDIUM / HIGH, 30 / 60 / max FPS, render scale

## Project layout

```
src/app        App shell, fullscreen helper
src/ui         All menus, HUD, touch controls, results
src/scenes     3D scenes (menu world, race world, post-processing)
src/game       core (race rules), physics, ai, tracks, vehicles, audio, effects
src/store      Zustand stores and save data
src/controls   Keyboard / touch / gamepad input
scripts        Headless tests and track reports
android        Capacitor Android project
```

## Version 2.0

**New**
- 3 new bikes, new model for the old one, all with a rider that leans into corners. Bikes are narrower, steer faster, can wheelie (charges boost) and lose more speed in a crash.
- Coins on every track (3 credits each, back every lap), near misses (boost), slipstream (more top speed behind a rival).
- Time Trial ghost: your best run drives along as a hologram, with the time gap in the HUD. Stored per track in LocalStorage.
- 3 daily missions, 6 new achievements.
- 3 cameras, slide stick, tilt steering, auto gas, vibration.
- Android: APK from GitHub Actions, app icon and splash screen, installable website.

**Smoother**
- Vehicle lean, yaw and pitch are smoothed on every drawn frame (before: 60 jumps per second); buttons ramp the steering instead of jumping to full lock; camera shake is a wobble instead of random jumps.
- The FPS cap draws every n-th screen refresh, so 60 FPS on a 90 Hz phone no longer stutters.
- Vehicles are merged meshes: 81 draw calls instead of 237 per frame in the same Quick Race.
- Shaders are compiled during the countdown.

**Fixed**
- 7 shaders did not compile (`#include` must be at the start of a line): particles, glow under the vehicles, ground, planet and core. The browser logged errors on every frame.
- Headlights and exhaust flames were on the wrong ends of the cars.
- On phones: the track list in Race Setup had no height, the main menu was cut off at the bottom, messages were not centred.
- Gradle 9.7.1 was set for Android Gradle Plugin 8.2.1; now 8.7.

## What was tested, and what was not

Actually run:
- `npm test`: 5 headless suites, 181 checks (gameplay, events, editor, sharing, version 2 features).
- `npm run build` (TypeScript strict + Vite).
- The game in Chrome with software rendering, at 844x390 and 800x360 with touch and 1280x720 with keyboard: all menus, all 4 tracks, Quick Race, Time Trial with ghost, Police, Stunt, Free Drive, the three cameras, slide stick, and tilt with simulated sensor data. No console errors.

NOT tested:
- The APK. The Android project is synced, but the machine used for this has no Android SDK, so the first Gradle build happens on GitHub or on your Mac.
- Real phones: frame rate, tilt with a real sensor, vibration, sound.
- Difficulty was tuned with bots, not by people.

## Known limitations

- No real-time shadows (glow and fog are used instead).
- Audio is synthesized, so it is simple compared with recorded music.
- No online multiplayer.
- The Banglish voice lines need the browser's speech engine. The Android app (WebView) does not have one, so there you only see the text.
- AI cars are tuned by simulation, not by human play-testing, so difficulty may need adjusting.

## Phase 4A: Event modes (Drift Challenge, Stunt Arena, Police Chase)

Pick them in **Play > Race Setup**. They work on every track (including editor tracks) and every weather.

- **Drift Challenge (90 s).** Hold DRIFT (Z/C/X/Ctrl) and steer. A chain's points grow with speed, the multiplier rises every 2 s (max x5), pink rings mark x2 drift zones, and a chain is banked 0.9 s after you stop drifting (or automatically after 10 s). Hitting an obstacle or falling loses the live chain. Banking chains quickly builds a combo bonus.
- **Stunt Arena (90 s).** No obstacles; magenta ramps launch you (some are on the walls, so switch gravity). In the air hold **steer = spin** and **brake = flip**, release near a full turn and land clean. Clean tricks chain a combo (max x4); an unfinished rotation is a "sloppy landing" worth a quarter of the points.
- **Police Chase (up to 150 s).** Three police cars chase you and get faster with heat. Being rammed from behind fills the arrest meter (BUSTED at 100%). Two drones lock on and fire an EMP: boost, jump or switch gravity during the warning to dodge it. Ram a cop from the side or ahead to damage it (3 hits = takedown, +500). Win by holding a green zone with no cop within 45 m for 2.5 s (ESCAPED) or surviving the 150 s (SURVIVED).
- Results show rewards (credits + XP), and a local top-5 leaderboard per event and track (saved in LocalStorage). Three new achievements were added.

Code: `src/game/events/events.ts` (rules), `src/scenes/EventLayer.tsx` (rings, ramps, drones), HUD panel in `src/ui/HUD.tsx`.

### Tests for the event modes
```bash
npx tsx scripts/events-test.ts   # 42 checks, headless
```
It covers scoring, chain loss, tricks, ramps, police AI, arrest meter, takedowns, drone EMP, escape and reward summaries on all three tracks.

Known limits of Phase 4A:
- Medal thresholds come from bot runs (a perfect non-stop bot), not from human play-testing. Police difficulty was only checked with bots: a plain autopilot gets busted in 15-30 s, a bot that boosts and drifts escapes on all three tracks.
- Police cars look like ordinary cars in blue/red paint with flashing particle lights, not a dedicated model.
- Treasure Hunt and Street Racing events, multiplayer events and the Phase 4 open-world/maps are not part of this step.

## Phase 4B: Track editor, sharing, maps, weather

**Maps (4):** Neon Tokyo (rain), Sky District (sunset), Void Underground (night), Neon Wasteland (sandstorm). Weather can be overridden in Race Setup.

**Track editor** (Main Menu → Track Editor): 11 piece types (straight, curve, sharp turn, loop, spiral, ramp, bridge, tunnel, wall ride, ceiling, platform). Add after the selected piece, rotate (mirror), move, copy, delete, checkpoint flag, undo/redo, top-down preview with an animated preview lap, style (colours, width, lighting, weather, fog, sky, decor, obstacles, environment), race settings (laps, AI, racers, start slot, time limit). Pieces always snap end to end; the track must close into a loop and is validated (self-crossing or unplayable layouts are rejected). **Test race** and **Solo lap** play it immediately and return you to the editor. Saved tracks (max 50) appear in Race Setup.

**Sharing:** every track has a unique ID. Export/import JSON (file or paste), or a share code (`NR1.…`, with checksum, works offline). Imported tracks are validated and previewed before you accept them, and get a fresh ID. Optional online sharing with your own server:

```
npx tsx server/share-server.ts        # PORT=8787, DATA_DIR=server/data
```
Then type the server address (e.g. `http://192.168.1.20:8787`) in the editor's Save · Share tab. The server validates every upload, limits size (64 KB) and rate (20/min/IP). To use it from the GitHub Pages site you need an https server (Pages is https; browsers block http calls from it).

**Tests:** `npx tsx scripts/editor-test.ts` (38), `scripts/share-test.ts` (11, real HTTP), `scripts/events-test.ts` (42), `scripts/sim-test.ts` (42). `npx tsc --noEmit` is clean and the production build succeeds.

### Not built (honest list)
- **Open-world connected city, free roam, districts, garages, world map, chunk streaming:** not built. The game is a track racer; this needs a different architecture.
- **Multiplayer (Colyseus), car meet lobby:** not built.
- **Treasure Hunt, Street Racing, Gravity Challenge events:** not built (Drift, Stunt, Police are).
- **Flying vehicles, holo ads:** not built.
- Medal and police difficulty was tuned with bots only. Please play-test and report problems.
