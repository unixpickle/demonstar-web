# Boss and gameplay performance — December 8, 2026

Compared with the previously deployed sparse-sprite optimization (source commit
`5b2056a859338ad801e34fee5bf2b2904c8969a2`). This pass preserves the original
artwork, effect counts, update frequency, movement and controls.

## Results

Times are CPU milliseconds per update/render frame, excluding frame pacing.
Each number is the median of three separate process runs. All runs are sequential,
with before/after order reversed on the middle repetition. Profiling is disabled
for these timing runs.

| Window | Before mean | After mean | CPU reduction | Before p95 | After p95 |
|---|---:|---:|---:|---:|---:|
| Ordinary combat (240 frames) | 3.23 ms | 2.56 ms | 20.6% | 5.34 ms | 4.78 ms |
| Boss burst (first 60 frames) | 3.94 ms | 2.89 ms | 26.7% | 7.11 ms | 4.13 ms |
| Boss death + completion screen (240 frames) | 5.46 ms | 3.90 ms | 28.6% | 7.94 ms | 5.71 ms |

The boss burst is a subset of the 240-frame boss sequence. The later frames
include the original mission-complete overlay, whose shading is also expensive;
separating these windows avoids presenting overlay savings as explosion savings.
The observed maximum frame times varied between runs; no worst-case stall bound
is claimed.

## Profile findings and changes

Sampling the real first-boss death revealed the palette-remapping loop at
`0x413f30` and the solid-mask fill at `0x4148a0`, in addition to common canvas
conversion. The first pass's opaque sparse-sprite fast path did not cover these
operations. Exploratory ablations disabled shading, solid filling and canvas
presentation individually before implementation; final numbers above compare
complete rendered games, with all effects enabled.

- Palette shading now directly remaps destination bytes, preserving the original
  lookup table, pixel order and incidental return value.
- Solid spans use a bulk byte fill, preserving the original color and register
  results instead of interpreting REP STOS for each span.
- The shared 8-bit DIB-to-canvas path rebuilds a 256-entry RGBA table and writes
  one 32-bit word per pixel. Animated palette changes remain visible.
- That path reuses the raw source buffer as well as ImageData. Memory.copyTo
  supplies a reusable-buffer counterpart to Memory.slice, including flat and
  segmented memory modes.

## Workload and validation

The harness boots the actual executable and first-stage scripts. It fixes the
random seed and clock step, starts the player and holds fire. Test-only player
invulnerability and periodic player-state setup allow deterministic survival;
these are not shipped in the game. The boss dies naturally at frame 6169 with
its original 98×81 sprite and death routine. The boss timing starts on that
frame. The combat window starts at frame 2000. Canvas presentation is skipped
only during warmup; the guest game still renders normally.

The first 60 boss frames capture the explosion burst, and 240 frames include its
completion-screen aftermath. Profile data guided optimization; independent runs
without the sampling profiler produced the reported timings. Node's process CPU
time includes user and system CPU work; per-frame wall times are also retained.

Every optimized frame's indexed framebuffer hash matched the previous release
in all three runs of both scenes: 1,440 comparisons. Hashes of the enemy pool,
effect/particle regions and player region also matched. These checks cover the
selected regions, not all guest memory. Hashing reads mapped segments without
large temporary copies, outside the timed region.

160 span fixtures compare against the original x86 routine, including zero/short
lengths, all unrolled-loop remainders, 64 KiB crossings, guard bytes and return
values. Frame-buffer regression checks 1,000-frame source/output-buffer reuse,
48 complete RGBA conversions across palette changes, row orientation, odd widths
and padding, plus segmented and flat-memory reads.

## Reproduce

From a Git checkout with dependencies installed:

```sh
git worktree add --detach ../demonstar-baseline 5b2056a859338ad801e34fee5bf2b2904c8969a2
(cd ../demonstar-baseline && npm ci)
npm run test:boss-spans
npm run test:render
BASELINE_DIR="$PWD/../demonstar-baseline" SCENE=combat npm run bench:boss
BASELINE_DIR="$PWD/../demonstar-baseline" SCENE=boss npm run bench:boss
# Sample only the active measurement window of the current implementation:
SCENE=boss PROFILE=1 node --import tsx tests/boss-benchmark.mjs
```

The runner copies only its harness into the baseline checkout. Summary data are
retained in `combat-results.json` and `boss-results.json`. Per-frame samples,
state/frame hashes, screenshots and optional CPU profiles are under `test-output/`.

## Measurement limits

Node v24.22.3, Linux x64, AMD EPYC 9V74, @napi-rs/canvas and a test Web Audio
lifecycle model. This is not physical-phone FPS, touch latency or real audio
mixing. Native canvas allocation/GC and browser GPU/compositing costs can differ.
The fixed clock removes intentional frame pacing from the measured work. The
original game cap still applies; these improvements add rendering headroom.
