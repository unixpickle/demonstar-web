import { stickKeys, createKeyRouter } from './control-state';
import { screenPoint, type Point } from './screen-steering';
type Router = ReturnType<typeof createKeyRouter>;
export function installMobileControls(
  screen: HTMLCanvasElement,
  stick: HTMLElement,
  knob: HTMLElement,
  holds: HTMLButtonElement[],
  router: Router,
  ready: () => boolean,
) {
  let pointer: number | null = null,
    target: Point | null = null,
    stickPointer: number | null = null,
    centerX = 0,
    centerY = 0,
    radius = 46;
  const pressed = new Map<HTMLButtonElement, Set<number>>();
  function releaseScreen() {
    const id = pointer;
    pointer = null;
    target = null;
    screen.classList.remove('steering');
    if (id !== null && screen.hasPointerCapture(id)) screen.releasePointerCapture(id);
  }
  function releaseStick() {
    const id = stickPointer;
    stickPointer = null;
    knob.style.transform = 'translate(0px,0px)';
    stick.classList.remove('engaged');
    router.set('stick', []);
    if (id !== null && stick.hasPointerCapture(id)) stick.releasePointerCapture(id);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    if (e.cancelable) e.preventDefault();
    target = screenPoint(
      e.clientX,
      e.clientY,
      screen.getBoundingClientRect(),
      screen.width,
      screen.height,
      true,
    );
  }
  screen.addEventListener('pointerdown', (e) => {
    if (!ready() || pointer !== null || e.button !== 0) return;
    const point = screenPoint(
      e.clientX,
      e.clientY,
      screen.getBoundingClientRect(),
      screen.width,
      screen.height,
    );
    if (!point) return;
    e.preventDefault();
    releaseStick();
    screen.focus();
    pointer = e.pointerId;
    target = point;
    screen.setPointerCapture(pointer);
    screen.classList.add('steering');
  });
  screen.addEventListener('pointermove', move);
  screen.addEventListener('pointerrawupdate', move);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    screen.addEventListener(name, (e) => {
      if ((e as PointerEvent).pointerId === pointer) releaseScreen();
    });
  screen.addEventListener('contextmenu', (e) => e.preventDefault());
  function moveStick(e: PointerEvent) {
    if (e.pointerId !== stickPointer) return;
    if (e.cancelable) e.preventDefault();
    const x = e.clientX - centerX,
      y = e.clientY - centerY,
      length = Math.hypot(x, y),
      scale = Math.min(1, radius / (length || 1));
    knob.style.transform = `translate(${x * scale}px,${y * scale}px)`;
    router.set('stick', stickKeys(x, y));
  }
  stick.addEventListener('pointerdown', (e) => {
    if (!ready() || stickPointer !== null || e.button !== 0) return;
    e.preventDefault();
    releaseScreen();
    screen.focus();
    const r = stick.getBoundingClientRect();
    centerX = r.left + r.width / 2;
    centerY = r.top + r.height / 2;
    radius = Math.max(1, (r.width - knob.offsetWidth) / 2 - 8);
    stickPointer = e.pointerId;
    stick.setPointerCapture(stickPointer);
    stick.classList.add('engaged');
    moveStick(e);
  });
  stick.addEventListener('pointermove', moveStick);
  stick.addEventListener('pointerrawupdate', moveStick);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    stick.addEventListener(name, (e) => {
      if ((e as PointerEvent).pointerId === stickPointer) releaseStick();
    });
  stick.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const b of holds) {
    const ids = new Set<number>();
    pressed.set(b, ids);
    b.addEventListener('pointerdown', (e) => {
      if (!ready() || e.button !== 0) return;
      e.preventDefault();
      ids.add(e.pointerId);
      b.setPointerCapture(e.pointerId);
      b.classList.add('held');
      router.set('touch:' + b.dataset.key, [+b.dataset.key!]);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      b.addEventListener(name, (e) => {
        if (!ids.delete((e as PointerEvent).pointerId)) return;
        if (!ids.size) {
          b.classList.remove('held');
          router.set('touch:' + b.dataset.key, []);
        }
      });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  return {
    getTarget: () => target,
    cancelSteering() {
      releaseScreen();
      releaseStick();
    },
    reset() {
      releaseScreen();
      releaseStick();
      for (const [b, ids] of pressed) {
        const captured = [...ids];
        ids.clear();
        router.set('touch:' + b.dataset.key, []);
        b.classList.remove('held');
        for (const id of captured) if (b.hasPointerCapture(id)) b.releasePointerCapture(id);
      }
    },
  };
}
