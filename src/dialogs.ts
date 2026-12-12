import type { Emulator, DialogInfo } from './lib/emu/emulator';
/** HTML equivalents of the native resource dialogs; retain native dialog procedures. */
export function showNativeDialog(emu: Emulator, element: HTMLDialogElement, info: DialogInfo) {
  const heading = document.createElement('h2');
  heading.textContent = info.title;
  const area = document.createElement('div');
  area.style.cssText = `position:relative;width:${info.width}px;height:${info.height}px;font:12px sans-serif`;
  element.replaceChildren(heading, area);
  if (!element.open) element.showModal();
  let previous = '';
  const values = new Map<number, string>();
  const post = (wnd: any, id: number, code = 0) =>
    emu.postMessage(wnd.parent || info.hwnd, 0x111, (code << 16) | id, wnd.hwnd);
  function collect(hwnd: number, x = 0, y = 0): any[] {
    const parent: any = emu.handles.get(hwnd);
    let result: any[] = [];
    for (const [id, h] of parent?.children || []) {
      const w: any = emu.handles.get(h);
      if (!w || !w.visible) continue;
      result.push({ id, w, x: x + w.x, y: y + w.y });
      result.push(...collect(h, x + w.x, y + w.y));
    }
    return result;
  }
  function render() {
    if (!element.open || emu.dialogState?.hwnd !== info.hwnd) {
      clearInterval(timer);
      return;
    }
    if (
      area.contains(document.activeElement) &&
      ['INPUT', 'TEXTAREA'].includes(document.activeElement!.tagName)
    )
      return;
    const entries = collect(info.hwnd);
    const signature = JSON.stringify(
      entries.map(({ id, w, x, y }) => [
        id,
        x,
        y,
        w.title,
        w.visible,
        w.style,
        w.checked,
        w.cbSelectedIndex,
        w.cbItems,
        w.lbItems,
        w.tabItems,
        w.tabSelectedIndex,
        w.trackPos,
      ]),
    );
    if (signature === previous) return;
    previous = signature;
    area.replaceChildren();
    for (const { id, w, x, y } of entries) {
      const cls = (w.classInfo?.className || '').toLowerCase();
      let el: HTMLElement;
      const text = (w.title || '').replace(/&/g, '');
      if (cls === 'button' && (w.style & 15) === 7) {
        el = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = text;
        el.append(legend);
        el.style.pointerEvents = 'none';
      } else if (cls === 'button' && [2, 3, 4, 5, 6, 9].includes(w.style & 15)) {
        const label = document.createElement('label'),
          input = document.createElement('input');
        input.type = [4, 9].includes(w.style & 15) ? 'radio' : 'checkbox';
        input.checked = !!w.checked;
        input.onchange = () => {
          w.checked = input.checked ? 1 : 0;
          post(w, id);
        };
        label.append(input, document.createTextNode(text));
        el = label;
      } else if (cls === 'button') {
        const b = document.createElement('button');
        b.textContent = text;
        b.onclick = () => {
          if (id === 1 || id === 2) emu.dismissDialog(id, values);
          else post(w, id);
        };
        el = b;
      } else if (cls === 'edit') {
        const input = document.createElement('input');
        input.value = w.title || '';
        input.readOnly = !!(w.style & 0x800);
        input.oninput = () => {
          w.title = input.value;
          values.set(id, input.value);
          emu.dialogState?.info.controlValues.set(id, input.value);
          post(w, id, 0x300);
        };
        el = input;
      } else if (cls === 'combobox' || cls === 'listbox') {
        const select = document.createElement('select');
        const items = cls === 'combobox' ? w.cbItems : w.lbItems;
        for (const item of items || []) {
          const o = document.createElement('option');
          o.textContent = typeof item === 'string' ? item : item.text || '';
          select.append(o);
        }
        select.selectedIndex = (cls === 'combobox' ? w.cbSelectedIndex : w.lbSelectedIndex) ?? -1;
        if (cls === 'listbox') select.size = 4;
        select.onchange = () => {
          if (cls === 'combobox') w.cbSelectedIndex = select.selectedIndex;
          else w.lbSelectedIndex = select.selectedIndex;
          post(w, id, 1);
        };
        el = select;
      } else if (cls === 'systabcontrol32') {
        const tabs = document.createElement('div');
        (w.tabItems || []).forEach((item: any, i: number) => {
          const b = document.createElement('button');
          b.textContent = item.text;
          b.style.padding = '3px';
          b.style.fontWeight = i === w.tabSelectedIndex ? 'bold' : 'normal';
          b.onclick = () => {
            w.tabSelectedIndex = i;
            const p = emu.allocHeap(12);
            [w.hwnd, id, -551].forEach((v, j) => emu.memory.writeU32(p + j * 4, v));
            emu.postMessage(w.parent || info.hwnd, 0x4e, id, p);
          };
          tabs.append(b);
        });
        el = tabs;
      } else if (cls === 'msctls_trackbar32') {
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(w.trackMin || 0);
        input.max = String(w.trackMax || 100);
        input.value = String(w.trackPos || 0);
        input.oninput = () => {
          w.trackPos = +input.value;
          emu.postMessage(w.parent || info.hwnd, 0x114, (w.trackPos << 16) | 5, w.hwnd);
        };
        el = input;
      } else if (cls === 'static') {
        el = document.createElement('span');
        el.textContent = text;
      } else continue;
      Object.assign(el.style, {
        position: 'absolute',
        left: x + 'px',
        top: y + 'px',
        width: w.width + 'px',
        height: w.height + 'px',
        margin: '0',
        fontSize: '12px',
        padding: cls === 'button' ? '2px' : '0',
      });
      if (w.style & 0x8000000) (el as HTMLButtonElement).disabled = true;
      area.append(el);
    }
  }
  const timer = setInterval(render, 200);
  render();
}
