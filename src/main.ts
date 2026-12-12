import { installAutomaticFire } from './automatic-fire';
import { startSinglePlayer, startWhenReady } from './start-game';
import { createKeyRouter } from './control-state';
import { installMobileControls } from './mobile-controls';
import { installScreenSteering } from './screen-steering';
import { showNativeDialog } from './dialogs';
import { installPersistence } from './persistence';
import { sendKey } from './input';
import { installMusic } from './music';
import { Emulator } from './lib/emu/emulator';
import { parsePE } from './lib/pe/index';
import { RegistryStore } from './lib/registry-store';
import { ProfileStore } from './lib/profile-store';
import { registerCompatibility, installPostLoad } from './demonstar-compat';
const $ = (id: string) => document.getElementById(id)!;
const canvas = $('game') as HTMLCanvasElement;
const emu = new Emulator();
(window as any).gameRuntime = emu;
let audio: AudioContext | undefined,
  paused = false,
  loaded = false,
  playing = false,
  muted = false,
  focused = true;
let cancelStart = () => {};
const status = (s: string) => {
  $('status').textContent = s;
};
const gameFiles = [
  'ds.exe',
  'IFC22.dll',
  'Game.glb',
  'game1.glb',
  'Game3.glb',
  'music.glb',
  'sounds.glb',
  'demon1.ifr',
  'Player1.bmp',
  'Player2.bmp',
  'DSTAR.HLP',
];
const dataPromise = Promise.all(
  gameFiles.map(async (name) => {
    const r = await fetch('./game/' + name);
    if (!r.ok) throw Error(name + ': ' + r.status);
    return [name, await r.arrayBuffer()] as const;
  }),
);
// Retain a bounded diagnostic trace without flooding the browser console during blits.
const originalLog = console.log.bind(console),
  trace: string[] = [];
console.log = (...a: any[]) => {
  const s = a.map(String).join(' ');
  trace.push(s);
  if (trace.length > 300) trace.shift();
  if (new URLSearchParams(location.search).has('debug')) originalLog(...a);
};
(window as any).gameTrace = trace;
emu.registryStore = new RegistryStore();
emu.profileStore = new ProfileStore();
try {
  const r = localStorage.getItem('demonstar-registry');
  if (r) emu.registryStore.deserialize(JSON.parse(r));
} catch {}
emu.registryStore.onChange = () => {
  try {
    localStorage.setItem('demonstar-registry', JSON.stringify(emu.registryStore!.serialize()));
  } catch {}
};
emu.screenWidth = 640;
emu.screenHeight = 480;
emu.exeName = 'ds.exe';
const dialog = $('game-dialog') as HTMLDialogElement;
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (emu.dialogState) emu.dismissDialog(2, new Map());
  else dialog.close();
});
emu.onShowMessageBox = (id, caption, text, type) => {
  releaseControls();
  dialog.replaceChildren();
  const h = document.createElement('h2');
  h.textContent = caption;
  const p = document.createElement('p');
  p.textContent = text;
  dialog.append(h, p);
  const choices =
    (type & 15) === 4
      ? [
          ['Yes', 6],
          ['No', 7],
        ]
      : (type & 15) === 1
        ? [
            ['OK', 1],
            ['Cancel', 2],
          ]
        : [['OK', 1]];
  for (const [label, value] of choices) {
    const b = document.createElement('button');
    b.textContent = String(label);
    b.onclick = () => {
      dialog.close();
      emu.dismissMessageBox(id, Number(value));
      canvas.focus();
    };
    dialog.append(b);
  }
  dialog.showModal();
};
emu.onShowDialog = (info) => {
  status('Original game dialog');
  originalLog('DIALOG', info);
  showDialog(info);
};
emu.onCloseDialog = () => {
  dialog.close();
  autoFire.refresh();
  canvas.focus();
};
function showDialog(info: any) {
  releaseControls();
  showNativeDialog(emu, dialog, info);
}
emu.onCrash = (ip, reason) => {
  playing = false;
  $('touch').inert = true;
  cancelStart();
  releaseControls();
  status('Runtime stopped: ' + reason);
  $('cover').hidden = false;
  $('cover').querySelector('h1')!.textContent = 'Runtime stopped';
  $('load').textContent = reason + ' at ' + ip;
  bootButton.textContent = 'Reload';
  bootButton.disabled = false;
  originalLog('CRASH', ip, reason, trace);
};
emu.onExit = () => {
  playing = false;
  $('touch').inert = true;
  releaseControls();
  status('Game closed — reload to restart');
};
emu.onWindowChange = () => {
  if (loaded && playing) status('DemonStar 4.04 · Shareware');
};
const bootButton = $('boot') as HTMLButtonElement;
const chooseLevel = $('choose-level') as HTMLButtonElement;
const levelDialog = $('level-dialog') as HTMLDialogElement;
bootButton.onclick = () => bootGame(1);
chooseLevel.onclick = () => levelDialog.showModal();
$('close-levels').onclick = () => levelDialog.close();
for (const button of levelDialog.querySelectorAll<HTMLButtonElement>('[data-level]')) {
  button.onclick = () => {
    levelDialog.close();
    bootGame(Number(button.dataset.level));
  };
}

async function bootGame(startingLevel: number) {
  if (loaded) {
    location.reload();
    return;
  }
  chooseLevel.disabled = true;
  bootButton.disabled = true;
  bootButton.textContent = 'Loading…';
  status('Loading original game');
  try {
    audio = new AudioContext();
    (emu as any).webAudio = audio;
    await audio.resume();
    const files = await dataPromise;
    for (const [name, data] of files) {
      emu.additionalFiles.set(name.toLowerCase(), data);
      emu.fs.virtualFiles.push({ name, size: data.byteLength });
      emu.fs.virtualFileCache.set(name.toUpperCase(), data);
    }
    installPersistence(emu);
    registerCompatibility(emu);
    const executable = files[0][1];
    await emu.load(executable, parsePE(executable), canvas);
    installPostLoad(emu);
    installScreenSteering(
      emu,
      mobile.getTarget,
      () => !paused && !dialog.open && !($('help-dialog') as HTMLDialogElement).open,
    );
    await installMusic(emu, audio);
    loaded = true;
    bootButton.textContent = 'Starting game…';
    $('load').textContent = 'Preparing your ship…';
    status('Starting game…');
    cancelStart = startWhenReady(
      emu,
      () => {
        playing = true;
        autoFire.refresh();
        $('cover').hidden = true;
        $('touch').inert = false;
        ($('new') as HTMLButtonElement).disabled = false;
        ($('pause') as HTMLButtonElement).disabled = false;
        ($('touch-pause') as HTMLButtonElement).disabled = false;
        status('Touch screen or joystick to steer · Auto fire');
        canvas.focus();
      },
      () => {
        $('cover').hidden = true;
        status(`Starting level ${startingLevel}…`);
      },
      startingLevel,
    );
    emu.run();
    canvas.focus();
  } catch (e) {
    $('load').textContent = String(e);
    bootButton.disabled = false;
    chooseLevel.disabled = false;
    status('Could not start');
    originalLog(e);
  }
}
const input = createKeyRouter((vk, down) => {
  if (loaded) sendKey(emu, vk, down);
});
function key(vk: number, down: boolean) {
  if (loaded) input.set('host:' + vk, down ? [vk] : []);
}
const canPlay = () =>
  loaded &&
  playing &&
  !paused &&
  focused &&
  !document.hidden &&
  !dialog.open &&
  !($('help-dialog') as HTMLDialogElement).open;
const mobile = installMobileControls(
  canvas,
  $('stick'),
  $('stick-knob'),
  [...document.querySelectorAll<HTMLButtonElement>('[data-key]')],
  input,
  canPlay,
);
const autoFire = installAutomaticFire(emu, input, canPlay, setPaused);
function releaseControls() {
  mobile.reset();
  autoFire.reset();
  input.clear();
}
function setPaused(value: boolean) {
  if (paused === value) return;
  paused = value;
  for (const id of ['pause', 'touch-pause']) $(id).textContent = paused ? 'Resume' : 'Pause';
}
function togglePause() {
  if (!loaded || !playing) return;
  releaseControls();
  setPaused(!paused);
  key(80, true);
  setTimeout(() => key(80, false), 80);
  canvas.focus();
}
const vkMap: Record<string, number> = {
  ArrowUp: 38,
  ArrowDown: 40,
  ArrowLeft: 37,
  ArrowRight: 39,
  ControlLeft: 17,
  ControlRight: 17,
  AltLeft: 32,
  AltRight: 32,
  Space: 32,
  Enter: 13,
  Escape: 27,
  KeyP: 80,
  KeyZ: 17,
  KeyX: 32,
  KeyW: 38,
  KeyA: 37,
  KeyS: 40,
  KeyD: 39,
  F1: 112,
  F2: 113,
};
for (const type of ['keydown', 'keyup'] as const)
  window.addEventListener(type, (e) => {
    if (dialog.open || ($('help-dialog') as HTMLDialogElement).open) return;
    const vk = vkMap[e.code];
    if (vk && loaded && playing) {
      e.preventDefault();
      if (vk === 80) {
        if (type === 'keydown' && !e.repeat) togglePause();
        return;
      }
      if (type === 'keydown' && vk === 27) releaseControls();
      if (type === 'keydown' && vk >= 37 && vk <= 40) mobile.cancelSteering();
      input.set('keyboard:' + e.code, type === 'keydown' ? [vk] : []);
    }
  });
window.addEventListener('blur', () => {
  focused = false;
  releaseControls();
});
window.addEventListener('focus', () => {
  focused = true;
  autoFire.refresh();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseControls();
  else autoFire.refresh();
});
window.addEventListener('pagehide', releaseControls);
$('new').onclick = () => {
  releaseControls();
  setPaused(false);
  startSinglePlayer(emu);
  autoFire.refresh();
  status('Touch screen or joystick to steer · Auto fire');
  canvas.focus();
};
$('pause').onclick = togglePause;
$('touch-pause').onclick = togglePause;
$('sound').onclick = () => {
  muted = !muted;
  if (audio) muted ? audio.suspend() : audio.resume();
  $('sound').textContent = muted ? 'Sound off' : 'Sound on';
};
$('full').onclick = () => {
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  canvas.focus();
};
$('menu').onclick = () => {
  releaseControls();
  key(27, true);
  setTimeout(() => key(27, false), 120);
  canvas.focus();
};
$('help').onclick = () => {
  releaseControls();
  ($('help-dialog') as HTMLDialogElement).showModal();
};
$('help-close').onclick = () => ($('help-dialog') as HTMLDialogElement).close();

($('help-dialog') as HTMLDialogElement).addEventListener('close', () => {
  autoFire.refresh();
  canvas.focus();
});
