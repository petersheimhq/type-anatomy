/* Anatomy of Typography (2027 rebuild). Plain script, no build step.
   Fonts are parsed with opentype.js so every line, label and highlight comes
   from the typeface's real outlines and metrics. */
{
  const A = window.ANATOMY;
  const NS = 'http://www.w3.org/2000/svg';
  const E = 30; // overshoot allowance, in units of a 1000-unit em
  const $ = (s) => document.querySelector(s);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const state = {
    font: 'playfair',
    mode: 'explore',
    custom: '',
    visited: new Set(), // parts the learner has opened (keep the visited color)
    showAll: false,
    selected: null, // the one part whose label is showing
    selTerm: null, // its term, so a custom word can find the same part again in another typeface
    quiz: null,
    // 'skeleton': parts traced from each letter's stroke centerline (segment.js); 'boxes': v0.5 rectangles
    engine: new URLSearchParams(location.search).get('engine') === 'boxes' ? 'boxes' : 'skeleton'
  };
  const fonts = {};
  let model = null;
  let firstRender = true;

  /* ---------- geometry from the font ---------- */

  async function loadFont(f) {
    if (fonts[f.id]) return fonts[f.id];
    const res = await fetch(f.file);
    if (!res.ok) throw new Error('Could not load ' + f.file);
    fonts[f.id] = opentype.parse(await res.arrayBuffer());
    return fonts[f.id];
  }

  const num = (n) => Math.round(n * 10) / 10;

  function cmdsToD(cmds) {
    return cmds.map((c) => {
      if (c.type === 'M' || c.type === 'L') return c.type + num(c.x) + ' ' + num(c.y);
      if (c.type === 'Q') return 'Q' + num(c.x1) + ' ' + num(c.y1) + ' ' + num(c.x) + ' ' + num(c.y);
      if (c.type === 'C') return 'C' + num(c.x1) + ' ' + num(c.y1) + ' ' + num(c.x2) + ' ' + num(c.y2) + ' ' + num(c.x) + ' ' + num(c.y);
      return 'Z';
    }).join('');
  }

  // Split a glyph path into contours; counters wind the opposite way to the outer shape.
  function contoursOf(cmds) {
    const list = [];
    let cur = null;
    for (const c of cmds) {
      if (c.type === 'M') { cur = []; list.push(cur); }
      if (cur) cur.push(c);
    }
    const info = list.map((cs) => {
      const pts = cs.filter((c) => c.x !== undefined).map((c) => [c.x, c.y]);
      let a = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
        a += x1 * y2 - x2 * y1;
      }
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      // y-up box (SVG y is flipped)
      return { d: cmdsToD(cs), area: a / 2, x0: Math.min(...xs), x1: Math.max(...xs), y0: -Math.max(...ys), y1: -Math.min(...ys) };
    });
    if (!info.length) return [];
    const outer = info.reduce((m, c) => (Math.abs(c.area) > Math.abs(m.area) ? c : m));
    return info.filter((c) => Math.sign(c.area) !== Math.sign(outer.area));
  }

  // Rasterize once, then read where ink is along a horizontal line.
  function makeRuns(G) {
    const r = 0.4;
    const w = Math.ceil((G.x1 - G.x0) * r) + 2, h = Math.ceil((G.y1 - G.y0) * r) + 2;
    let data = null;
    return (Y) => {
      if (!data) {
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.setTransform(r, 0, 0, r, -G.x0 * r, G.y1 * r);
        ctx.fill(new Path2D(G.d));
        data = ctx.getImageData(0, 0, w, h).data;
      }
      const py = Math.round((G.y1 - Y) * r);
      if (py < 0 || py >= h) return [];
      const runs = [];
      let start = -1;
      for (let px = 0; px < w; px++) {
        const ink = data[(py * w + px) * 4 + 3] > 127;
        if (ink && start < 0) start = px;
        if (!ink && start >= 0) { runs.push([G.x0 + start / r, G.x0 + px / r]); start = -1; }
      }
      if (start >= 0) runs.push([G.x0 + start / r, G.x0 + w / r]);
      return runs;
    };
  }

  function buildModel(font, word) {
    const s = 1000 / font.unitsPerEm;
    const os2 = font.tables.os2 || {};
    const g = (ch) => font.charToGlyph(ch);
    const m = {
      xh: (os2.sxHeight || g('x').yMax) * s,
      cap: (os2.sCapHeight || g('H').yMax) * s,
      asc: Math.max(g('h').yMax, g('d').yMax, g('l').yMax) * s,
      desc: Math.min(g('p').yMin, g('g').yMin, g('y').yMin) * s
    };
    const glyphs = [];
    let x = 0;
    const gl = font.stringToGlyphs(word);
    gl.forEach((glyph, i) => {
      const path = glyph.getPath(x, 0, 1000);
      const G = {
        ch: word[i], x,
        d: path.toPathData(1),
        x0: x + (glyph.xMin || 0) * s, x1: x + (glyph.xMax || 0) * s,
        y0: (glyph.yMin || 0) * s, y1: (glyph.yMax || 0) * s,
        counters: contoursOf(path.commands)
      };
      G.runs = makeRuns(G);
      glyphs.push(G);
      x += glyph.advanceWidth * s;
      if (i < gl.length - 1) x += font.getKerningValue(glyph, gl[i + 1]) * s;
    });
    return { m, glyphs, W: x };
  }

  /* ---------- where each part is ---------- */

  const R = (x0, y0, x1, y1) => ({ t: 'rect', x0, y0, x1, y1 });

  function openCounter(G, m) {
    // fine steps, and stop where the gap jumps sideways: below the join, the gap between a u's bowl
    // and its stem's foot is outside the letter, not part of its counter
    const top = Math.min(G.y1, m.xh) - 4, step = m.xh / 240;
    const L = [], Rt = [];
    for (let y = top; y > 0; y -= step) {
      const runs = G.runs(y);
      if (runs.length < 2) { if (L.length) break; continue; }
      if (L.length && y < m.xh * 0.35 && Math.abs(runs[0][1] - L[L.length - 1][0]) > m.xh * 0.04) break;
      L.push([runs[0][1], y]);
      Rt.push([runs[1][0], y]);
    }
    if (!L.length) return null;
    const last = L[L.length - 1], lastR = Rt[Rt.length - 1];
    const crotch = [(last[0] + lastR[0]) / 2, last[1] - step];
    // close the shape along the tops of the two arms, so it never rises above the letter
    const pts = [...L, crotch, ...Rt.reverse()];
    return { t: 'poly', pts, x0: L[0][0], x1: Rt[Rt.length - 1][0], y0: crotch[1], y1: L[0][1] };
  }

  function isDoubleG(G, m) {
    return G.ch === 'g' && G.counters.some((c) => c.y0 > m.xh * 0.3);
  }

  function regionFor(part, G, m) {
    const w = G.x1 - G.x0;
    switch (part.id) {
      case 'arm': return R(G.x0 - E, m.cap * 0.8, G.x1 + E, G.y1 + E);
      case 'serif': return R(G.x0 - E, -E, G.x1 + E, m.cap * 0.085);
      case 'open': return openCounter(G, m);
      case 'stem': {
        const c = G.counters[0];
        const edge = c ? c.x0 : G.runs(m.xh * 0.5)[0][1];
        return R(G.x0 - E, G.y0 - E, edge, m.xh + E);
      }
      case 'closed': case 'counter': {
        const c = G.counters.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a));
        return { t: 'path', d: c.d, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 };
      }
      case 'ear': {
        const c = G.counters.reduce((a, b) => (b.y0 > a.y0 ? b : a));
        const runs = G.runs((c.y0 + c.y1) / 2);
        const bowlRight = runs.length ? runs[runs.length - 1][1] : c.x1;
        return R(bowlRight + (G.x1 - bowlRight) * 0.05, c.y1 - (c.y1 - c.y0) * 0.1, G.x1 + E, G.y1 + E);
      }
      case 'loop': return R(G.x0 - E, G.y0 - E, G.x1 + E, m.xh * 0.04);
      case 'foot': return R(G.x0 - E, -E, G.x1 + E, m.xh * 0.075);
      case 'terminal': return R(G.x0 - E, m.xh * 0.5, G.x0 + w * 0.42, m.xh * 0.92);
      case 'spur': return R(G.x1 - w * 0.24, -E, G.x1 + E, m.xh * 0.17);
      case 'bowl': {
        const c = G.counters[0];
        return R(c ? c.x0 : G.x0 + w * 0.35, -E, G.x1 + E, m.xh + E);
      }
      case 'descender': case 'tail': return R(G.x0 - E, G.y0 - E, G.x1 + E, 0);
      case 'ascender': return R(G.x0 - E, m.xh, G.x1 + E, G.y1 + E);
      case 'shoulder': {
        const runs = G.runs(m.xh * 0.35);
        const sx = runs.length ? runs[0][1] : G.x0 + w * 0.35;
        return R(sx, m.xh * 0.5, G.x1 + E, m.xh + E);
      }
    }
    return null;
  }

  const useSeg = () => state.engine === 'skeleton' && window.SEG;
  const segKey = (fontId, G) => fontId + '|' + G.ch + '|' + Math.round(G.x);
  // detected part ids: [id, term, label side]
  const SEG_ORDER = [
    ['arm', 'arm', 'top'], ['ear', 'ear', 'top'], ['terminal', 'teardrop terminal', 'top'], ['ascender', 'ascender', 'top'],
    ['shoulder', 'shoulder', 'top'], ['bowl', 'bowl', 'top'], ['stem', 'stem', 'bottom'], ['serif', 'serif', 'bottom'],
    ['spur', 'spur', 'bottom'], ['descender', 'descender', 'bottom'], ['loop', 'loop', 'bottom'], ['tail', 'tail', 'bottom']
  ];
  // the curated parts of "Typography", traced instead of boxed
  const SEG_MAP = { foot: 'serif' };
  function segRegion(id, G, m, fontId) {
    if (id === 'open' || id === 'closed') return null; // negative space: already exact
    const P = SEG.detect(G, m, segKey(fontId, G)).parts;
    const hit = P[SEG_MAP[id] || id];
    if (!hit) console.warn('[seg] not traced:', fontId, G.ch, id);
    return hit ? hit.reg : null;
  }

  // Which parts apply: the curated set for "Typography", or detected ones for any word.
  function partsFor(md, fontId) {
    const out = [], missing = [];
    if (!state.custom) {
      for (const p of A.parts) {
        const G = md.glyphs[p.i];
        let why = p.absent && p.absent[fontId];
        if (!why && p.needs === 'doubleG' && !isDoubleG(G, md.m)) why = p.absentWhy;
        if (why) { missing.push({ term: p.term, why: why.replace('{font}', A.fonts.find((x) => x.id === fontId).name) }); continue; }
        const reg = (useSeg() && segRegion(p.id, G, md.m, fontId)) || regionFor(p, G, md.m);
        if (reg) out.push({ ...p, key: p.id, G, reg });
        else missing.push({ term: p.term, why: 'Not found in this typeface\u2019s outline.' });
      }
    } else if (useSeg()) {
      // any word: trace every letter, then show each part once, spread across the letters
      const cands = {}; // term -> [{ id, term, side, G, i, reg }]
      const never = (A.fonts.find((x) => x.id === fontId).never) || [];
      const put = (c) => { if (c.reg && !never.includes(c.term)) (cands[c.term] = cands[c.term] || []).push(c); };
      md.glyphs.forEach((G, i) => {
        if (G.counters.length) {
          const c = G.counters.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a));
          put({ id: 'closed', term: 'closed counter', side: 'top', G, i, reg: { t: 'path', d: c.d, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 } });
        }
        if ('yvwuUVWY'.includes(G.ch)) put({ id: 'open', term: 'open counter', side: 'top', G, i, reg: openCounter(G, md.m) });
        const P = SEG.detect(G, md.m, segKey(fontId, G)).parts;
        // a capital's stem must run most of the cap height; M, N and W are left out because their
        // uprights meet diagonals at sharp joints that the tracing splits unreliably (Inter's M)
        const partial = (id) => id === 'stem' && G.ch !== G.ch.toLowerCase() && ('MNW'.includes(G.ch) || (P[id].reg.y1 - P[id].reg.y0) < md.m.cap * 0.75);
        for (const [id, term, side] of SEG_ORDER) if (P[id] && !partial(id)) put({ id, term, side, G, i, reg: P[id].reg });
        if (P['serif-top']) put({ id: 'serif', term: 'serif', side: 'top', G, i, reg: P['serif-top'].reg });
      });
      // rarest parts first, each on the letter (and side) with the fewest labels so far
      const load = {};
      Object.keys(cands).sort((a, b) => cands[a].length - cands[b].length).forEach((term) => {
        const c = cands[term].slice().sort((p, q) => ((load[p.i + p.side] || 0) - (load[q.i + q.side] || 0)) || p.i - q.i)[0];
        load[c.i + c.side] = (load[c.i + c.side] || 0) + 1;
        out.push({ ...c, key: c.id + c.i });
      });
      out.sort((a, b) => a.i - b.i);
    } else {
      md.glyphs.forEach((G, i) => {
        const lower = G.ch === G.ch.toLowerCase() && G.ch !== G.ch.toUpperCase();
        if (G.counters.length) {
          G.counters.forEach((c, k) => out.push({ id: 'counter', term: 'counter', key: 'c' + i + '-' + k, i, side: 'top', G, reg: { t: 'path', d: c.d, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 } }));
        }
        // i and j: the dot (tittle) rises above the x-height but is not an ascender
        if (lower && !'ij'.includes(G.ch) && G.y1 > md.m.xh * 1.15) out.push({ id: 'ascender', term: 'ascender', key: 'a' + i, i, side: 'top', G, reg: regionFor({ id: 'ascender' }, G, md.m) });
        // below the baseline: a descender on lowercase, a tail on capitals like Q
        if (G.y0 < -md.m.xh * 0.12) out.push({ id: lower ? 'descender' : 'tail', term: lower ? 'descender' : 'tail', key: 'd' + i, i, side: 'bottom', G, reg: regionFor({ id: 'descender' }, G, md.m) });
      });
    }
    return { list: out, missing };
  }

  // Label layout after the 2021 View All screen: two staggered tiers above and below the word,
  // longer terms on two lines, leaders that angle when a label has to move aside.
  function placeLabels(list, m, lf, rowH, xMin, xMax, compact, tiers) {
    const slot = rowH * 2 + lf * 0.45;
    const tierEdge = (side, t) => (side === 'top' ? m.asc + E + lf * 0.6 + t * slot : m.desc - E - lf * 0.6 - t * slot);
    const placed = { top: [], bottom: [] };
    // does the segment (x1,y1)-(x2,y2) pass through box b? (y up)
    const cuts = (x1, y1, x2, y2, b) => {
      for (let s = 0; s <= 1; s += 0.05) {
        const x = x1 + (x2 - x1) * s, y = y1 + (y2 - y1) * s;
        if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return true;
      }
      return false;
    };
    const order = list.map((p, n) => ({ p, n, a: anchorOf(p) })).sort((a, b) => a.a.x - b.a.x);
    order.forEach((o) => {
      const { p, n, a } = o;
      p.n = n;
      const lines = compact ? [String(n + 1)] : (p.term.includes(' ') && p.term.length > 6 ? p.term.split(' ') : [p.term]);
      const w = compact ? lf * 1.7 : Math.max(...lines.map((l) => l.length)) * lf * 0.47 + lf * 0.5;
      const h = lines.length * rowH;
      // the bilateral serif points to both of its ends, as in 2021
      const ends = p.term === 'bilateral serif' && p.reg.x1 - p.reg.x0 > lf
        ? [[p.reg.x0 + (p.reg.x1 - p.reg.x0) * 0.1, a.y], [p.reg.x1 - (p.reg.x1 - p.reg.x0) * 0.1, a.y]] : [[a.x, a.y]];
      const mine = placed[p.side];
      let best = null;
      for (let t = 0; t < tiers; t++) {
        for (const f of [0, 0.3, -0.3, 0.6, -0.6, 1, -1, 1.5, -1.5, 2.2, -2.2]) {
          const x = Math.min(xMax - w / 2, Math.max(xMin + w / 2, a.x + f * w));
          const e = tierEdge(p.side, t);
          const box = p.side === 'top' ? { x0: x - w / 2, x1: x + w / 2, y0: e, y1: e + h } : { x0: x - w / 2, x1: x + w / 2, y0: e - h, y1: e };
          const ly = p.side === 'top' ? box.y0 : box.y1;
          const gap = lf * 0.35;
          let bad = mine.some((b) => b.x0 - gap < box.x1 && box.x0 < b.x1 + gap && b.y0 < box.y1 && box.y0 < b.y1);
          // no leader may cross another label
          if (!bad) bad = ends.some(([ax, ay]) => mine.some((b) => cuts(x, ly, ax, ay, b)));
          if (!bad) bad = mine.some((b) => b.leads.some(([x1, y1, x2, y2]) => cuts(x1, y1, x2, y2, box)));
          const cost = Math.abs(x - a.x) / lf + t * 3;
          if (!bad && (!best || cost < best.cost)) best = { box, x, ly, cost, t };
        }
      }
      if (!best) { // crowded: fall back to the outer tier above the anchor
        const e = tierEdge(p.side, tiers - 1), x = a.x;
        const box = p.side === 'top' ? { x0: x - w / 2, x1: x + w / 2, y0: e, y1: e + h } : { x0: x - w / 2, x1: x + w / 2, y0: e - h, y1: e };
        best = { box, x, ly: p.side === 'top' ? box.y0 : box.y1 };
      }
      best.box.leads = ends.map(([ax, ay]) => [best.x, best.ly, ax, ay]);
      mine.push(best.box);
      o.L = { ...best, lines, ends };
    });
    const ext = { top: m.asc + E, bottom: m.desc - E };
    order.forEach(({ p, L }) => { if (p.side === 'top') ext.top = Math.max(ext.top, L.box.y1); else ext.bottom = Math.min(ext.bottom, L.box.y0); });
    return { order, ...ext };
  }

  /* ---------- drawing ---------- */

  // one highlighted part: negative space behind the letters, ink clipped from the real outline
  function paintPart(p, cls, back, front, defs, id) {
    if (p.reg.t === 'path') return el('path', { d: p.reg.d, class: cls + ' space', 'data-k': p.key }, back);
    if (p.reg.t === 'poly') return el('polygon', { points: p.reg.pts.map(([x, y]) => num(x) + ',' + num(Y(y))).join(' '), class: cls + ' space', 'data-k': p.key }, back);
    const cp = el('clipPath', { id }, defs);
    if (p.reg.t === 'mask') el('path', { d: p.reg.d }, cp);
    else el('rect', { x: p.reg.x0, y: Y(p.reg.y1), width: p.reg.x1 - p.reg.x0, height: p.reg.y1 - p.reg.y0 }, cp);
    return el('path', { d: p.G.d, 'clip-path': 'url(#' + id + ')', class: cls + ' ink', 'data-k': p.key }, front);
  }

  // The enlarged letter: the selected (or asked-about) part on its own letter, with the guide lines.
  // It never carries a name, so the challenge can use it without giving the answer away.
  function drawLoupe(svg, p, m) {
    svg.textContent = '';
    if (!p) return;
    const G = p.G, w = G.x1 - G.x0, pad = Math.max(w * 0.22, 90);
    const top = Math.max(m.asc, G.y1) + 60, bot = Math.min(m.desc, G.y0) - 60;
    svg.setAttribute('viewBox', [G.x0 - pad, Y(top), w + pad * 2, top - bot].map(num).join(' '));
    const lines = el('g', { class: 'lines' }, svg);
    [[m.asc, 'solid'], [m.xh, 'dash'], [0, 'base'], [m.desc, 'solid']].forEach(([y, c]) => el('line', { x1: G.x0 - pad, x2: G.x1 + pad, y1: Y(y), y2: Y(y), class: 'gl ' + c }, lines));
    const back = el('g', {}, svg), word = el('g', { class: 'word' }, svg), front = el('g', {}, svg), defs = el('defs', {}, svg);
    el('path', { d: G.d, class: 'glyph' }, word);
    paintPart(p, 'hl', back, front, defs, svg.id + '-clip').removeAttribute('data-k'); // not part of hover or picking
  }


  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const slug = (t) => t.replace(/\W+/g, '-');
  const Y = (y) => -y; // font units (y up) to SVG (y down)

  function anchorOf(p) {
    const { reg, G } = p;
    const x0 = Math.max(reg.x0, G.x0), x1 = Math.min(reg.x1, G.x1);
    const x = (x0 + x1) / 2;
    if (reg.t === 'mask') { const [x, y] = p.side === 'top' ? reg.top : reg.bot; return { x, y }; }
    if (reg.t !== 'rect') return { x, y: p.side === 'top' ? reg.y1 : reg.y0 };
    return { x, y: p.side === 'top' ? Math.min(reg.y1, G.y1) : Math.max(reg.y0, G.y0) };
  }

  function render() {
    const svg = $('#stage');
    const f = A.fonts.find((x) => x.id === state.font);
    const font = fonts[f.id];
    if (!font) return;
    const word = state.custom || A.word;
    model = buildModel(font, word);
    const { m, glyphs, W } = model;
    const { list, missing } = partsFor(model, f.id);
    model.parts = list;
    if (state.selected && state.selTerm && !list.some((p) => p.key === state.selected)) {
      const same = list.find((p) => p.term === state.selTerm);
      if (same) state.selected = same.key;
    }

    // phones (and short landscape screens) get the mobile layout: an overview specimen without labels
    const compact = isMobile();
    document.body.classList.toggle('mobile', compact);
    document.body.classList.toggle('showall', state.showAll);
    const cw = svg.clientWidth || 900;
    // the stage's height comes from the layout (CSS), so the specimen fits the viewport;
    // fall back to a fixed shape if the layout leaves it unsized
    const ch = svg.clientHeight > 40 ? svg.clientHeight : cw / (compact ? 3 : 3.1);
    const quiz = state.mode === 'practice' && state.quiz;
    const reviewing = !!(quiz && quiz.review != null);
    // on a phone the overview carries numbered labels only for Show all labels; the enlarged letter explains the rest
    const showLabels = compact ? state.mode === 'explore' && state.showAll : state.mode === 'explore' || reviewing;
    // sizes in CSS pixels: guide text (fs) and the larger anatomical labels (lf)
    const pxFs = compact ? 12 : Math.min(15, Math.max(12, cw * 0.0095));
    const pxLf = compact ? 15 : Math.min(30, Math.max(17, cw * 0.0175, Math.min(ch * 0.05, cw * 0.02)));
    const tiers = 2, lineH = 1.08; // two staggered tiers above and below, labels up to two lines
    let padL, padR, vbW, k = 1, fs, lf, top, bottom, rowH, placed;
    // a short word is drawn at the scale of "Typography" in this typeface, centred in the same frame,
    // so YZyz is no bigger than the default word; longer words shrink to fit as before
    const refW = font.getAdvanceWidth(A.word, 1000);
    const widen = Math.max(0, refW - W) / 2;
    for (let pass = 0; pass < 5; pass++) {
      fs = pxFs * k; lf = pxLf * k;
      rowH = lf * lineH;
      padL = (compact ? lf * 0.8 : Math.max(fs * 14.2, lf * 6.2)) + widen;
      padR = (compact ? lf * 0.8 : Math.max(fs * 10.5, lf * 5.6)) + widen;
      vbW = W + padL + padR;
      // fit the labels as they are actually placed, so unused tiers don't cost space
      placed = placeLabels(compact && !showLabels ? [] : list, m, lf, rowH, -padL + lf * 0.4, W + padR - lf * 0.4, compact, tiers);
      top = placed.top + lf * 0.35;
      bottom = placed.bottom - lf * 0.35;
      k = Math.max(vbW / cw, (top - bottom) / ch);
    }
    // centre the drawing in the box, whatever its shape
    let vbX = -padL;
    const ratio = cw / ch;
    if (vbW / (top - bottom) > ratio) {
      const extra = (vbW / ratio - (top - bottom)) / 2;
      top += extra; bottom -= extra;
    } else {
      const extra = ((top - bottom) * ratio - vbW) / 2;
      vbX -= extra; vbW += extra * 2;
    }
    if (svg.clientHeight <= 40) svg.style.aspectRatio = String(ratio);
    svg.setAttribute('viewBox', [vbX, Y(top), vbW, top - bottom].map(num).join(' '));
    svg.classList.toggle('compact', compact);
    svg.style.setProperty('--fs', fs + 'px');
    svg.style.setProperty('--lf', lf + 'px');
    svg.textContent = '';

    // decoration from the 2021 piece: circle and square behind the word
    const deco = el('g', { class: 'deco', 'aria-hidden': 'true' }, svg);
    // sized from the stage, not the font, so it stays the same size in every typeface
    const H = top - bottom, cx = vbX + vbW / 2, cy = Y((top + bottom) / 2), rr = H * 0.3;
    el('circle', { cx, cy, r: rr }, deco);
    el('rect', { x: cx - rr * 0.85, y: cy - rr * 0.92, width: rr * 1.7, height: rr * 1.84 }, deco);
    // the intro draws these lines; their stroke doesn't scale, so measure the dash in screen pixels
    deco.querySelectorAll('*').forEach((n) => {
      const ctm = n.getScreenCTM();
      n.style.setProperty('--len', Math.ceil(n.getTotalLength() * (ctm ? ctm.a : 1) + 4) + 'px');
    });

    // guide lines
    const lines = el('g', { class: 'lines', 'aria-hidden': 'true' }, svg);
    const L0 = compact ? -padL * 0.8 : -padL + fs * 10.4, L1 = compact ? W + padR * 0.8 : W + padR - fs * 6.4;
    const guide = [
      { y: m.asc, cls: 'solid', label: 'ascender line', at: 'left' },
      { y: m.cap, cls: 'dash', label: 'cap line', at: 'right' },
      { y: m.xh, cls: 'dash', label: 'x-height line', at: 'right' },
      { y: 0, cls: 'base', label: 'baseline', at: 'right' },
      { y: m.desc, cls: 'solid', label: 'descender line', at: 'left' }
    ];
    // when two lines sit on top of each other (Inter's ascenders reach exactly the cap line), draw one line with one label
    for (let i = guide.length - 1; i > 0; i--) {
      if (Math.abs(guide[i].y - guide[i - 1].y) < fs * 0.5) {
        guide[i - 1].label = guide[i - 1].label.replace(' line', '') + ' and ' + guide[i].label;
        guide[i - 1].at = 'left';
        guide.splice(i, 1);
      }
    }
    guide.forEach((g, i) => {
      el('line', { x1: L0, x2: L1, y1: Y(g.y), y2: Y(g.y), class: 'gl ' + g.cls, 'data-a': slug(g.label), 'data-name': cap(g.label) }, lines);
      // in a question, a guide named after the asked part (e.g. "descender line") would give the answer away
      const qTerm = quiz && quiz.current ? quiz.current.term : null;
      if (!compact && !(qTerm && g.label.includes(qTerm))) {
        const t = el('text', { x: g.at === 'left' ? L0 - fs * 0.3 : L1 + fs * 0.3, y: Y(g.y) + fs * 0.3, class: 'gltext', 'data-a': slug(g.label) + '-name', 'data-name': cap(g.label) + ' name', 'data-i': i, 'text-anchor': g.at === 'left' ? 'end' : 'start' }, lines);
        t.textContent = g.label;
      }
    });
    if (!compact) {
      arrow(lines, -fs * 1.4, 0, m.cap, 'cap height', 'left', fs);
      arrow(lines, W + fs * 1.4, 0, m.xh, 'x-height', 'right', fs);
    }

    // negative-space parts sit behind the letters
    const back = el('g', { class: 'back' }, svg);
    const word_g = el('g', { class: 'word', 'aria-hidden': 'true' }, svg);
    glyphs.forEach((G, i) => el('path', { d: G.d, class: 'glyph', pathLength: 1, 'data-name': G.ch }, word_g));
    const front = el('g', { class: 'front' }, svg);
    const defs = el('defs', {}, svg);

    const active = (p) => (quiz ? quiz.current && quiz.current.key === p.key : true);
    const anySel = !quiz && list.some((p) => p.key === state.selected);
    list.forEach((p, n) => {
      if (!active(p)) return;
      // in the challenge the target is always plain raspberry: no selected or visited colors
      const cls = 'hl' + (quiz ? '' : state.selected === p.key ? ' sel' : (state.visited.has(p.key) ? ' visited' : '') + (anySel ? ' dim' : ''));
      const n1 = paintPart(p, cls, back, front, defs, 'clip-' + n);
      n1.dataset.x = p.G.x / Math.max(1, W); // highlights light up left to right
      n1.dataset.name = cap(p.term) + ' on \u201c' + p.G.ch + '\u201d';
    });

    // labels and hotspots
    const labels = el('g', { class: 'labels' }, svg);
    const hits = el('g', { class: 'hits' }, svg);
    const order = placed.order.length || !list.length ? placed.order : placeLabels(list, m, lf, rowH, -padL, W + padR, compact, tiers).order;
    order.forEach(({ p, a, L }) => {
      if (!active(p)) return;
      if (showLabels) {
        const show = state.showAll || state.selected === p.key || reviewing;
        const g = el('g', { class: 'label' + (show ? ' on' : '') + (state.selected === p.key ? ' sel' : '') + (state.visited.has(p.key) ? ' visited' : ''), 'data-k': p.key }, labels);
        const sy = Y(L.ly) + (p.side === 'top' ? lf * 0.18 : -lf * 0.12);
        if (show && state.mode === 'explore') g.addEventListener('click', () => toggle(p.key, false)); // a shown label is a bigger target than a small part
        L.ends.forEach(([ax, ay]) => el('line', { x1: L.x, x2: ax, y1: sy, y2: Y(ay) + (p.side === 'top' ? -lf * 0.12 : lf * 0.12), class: 'leader' }, g));
        if (compact) {
          const cy = p.side === 'top' ? Y(L.box.y1) + lf * 0.85 : Y(L.box.y0) - lf * 0.85;
          el('circle', { cx: L.x, cy, r: lf * 0.8, class: 'badge' }, g);
          const t = el('text', { x: L.x, y: cy + lf * 0.35, 'text-anchor': 'middle', class: 'num' }, g);
          t.textContent = L.lines[0];
        } else {
          const t = el('text', { x: L.x, y: Y(L.box.y1), 'text-anchor': 'middle', class: 'lt' }, g);
          L.lines.forEach((ln, i) => el('tspan', { x: L.x, y: Y(L.box.y1) + rowH * i + lf * 0.8 }, t).textContent = ln);
        }
      }
      if (state.mode === 'explore') {
        const bx0 = Math.max(p.reg.x0, p.G.x0 - E), bx1 = Math.min(p.reg.x1, p.G.x1 + E);
        const by0 = Math.max(p.reg.y0, p.G.y0 - E), by1 = Math.min(p.reg.y1, p.G.y1 + E);
        // the focus box hugs the part; pointer targets are resolved by pickAt (nearest part wins), so
        // small parts get a generous target without boxes overlapping their neighbours
        const pad = 4 * k, w = bx1 - bx0 + pad * 2, h = by1 - by0 + pad * 2;
        const hx = bx0 - pad, hy = by1 + pad;
        p.box = [bx0, by0, bx1, by1];
        const hit = el('rect', {
          x: hx, y: Y(hy), width: w, height: h, class: 'hit', tabindex: '0', role: 'button',
          'data-k': p.key, 'aria-pressed': String(state.selected === p.key),
          'aria-label': (state.showAll || state.visited.has(p.key) ? p.term + ', ' : 'Part ' + (p.n + 1) + ' of ' + list.length + ', ') + letterName(p.G, glyphs) + (state.visited.has(p.key) ? ', visited' : '')
        }, hits);
        hit.addEventListener('click', () => toggle(p.key)); // keyboard and assistive tech
        hit.addEventListener('keydown', onHitKey);
        // focus lights up the part itself, not only a box around it
        const hot = (on) => setHot(on ? p.key : null);
        hit.addEventListener('focus', () => hot(true));
        hit.addEventListener('blur', () => hot(false));
        hit.dataset.n = p.n;
      }
    });
    // Tab and arrow order follow the part numbers (left to right), not the label-placement order
    [...hits.children].sort((a, b) => a.dataset.n - b.dataset.n).forEach((h) => hits.appendChild(h));

    $('#stage-desc').textContent = describeStage(f, word, glyphs, list, quiz);
    renderSide(f, list, missing, compact);
    if (firstRender) { firstRender = false; playIntro(); } else MOTION.refresh();
  }

  /* The intro, after the 2021 video: the circle and square draw themselves, the guide lines
     slide in from alternate sides, the title settles, each letter writes itself in outline and
     fills white, the measurements grow, the parts light up left to right, and the frame swells
     and settles. It plays in the middle of the screen; then the title and word slide up and the
     rest fades in. Every timing is in motion.js. Any click or key skips to the slide up.
     Off with reduced motion. */
  let seen = false;
  function playIntro() {
    if (reduceMotion.matches && !window.MOTION_HOLD) return;
    const done = () => { removeEventListener('pointerdown', MOTION.skip, true); removeEventListener('keydown', MOTION.skip, true); };
    MOTION.play({ hold: window.MOTION_HOLD, onEnd: done });
    if (window.MOTION_HOLD) return; // the timeline page drives it
    // embedded further down another page: wait at the first frame until the visitor scrolls to it
    if (self !== top && 'IntersectionObserver' in window && !seen) {
      MOTION.setPlaying(false); MOTION.seek(0);
      const io = new IntersectionObserver((es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect(); seen = true;
        MOTION.setPlaying(true);
      }, { threshold: 0.5 });
      io.observe($('#stage'));
    }
    // let the click that started a replay finish before listening for a skip
    setTimeout(() => {
      if (!MOTION.run) return;
      addEventListener('pointerdown', MOTION.skip, true);
      addEventListener('keydown', MOTION.skip, true);
    }, 300);
  }

  function arrow(g, x, y0, y1, label, side, fs) {
    const a = el('g', { class: 'measure', 'data-a': slug(label), 'data-name': cap(label) + ' arrow' }, g);
    const h = fs * 0.45;
    el('line', { x1: x, x2: x, y1: Y(y0) - 6, y2: Y(y1) + 6 }, a);
    el('path', { d: `M${x - h} ${Y(y1) + h * 1.2}L${x} ${Y(y1)}L${x + h} ${Y(y1) + h * 1.2}M${x - h} ${Y(y0) - h * 1.2}L${x} ${Y(y0)}L${x + h} ${Y(y0) - h * 1.2}` }, a);
    const t = el('text', { x: side === 'left' ? x - fs * 0.6 : x + fs * 0.6, y: Y((y0 + y1) / 2) + fs * 0.35, 'text-anchor': side === 'left' ? 'end' : 'start', class: 'mt' }, a);
    t.textContent = label;
  }

  // “letter p, 3rd letter”: the position only when the letter repeats
  const isMobile = () => innerWidth < 760 || (innerHeight < 500 && innerWidth < 1000);
  const ORD = ['1st', '2nd', '3rd'];
  function letterName(G, glyphs) {
    const i = glyphs.indexOf(G);
    const rep = glyphs.filter((g) => g.ch === G.ch).length > 1;
    return 'letter \u201c' + G.ch + '\u201d' + (rep ? ', ' + (ORD[i] || (i + 1) + 'th') + ' letter' : '');
  }
  function describeStage(f, word, glyphs, list, quiz) {
    if (quiz && quiz.current && quiz.review == null) {
      const p = list.find((x) => x.key === quiz.current.key);
      return 'The word \u201c' + word + '\u201d in ' + f.name + '. One part of the ' + (p ? letterName(p.G, glyphs) : 'word') + ' is highlighted.';
    }
    if (quiz && quiz.review != null) {
      const p = list.find((x) => x.key === quiz.current.key);
      return 'The word \u201c' + word + '\u201d in ' + f.name + '. The ' + (p ? p.term + ' on the ' + letterName(p.G, glyphs) : 'part') + ' is highlighted and labelled.';
    }
    return 'The word \u201c' + word + '\u201d in ' + f.name + ', with ' + list.length + ' highlighted parts. Each part is a button: choose one to reveal its name and definition.';
  }

  /* ---------- explore ---------- */

  function resetLabels() {
    state.visited = new Set();
    state.showAll = false;
    state.selected = null;
    state.selTerm = null;
  }

  // One label at a time, as in 2021: opening a part hides the previous label,
  // and every opened part keeps the visited color.
  function toggle(key, focusHit = true) {
    state.visited.add(key);
    state.selected = state.selected === key ? null : key;
    const p = model && model.parts.find((x) => x.key === key);
    state.selTerm = state.selected && p ? p.term : null;
    render();
    const h = focusHit && document.querySelector('.hit[data-k="' + key + '"]');
    if (h) h.focus({ preventScroll: true });
  }

  function setHot(key) {
    document.querySelectorAll('.hot').forEach((n) => n.classList.remove('hot'));
    if (key) document.querySelectorAll('[data-k="' + key + '"]:not(.hit)').forEach((n) => n.classList.add('hot'));
  }
  // Pointer and touch: the part drawn under the pointer, or else the nearest part within about 24px.
  function pickAt(e) {
    if (state.mode !== 'explore' || !model) return null;
    const svg = $('#stage');
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.classList && n.classList.contains('hl') && n.dataset.k);
    if (under) return under.dataset.k;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const x = pt.x, y = -pt.y, reach = 24 / ctm.a;
    let best = null, bd = Infinity;
    model.parts.forEach((p) => {
      if (!p.box) return;
      const [x0, y0, x1, y1] = p.box;
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
      if (d < bd) { bd = d; best = p; }
    });
    return best && bd <= reach ? best.key : null;
  }

  // an alternative to aiming at small parts: step through them left to right
  function step(dir) {
    if (!model || !model.parts.length) return;
    const seq = model.parts.slice().sort((a, b) => a.G.x - b.G.x || a.reg.x0 - b.reg.x0);
    const i = seq.findIndex((p) => p.key === state.selected);
    const next = seq[i < 0 ? (dir > 0 ? 0 : seq.length - 1) : (i + dir + seq.length) % seq.length];
    state.visited.add(next.key);
    state.selected = next.key;
    state.selTerm = next.term;
    render();
  }

  function onHitKey(e) {
    const hits = [...document.querySelectorAll('.hit')];
    const i = hits.indexOf(e.currentTarget);
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e.currentTarget.dataset.k); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); hits[(i + 1) % hits.length].focus(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); hits[(i - 1 + hits.length) % hits.length].focus(); }
  }

  // the term, its definition, where it is shown, and a comparison with a confusable part on the page
  function selContent(term, ch, fontName, list) {
    const out = [node('h3', term), node('p', A.terms[term] || ''),
      node('p', 'Shown on the letter \u201c' + ch + '\u201d in ' + fontName + '.', 'where')];
    A.compare.forEach((c) => {
      const other = c.a.includes(term) ? c.b : c.b.includes(term) ? c.a : null;
      const t = other && (list ? list.find((p) => other.includes(p.term)) : { term: other[0] });
      if (!t) return;
      const cp = node('p', '', 'compare');
      const b = node('button', t.term, 'link inline');
      b.type = 'button';
      if (t.key) b.addEventListener('click', () => toggle(t.key));
      cp.append('Compare with the ', b, '. ' + c.text);
      out.push(cp);
    });
    return out;
  }

  // Desktop: the explanation keeps one height, the tallest any part could need at this width,
  // so the typeface row below never moves when the selection or typeface changes.
  let defH = { w: 0, h: 0 };
  function reserveDefinition(def, compact) {
    if (compact) { def.style.minHeight = ''; return; }
    const w = Math.round(def.getBoundingClientRect().width);
    if (!w) return;
    if (defH.w !== w) {
      const meas = document.createElement('div');
      meas.className = 'definition';
      meas.setAttribute('aria-hidden', 'true');
      meas.style.cssText = 'position:absolute;visibility:hidden;left:-99999px;top:0;width:' + w + 'px;min-height:0';
      def.parentNode.appendChild(meas);
      let h = 0;
      Object.keys(A.terms).forEach((term) => {
        meas.replaceChildren(...selContent(term, 'g', 'Libre Baskerville', null));
        h = Math.max(h, Math.ceil(meas.getBoundingClientRect().height) + 1);
      });
      meas.remove();
      defH = { w, h };
    }
    def.style.minHeight = defH.h + 'px';
  }

  function renderSide(f, list, missing, compact) {
    const about = $('#font-note');
    about.innerHTML = '';
    [['Style', f.kind], ['Designed by', f.who], ['Used for', f.uses], ['Fun fact', f.fact]].forEach(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      about.append(dt, dd);
    });
    $('#about-name').textContent = f.name;
    const def = $('#definition');
    if (state.mode !== 'explore') { $('#legend').hidden = true; return; }
    def.innerHTML = '';
    const sel = list.find((p) => p.key === state.selected);
    const word = state.custom || A.word;
    if (sel) {
      def.append(...selContent(sel.term, sel.G.ch, f.name, list));
    } else if (state.selected && state.selTerm) {
      // the part the learner picked is not in this typeface: say why, and where to find it
      const term = state.selTerm;
      const known = missing.find((x) => x.term === term);
      const why = known ? known.why : (f.never || []).includes(term)
        ? (term === 'serif' ? f.name + ' is a sans serif: its strokes end without serifs.' : f.name + ' doesn\u2019t have a ' + term + ' on these letters.')
        : 'In ' + f.name + ', the letters of \u201c' + word + '\u201d don\u2019t show a clear ' + term + ', so it isn\u2019t highlighted.';
      def.append(node('h3', 'Where did the ' + term + ' go?'), node('p', why));
      const have = A.fonts.filter((o) => o.id !== f.id && fonts[o.id] && partsFor(buildModel(fonts[o.id], word), o.id).list.some((p) => p.term === term));
      if (have.length) {
        const cur = !state.custom && A.parts.find((p) => p.id === state.selected);
        const cp = node('p', '', 'compare');
        cp.append(cur && cur.cmp ? 'Compare it with ' + cur.cmp + ' in ' : 'See it in ');
        have.forEach((o, n) => {
          if (n) cp.append(n === have.length - 1 ? ' or ' : ', ');
          const b = node('button', o.name, 'link inline');
          b.type = 'button';
          b.addEventListener('click', () => setFont(o.id));
          cp.append(b);
        });
        cp.append(cur && cur.cmpWhy ? ' ' + cur.cmpWhy + '.' : '.');
        def.appendChild(cp);
      }
    } else if (state.custom && !list.length) {
      def.append(node('h3', 'Nothing to point to yet'),
        node('p', 'No part of \u201c' + word + '\u201d could be traced reliably in ' + f.name + '. Try another typeface, or a word with letters such as g, p, h or a.'));
    } else {
      def.append(node('h3', 'Pick a part'),
        node('p', 'Select a highlighted part to discover its name and purpose. Switch typefaces to see what changes.'));
    }
    reserveDefinition(def, compact);
    // desktop: Show all labels and the part stepper sit in the space under the specimen, so the
    // explanation can use the full width; phones keep them under the explanation
    const pa = $('.pactions'), home = compact ? $('#primary') : $('#stage-wrap');
    if (pa.parentNode !== home) home.appendChild(pa);
    $('#reveal-all').textContent = state.showAll ? 'Hide all labels' : 'Show all labels';
    $('#reveal-all').setAttribute('aria-pressed', String(state.showAll));
    $('#reveal-all').hidden = !list.length;

    // phones: numbers stand in for labels only while all labels are showing
    const legend = $('#legend');
    legend.hidden = !(compact && state.showAll);
    legend.innerHTML = '';
    if (!legend.hidden) list.forEach((p, n) => {
      // each entry is also a way to select its part, for features too small to tap
      const b = node('button', (n + 1) + '. ' + p.term, 'link legend-item' + (p.key === state.selected ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(p.key === state.selected));
      b.addEventListener('click', () => toggle(p.key, false));
      legend.appendChild(node('li')).appendChild(b);
    });
    drawLoupe($('#loupe'), compact ? sel : null, model.m);
    $('#loupe').classList.toggle('empty', !(compact && sel));

    // the explanation above already covers the selected part, so don't repeat it here
    const shown = missing.filter((x) => !(state.selected && !sel && x.term === state.selTerm));
    const miss = $('#missing');
    miss.innerHTML = '';
    $('#missing-wrap').hidden = !shown.length;
    $('#missing-count').textContent = shown.length ? '(' + shown.length + ')' : '';
    shown.forEach((x) => miss.append(node('dt', x.term.charAt(0).toUpperCase() + x.term.slice(1)), node('dd', x.why)));
  }

  function node(tag, text, cls) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  /* ---------- practice ---------- */

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const fontName = (id) => A.fonts.find((x) => x.id === id).name;
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const article = (t) => (/^[aeiou]/.test(t) ? 'An ' : 'A ') + t;
  const NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

  // Every part of "Typography" that can be shown, in every typeface. Attempts stay in memory only.
  async function buildPool() {
    await Promise.all(A.fonts.map(loadFont));
    const pool = [];
    for (const f of A.fonts) {
      const md = buildModel(fonts[f.id], A.word);
      partsFor(md, f.id).list.forEach((p) => pool.push({ font: f.id, key: p.key, term: p.term, ch: p.G.ch }));
    }
    return pool;
  }

  async function startQuiz() {
    state.custom = '';
    $('#word-input').value = '';
    $('#word-reset').hidden = true;
    $('#word-msg').textContent = '';
    state.mode = 'practice';
    const pool = await buildPool();
    const picks = [], seen = new Set();
    for (const q of shuffle(pool.slice())) { if (!seen.has(q.term)) { seen.add(q.term); picks.push(q); } if (picks.length === 8) break; }
    begin(picks, pool, 'all');
  }

  function begin(qs, pool, kind) {
    state.quiz = { qs, pool, kind, i: 0, score: 0, log: [], answered: false, review: null };
    document.body.dataset.mode = 'practice';
    scrollTo(0, 0);
    askQuestion();
  }

  // Practice the missed parts again, on another typeface where the part exists
  function practiceMissed() {
    const qz = state.quiz;
    const qs = qz.missed.map((m) => {
      const elsewhere = qz.pool.filter((q) => q.term === m.term && q.font !== m.font);
      return elsewhere.length ? shuffle(elsewhere)[0] : qz.pool.find((q) => q.term === m.term && q.font === m.font);
    });
    begin(shuffle(qs), qz.pool, 'missed');
  }

  function setActions(btns) {
    const box = $('#q-actions');
    box.innerHTML = '';
    btns.forEach(([label, fn, ghost, off]) => {
      const b = node('button', label, 'btn' + (ghost ? ' ghost' : ''));
      b.type = 'button';
      if (off) b.disabled = true;
      b.addEventListener('click', fn);
      box.appendChild(b);
    });
    return box.querySelector('button:not(:disabled)');
  }

  function showQuestionView(count, text) {
    $('#q-count').textContent = count;
    // questions carry the count in the heading; results and review still need it read here
    $('.count').removeAttribute('aria-hidden');
    $('#q-text').textContent = text;
    $('#options').innerHTML = '';
    $('#q-feedback').innerHTML = '';
    $('#q-extra').innerHTML = '';
    $('#q-extra').className = '';
    $('#q-font').textContent = '';
    setActions([]);
  }

  function askQuestion() {
    const qz = state.quiz;
    const q = qz.qs[qz.i];
    qz.current = q;
    qz.answered = false;
    qz.review = null;
    document.body.dataset.view = 'question';
    state.font = q.font;
    syncFontButtons();
    render();
    showQuizLoupe(q.key);
    const all = [...new Set(A.parts.map((p) => p.term))].filter((t) => t !== q.term && t !== A.same[q.term]);
    const options = shuffle([q.term, ...shuffle(all).slice(0, 3)]);
    showQuestionView((qz.kind === 'missed' ? 'Practice ' : 'Question ') + (qz.i + 1) + ' of ' + qz.qs.length, 'What is the highlighted part called?');
    $('#q-font').textContent = fontName(q.font) + ' \u00b7 letter ' + q.ch;
    const box = $('#options');
    options.forEach((o) => {
      const b = node('button', '', 'opt');
      b.type = 'button';
      b.dataset.term = o;
      b.append(node('span', o, 'opt-t'), node('span', '', 'tag'));
      b.addEventListener('click', () => answer(o));
      box.appendChild(b);
    });
    $('.count').setAttribute('aria-hidden', 'true');
    // start at the question, so a screen reader reads it with a description of the highlighted part
    const h = $('#q-text');
    h.prepend(node('span', $('#q-count').textContent + '. ', 'sr'));
    h.append(node('span', ' In ' + fontName(q.font) + ', the highlight marks ' + A.spoken[q.term], 'sr'));
    h.focus({ preventScroll: true });
  }

  function showQuizLoupe(key) {
    // phones only: on a desktop the specimen is already larger than any enlarged copy would be
    const p = key && model.parts.find((x) => x.key === key);
    const on = !!p && isMobile();
    $('#q-loupe').toggleAttribute('hidden', !on);
    drawLoupe($('#q-loupe'), on ? p : null, model.m);
  }

  function answer(choice) {
    const qz = state.quiz;
    if (qz.answered) return;
    qz.answered = true;
    const q = qz.current;
    const twin = choice === A.same[q.term]; // the other name for the same shape
    const right = choice === q.term || twin;
    if (right) qz.score++;
    qz.log.push({ term: q.term, chosen: choice, ch: q.ch, font: q.font, key: q.key, right });
    // choices stay locked; the chosen and the correct answer are marked in words, not only color
    document.querySelectorAll('.opt').forEach((b) => {
      b.disabled = true;
      const tag = b.querySelector('.tag');
      if (right && b.dataset.term === choice) { b.classList.add('right'); tag.textContent = '\u2713 Your answer: correct'; }
      else if (b.dataset.term === q.term) { b.classList.add('right'); tag.textContent = twin ? '\u2713 Also correct' : '\u2713 Correct answer'; }
      else if (b.dataset.term === choice) { b.classList.add('wrong'); tag.textContent = '\u2717 Your answer'; }
      b.setAttribute('aria-label', b.dataset.term + (tag.textContent ? ', ' + tag.textContent.slice(2) : ''));
    });
    const cue = (A.cue[q.term] || '').replace('{ch}', q.ch);
    const fb = $('#q-feedback');
    fb.innerHTML = '';
    if (twin) fb.append(node('strong', 'Correct: ' + choice + ' and ' + q.term + ' both fit here. '), cue);
    else if (right) fb.append(node('strong', 'Correct: that\u2019s the ' + q.term + '. '), cue);
    else {
      const pair = A.compare.find((c) => (c.a.includes(choice) && c.b.includes(q.term)) || (c.b.includes(choice) && c.a.includes(q.term)));
      fb.append(node('strong', 'Not quite. That\u2019s the ' + q.term + '. '), cue + ' ' +
        (pair ? pair.text : article(choice) + ' is ' + A.what[choice] + '.'));
    }
    const last = qz.i + 1 >= qz.qs.length;
    const nb = setActions([[last ? 'See my results' : 'Next question', nextQuestion]]);
    nb.focus({ preventScroll: true });
    // long feedback on a short screen: scroll only as far as needed so the focused button is in view
    if (nb.getBoundingClientRect().bottom > innerHeight) nb.scrollIntoView({ block: 'nearest' });
  }

  function nextQuestion() {
    const qz = state.quiz;
    qz.i++;
    if (qz.i < qz.qs.length) return askQuestion();
    // one entry per concept, in the order they were asked
    const seen = new Set();
    qz.missed = qz.log.filter((r) => !r.right && !seen.has(r.term) && seen.add(r.term));
    showResults();
  }

  function showResults() {
    const qz = state.quiz;
    qz.current = null; // no highlight left over from the last question
    $('#q-loupe').toggleAttribute('hidden', true);
    qz.review = null;
    document.body.dataset.view = 'results';
    render();
    const total = qz.log.length, n = qz.missed.length;
    showQuestionView('Results', 'You identified ' + qz.score + ' of ' + total + ' parts.');
    const fb = $('#q-feedback');
    let first;
    if (!n) {
      fb.textContent = qz.kind === 'all' ? 'All eight, across four typefaces. Nicely done.' : 'Every one this time. Nicely done.';
      first = setActions([['Try all eight again', startQuiz]]);
    } else {
      fb.textContent = n === 1
        ? 'You missed one part. Select it to see it highlighted on its letter with its definition, or practice it again.'
        : 'You missed ' + NUM[n] + ' parts. Select one to see it highlighted on its letter with its definition, or choose Review missed parts to step through them in order.';
      const ul = node('ul', '', 'missed');
      qz.missed.forEach((r, k) => {
        const li = node('li');
        const b = node('button', cap(r.term) + ' \u00b7 ' + r.ch + ' \u00b7 ' + fontName(r.font), 'link');
        b.type = 'button';
        b.addEventListener('click', () => openReview(k));
        li.appendChild(b);
        ul.appendChild(li);
      });
      $('#q-extra').appendChild(ul);
      first = setActions([
        ['Review missed parts', () => openReview(0)],
        ['Practice missed parts', practiceMissed, true],
        ['Try all eight again', startQuiz, true]
      ]);
    }
    first.focus({ preventScroll: true });
  }

  // One missed part at a time, highlighted and labelled on its own letter and typeface
  function openReview(k) {
    const qz = state.quiz;
    const r = qz.missed[k];
    qz.review = k;
    document.body.dataset.view = 'review';
    qz.current = { key: r.key, font: r.font };
    state.font = r.font;
    syncFontButtons();
    render();
    showQuestionView('Missed part ' + (k + 1) + ' of ' + qz.missed.length, cap(r.term));
    showQuizLoupe(r.key);
    $('#q-font').textContent = fontName(r.font) + ' \u00b7 letter ' + r.ch;
    const ex = $('#q-extra');
    ex.className = 'definition';
    ex.append(node('p', A.terms[r.term] || ''),
      node('p', 'Shown on the letter \u201c' + r.ch + '\u201d in ' + fontName(r.font) + '. You chose ' + r.chosen + '.', 'where'));
    const last = k === qz.missed.length - 1;
    const btns = [];
    if (qz.missed.length > 1) btns.push(['Previous', () => openReview(k - 1), true, k === 0], ['Next', () => openReview(k + 1), true, last]);
    btns.push(['Back to results', showResults]);
    setActions(btns);
    $('#q-text').setAttribute('tabindex', '-1');
    $('#q-text').focus({ preventScroll: true });
  }

  function toExplore() {
    state.mode = 'explore';
    state.quiz = null;
    document.body.dataset.mode = 'explore';
    document.body.dataset.view = 'explore';
    render();
    $('#to-practice').focus({ preventScroll: true });
  }

  /* ---------- controls ---------- */

  function syncFontButtons() {
    document.querySelectorAll('#fonts input').forEach((i) => { i.checked = i.value === state.font; });
  }

  async function setFont(id) {
    state.font = id;
    syncFontButtons();
    const f = A.fonts.find((x) => x.id === id);
    await loadFont(f);
    render();
  }

  function initControls() {
    const box = $('#fonts');
    box.innerHTML = A.fonts.map((f) => `<label><input type="radio" name="font" value="${f.id}"${f.id === state.font ? ' checked' : ''}><span style="font-family:'tf-${f.id}'">${f.name}</span></label>`).join('');
    box.addEventListener('change', (e) => setFont(e.target.value));

    $('#reveal-all').addEventListener('click', () => {
      state.showAll = !state.showAll;
      if (!state.showAll) state.selected = null;
      render();
    });

    $('#word-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = $('#word-input').value.trim();
      const v = raw.replace(/[^A-Za-z]/g, '').slice(0, 12);
      const msg = $('#word-msg');
      if (!v) {
        msg.textContent = raw ? 'Only the letters A to Z can be traced. Numbers, spaces, accents and symbols are skipped.' : 'Type a word first, such as your name.';
        return;
      }
      msg.textContent = v !== raw ? 'Only the letters A to Z can be traced, so this shows \u201c' + v + '\u201d.' : '';
      $('#word-input').value = v;
      state.custom = v;
      resetLabels();
      $('#word-reset').hidden = !v;
      render();
    });
    $('#word-reset').addEventListener('click', () => {
      state.custom = '';
      $('#word-input').value = '';
      $('#word-reset').hidden = true;
      $('#word-msg').textContent = '';
      resetLabels();
      render();
    });

    $('#to-practice').addEventListener('click', startQuiz);
    $('#prev-part').addEventListener('click', () => step(-1));
    const stage = $('#stage');
    stage.addEventListener('click', (e) => { if (e.target.closest('.label')) return; const k = pickAt(e); if (k) toggle(k, false); });
    stage.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const k = pickAt(e); setHot(k); stage.style.cursor = k ? 'pointer' : ''; });
    stage.addEventListener('pointerleave', () => setHot(null));
    $('#next-part').addEventListener('click', () => step(1));
    $('#to-explore').addEventListener('click', toExplore);
    let leaving = false;
    $('#replay').addEventListener('click', () => {
      if (leaving) return;
      const restart = () => { leaving = false; resetLabels(); render(); playIntro(); };
      if (reduceMotion.matches) { restart(); return; }
      MOTION.stop();
      scrollTo(0, 0);
      // fade the page out, then start again in the middle
      leaving = true;
      MOTION.fadeOut(restart);
    });

    let t;
    new ResizeObserver(() => { clearTimeout(t); t = setTimeout(render, 80); }).observe($('#stage-wrap'));
  }

  // Font faces for the typeface buttons, from the same files.
  function fontFaces() {
    const css = A.fonts.map((f) => `@font-face{font-family:'tf-${f.id}';src:url(${f.file}) format('woff');font-display:swap}`).join('');
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  async function start() {
    fontFaces();
    initControls();
    try {
      await loadFont(A.fonts[0]);
      render();
      document.body.classList.add('ready');
      A.fonts.slice(1).forEach(loadFont);
    } catch (err) {
      $('#definition').textContent = 'The typefaces did not load. Refresh the page to try again.';
      console.error(err);
    }
  }

  // Shared with the feedback tool: what the learner is looking at right now.
  // Illustrator template: the word, its guide lines and one editable shape per part.
  // Only where a shape overlaps the letter counts, so shapes can spill outside freely.
  async function maskTemplate(fontId) {
    const f = A.fonts.find((x) => x.id === fontId);
    const font = await loadFont(f);
    const saved = state.custom; state.custom = '';
    const md = buildModel(font, A.word);
    const { list } = partsFor(md, fontId);
    state.custom = saved;
    const { m, glyphs, W } = md;
    const pad = 800, top = m.asc + 500, bottom = m.desc - 500;
    const vb = [-pad, Y(top), W + pad * 2, top - bottom].map(num);
    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${num(vb[2] / 4)}pt" height="${num(vb[3] / 4)}pt">`);
    out.push(`<rect id="background" x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#ffffff"/>`);
    out.push('<g id="guides" fill="none" stroke="#8a72c0" stroke-width="3">');
    [['ascender', m.asc], ['cap', m.cap], ['x-height', m.xh], ['baseline', 0], ['descender', m.desc]].forEach(([n, y]) => {
      out.push(`<line x1="${-pad * 0.55}" x2="${num(W + pad * 0.8)}" y1="${num(Y(y))}" y2="${num(Y(y))}"/>`);
      out.push(`<text x="${-pad * 0.6}" y="${num(Y(y) + 18)}" font-size="50" font-family="Arial" fill="#8a72c0" stroke="none" text-anchor="end">${n}</text>`);
    });
    out.push('</g>');
    out.push('<g id="letters" fill="#111111">' + glyphs.map((G) => `<path d="${G.d}"/>`).join('') + '</g>');
    list.forEach((p) => {
      if (p.reg.t === 'path') return; // the closed counter is exact already
      let shape;
      if (p.reg.t === 'poly') shape = `<polygon points="${p.reg.pts.map(([x, y]) => num(x) + ',' + num(Y(y))).join(' ')}"/>`;
      else {
        const x0 = Math.max(p.reg.x0, p.G.x0 - E), x1 = Math.min(p.reg.x1, p.G.x1 + E);
        const y0 = Math.max(p.reg.y0, p.G.y0 - E), y1 = Math.min(p.reg.y1, p.G.y1 + E);
        shape = `<rect x="${num(x0)}" y="${num(Y(y1))}" width="${num(x1 - x0)}" height="${num(y1 - y0)}"/>`;
      }
      out.push(`<g id="${p.id}" fill="#D31C54" fill-opacity="0.55">${shape}</g>`);
    });
    out.push('</svg>');
    return out.join('\n');
  }

  // info boxes: opening one closes the others; a click elsewhere, Escape or the close button closes it
  const boxes = () => [...document.querySelectorAll('details.disclosure')];
  boxes().forEach((d) => {
    d.addEventListener('toggle', () => { if (d.open) boxes().forEach((o) => { if (o !== d) o.open = false; }); });
    const x = d.querySelector('.pop-close');
    if (x) x.addEventListener('click', () => { d.open = false; d.querySelector('summary').focus(); });
  });
  document.addEventListener('click', (e) => { if (!isMobile()) boxes().forEach((d) => { if (d.open && !d.contains(e.target)) d.open = false; }); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const d = boxes().find((o) => o.open);
    if (d) { d.open = false; d.querySelector('summary').focus(); }
  });

  window.APP = {
    maskTemplate,
    state: () => ({
      mode: state.mode, typeface: state.font, word: state.custom || A.word,
      selected: state.selected, visited: [...state.visited], showAll: state.showAll,
      question: state.quiz && state.quiz.current ? state.quiz.current.term : null,
      viewport: innerWidth + 'x' + innerHeight
    })
  };

  start();
}
