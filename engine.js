// A tiny engine: it remembers the dropdown settings and redraws the page when one changes.
const dash = (() => {
  const settings = {}, calcs = {}, listeners = [], drawings = [];
  const redraw = () => {
    listeners.forEach((fn) => fn());
    drawings.forEach(([name, fn]) => document.querySelectorAll(`[data-draw="${name}"]`).forEach(fn));
  };
  let timer;
  return {
    colors: ['#2a78d6', '#eb6834', '#1baf7a', '#4a3aa7'],
    params: () => ({ ...settings }),
    setParams: (changes) => { Object.assign(settings, changes); redraw(); },
    data: (id) => {
      if (DATA[id]) return { status: 'ok', data: DATA[id] };
      const c = calcs[id];
      return c ? { status: 'ok', data: c.fn(...c.inputs.map((i) => DATA[i])) } : { status: 'missing', data: [] };
    },
    calc: (id, c) => { calcs[id] = c; },
    onData: (fn) => listeners.push(fn),
    draw: (name, fn) => drawings.push([name, fn]),
    start: () => {
      redraw();
      addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(redraw, 150); });
    },
  };
})();
