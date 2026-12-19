// Dependency-free SVG/HTML charts. Each draws into a container using its measured width.
import { esc } from './util.js';
import { fmtDur, fmtNum } from './util.js';

const TIME_STEPS = [60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 432000, 864000, 2592000];
export function niceScale(max, kind = 'num', n = 4) {
  max = Math.max(max, kind === 'sec' ? 60 : 1e-9);
  let step;
  if (kind === 'sec') step = TIME_STEPS.find(s => max / s <= n) || TIME_STEPS.at(-1);
  else { const raw = max / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag; step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag; }
  const top = Math.ceil(max / step - 1e-9) * step, ticks = []; for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  return { top, ticks };
}
const axisFmt = (kind, v) => kind === 'sec' ? fmtDur(v, { secs: false }).replace('<1m', '0') : kind === 'pct' ? Math.round(v) + '%' : fmtNum(v, v % 1 ? 1 : 0);
const empty = (el, msg) => el.innerHTML = `<div class="empty small">${esc(msg || 'No data in this range yet.')}</div>`;

/** Vertical (optionally stacked) bars. labels[i], series=[{name,color,values[]}], tips optional per bar. */
export function bars(el, { labels, series, kind = 'num', height = 190, fmt, stacked = true }) {
  const W = el.clientWidth || 320, H = height, L = 40, R = 6, T = 8, B = 22;
  const totals = labels.map((_, i) => stacked ? series.reduce((a, s) => a + (s.values[i] || 0), 0) : Math.max(...series.map(s => s.values[i] || 0)));
  if (!labels.length || !Math.max(...totals)) return empty(el);
  const sc = niceScale(Math.max(...totals), kind), pw = W - L - R, ph = H - T - B, bw = pw / labels.length, y = v => T + ph - v / sc.top * ph;
  const f = fmt || (v => kind === 'sec' ? fmtDur(v) : fmtNum(v, v % 1 ? 1 : 0));
  let g = sc.ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="gl"/><text x="${L - 6}" y="${y(t) + 3.5}" class="ax" text-anchor="end">${axisFmt(kind, t)}</text>`).join('');
  const every = Math.ceil(34 / bw), per = stacked ? 1 : series.length, ow = Math.min(bw * .72, 34) / per;
  labels.forEach((lb, i) => {
    const cx = L + bw * i + bw / 2; let acc = 0;
    const tip = `${lb}\n` + series.map(s => `${s.name}: ${f(s.values[i] || 0)}`).join('\n');
    series.forEach((s, si) => {
      const v = s.values[i] || 0; if (!v) return;
      if (stacked) { const y1 = y(acc + v), h = y(acc) - y1; g += `<rect x="${cx - ow / 2}" y="${y1}" width="${ow}" height="${Math.max(h, 1)}" rx="2" fill="${s.color}" data-tip="${esc(tip)}"/>`; acc += v; }
      else g += `<rect x="${cx - ow * per / 2 + si * ow}" y="${y(v)}" width="${ow - 1}" height="${y(0) - y(v)}" rx="2" fill="${s.color}" data-tip="${esc(tip)}"/>`;
    });
    g += `<rect x="${L + bw * i}" y="${T}" width="${bw}" height="${ph}" fill="transparent" data-tip="${esc(tip)}"/>`;
    if (i % every === 0) g += `<text x="${cx}" y="${H - 6}" class="ax" text-anchor="middle">${esc(lb)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${g}</svg>`;
}

/** Lines over shared x labels. series=[{name,color,values[] (null = gap)}] */
export function lines(el, { labels, series, kind = 'num', height = 200, fmt, yMax, area = true }) {
  const vals = series.flatMap(s => s.values.filter(v => v != null));
  if (labels.length < 2 || !vals.length) return empty(el);
  const W = el.clientWidth || 320, H = height, L = 40, R = 10, T = 10, B = 22, mn = Math.min(0, ...vals);
  const sc = niceScale(yMax ?? Math.max(...vals, kind === 'pct' ? 100 : 0), kind), pw = W - L - R, ph = H - T - B;
  const span = sc.top - mn || 1, x = i => L + i / (labels.length - 1) * pw, y = v => T + ph - (v - mn) / span * ph;
  const f = fmt || (v => kind === 'sec' ? fmtDur(v) : kind === 'pct' ? fmtNum(v, 1) + '%' : fmtNum(v, v % 1 ? 1 : 0));
  let g = sc.ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="gl"/><text x="${L - 6}" y="${y(t) + 3.5}" class="ax" text-anchor="end">${axisFmt(kind, t)}</text>`).join('');
  const every = Math.ceil(52 / (pw / (labels.length - 1)));
  labels.forEach((lb, i) => { if (i % every === 0) g += `<text x="${x(i)}" y="${H - 6}" class="ax" text-anchor="middle">${esc(lb)}</text>`; });
  series.forEach(s => {
    let d = '', pen = false, first = null, last = null;
    s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; first ??= i; last = i; });
    if (area && series.length === 1 && first != null) g += `<path d="${d} L${x(last)} ${y(mn)} L${x(first)} ${y(mn)}Z" fill="${s.color}" opacity=".12"/>`;
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (labels.length <= 40) s.values.forEach((v, i) => { if (v != null) g += `<circle cx="${x(i)}" cy="${y(v)}" r="2.4" fill="${s.color}"/>`; });
  });
  const bw = pw / (labels.length - 1);
  labels.forEach((lb, i) => g += `<rect x="${x(i) - bw / 2}" y="${T}" width="${bw}" height="${ph}" fill="transparent" data-tip="${esc(lb + '\n' + series.map(s => `${s.name}: ${s.values[i] == null ? '—' : f(s.values[i])}`).join('\n'))}"/>`);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${g}</svg>`;
}

/** Donut: parts=[{label,value,color}] */
export function donut(el, { parts, center, sub, fmt = v => fmtNum(v) }) {
  const tot = parts.reduce((a, p) => a + p.value, 0); if (!tot) return empty(el);
  const S = 150, r = 56, c = 2 * Math.PI * r; let off = 0;
  const arcs = parts.filter(p => p.value > 0).map(p => { const len = p.value / tot * c, s = `<circle r="${r}" cx="75" cy="75" fill="none" stroke="${p.color}" stroke-width="18" stroke-dasharray="${Math.max(len - 1.5, .5)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 75 75)" data-tip="${esc(p.label)}: ${fmt(p.value)} (${Math.round(p.value / tot * 100)}%)"/>`; off += len; return s; }).join('');
  el.innerHTML = `<div class="donut"><svg viewBox="0 0 ${S} ${S}" width="${S}" height="${S}"><circle r="${r}" cx="75" cy="75" fill="none" stroke="var(--track)" stroke-width="18"/>${arcs}<text x="75" y="76" text-anchor="middle" class="dbig">${esc(center ?? '')}</text><text x="75" y="93" text-anchor="middle" class="ax">${esc(sub ?? '')}</text></svg>
  <ul class="legend">${parts.map(p => `<li><i style="background:${p.color}"></i>${esc(p.label)}<b>${fmt(p.value)}</b></li>`).join('')}</ul></div>`;
}

/** Horizontal stacked rows (HTML): rows=[{label,parts:[{value,color,name}],right}] — parts share a common 100% (or scale to max). */
export function hbars(el, { rows, scale = 'row', fmt = v => fmtNum(v) }) {
  if (!rows.length) return empty(el);
  const max = scale === 'max' ? Math.max(...rows.map(r => r.parts.reduce((a, p) => a + p.value, 0)), 1) : 0;
  el.innerHTML = rows.map(r => { const tot = max || r.parts.reduce((a, p) => a + p.value, 0) || 1;
    return `<div class="hb"><span class="hl" title="${esc(r.label)}">${esc(r.label)}</span><span class="ht">${r.parts.filter(p => p.value > 0).map(p => `<i style="width:${p.value / tot * 100}%;background:${p.color}" data-tip="${esc(r.label)}\n${esc(p.name)}: ${fmt(p.value)}"></i>`).join('')}</span><span class="hv">${esc(r.right ?? '')}</span></div>`; }).join('');
}
export function spark(values, color = 'var(--g)', w = 120, h = 32) {
  const mx = Math.max(...values, 1), bw = w / values.length;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${values.map((v, i) => `<rect x="${i * bw + 1}" y="${h - Math.max(v / mx * h, v ? 3 : 1.5)}" width="${bw - 2}" height="${Math.max(v / mx * h, v ? 3 : 1.5)}" rx="1.5" fill="${v ? color : 'var(--bd)'}"/>`).join('')}</svg>`;
}
