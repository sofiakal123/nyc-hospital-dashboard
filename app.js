// ---------- 1. SETTINGS: the words and columns behind each dropdown ----------
const MONEY = {
  cost: { axis: 'Hospital spending per stay', high: 'spend more per patient' },
  charge: { axis: 'List price per stay', high: 'have higher list prices' },
};
const QUALITY = {
  death: { year: 2021, axis: 'Deaths vs. expected (1 = as expected)', name: 'deaths', fmt: d3.format('.2f'), lo: 'dlo', hi: 'dhi' },
  safety: { year: 2021, axis: 'Complications vs. expected (1 = as expected)', name: 'complications', fmt: d3.format('.2f'), lo: 'slo', hi: 'shi' },
  readmit: { year: 2016, axis: 'Preventable readmissions per 100 patients', name: 'preventable readmissions', fmt: d3.format('.2f') },
};
const CHOICE = {
  charge: { axis: 'List price per stay', high: 'have higher list prices' },
  cost: { axis: 'Hospital spending per stay', high: 'spend more per patient' },
  safety: { axis: 'Complications vs. expected', high: 'have more complications' },
  death: { axis: 'Deaths vs. expected', high: 'have more deaths' },
  medicaid: { axis: 'Patients on Medicaid (%)', high: 'serve more Medicaid patients' },
};
const DEFAULTS = { money: 'cost', quality: 'safety', boro: '', a: '1438', b: '1463', choicex: 'charge', proc: 'birth' };
const P = () => ({ ...DEFAULTS, ...dash.params() });
const dollars = (v) => (v == null ? 'No data' : '$' + d3.format(',')(Math.round(v)));
const kilo = (v) => '$' + d3.format('~s')(v);
const FORMAT = { cost: dollars, charge: dollars, medicaid: (v) => v + '%', outside: (v) => v + '%', name: String };
const show = (f, v) => (v == null ? 'No data' : (FORMAT[f] || d3.format('.2f'))(v));
const [A, B, C, D] = dash.colors;
document.querySelectorAll('.hc').forEach((e) => { e.style.setProperty('--hc-a', A); e.style.setProperty('--hc-b', B); e.style.setProperty('--hc-c', C); e.style.setProperty('--hc-d', D); });

// ---------- 2. FILTERS: a dropdown changes a setting, and everything redraws ----------
document.querySelectorAll('.hc select[data-param]').forEach((s) =>
  s.addEventListener('change', () => dash.setParams({ [s.dataset.param]: s.value })));
dash.onData(() => document.querySelectorAll('.hc select[data-param]:not([data-draw])').forEach((s) => { s.value = P()[s.dataset.param]; }));
dash.draw('pick', (s) => {
  const d = dash.data('hospitals');
  const rows = d.status === 'ok' ? d.data.filter((r) => r.year === 2021) : [];
  s.replaceChildren(...d3.sort(rows, (r) => r.name).map((r) => new Option(r.name, r.id)));
  s.value = P()[s.dataset.param];
});

// ---------- 3. STATISTICS: is there a real pattern, or could it be chance? ----------
dash.calc('links', {
  title: 'Strength of each link',
  description: 'Spearman rank correlation with an approximate 95% interval, for the filters in use',
  inputs: ['hospitals'],
  fn: (hospitals) => {
    const p = { money: 'cost', quality: 'safety', boro: '', choicex: 'charge', ...dash.params() };
    const link = (view, year, x, y) => {
      const rows = hospitals.filter((r) => r.year === year && (!p.boro || r.borough === p.boro) && r[x] != null && r[y] != null);
      const n = rows.length;
      if (n < 10) return { view, n, rho: null, low: null, high: null, label: 'Too few hospitals' };
      const rank = (key) => { const v = rows.map((r) => r[key]); return v.map((a) => v.filter((b) => b < a).length + (v.filter((b) => b === a).length + 1) / 2); };
      const rho = d3.sum(d3.zip(rank(x), rank(y)), ([a, b]) => (a - (n + 1) / 2) * (b - (n + 1) / 2)) / Math.sqrt(d3.sum(rank(x), (a) => (a - (n + 1) / 2) ** 2) * d3.sum(rank(y), (b) => (b - (n + 1) / 2) ** 2));
      const margin = 1.96 / Math.sqrt(n - 3), z = Math.atanh(rho);
      const low = Math.tanh(z - margin), high = Math.tanh(z + margin);
      const label = low < 0 && high > 0 ? 'No clear link' : Math.abs(rho) < 0.3 ? 'Weak link' : Math.abs(rho) < 0.5 ? 'Moderate link' : 'Strong link';
      return { view, n, rho: +rho.toFixed(2), low: +low.toFixed(2), high: +high.toFixed(2), label };
    };
    const qYear = p.quality === 'readmit' ? 2016 : 2021;
    return [
      link('quality', qYear, p.money, p.quality),
      link('choice', 2021, p.choicex, 'outside'),
      link('spend', qYear, 'cost', p.quality),
      link('list', qYear, 'charge', p.quality),
    ];
  },
});
dash.calc('birthgap', {
  title: 'Birth list price gap', description: 'Highest list price for a vaginal birth divided by the lowest', inputs: ['prices'],
  fn: (prices) => { const v = prices.filter((r) => r.procedure === 'birth').map((r) => r.charge); return +(d3.max(v) / d3.min(v)).toFixed(1); },
});
const linkFor = (view) => { const d = dash.data('links'); return d.status === 'ok' ? d.data.find((r) => r.view === view) : null; };
const put = (name, fn) => dash.draw(name, (el) => { el.textContent = fn() ?? '—'; });
const clear = (k) => k.label !== 'No clear link' && k.rho != null;

put('kpi-link', () => linkFor('quality')?.label);
put('kpi-gap', () => { const d = dash.data('birthgap'); return d.status === 'ok' ? d.data + '×' : null; });
put('kpi-without', () => { const d = dash.data('survey'); return d.status === 'ok' ? d.data.find((r) => r.year === '2020').went_without_care + '%' : null; });
put('takeaway', () => {
  const s = linkFor('spend'), l = linkFor('list'), q = QUALITY[P().quality];
  if (!s) return null;
  if (s.rho == null) return 'There are too few hospitals in this borough to judge a pattern. Use sections 3 and 4 to compare them directly.';
  const part = (k, yes) => (clear(k) ? `${yes} tend to have ${k.rho < 0 ? 'fewer' : 'more'} ${q.name}` : `${yes} don’t reliably have fewer ${q.name}`);
  if (!clear(s) && !clear(l)) return `Not reliably: neither higher spending nor higher list prices go with clearly fewer ${q.name} among these hospitals.`;
  return part(s, 'Hospitals that spend more') + (clear(s) === clear(l) ? ', and ' : ', but ') + part(l, 'those with higher list prices') + '.';
});
const stats = (k) => ` (${k.n} hospitals, correlation ${d3.format('.2f')(k.rho)}, likely range ${d3.format('.2f')(k.low)} to ${d3.format('.2f')(k.high)})`;
put('say-quality', () => {
  const k = linkFor('quality'), p = P(), q = QUALITY[p.quality];
  if (!k) return null;
  if (k.rho == null) return `Only ${k.n} hospitals here, too few to judge a pattern.`;
  return (clear(k) ? `Hospitals that ${MONEY[p.money].high} tend to have ${k.rho < 0 ? 'fewer' : 'more'} ${q.name}` : `No clear pattern: hospitals that ${MONEY[p.money].high} don’t reliably have fewer ${q.name}`) + stats(k) + '.';
});
put('say-choice', () => {
  const k = linkFor('choice'), c = CHOICE[P().choicex];
  if (!k) return null;
  if (k.rho == null) return `Only ${k.n} hospitals here, too few to judge a pattern.`;
  return (clear(k) ? `Hospitals that ${c.high} draw ${k.rho > 0 ? 'more' : 'fewer'} planned patients from other boroughs` : `No clear pattern: hospitals that ${c.high} don’t reliably draw more or fewer patients from other boroughs`) + stats(k) + '.';
});
put('say-access', () => {
  const d = dash.data('survey');
  if (d.status !== 'ok') return null;
  const f = d.data[0], l = d.data[d.data.length - 1];
  return `Between ${f.year} and ${l.year}, adults without insurance went from ${f.uninsured}% to ${l.uninsured}%. Adults who went without needed care went from ${f.went_without_care}% to ${l.went_without_care}%.`;
});

// ---------- 4. SHARED CHART TOOLS ----------
function start(el, id) {
  const d = dash.data(id);
  if (d.status !== 'loading') el.classList.remove('dash-skeleton');
  el.replaceChildren();
  if (d.status === 'ok') return d.data;
  el.textContent = d.status === 'error' ? 'This chart’s data didn’t load.' : d.status === 'loading' ? '' : '—';
  return null;
}
function tooltip(el) {
  const t = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
  return {
    show(x, y, title, lines) {
      t.style('display', 'block').text('');
      t.append('b').text(title);
      lines.forEach((s) => t.append('div').text(s));
      const w = t.node().offsetWidth, h = t.node().offsetHeight;
      t.style('left', Math.max(0, Math.min(x + 12, el.clientWidth - w)) + 'px').style('top', Math.max(0, y - h - 10) + 'px');
    },
    hide: () => t.style('display', 'none'),
  };
}
function axes(svg, x, y, box, xf, yf, xName, yName) {
  const { w, h, m } = box;
  const g = svg.append('g');
  g.selectAll('line').data(y.ticks(5)).join('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  g.selectAll('text.y').data(y.ticks(5)).join('text').attr('class', 'y').attr('x', m.l - 8).attr('y', y).attr('dy', '.32em').attr('text-anchor', 'end').text(yf);
  g.append('g').selectAll('text').data(x.ticks(w < 500 ? 4 : 7)).join('text').attr('x', x).attr('y', h - m.b + 18).attr('text-anchor', 'middle').text(xf);
  g.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', h - m.b).attr('y2', h - m.b).style('stroke', 'var(--cds-chart-axis)');
  g.append('text').attr('x', m.l).attr('y', 12).text('↑ ' + yName);
  g.append('text').attr('x', w - m.r).attr('y', h - 4).attr('text-anchor', 'end').text(xName + ' →');
}

// ---------- 5. SCATTER PLOT, used twice ----------
function scatter(el, o) {
  const all = start(el, 'hospitals');
  if (!all) return;
  const p = P(), w = el.clientWidth, h = 360, m = { l: 44, r: 16, t: 30, b: 44 };
  const rows = all.filter((r) => r.year === o.year && (!p.boro || r.borough === p.boro) && r[o.x] != null && r[o.y] != null);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', `${o.yName} against ${o.xName} for ${rows.length} hospitals`);
  const pad = (key) => { const [a, b] = d3.extent(all.filter((r) => r.year === o.year && r[key] != null), (r) => r[key]); return [a - (b - a) * 0.06, b + (b - a) * 0.06]; };
  const x = d3.scaleLinear(pad(o.x), [m.l, w - m.r]), y = d3.scaleLinear(pad(o.y), [h - m.b, m.t]);
  axes(svg, x, y, { w, h, m }, o.xf, o.yf, o.xName, o.yName);
  const k = linkFor(o.view);
  if (k && clear(k)) {
    const mx = d3.mean(rows, (r) => r[o.x]), my = d3.mean(rows, (r) => r[o.y]);
    const slope = d3.sum(rows, (r) => (r[o.x] - mx) * (r[o.y] - my)) / d3.sum(rows, (r) => (r[o.x] - mx) ** 2);
    const [x0, x1] = d3.extent(rows, (r) => r[o.x]);
    svg.append('line').attr('x1', x(x0)).attr('x2', x(x1)).attr('y1', y(my + slope * (x0 - mx))).attr('y2', y(my + slope * (x1 - mx))).style('stroke', 'var(--cds-chart-reference)').style('stroke-width', 2).style('stroke-dasharray', '5 4');
  }
  const picked = rows.filter((r) => r.id === p.a || r.id === p.b);
  if (o.lo) svg.append('g').selectAll('line').data(picked).join('line').attr('x1', (r) => x(r[o.x])).attr('x2', (r) => x(r[o.x])).attr('y1', (r) => Math.min(h - m.b, y(r[o.lo]))).attr('y2', (r) => Math.max(m.t, y(r[o.hi]))).style('stroke', 'var(--color-fg)').style('stroke-width', 1.5);
  const isPick = (r) => r.id === p.a || r.id === p.b;
  svg.append('g').selectAll('circle').data(d3.sort(rows, (r) => isPick(r))).join('circle').attr('cx', (r) => x(r[o.x])).attr('cy', (r) => y(r[o.y])).attr('r', (r) => (isPick(r) ? 7.5 : 5.5))
    .style('fill', (r) => (r.type === 'City public' ? A : B)).style('stroke', (r) => (isPick(r) ? 'var(--color-fg)' : 'var(--color-panel)')).style('stroke-width', 2);
  // names for hospitals A and B; the second moves down if the two would overlap
  const at = picked.map((r) => ({ r, left: x(r[o.x]) > w * 0.6, y: y(r[o.y]) - 12 }));
  if (at.length === 2 && Math.abs(at[0].y - at[1].y) < 16) { const lower = at[0].y > at[1].y ? at[0] : at[1]; lower.y += 34; }
  svg.append('g').selectAll('text').data(at).join('text').attr('class', 'strong').attr('x', (d) => x(d.r[o.x]) + (d.left ? -8 : 8)).attr('y', (d) => d.y).attr('text-anchor', (d) => (d.left ? 'end' : 'start')).text((d) => d.r.name);
  const tip = tooltip(el);
  svg.on('pointermove pointerdown', (e) => {
    const [px, py] = d3.pointer(e);
    const r = d3.least(rows, (q) => Math.hypot(x(q[o.x]) - px, y(q[o.y]) - py));
    if (!r || Math.hypot(x(r[o.x]) - px, y(r[o.y]) - py) > 28) return tip.hide();
    tip.show(x(r[o.x]), y(r[o.y]), r.name, [r.borough + ', ' + r.year, `${o.xName}: ${show(o.x, r[o.x])}`, `${o.yName}: ${show(o.y, r[o.y])}`]);
  }).on('pointerleave', tip.hide);
}
dash.draw('plot-quality', (el) => {
  const p = P(), q = QUALITY[p.quality];
  scatter(el, { view: 'quality', year: q.year, x: p.money, y: p.quality, xf: kilo, yf: d3.format('.1f'), xName: MONEY[p.money].axis, yName: q.axis, lo: q.lo, hi: q.hi });
});
dash.draw('plot-choice', (el) => {
  const p = P(), money = p.choicex in MONEY;
  scatter(el, { view: 'choice', year: 2021, x: p.choicex, y: 'outside', xf: money ? kilo : d3.format('~g'), yf: (v) => v + '%', xName: CHOICE[p.choicex].axis, yName: 'Planned patients from outside the borough' });
});

// ---------- 6. PRICE CHART: two dots per hospital, joined by a line ----------
dash.draw('plot-prices', (el) => {
  const all = start(el, 'prices');
  if (!all) return;
  const p = P(), rows = d3.sort(all.filter((r) => r.procedure === p.proc && (!p.boro || r.borough === p.boro)), (r) => -r.charge);
  if (!rows.length) { el.textContent = 'No hospital in this borough treated at least 20 patients for this.'; return; }
  const w = el.clientWidth, step = 22, m = { l: Math.min(250, w * 0.42), r: 20, t: 26, b: 8 }, h = m.t + m.b + rows.length * step;
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', `Hospital spending and list price at ${rows.length} hospitals, highest list price first`);
  const x = d3.scaleLinear([0, d3.max(rows, (r) => Math.max(r.charge, r.cost))], [m.l, w - m.r]).nice(5), y = (i) => m.t + step * (i + 0.5);
  const ticks = x.ticks(w < 500 ? 3 : 6);
  svg.append('g').selectAll('line').data(ticks).join('line').attr('x1', x).attr('x2', x).attr('y1', m.t).attr('y2', h - m.b).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(ticks).join('text').attr('x', x).attr('y', 14).attr('text-anchor', 'middle').text(kilo);
  const g = svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r, i) => `translate(0,${y(i)})`);
  g.append('line').attr('x1', (r) => x(r.cost)).attr('x2', (r) => x(r.charge)).style('stroke', 'var(--cds-chart-axis)').style('stroke-width', 2);
  g.append('circle').attr('cx', (r) => x(r.cost)).attr('r', 5).style('fill', C);
  g.append('circle').attr('cx', (r) => x(r.charge)).attr('r', 5).style('fill', D);
  g.append('text').attr('class', (r) => (r.id === p.a || r.id === p.b ? 'strong' : null)).attr('x', m.l - 12).attr('dy', '.32em').attr('text-anchor', 'end').text((r) => r.name)
    .each(function (r) { let s = r.name; while (s.length > 4 && this.getComputedTextLength() > m.l - 14) { s = s.slice(0, -1); this.textContent = s.trim() + '…'; } });
  const tip = tooltip(el);
  svg.on('pointermove pointerdown', (e) => {
    const i = Math.floor((d3.pointer(e)[1] - m.t) / step), r = rows[i];
    if (!r) return tip.hide();
    tip.show(x(r.charge) - 60, y(i), r.name, [r.borough, 'Hospital spends: ' + dollars(r.cost), 'List price: ' + dollars(r.charge), d3.format(',')(r.patients) + ' patients']);
  }).on('pointerleave', tip.hide);
});

// ---------- 7. SIDE-BY-SIDE TABLE ----------
dash.draw('cell', (el) => {
  const d = dash.data('hospitals'), { side, f, y } = el.dataset, key = P()[side] + '-' + y;
  const r = d.status === 'ok' && d.data.find((q) => q.key === key);
  const s = document.createElement('span');
  s.textContent = r ? show(f, r[f]) : '—';
  if (r) Object.assign(s.dataset, { source: 'hospitals', field: f, where: 'key=' + key });
  el.replaceChildren(s);
});

// ---------- 8. SURVEY LINES ----------
dash.draw('plot-access', (el) => {
  const d = start(el, 'survey');
  if (!d) return;
  const rows = d.map((r) => ({ year: +r.year, uninsured: +r.uninsured, without: +r.went_without_care }));
  const w = el.clientWidth, h = 250, m = { l: 40, r: 16, t: 16, b: 28 };
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', 'Adults without insurance and adults who went without needed care, by year');
  const x = d3.scaleLinear(d3.extent(rows, (r) => r.year), [m.l + 8, w - m.r - 8]), y = d3.scaleLinear([0, 25], [h - m.b, m.t]);
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(5)).join('text').attr('x', m.l - 8).attr('y', y).attr('dy', '.32em').attr('text-anchor', 'end').text((v) => v + '%');
  svg.append('g').selectAll('text').data(rows.filter((r) => r.year % 2 === 0)).join('text').attr('x', (r) => x(r.year)).attr('y', h - 8).attr('text-anchor', 'middle').text((r) => r.year);
  [['uninsured', B, 'No health insurance', 2013, -10], ['without', A, 'Went without needed care', 2013, 20]].forEach(([key, color, label, yr, dy]) => {
    svg.append('path').attr('d', d3.line((r) => x(r.year), (r) => y(r[key]))(rows)).style('fill', 'none').style('stroke', color).style('stroke-width', 2);
    svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', (r) => x(r.year)).attr('cy', (r) => y(r[key])).attr('r', 4).style('fill', color);
    svg.append('text').attr('class', 'strong').attr('x', x(yr)).attr('y', y(rows.find((r) => r.year === yr)[key]) + dy).attr('text-anchor', 'middle').text(label);
  });
  const tip = tooltip(el);
  svg.on('pointermove pointerdown', (e) => {
    const r = d3.least(rows, (q) => Math.abs(x(q.year) - d3.pointer(e)[0]));
    tip.show(x(r.year), y(Math.max(r.uninsured, r.without)) + 40, String(r.year), [`No insurance: ${r.uninsured}%`, `Went without care: ${r.without}%`]);
  }).on('pointerleave', tip.hide);
});
