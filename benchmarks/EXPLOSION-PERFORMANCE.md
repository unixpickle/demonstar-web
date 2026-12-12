# Explosion performance experiment — December 8, 2026

The largest measured hotspot was the original sparse sprite renderer at
`0x414380`. Replacing its translated x86 run-copy loop with direct JavaScript
bulk copies reduced median frame CPU time from **11.01 to 4.12 ms (62.6%)**.
The median per-run p95 fell from **15.49 to 7.95 ms (48.7%)**. The baseline uses **2.68 times as much CPU time per frame** in this scene.

## Ablations

Values are medians of three independent process runs. Each run measures 300
frames after warmup; runs are sequential, with order reversed on alternate
rounds. Ablations remove one component from the old-renderer baseline.
Savings overlap and must not be added together.

| Configuration | Mean CPU ms/frame | p95 CPU ms/frame |
|---|---:|---:|
| Baseline: everything enabled | 11.01 | 15.49 |
| Canvas presentation disabled | 9.45 | 12.34 |
| Effect drawing disabled; simulation retained | 5.20 | 8.24 |
| Sparse sprite drawing disabled | 3.59 | 6.48 |
| Palette blend spans disabled | 10.84 | 14.68 |
| Host audio bridge disabled | 10.74 | 13.63 |
| Opaque bitmap drawing disabled | 10.93 | 15.36 |
| Optimized: everything enabled | 4.12 | 7.95 |

The effect-drawing ablation removes most of the sprite-rendering load. The
shared sprite renderer is the larger opportunity because it also draws ships,
bullets and other objects. Audio/blending changes are small relative to run
variation here; this does not measure a browser's native audio mixer cost.

## Reproduce

```sh
npm ci
npm run test:sprites
npm run bench:explosions
# Faster before/after-only comparison:
MODES=none,optimized REPEATS=3 npm run bench:explosions
```

`tests/explosion-benchmark.mjs` boots the actual executable and assets, seeds its
random generator, uses a fixed 35 ms guest-clock step, starts a player, holds
fire, and issues three bomb presses. From frame 300 it injects eight original
animated explosions (types 3/8, via the original effect spawn routine) every
eight frames at deterministic on-screen positions. Each run injects 352 effects
including warmup. It measures game update/render from `0x41ab30` through
`0x41ad9e`, excluding original frame pacing, instrumentation and test injection.

CPU time is process user+system time. Frame hashes and screenshots are collected
outside the timed region. `test-output/benchmark-<mode>-<round>.json` contains
per-frame samples, gameplay traces and SHA-256 framebuffer hashes; the compact
run summaries are retained in `explosion-results.json` beside this report.

## Correctness

- Every optimized framebuffer hash matched the baseline over all 300 measured
  frames in each of three runs (900 comparisons).
- All ablations retained the checked RNG, player X/Y, player-active and game-mode
  traces. These are selected state checks, not a full guest-memory comparison.
- 820 fixture comparisons check pixels, framebuffer guard bytes and return
  values directly against the original translated x86 draw routine: empty rows,
  multiple runs, transparency, each screen edge and fully off-screen sprites.
- The renderer retains every effect and original animation. It does not reduce
  resolution, particle count or update frequency.

## Limits

Measured in Node v24.22.3 on Linux x64 / AMD EPYC 9V74, using @napi-rs/canvas
and the test Web Audio lifecycle model. These are CPU-work measurements, not
physical-phone FPS or touch latency. Browser compositing/GPU presentation,
actual Web Audio mixing, music decoding, device throttling and OS scheduling
can differ. The controlled explosion grid is a reproducible stress workload,
not a claim to reproduce the precise scene from the reported slowdown. The
game's original frame-rate cap still applies.
