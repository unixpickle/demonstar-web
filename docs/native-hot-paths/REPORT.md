# Native hot paths and one-click start — December 8, 2026

Baseline: previous release 4a7a5a594fae03d6293dd03ddeece7424b0787c4.

## Changes

- Translate the complete special-effect sparse sprite walker (0x4145b0) to JavaScript, including clipping, blend/remap/shade/fill modes, and palette-span dispatch. Previously the x86 dispatcher was entered for each row and span. Add the remaining source-palette remap span (0x413f90).
- Translate actor movement (0x41e450): preserve the game's angle tables, arithmetic order and double/integer coordinates while eliminating repeated x87 decoding and temporary floating-point buffers.
- The large opening Start game button initializes the runtime and queues the original single-player command at a completed-frame boundary. Loading text leads into the visible mission introduction. Controls become available when the player is active. The toolbar action is now New game.

## Measurement

Node v24.22.3, Linux x64 / AMD EPYC 9V74, @napi-rs/canvas. Deterministic input and clock; fixed RNG seed; test-only invulnerability to reach the first boss. Three paired runs alternate implementation order. Timed regions include update/render work and exclude original frame pacing, hashing and profiler overhead. These are host CPU measurements, not phone FPS or touch latency.

| Scene | Previous mean CPU/frame | New mean CPU/frame | Reduction | Previous mean run p95 | New mean run p95 |
|---|---:|---:|---:|---:|---:|
| Ordinary combat, 240 frames | 2.799 ms | 2.203 ms | 21.3% | 5.063 ms | 3.937 ms |
| First 60 boss-death frames | 3.544 ms | 2.716 ms | 23.4% | — | — |
| Boss death + completion overlay, 240 frames | 4.211 ms | 3.255 ms | 22.7% | 6.163 ms | 4.643 ms |

Fresh CPU profiles identified the effect row walker and actor movement as repeated emulated work. A separate one-run combat ablation measured 2.727 ms for the previous release, 2.831 ms with the old effect walker restored, 2.049 ms with old actor movement restored, and 2.141 ms with both new routines. The sprite walker explains the main frame-level gain. The motion contribution is below this one-run measurement's noise; do not add the ablation differences together.

An isolated 20,000-call movement benchmark, four rounds alternating order, averaged 8.335 microseconds/call for x86 versus 2.219 for native JS (3.76x). This includes common callback overhead and is not a whole-game speedup.

## Correctness

- 1,440 paired framebuffer hashes and enemy/effect/player state hashes match the previous release exactly across the combat and boss comparisons. The boss dies at frame 6,169 in every run.
- 7,380 effect-sprite fixtures cover four modes, callback reuse, invalid blend strengths, sparse/empty rows, all clipping edges, offscreen cases, framebuffer guards, return values and persistent rendering globals. The oracle executes the original wrapper and original remap/shade/fill spans; it retains the previous release's validated blend primitive.
- 350 actor-motion comparisons check exact double and integer coordinate bytes plus return registers, including negative and large speeds, signed zero, NaN and infinity.
- 160 existing shade/fill fixtures and the mobile control suite pass.
- A real-clock startup integration test reaches live gameplay from one start request, without a second click or Escape. No fake clock or invulnerability is used for this test.
- The 113-second smoke test renders 2,984 frames and exercises all six stages via the original Warp commands, with audio enabled and no runtime crash. This is not an uninterrupted full playthrough.

## Reproduce

Create a separate checkout of the baseline commit and install dependencies. Then run:

```sh
BASELINE_DIR=/absolute/baseline SCENE=combat npm run bench:boss
BASELINE_DIR=/absolute/baseline SCENE=boss npm run bench:boss
BASELINE_DIR=/absolute/baseline SCENE=combat MODES=baseline,x86-effects,x86-motion,optimized REPEATS=1 npm run bench:boss
npm run test:effects
npm run test:motion
BENCH=1 npm run test:motion
npm run test:start
npm run test:boss-spans
npm run test:controls
EXTENDED=1 AUDIO=1 npm test
```

Machine-readable summary data are included beside this report. Benchmark scripts write hashes and per-frame samples to test-output (untracked).
