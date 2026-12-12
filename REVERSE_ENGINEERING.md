# Recovered implementation notes

## Input

`demonshr.exe` is an Inno Setup installer, not the game image itself. `innoextract` exposes `ds.exe`, IFC22 force-feedback support, graphics/map/audio GLB archives, player bitmaps, help and readme. `ds.exe` is a 32-bit x86 PE produced by the Microsoft Visual C++ toolchain, image base `0x400000`, entry `0x42fd95`. Its `.text` section starts at `0x401000`.

`asset-manifest.json` records SHA-256 digests for the extracted files. `src/generated/lift-report.json` records the exact executable digest and translator totals. Static disassembly also encounters padding and embedded tables; block counts are candidate decoded blocks, not a count of recovered high-level functions.

## GLB 2.0 archives

All offsets and integers are little endian.

| Offset | Field |
|---|---|
| 0 | Eight-byte `GLB2.0` magic/header |
| 8 | 32-bit entry count |
| 12 onward | 28-byte directory records |

Each directory record is flags (u32), file offset (u32), byte length (u32), then a 16-byte NUL-terminated name. Marker records may have zero payload. Asset IDs returned by the original lookup pack `(archiveIndex << 16) | entryIndex`. Archives are searched from last opened to first.

`Game.glb` holds the main graphics and definitions; `Game3.glb` supplementary assets; `game1.glb` six stage records and markers; `sounds.glb` effects; `music.glb` MIDI and RIFF MIDS forms of scores. Original archives are loaded directly by the translated game, preserving its own definitions and parsing.

Sprites begin with width, height, and format as 32-bit words. Format 1 contains raw indexed pixels after the 12-byte header. Format 0 contains per-row offsets and sparse spans using x/y/count words and indexed pixel data, terminated by a `-1` marker. The palette is 256 RGB triples with 6-bit components. The game draws into a bottom-up indexed framebuffer and uses table lookups for blending, shadows and lighting. The browser GDI bridge expands indexed colors to the Canvas image.

## Recovered routines / state

| Original address | Meaning / browser implementation |
|---|---|
| `0x415660` | GLB case-insensitive asset lookup; cached JS directory maps |
| `0x414200` | Clipped opaque bitmap copy into bottom-up framebuffer |
| `0x4148d0` | Palette blend span; JS byte-table loop |
| `0x427a20` | Unique 2,048-entry random table; same MSVC random stream, faster duplicate tracking |
| `0x436220` | MSVC ASCII `_stricmp` for asset names |
| `0x42f73c` | MSVC `_ftol`; x87 pop and signed truncation to EDX:EAX |
| `0x41aec0` | Main window procedure; preserved through translated blocks |
| `0x41ee80` | Music request: data pointer, length, start flag, loop flag |
| `0x41f0d0` | Stop music; observed by the browser audio bridge |
| `0x441618` | Original in-game menu active flag |
| `0x43c8bc` | Game state; value 3 during the exercised gameplay |
| `0x9d86ec` | Framebuffer pointer |
| `0x9d86e4` | Framebuffer row stride |
| `0x9d9b48` | Framebuffer height |

The game uses a 35 ms nominal frame interval. Original `Sleep` must resume after its requested delay without an extra animation-frame wait, and `PeekMessage` must return immediately if no message is available. Correcting those two bridge behaviors removed an artificial frame-rate cap.

## Translation

The Python tool disassembles the executable, adds targets referenced by code and data, and emits static JS basic blocks. Common integer operations, flags, stack operations, branches, calls, and returns are translated. Unsupported instructions invoke the JavaScript CPU interpreter, then continue only if the expected next address is reached. Dynamic dispatch retains the original indirect calls and state machines. The engine, enemy behavior, weapons, collision decisions, scoring, bosses, and stage scripts continue executing from the supplied program rather than being approximated by new game rules.

The runtime provides PE imports, heap/memory, files, registry, messages, GDI/DirectDraw, input, timers and audio. Static translation is specific to this executable hash. It is **not** source-level decompilation into named gameplay classes, and it is **not** a general translator guaranteed to support arbitrary replacement executables.

## Audio and input

DirectSound objects own guest PCM buffers. Lock/Unlock, Play/Stop, looping, volume, pan, frequency, cursor and duplicated buffers map to Web Audio. COM objects have distinct method thunks; using shared thunk names for closures over different objects corrupted buffer behavior in the upstream implementation.

Music requests identify the original RIFF MIDS score by length plus a prefix hash. Matching MIDI scores from the same archive are rendered offline with FluidSynth/TimGM6mb to Ogg Vorbis. A game request switches/loops/stops the matching browser audio element. This preserves compositions and order while avoiding dependency on obsolete Windows MIDI hardware.

Browser events maintain key state for DirectInput and asynchronous key polling and emit Windows key messages with scan-code and transition bits. Arrow/WASD, fire and bomb aliases are host conveniences. Touch input feeds the same path. Mouse state and legacy hardware-specific input have less coverage than keyboard play.

## Checks and limits

The differential test compares generated basic blocks to independent instruction decoding/execution in the inherited CPU. It checks only blocks actually reached and excludes blocks with interpreter fallback. It does not validate hand-translated hot routines against a native Windows process. The extended integration test loaded all six included stages through the original menu commands, exercised shooting and movement, and found no translation mismatch in 4,353 reached blocks.

This delivery preserves the supplied game's code and data in a runnable browser package. It does not claim complete semantic annotation of every function, a full campaign playthrough, or support for DirectPlay networking, force-feedback devices, the original help viewer, or every obsolete Windows display option.

## Direct screen steering

Player one lives at `0x5d1600`: signed integer world X/Y at offsets 0/4, banking sprite at 8, and X/Y velocity at 12/16. The draw code at `0x4253f6` subtracts camera X (`0x43b758`) and a 16-pixel sprite half-size. The original integration block at `0x425b9b` adds velocity; its ESI identifies the player as structure + 0x14. `src/screen-steering.ts` observes this boundary and supplies bounded velocity only while a screen pointer is held during active play (mode `0x43c8bc == 3`, state `0x4425e0 == 1`, player active `0x4425fc`, not scripted `player+0x78c`). It preserves the original boundary checks and never teleports the ship. Width/height come from `0x442054/0x442058`; vertical limits are `0x5d1554/0x5d2d98`.

Touch targets subtract 48 game pixels (16-pixel half-height plus a 32-pixel gap below the ship) before clamping the center to the original movement limits. This offset scales with the rendered canvas. The `TOUCH=1` integration test checks center arrival at (208,112), then (112,192) for finger targets (208,160) and (112,240), with a scrolling camera; releasing cleared both velocity components. DOM event tests cover D-pad diagonals, multiple fingers on one button, independent Fire/keyboard ownership, cancellation, and letterboxed coordinate mapping.

## Sustained sound playback

The DirectSound bridge previously disconnected only source nodes on restart and did not disconnect the gain/panner chain on completion. A lifecycle regression running 10,000 completed effects retained 20,001 connected nodes before the fix; it retains zero after the fix. Playback now disconnects all three nodes on completion/stop/restart/release and ignores stale completion callbacks. Duplicate sound buffers share decoded PCM; Lock/Unlock invalidate that shared cache.

The DIB-to-canvas bridge also allocated a fresh RGBA ImageData for each frame. It now retains one correctly sized ImageData per bitmap and repopulates it from current guest pixels and palette on every upload. A 1,000-frame regression checks buffer reuse without stale pixels or palette colors.

The sustained-play run identified a separate GDI leak: handles increased from 350 at frame 331 to 766 at frame 747, exactly one retained default bitmap per frame. CreateCompatibleDC now records ownership of its placeholder; DeleteDC flushes caller content, frees only its owned bitmap, and releases the temporary working surface. The regression checks 1,000 cycles and preservation of caller-owned bitmap pixels.

Compatible DCs reuse a bounded pool of up to four surface pairs, resetting canvas state before reuse. The lifecycle regression verifies that 1,000 sequential drawing contexts allocate only two canvas surfaces.

## Sparse sprite drawing

`0x414380` draws sparse 8-bit sprites. The header contains width/height/format;
starting at byte 12 is a per-row offset table relative to the asset base. Nonzero
offsets point to consecutive records `{x:u32, y:u32, count:u32, pixels[count]}`.
A row can have multiple runs; empty rows have offset zero, and a terminal record
has a different Y and count < 1. The fully visible path uses the scanline table
relative to the sprite origin; the clipped path clips each run to the framebuffer.
`src/sparse-sprite.ts` replaces this draw routine with native JS bulk copies.
The original generated routine remains available for differential tests and the
benchmark baseline. No effect simulation, animation or spawn limit was changed.

## Boss-death pixel paths

The first-stage boss has a 98×81 sprite and descriptor flags `0x01000801`.
The deterministic test observes its natural death at frame 6169 in `0x411150`.
That routine emits the multi-explosion burst, type-5 effect, and debris through
`0x40ed20`, `0x404f90`, and `0x408aa0` before mission completion.

The palette-shading span at `0x413f30` remaps existing destination bytes through
a 256-byte palette slice; the solid span at `0x4148a0` fills the sprite mask with
one byte. Both now bypass translated per-pixel loops, with original return
values and ECX/EDX effects preserved. Clipping and effect simulation continue
through the existing game routines.

The host DIB converter uses a rebuilt 256-entry packed RGBA palette and one
32-bit output store per indexed pixel. Palette rebuilding preserves animated
fades. A WeakMap tied to ImageData owns reusable source bytes and output views;
resizing or pixel-format changes refresh the storage. Memory.copyTo reads into
that buffer using the same physical-memory semantics as Memory.slice.
