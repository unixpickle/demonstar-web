# DemonStar 4.04 — JavaScript browser port

This project runs the original **DemonStar 4.04 shareware** supplied in `demonshr.exe` in a browser. It uses the actual game logic and original assets, not a newly designed imitation.

The implementation is an **ahead-of-time x86-to-JavaScript binary translation**, supported by a JavaScript x86 interpreter for remaining instructions and a Win32 compatibility layer. It is not a hand-reconstructed high-level source tree. No Windows installation, Wine, native game process, or WebAssembly is required at runtime.

## Run from source

Use Node.js 22.12+ or 24+ and npm from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. **Start game** begins on level 1. **Choose level** opens six thumbnails captured at the start of each mission. Select a thumbnail to launch that level. The full 400 × 400 playfield stays visible as you move across the arena.

- Arrows: move. WASD also maps to arrows.
- Ctrl or Z: fire. Space, Alt or X: bomb.
- Escape / Menu: original game menu. Arrows and Enter select menu items.
- P / Pause: pause. Browser Fullscreen enlarges the game without changing its native video mode.
- Touch controls: hold the playing screen to fly toward your finger with a gap below the ship; drag to change the destination and release to stop. Or drag the joystick on the right from its center; it supports diagonals with immediate input. The latest movement control takes over. On the left are Pause/Resume and a large Bomb button. Shooting is automatic during gameplay and resumes after menus, pausing, or returning to the app. Controls occupy their own space below the game in portrait and beside it on short landscape screens.
- Sound toggles browser audio. Native file saves and registry settings use this browser's local storage.

A desktop keyboard is recommended. Touch controls are provided but have not been tested on physical phones.

Screen steering uses both ordinary and raw pointer updates where supported, accounts for letterboxing, and moves at the original four-pixel per-axis speed limit. The ship stops with a full ship-height gap between its bottom edge and your finger, keeping it visible above your touch. The joystick uses the original digital arrow controls, with a six-pixel neutral zone and no smoothing. The game yields its main-thread compute work about every 6 ms (checked every 128 translated blocks), continuing without an extra animation-frame wait unless it has drawn. This gives input events more opportunities to run while preserving the original game clock.

## Build and deploy

```sh
npm run build
python3 serve.py
```

The Python helper serves `dist/` at **http://localhost:8000**. Upload the contents of `dist/` to a static HTTP server. Relative asset paths support hosting at the root or in a subdirectory such as `/apps/demon/`.

The repository tracks the generated translation and rendered music, so npm alone can build the site. To regenerate the translation after editing `tools/lift_x86.py`, run these commands in a Python environment from the repository root.

```sh
python3 -m pip install capstone==5.0.6 pefile==2024.8.26
python3 tools/lift_x86.py
npm run build
```

The translator applies the fixed camera, widened window and centered launch sequence at specific instruction addresses. `src/viewport.ts` defines the geometry. `src/generated/lift-report.json` lists the affected blocks. The interpreter comparison skips those blocks because the original executable draws a different viewport.

## Verification

```sh
npm test
npm run test:verify
npm run test:controls
npm run test:start
LEVEL=6 npm run test:start
node tests/integrity.mjs
TOUCH=1 npm test
npm run test:extended
```

Run `tools/explosion-replay.js` as a Chrome DevTools snippet after starting a fresh game on level 1. It checks 120 frames against the previous browser build, including indexed pixels and displayed RGBA pixels. Reload the page to resume normal play.

For a scheduling comparison, run `LATENCY=1 RESPONSIVE=0 node --import tsx tests/gameplay.mjs`, then `LATENCY=1 node --import tsx tests/gameplay.mjs`. In one 37-second local run per mode, the 95th-percentile compute task fell from 16.5 to 8.0 ms, the longest from 70.0 to 20.8 ms, and rendered frames increased from 872 to 967. Timer-delay p95 changed only slightly (12.7 to 12.0 ms). These are Node/canvas scheduling measurements, not physical-phone touch-to-display latency.

The canvas-based integration test boots the original executable, starts a player, closes the initial menu, holds fire, moves right, and captures screenshots in `test-output/`. The extended test uses the game's existing Warp commands to load stages 2–6. It runs for about 113 seconds.

`test:verify` checks each newly reached supported basic block against the original x86 interpreter, comparing registers, flags, next instruction address, and written memory. Each run reports how many blocks and instructions it exercised. It does not substitute for a full playthrough or compare against video from a Windows installation.

## Structure

- `index.html`, `src/style.css` and `src/main.ts` define the browser UI and connect the game to its controls.
- `src/start-game.ts` maps the level picker to native menu commands. The screenshots live in `public/assets/levels/`.
- `src/effect-sprite.ts` and `src/sparse-sprite.ts` render palette effects and opaque sprite runs.
- `src/generated/game-code.js`: static JavaScript translated from the executable; readable addresses identify original basic blocks.
- `tools/lift_x86.py`: reproducible translator (`pip install capstone pefile`).
- `src/demonstar-compat.ts`: DirectInput, ABI corrections, scheduling, and hand-translated hot routines.
- `src/lib/emu/`: JavaScript CPU, PE loader, and Windows API implementation based on RetroTick.
- `src/lib/emu/win32/dsound.ts`: browser Web Audio implementation of DirectSound PCM buffers.
- `src/music.ts`: original music requests mapped to rendered versions of the original MIDI scores.
- `src/input.ts`, `src/dialogs.ts`, `src/persistence.ts`: browser input, native dialog controls, and storage.
- `tools/render_music.py`: original MIDI score rendering via FluidSynth and ffmpeg.
- `public/game/`: unmodified files extracted from the uploaded installer.
- `REVERSE_ENGINEERING.md`: recovered formats, addresses, and implementation notes.

## Scope and remaining limits

The uploaded installer supplies the shareware content, including six stage records. The registered 18-stage campaign is not present and has not been recreated or unlocked. Legacy DirectPlay networking and force-feedback hardware are unavailable. Local two-player code is retained but was not validated in this run. Native options dialogs have HTML control bridges; every setting and historical display mode has not been exhaustively tested. The Windows `.HLP` viewer is not implemented; the original help file is included and browser controls are documented above.

Music uses the original scores rendered with a General MIDI soundfont, so instrument timbres may differ from a particular 1990s sound card. Sound effects use the original PCM data through Web Audio. Performance depends on browser and device. The original game uses a roughly 35 ms frame interval; the test environment typically achieved about 23–28 frames per second in exercised scenes.

## Provenance

The game, executable, artwork, maps, music, and effects are Mountain King Studios' material from the user-supplied installer. Their original `public/game/readme.txt` is included. No license to the game's content is created by this port.

The compatibility runtime is derived from [RetroTick](https://github.com/lqs/retrotick), under CC0; see `public/RETROTICK-LICENSE`. Browser-specific modifications and the translator are supplied in this project. Rendered music uses TimGM6mb (Tim Brechbill / David Bolton); see `public/TIMGM-ATTRIBUTION.txt` for the soundfont's provenance. The soundfont itself is not bundled.

### Sustained-play audio check

`npm run test:graphics` checks that disposable drawing contexts release their owned resources while preserving caller bitmaps. `npm run test:render` checks reusable frame buffers, fresh pixel uploads, palette updates and resizing. `npm run test:sound` stresses sound completion, interruption, looping, duplicate buffers and PCM cache invalidation. `npm run test:soak` runs four minutes with a Web Audio lifecycle model, enters level two, and checks that rendering continues and only playing effects retain connected audio nodes. This is an automated runtime check, not a physical-phone browser test.

Finished, stopped and restarted effects disconnect their complete audio graph. Unchanged PCM samples are decoded once and reused; locking/unlocking a shared sound buffer invalidates the cache.

The DIB renderer reuses the RGBA frame buffer while re-reading current game pixels and palette each frame, reducing allocation pressure during longer sessions.

Compatible drawing contexts now release their private placeholder bitmap and working canvas when deleted. The game creates one per frame; the sustained-play test asserts that graphics handles remain bounded.

A bounded pool reuses temporary drawing surfaces across frames to avoid repeatedly creating native canvas contexts.

### Explosion performance benchmark

`npm run bench:explosions` runs three sequential repetitions of a deterministic
300-frame stress scene, with rendering components separately disabled. It compares
an unmodified sprite-renderer baseline with the optimized renderer and rejects
changed gameplay traces or any changed framebuffer hash in the optimized run.
`npm run test:sprites` compares sparse-sprite pixels and return values with the
original translated x86 across 820 clipping/transparency fixtures.

The sparse renderer now copies encoded opaque pixel runs directly in JavaScript.
This preserves the original sprites, palette, transparency and effect count while
removing repeated x86 dispatch from the hottest drawing loop. See
`benchmarks/EXPLOSION-PERFORMANCE.md` for measurements and test limitations.

### Boss-death and ordinary-gameplay profiling

`npm run test:boss-spans` compares the palette-shading and solid-fill fast paths
with the original x86 implementation. The frame-buffer tests also compare the
complete indexed-to-RGBA output across palettes, orientations, padding and sizes.

The boss benchmark plays through the actual first stage with deterministic
inputs and test-only player invulnerability, then measures the real boss death
and following 240 frames. `SCENE=combat` measures a 240-frame combat window.
Both retain pixel hashes and hashes of enemy/effect/particle/player memory.
Use a separate previous-release checkout for the performance baseline; see
`benchmarks/BOSS-AND-GAMEPLAY-PERFORMANCE.md` for reproduction and results.
