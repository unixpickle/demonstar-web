// Run as a Chrome DevTools Snippet in a fresh game tab after pressing Start game.
// For phone-like timings, enable 4x CPU throttling in DevTools. Reload to play again.
(async function replayExplosions() {
  const game = window.gameRuntime;
  if (!game || document.querySelector('#new').disabled) throw Error('Start the game first.');
  game.running = false;

  const memory = game.memory;
  const invoke = (address, ...args) => game.callCallback(address, args);
  const canvas = document.querySelector('#game').getContext('2d');
  const framebuffer = memory.readU32(0x9d86ec);
  const capacity = 48;
  const effectTypes = [0, 1, 3, 5, 7, 8, 11, 12];
  const width = 400, height = 400;
  const digest = data => crypto.subtle.digest('SHA-256', data);

  function replay(frames, capture = false) {
    const times = [], indexed = [], rgba = [];
    memory.writeU32(0x43cae4, 1);
    memory.writeU32(0x44206c, 60);
    invoke(0x404c10); // Reset the original game's effect list.
    let serial = 0;
    function spawn() {
      const i = serial++;
      invoke(0x404f90, effectTypes[i % effectTypes.length], (i * 37) % 432 - 16, (i * 63) % 428 - 14);
    }
    for (let i = 0; i < capacity; i++) spawn();
    for (let step = 0; step < frames; step++) {
      const start = performance.now();
      memory.writeU32(0x4415f8, step % height);
      invoke(0x412ea0); // Draw the scrolling background.
      invoke(0x404cc0); // Advance the effects by one tick.
      invoke(0x404df0); // Draw both effect passes in game order.
      invoke(0x404ec0);
      invoke(0x413090); // Present to the game's canvas.
      times.push(performance.now() - start);
      if (capture) {
        indexed.push(digest(memory.slice(framebuffer, width * height)));
        rgba.push(digest(canvas.getImageData(0, 0, width, height).data));
      }
      let active = 0;
      for (let node = memory.readU32(0xbbd920); node !== 0xbbd960; node = memory.readU32(node)) {
        if (++active > capacity) throw Error('Unexpected effect list');
      }
      for (let i = active; i < capacity; i++) spawn();
    }
    if (game.halted) throw Error('The game halted during the replay');
    return { times, indexed, rgba };
  }

  async function sequenceHash(frames) {
    const bytes = new Uint8Array(32 * frames.length);
    (await Promise.all(frames)).forEach((hash, index) => bytes.set(new Uint8Array(hash), 32 * index));
    return Array.from(new Uint8Array(await digest(bytes)), x => x.toString(16).padStart(2, '0')).join('');
  }

  replay(24);
  const times = replay(160).times.sort((a, b) => a - b);
  const { indexed, rgba } = replay(120, true);
  const paletteHash = await sequenceHash(indexed), canvasHash = await sequenceHash(rgba);
  // Golden sequences from the renderer at commit 3ff241e.
  if (paletteHash !== 'c616ec96e7e592dcff62865c54b56bdeaf57d9f4c11ffe84f67f0b6002128569' ||
      canvasHash !== '675ec2a83f43a075c9f8ab70e89a8e44c9fba4b85055aa5980c9029d8bac3190') {
    throw Error('Explosion replay pixel mismatch: ' + paletteHash + ' / ' + canvasHash);
  }
  return { medianMs: times[80], p95Ms: times[152], matchingFrames: indexed.length };
})()
