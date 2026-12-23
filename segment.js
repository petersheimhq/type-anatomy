/* Stroke skeleton segmentation.
   Each letter is rasterized, thinned to its centerline (Zhang-Suen), and the
   centerline is split into strokes (branches) at its forks and ends. Every inked
   pixel then belongs to its nearest stroke, so a part is made of whole strokes,
   cut where one stroke meets another, and its outer edge is the letter's own
   outline. Rules on stroke position and shape name the parts, so it works on any
   word in any typeface. */
window.SEG = (() => {
  const R = 0.4; // raster pixels per font unit (1000-unit em)
  const SEG_R = R;

  function zhangSuen(img, w, h) {
    const s = img.slice();
    const idx = (x, y) => y * w + x;
    let changed = true;
    const del = [];
    while (changed) {
      changed = false;
      for (let pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            if (!s[idx(x, y)]) continue;
            const p2 = s[idx(x, y - 1)], p3 = s[idx(x + 1, y - 1)], p4 = s[idx(x + 1, y)], p5 = s[idx(x + 1, y + 1)];
            const p6 = s[idx(x, y + 1)], p7 = s[idx(x - 1, y + 1)], p8 = s[idx(x - 1, y)], p9 = s[idx(x - 1, y - 1)];
            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;
            const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
            let A = 0;
            for (let i = 0; i < 8; i++) if (!seq[i] && seq[i + 1]) A++;
            if (A !== 1) continue;
            if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
            del.push(idx(x, y));
          }
        }
        if (del.length) changed = true;
        for (const i of del) s[i] = 0;
      }
    }
    return s;
  }

  // distance from each ink pixel to the nearest background pixel (chamfer 3-4, in pixels)
  function distance(ink, w, h) {
    const d = new Float32Array(w * h);
    const INF = 1e9;
    for (let i = 0; i < w * h; i++) d[i] = ink[i] ? INF : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!d[i]) continue;
      if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 3);
      if (y > 0) d[i] = Math.min(d[i], d[i - w] + 3);
      if (x > 0 && y > 0) d[i] = Math.min(d[i], d[i - w - 1] + 4);
      if (x < w - 1 && y > 0) d[i] = Math.min(d[i], d[i - w + 1] + 4);
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      if (x < w - 1) d[i] = Math.min(d[i], d[i + 1] + 3);
      if (y < h - 1) d[i] = Math.min(d[i], d[i + w] + 3);
      if (x < w - 1 && y < h - 1) d[i] = Math.min(d[i], d[i + w + 1] + 4);
      if (x > 0 && y < h - 1) d[i] = Math.min(d[i], d[i + w - 1] + 4);
    }
    for (let i = 0; i < w * h; i++) d[i] /= 3;
    return d;
  }

  const N8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

  function buildGraph(sk, w, h) {
    const nbrs = (i) => {
      const x = i % w, y = (i / w) | 0, out = [];
      for (const [dx, dy] of N8) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h && sk[Y * w + X]) out.push(Y * w + X);
      }
      return out;
    };
    // crossing number: how many separate stroke arms leave this pixel
    const arms = (i) => {
      const x = i % w, y = (i / w) | 0;
      const ring = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]].map(([dx, dy]) => {
        const X = x + dx, Y = y + dy;
        return X >= 0 && Y >= 0 && X < w && Y < h ? sk[Y * w + X] : 0;
      });
      let c = 0;
      for (let k = 0; k < 8; k++) if (!ring[k] && ring[(k + 1) % 8]) c++;
      return c;
    };
    const kind = new Int8Array(w * h); // 0 none, 1 end, 2 path, 3 fork
    const px = [];
    for (let i = 0; i < w * h; i++) if (sk[i]) {
      const a = arms(i);
      kind[i] = a <= 1 ? 1 : a === 2 ? 2 : 3;
      px.push(i);
    }
    // group neighbouring fork pixels into one node
    const node = new Int32Array(w * h).fill(-1);
    const nodes = [];
    for (const i of px) {
      if (kind[i] === 2 || node[i] >= 0) continue;
      const id = nodes.length, list = [i];
      node[i] = id;
      if (kind[i] === 3) {
        for (let q = 0; q < list.length; q++) for (const n of nbrs(list[q])) if (kind[n] === 3 && node[n] < 0) { node[n] = id; list.push(n); }
      }
      nodes.push({ id, px: list, end: kind[i] === 1 });
    }
    const seen = new Uint8Array(w * h);
    const branches = [];
    for (const nd of nodes) {
      for (const p of nd.px) {
        for (const q of nbrs(p)) {
          if (node[q] === nd.id || seen[q]) continue;
          if (node[q] >= 0) continue; // two nodes touching: no stroke between them
          const path = [q];
          seen[q] = 1;
          let prev = p, cur = q, endNode = -1;
          for (let guard = 0; guard < 20000; guard++) {
            const nx = nbrs(cur).filter((n) => n !== prev && !path.includes(n) && !(node[n] === nd.id && path.length < 2));
            const toNode = nx.find((n) => node[n] >= 0);
            if (toNode !== undefined && (node[toNode] !== nd.id || path.length > 3)) { endNode = node[toNode]; break; }
            const free = nx.filter((n) => !seen[n] && node[n] < 0);
            if (!free.length) break;
            const x = cur % w, y = (cur / w) | 0;
            free.sort((a, b) => (Math.abs(a % w - x) + Math.abs(((a / w) | 0) - y)) - (Math.abs(b % w - x) + Math.abs(((b / w) | 0) - y)));
            prev = cur; cur = free[0];
            seen[cur] = 1;
            path.push(cur);
          }
          branches.push({ id: branches.length, px: path, a: nd.id, b: endNode, cycle: false });
        }
      }
    }
    // closed loops with no fork (the stroke of an o)
    for (const i of px) {
      if (seen[i] || node[i] >= 0) continue;
      const path = [i];
      seen[i] = 1;
      let cur = i;
      for (let guard = 0; guard < 20000; guard++) {
        const nx = nbrs(cur).filter((n) => !seen[n] && node[n] < 0);
        if (!nx.length) break;
        cur = nx[0]; seen[cur] = 1; path.push(cur);
      }
      if (path.length > 4) branches.push({ id: branches.length, px: path, a: -1, b: -1, cycle: true });
    }
    return { nodes, branches, node };
  }

  function analyze(G) {
    const pad = 4;
    const w = Math.ceil((G.x1 - G.x0) * R) + pad * 2, h = Math.ceil((G.y1 - G.y0) * R) + pad * 2;
    const ox = G.x0 - pad / R, oy = G.y1 + pad / R;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(R, 0, 0, R, -ox * R, oy * R);
    ctx.fill(new Path2D(G.d));
    const data = ctx.getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) ink[i] = data[i * 4 + 3] > 127 ? 1 : 0;
    const dt = distance(ink, w, h);
    let sk = zhangSuen(ink, w, h);
    let g = buildGraph(sk, w, h);
    // prune tiny whiskers that thinning leaves at stroke corners
    const minLen = 10;
    for (let round = 0; round < 3; round++) {
      let cut = false;
      for (const b of g.branches) {
        const ends = [b.a, b.b].map((n) => (n >= 0 ? g.nodes[n] : null));
        const terminal = ends.some((n) => n && n.end) || b.b < 0;
        if (terminal && !b.cycle && b.px.length < minLen) {
          for (const i of b.px) sk[i] = 0;
          ends.forEach((n) => { if (n && n.end) for (const i of n.px) sk[i] = 0; });
          cut = true;
        }
      }
      if (!cut) break;
      g = buildGraph(sk, w, h);
    }
    // every ink pixel goes to its nearest stroke
    const owner = new Int32Array(w * h).fill(-1);
    const queue = [];
    for (const b of g.branches) for (const i of b.px) { owner[i] = b.id; queue.push(i); }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of N8) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (ink[j] && owner[j] < 0) { owner[j] = owner[i]; queue.push(j); }
      }
    }
    const fx = (i) => ox + (i % w + 0.5) / R;
    const fy = (i) => oy - (((i / w) | 0) + 0.5) / R;
    // stroke facts in font units
    const allT = [];
    g.branches.forEach((b) => {
      const xs = b.px.map(fx), ys = b.px.map(fy);
      b.x0 = Math.min(...xs); b.x1 = Math.max(...xs); b.y0 = Math.min(...ys); b.y1 = Math.max(...ys);
      b.len = b.px.length / R;
      b.thick = b.px.map((i) => (dt[i] * 2) / R);
      b.thick.forEach((t) => allT.push(t));
      const ends = [b.a, b.b].map((n) => (n >= 0 ? g.nodes[n] : null));
      b.terminal = !b.cycle && (ends.some((n) => n && n.end) || b.b < 0);
      // the free end of a terminal stroke
      if (b.terminal) {
        const atA = ends[0] && ends[0].end;
        const endPx = atA ? b.px[0] : b.px[b.px.length - 1];
        b.end = [fx(endPx), fy(endPx)];
        const k = Math.max(3, Math.round(b.px.length * 0.3));
        const tail = atA ? b.thick.slice(0, k) : b.thick.slice(-k);
        b.endThick = Math.max(...tail);
        const pxTail = atA ? b.px.slice(0, k) : b.px.slice(-k);
        const bi = pxTail[tail.indexOf(b.endThick)];
        b.ball = [fx(bi), fy(bi)];
      }
      b.midThick = b.thick.slice().sort((p, q) => p - q)[b.thick.length >> 1] || 0;
      const top = b.px[ys.indexOf(b.y1)], bot = b.px[ys.indexOf(b.y0)];
      b.topX = fx(top); b.botX = fx(bot);
    });
    allT.sort((p, q) => p - q);
    const stroke = allT[allT.length >> 1] || 40;
    // Where strokes meet, the joint will go to one stroke only (chosen in detect)
    const forks = [];
    g.nodes.forEach((nd) => {
      if (nd.end) return;
      const touch = g.branches.filter((b) => b.a === nd.id || b.b === nd.id);
      if (touch.length < 2) return;
      let sx = 0, sy = 0;
      nd.px.forEach((i) => { sx += i % w; sy += (i / w) | 0; });
      const cxp = sx / nd.px.length, cyp = sy / nd.px.length;
      const ci = Math.round(cyp) * w + Math.round(cxp);
      forks.push({ node: nd.id, px: nd.px, touch: touch.map((b) => b.id), owner: -1, cx: cxp, cy: cyp, r: Math.max(2, dt[ci] || 2) });
    });
    return { w, h, ox, oy, ink, owner, dt, forks, branches: g.branches, fx, fy, stroke, G };
  }

  // A part as a clip path: its pixels (optionally limited by a test on font y), grown a
  // little into the background so the letter's own outline, not the pixels, is the edge.
  function maskPath(A, ids, test) {
    const { w, h, ink, owner } = A;
    const set = new Set(ids);
    const m = new Uint8Array(w * h);
    let any = 0;
    for (let i = 0; i < w * h; i++) {
      if (!ink[i]) continue;
      const who = (A.own || owner)[i];
      if (set.has(who) && (!test || test(A.fx(i), A.fy(i)))) { m[i] = 1; any++; }
    }
    // a sliver of a few pixels is not a part anyone could see or click (less than a third of a stroke square)
    if (!any || any < (A.stroke * R) ** 2 * 0.35) return null;
    for (let pass = 0; pass < 3; pass++) {
      const add = [];
      for (let i = 0; i < w * h; i++) {
        if (m[i] || ink[i]) continue;
        const x = i % w, y = (i / w) | 0;
        for (const [dx, dy] of N8) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < w && Y < h && m[Y * w + X]) { add.push(i); break; }
        }
      }
      for (const i of add) m[i] = 1;
    }
    const step = 1 / R;
    let d = '', x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, top = null, bot = null;
    for (let y = 0; y < h; y++) {
      let s = -1;
      for (let x = 0; x <= w; x++) {
        const on = x < w && m[y * w + x];
        if (on && s < 0) s = x;
        if (!on && s >= 0) {
          const X = A.ox + s * step, Yt = -(A.oy - y * step), W = (x - s) * step;
          d += `M${X.toFixed(1)} ${Yt.toFixed(1)}h${W.toFixed(1)}v${(step + 0.4).toFixed(1)}h${(-W).toFixed(1)}z`;
          x0 = Math.min(x0, X); x1 = Math.max(x1, X + W);
          const fyTop = A.oy - y * step;
          if (!top) top = [X + W / 2, fyTop];
          bot = [X + W / 2, fyTop - step];
          y1 = Math.max(y1, fyTop); y0 = Math.min(y0, fyTop - step);
          s = -1;
        }
      }
    }
    return { t: 'mask', d, x0, x1, y0, y1, top, bot };
  }

  /* ---------- naming the parts ---------- */

  const isLower = (c) => c === c.toLowerCase() && c !== c.toUpperCase();
  const cache = new Map();

  // All parts this letter has, each as { id, reg }. G: glyph, m: metrics, key: cache key.
  function detect(G, m, key) {
    if (key && cache.has(key)) return cache.get(key);
    const A = analyze(G);
    const B = A.branches;
    const em = 1000, sw = A.stroke, w = G.x1 - G.x0, cx = (G.x0 + G.x1) / 2, ch = G.ch;
    const lower = isLower(ch);
    const lines = [0, m.xh, m.cap, m.asc];
    const nearLine = (y) => lines.some((l) => Math.abs(y - l) < em * 0.07);
    const vertical = (b) => (b.y1 - b.y0) > 1.8 * (b.x1 - b.x0);
    const horizontal = (b) => (b.x1 - b.x0) > 1.6 * (b.y1 - b.y0);
    const used = new Set();
    const out = {};
    const todo = [];
    const add = (id, ids, test) => { if (ids.length) todo.push([id, ids, test]); };
    const doubleG = ch === 'g' && G.counters.some((c) => c.y0 > m.xh * 0.3);

    // stem: the tallest upright stroke, plus the upright strokes in line with it
    const slant = (b) => Math.abs(b.topX - b.botX) / Math.max(1, b.y1 - b.y0);
    const uprights = B.filter((b) => vertical(b) && (b.y1 - b.y0) > m.xh * 0.3 && slant(b) < 0.2).sort((p, q) => (q.y1 - q.y0) - (p.y1 - p.y0));
    const S = uprights[0];
    let stem = [];
    if (S) {
      const sx = (S.x0 + S.x1) / 2;
      stem = B.filter((b) => (b === S || (vertical(b) && b.len > sw * 0.8)) && Math.abs((b.x0 + b.x1) / 2 - sx) < sw * 0.9);
    }
    const inStem = (b) => stem.includes(b);
    // the column a vertical stroke fills: centre and half-width in font units
    const pct = (arr, q) => { const a = arr.slice().sort((p, q2) => p - q2); return a[Math.min(a.length - 1, Math.floor(a.length * q))] || 0; };
    const column = (b) => ({ x: pct(b.px.map(A.fx), 0.5), half: pct(b.thick, 0.75) / 2 + 0.5 / R });
    const col = S ? column(S) : null;
    const offCol = (c) => (x) => !c || Math.abs(x - c.x) > c.half;
    // ink runs [x0, x1] in font units along the raster row at font height y
    const inkRuns = (y) => {
      const row = Math.round((A.oy - y) * R - 0.5), out2 = [];
      if (row < 0 || row >= A.h) return out2;
      let st = -1;
      for (let x = 0; x <= A.w; x++) {
        const on = x < A.w && A.ink[row * A.w + x];
        if (on && st < 0) st = x;
        if (!on && st >= 0) { out2.push([A.ox + st / R, A.ox + x / R]); st = -1; }
      }
      return out2;
    };
    // a straight upright column of ink (the stem of B, E, P...), found from the raster rather than the
    // skeleton, whose sharp corners can fold the stem and a bar into one stroke: [x0, x1] or null
    const columnSpan = (side) => {
      const ya = Math.max(G.y0, 0) + (m.cap * 0.12), yb = Math.min(G.y1, m.cap) - m.cap * 0.12;
      const r0 = Math.round((A.oy - yb) * R), r1 = Math.round((A.oy - ya) * R);
      if (r1 - r0 < 4) return null;
      const full = [];
      for (let x = 0; x < A.w; x++) {
        let n = 0;
        for (let r = r0; r <= r1; r++) n += A.ink[r * A.w + x];
        full.push(n >= (r1 - r0 + 1) * 0.92);
      }
      const runs2 = [];
      let st = -1;
      for (let x = 0; x <= A.w; x++) {
        const on = x < A.w && full[x];
        if (on && st < 0) st = x;
        if (!on && st >= 0) { if ((x - st) / R > sw * 0.4) runs2.push([A.ox + st / R, A.ox + x / R]); st = -1; }
      }
      if (!runs2.length) return null;
      return side === 'right' ? runs2[runs2.length - 1] : runs2[0];
    };
    const leftStem = !lower && 'BDEFPRLKH'.includes(ch) ? columnSpan('left') : null;

    // serifs: short strokes that end on a guide line and do not run upright
    // and that finish a stroke: everything else at their joint runs off to one side only
    // (this keeps the crossbar of a t, which a stem crosses, from counting as a serif)
    const forkOf = (b) => A.forks.find((f) => f.touch.includes(b.id));
    const finishes = (b) => {
      const f = forkOf(b);
      if (!f) return false;
      const fy = A.oy - (f.cy + 0.5) / R, tol = em * 0.03;
      const others = f.touch.filter((id) => id !== b.id).map((id) => B[id]).filter((o) => !(o.terminal && o.len < em * 0.2 && (o.y1 - o.y0) < em * 0.12));
      if (!others.length) return true;
      return others.every((o) => o.y1 <= fy + tol) || others.every((o) => o.y0 >= fy - tol);
    };
    const serifs = B.filter((b) => b.terminal && !inStem(b) && b.len < em * 0.2 && b.end && nearLine(b.end[1]) && !vertical(b) && (b.y1 - b.y0) < em * 0.12 && finishes(b));
    // spur: a short stroke at the lower right of an a
    if (ch === 'a') {
      const spur = B.filter((b) => b.terminal && !inStem(b) && b.len < em * 0.3 && b.y0 < m.xh * 0.22 && (b.x0 + b.x1) / 2 > cx + w * 0.1).sort((p, q) => p.y0 - q.y0)[0];
      // only what sticks out to the right of the stem
      const heavy = Math.max(sw, ...B.filter(vertical).map((b) => b.midThick));
      if (spur) { add('spur', [spur.id], (x) => x > spur.x0 + heavy * 0.55); used.add(spur.id); }
    }
    // ear and loop of a double-story g
    if (doubleG) {
      const ear = B.filter((b) => b.terminal && b.y1 > m.xh * 0.7 && (b.x0 + b.x1) / 2 > cx).sort((p, q) => q.x1 - p.x1)[0];
      const up = G.counters.reduce((a, b) => (b.y0 > a.y0 ? b : a));
      const runAt = inkRuns((up.y0 + up.y1) / 2).find(([a]) => a >= up.x1 - 1);
      const bowlEdge = runAt ? runAt[1] : up.x1 + sw;
      if (ear) { add('ear', [ear.id], (x) => x > bowlEdge); used.add(ear.id); }
      const loop = B.filter((b) => b.y0 < -m.xh * 0.1 && !used.has(b.id)).map((b) => b.id);
      add('loop', loop, (x, y) => y < m.xh * 0.06);
      loop.forEach((i) => used.add(i));
    }
    // teardrop terminal: a free stroke end that swells into a ball
    const balls = lower && 'acfjry'.includes(ch) ? B.filter((b) => b.terminal && !used.has(b.id) && !inStem(b) && b.endThick > Math.max(b.midThick * 1.25, sw * 1.1) && b.ball[1] > m.xh * 0.15) : [];
    if (balls.length) {
      const b = balls.sort((p, q) => q.endThick - p.endThick)[0];
      const [ex, ey] = b.ball, rad = b.endThick * 0.62;
      add('terminal', [b.id], (x, y) => (x - ex) ** 2 + (y - ey) ** 2 < rad * rad);
    }
    const free = serifs.filter((b) => !used.has(b.id));
    const onBase = free.filter((b) => Math.abs(b.end[1]) < em * 0.07);
    const onTop = free.filter((b) => Math.abs(b.end[1]) >= em * 0.07);
    // a serif is only what reaches out past the stroke it finishes (both ends, for a bilateral serif)
    const serifTest = (list, top) => {
      // the stroke a serif finishes, measured as the run of ink it makes a little way past the serif
      // (above a baseline serif, below a cap-line serif); the serif is only what reaches out beyond it
      const spans = [];
      list.forEach((b) => {
        const f = forkOf(b);
        if (!f) return;
        const fxu = A.ox + (f.cx + 0.5) / R;
        const yS = top ? Math.min(...list.map((o) => o.y0)) - sw * 1.6 : Math.max(...list.map((o) => o.y1)) + sw * 1.6;
        const run = inkRuns(yS).find(([a, c]) => fxu >= a - sw && fxu <= c + sw);
        if (run && !spans.some((s2) => Math.abs(s2[0] - run[0]) < 1)) spans.push(run);
      });
      const edge = 0.5 / R;
      return (x) => spans.every(([a, c]) => x < a - edge || x > c + edge);
    };
    add('serif', onBase.map((b) => b.id), serifTest(onBase, false));
    add('serif-top', onTop.map((b) => b.id), serifTest(onTop, true));
    free.forEach((b) => used.add(b.id));
    // arms: flat strokes at the top of a capital
    // arms: the bar at the top of a capital, either side of the stem
    // only letters whose top bar is free at an end (not B, P, R or D, where the bar closes a bowl)
    if (!lower && 'EFTZ'.includes(ch)) {
      const arms = B.filter((b) => !used.has(b.id) && !inStem(b) && (b.x1 - b.x0) > (b.y1 - b.y0) && b.y1 > m.cap * 0.75);
      if (arms.length) {
        // the whole bar and the serifs that drop from its ends, but not the stem's column through it
        const off = leftStem && 'EF'.includes(ch) ? (x) => x > leftStem[1] + 0.5 / R : offCol(col);
        add('arm', arms.map((b) => b.id), off);
      }
    }
    // a short upright (the right side of an a) still owns its joints, but is not shown as a stem
    const tallStem = stem.length && Math.max(...stem.map((b) => b.y1)) - Math.min(...stem.map((b) => b.y0)) > m.xh * 0.45;
    const stemH = stem.length ? Math.max(...stem.map((b) => b.y1)) - Math.min(...stem.map((b) => b.y0)) : 0;
    const rasterStem = !lower && leftStem && stemH < m.cap * 0.75 && (G.y1 - Math.max(G.y0, 0)) > m.cap * 0.8;
    if (tallStem && !rasterStem) {
      const low = Math.min(...stem.map((b) => b.y0));
      // a stem that curls away at its foot (J, f, t): keep only the upright column
      const heavy = Math.max(sw, ...stem.map((b) => b.midThick));
      let test = null;
      if (stem.length === 1 && (S.x1 - S.x0) > heavy * 2.2) {
        const xs = S.px.map(A.fx).filter((x, k) => A.fy(S.px[k]) > (S.y0 + S.y1) / 2).sort((p, q) => p - q);
        const sx = xs[xs.length >> 1];
        test = (x, y) => Math.abs(x - sx) < heavy * 0.62 + 2 / R && y > S.y0 + heavy * 0.8;
      }
      // single-story g: the stem is the whole upright on the right, from the top down to the baseline,
      // not just the stretch between the traced joints (below the baseline it is the tail)
      const gRun = ch === 'g' && !doubleG && inkRuns(m.xh * 0.5).slice(-1)[0];
      if (gRun) add('stem', B.map((b) => b.id), (x, y) => x >= gRun[0] - 0.5 / R && x <= gRun[1] + 0.5 / R && y > 0);
      else add('stem', stem.map((b) => b.id), test);
    } else if (rasterStem) {
      const [a, c] = leftStem;
      add('stem', B.map((b) => b.id), (x) => x >= a - 0.5 / R && x <= c + 0.5 / R);
    }
    // ascender: the strokes above the x-height (not the bowl or arch that only reaches it)
    if (lower && !'ij'.includes(ch) && G.y1 > m.xh * 1.15) {
      const up = B.filter((b) => (b.y1 > m.xh * 1.12 && (vertical(b) || inStem(b))) || (b.y0 > m.xh * 0.97));
      add('ascender', up.map((b) => b.id), (x, y) => y > m.xh);
    }
    // below the baseline: a descender on p and q, a tail elsewhere
    if (ch === 'Q') {
      const tq = B.filter((b) => b.terminal && !used.has(b.id) && b.end && b.end[1] < m.cap * 0.5 && b.y1 < m.cap * 0.55 && b.y0 < m.cap * 0.3 && b.x1 > G.x0 + w * 0.4);
      // a straight tail that crosses the bowl (Inter, Roboto Slab): the whole bar, through the bowl too
      const pts = []; tq.forEach((b) => b.px.forEach((i) => pts.push([A.fx(i), A.fy(i)])));
      let tailTest = null, tailIds = tq.map((b) => b.id);
      if (pts.length > 8) {
        const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        let sxx = 0, syy = 0, sxy = 0; pts.forEach(([x, y]) => { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); });
        const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
        const perp = pts.map(([x, y]) => Math.abs((x - mx) * uy - (y - my) * ux));
        const rms = Math.sqrt(perp.reduce((a, d) => a + d * d, 0) / perp.length);
        if (rms < sw * 0.3) {
          const along = pts.map(([x, y]) => (x - mx) * ux + (y - my) * uy);
          const lo = Math.min(...along) - sw, hi = Math.max(...along) + sw;
          const half = Math.max(...tq.map((b) => b.midThick)) / 2 + 1 / R;
          tailIds = B.map((b) => b.id);
          tailTest = (x, y) => { const a = (x - mx) * ux + (y - my) * uy; return a > lo && a < hi && Math.abs((x - mx) * uy - (y - my) * ux) < half; };
        }
      }
      add('tail', tailIds, tailTest);
      tq.forEach((b) => used.add(b.id));
    } else if (!doubleG && G.y0 < -m.xh * 0.12) {
      const down = B.filter((b) => b.y0 < -m.xh * 0.05 && !used.has(b.id)).map((b) => b.id);
      const straight = lower && !'gjy'.includes(ch);
      // the tail of Q or R is its whole stroke; elsewhere, the part below the baseline
      add(straight ? 'descender' : 'tail', down, 'QR'.includes(ch) ? null : (x, y) => y < 0);
    }
    // bowl: the curved strokes around a closed counter
    // only curved letters: A's triangle and e's eye are counters without a bowl
    if ('abdgopqBDOPQR'.includes(ch)) G.counters.forEach((c) => {
      if (doubleG && c.y0 < m.xh * 0.3) return;
      const pad = sw * 1.5;
      const ids = B.filter((b) => !inStem(b) && !vertical(b) && !used.has(b.id) &&
        b.x0 > c.x0 - pad && b.x1 < c.x1 + pad && b.y0 > c.y0 - pad && b.y1 < c.y1 + pad).map((b) => b.id);
      // the bowl's band: its counter plus the stroke above and below it, measured through the counter's middle
      const xm = (c.x0 + c.x1) / 2, thick = (y, dir) => { let t = 0; const stp = 1 / R; while (t < sw * 3) { const r = inkRuns(y + dir * (t + stp)); if (!r.some(([a, b2]) => xm >= a && xm <= b2)) break; t += stp; } return t; };
      const yLo = c.y0 - thick(c.y0, -1) - 1 / R, yHi = c.y1 + thick(c.y1, 1) + 1 / R;
      // the stem's real edges, from the ink at the stem's middle (the traced width can run thin)
      const sRun = S && inkRuns((S.y0 + S.y1) / 2).find(([a, b2]) => col.x >= a - 1 && col.x <= b2 + 1);
      const xOk = leftStem ? (x) => x > leftStem[1] + 0.5 / R : sRun ? ((c.x0 + c.x1) / 2 < col.x ? (x) => x < sRun[0] - 0.5 / R : (x) => x > sRun[1] + 0.5 / R) : S ? offCol(col) : () => true;
      // where a B's two bowls meet, the upper bowl's curve dips into this band: above the counter, keep
      // only the bar over it (plus a little of the curve's corner)
      const tTop = thick(c.y1, 1);
      const waist = 'BR'.includes(ch) ? (x, y) => y <= c.y1 || x <= c.x1 : () => true;
      // B, D, P, R: the bowl is everything right of the stem in its band, whichever stroke the tracing gave it to,
      // so its edge at a B's waist is the bar's top, not a seam between two traced strokes
      if ('BDPR'.includes(ch) && ids.length && !todo.some((t) => t[0] === 'bowl')) add('bowl', B.map((b) => b.id), (x, y) => xOk(x) && y > yLo && y < yHi);
      else if (ids.length && !todo.some((t) => t[0] === 'bowl')) add('bowl', ids, (x, y) => xOk(x) && y > yLo && y < yHi && waist(x, y));
    });
    // shoulder: the arch that leaves the stem near the x-height
    if (lower && 'hmnr'.includes(ch) && S) {
      const arch = B.filter((b) => !inStem(b) && !used.has(b.id) && b.y1 > m.xh * 0.75 && b.y1 < m.xh * 1.12 && b.x1 > S.x1 + sw);
      add('shoulder', arch.map((b) => b.id), (x, y) => y > m.xh * 0.45 && x > col.x + col.half);
    }
    // who owns each joint: a serif pair keeps its joint, an arm keeps the top of a T,
    // otherwise the stem, otherwise the longest stroke there
    const role = {};
    todo.forEach(([id, ids]) => ids.forEach((b) => { if (!role[b]) role[b] = id; }));
    A.forks.forEach((f) => {
      const T = f.touch.map((i) => B[i]);
      const by = (r) => T.filter((b) => role[b.id] === r || (r === 'serif' && role[b.id] === 'serif-top'));
      const pick = by('arm').length ? by('arm') : T.filter(inStem).length ? T.filter(inStem) : by('serif').length >= 2 ? by('serif') : T;
      f.owner = pick.sort((p, q) => q.len - p.len)[0].id;
    });
    // Rebuild the strokes at each joint as straight bands (the stroke's line, measured clear of
    // the joint, at its own width), so a highlight edge runs along the stroke it meets.
    A.own = A.owner.slice();
    const { w: W, h: H, dt, ink } = A;
    A.forks.forEach((f) => {
      const reach = f.r * 3.2;
      const d2 = (i) => ((i % W) - f.cx) ** 2 + (((i / W) | 0) - f.cy) ** 2;
      const band = (b) => {
        let pts = b.px.filter((i) => d2(i) > (f.r * 1.3) ** 2 && d2(i) < (reach * 1.3) ** 2);
        if (pts.length < 4) pts = b.px.filter((i) => d2(i) < (reach * 1.3) ** 2);
        if (pts.length < 2) return null;
        let mx = 0, my = 0;
        pts.forEach((i) => { mx += i % W; my += (i / W) | 0; });
        mx /= pts.length; my /= pts.length;
        let sxx = 0, syy = 0, sxy = 0;
        pts.forEach((i) => { const dx = (i % W) - mx, dy = ((i / W) | 0) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
        const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const ds = pts.map((i) => dt[i]).sort((p, q) => p - q);
        return { mx, my, ux, uy, half: ds[ds.length >> 1] + 0.6, sf: (f.cx - mx) * ux + (f.cy - my) * uy };
      };
      const paint = (b, full) => {
        const L = band(b);
        if (!L) return;
        for (let y = Math.floor(f.cy - reach); y <= Math.ceil(f.cy + reach); y++) for (let x = Math.floor(f.cx - reach); x <= Math.ceil(f.cx + reach); x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const i = y * W + x;
          if (!ink[i] || (x - f.cx) ** 2 + (y - f.cy) ** 2 > reach * reach) continue;
          const dx = x - L.mx, dy = y - L.my;
          if (Math.abs(dx * L.uy - dy * L.ux) > L.half) continue;
          const sp = dx * L.ux + dy * L.uy;
          if (!full && (sp - L.sf) * Math.sign(0 - L.sf) < -1.5) continue; // only on its own side of the joint (with a hair of overlap)
          A.own[i] = b.id;
        }
      };
      // the stroke that runs through the joint: the owner and the branch that carries on in its line
      const away = (b) => {
        const L = band(b);
        if (!L) return null;
        const vx = L.mx - f.cx, vy = L.my - f.cy, n = Math.hypot(vx, vy) || 1;
        return [vx / n, vy / n];
      };
      const ov = away(B[f.owner]);
      let partner = null, best = -0.6;
      f.touch.forEach((id) => {
        if (id === f.owner || !ov) return;
        const v = away(B[id]);
        if (v && -(v[0] * ov[0] + v[1] * ov[1]) > best) { best = -(v[0] * ov[0] + v[1] * ov[1]); partner = id; }
      });
      f.touch.filter((id) => id !== f.owner && id !== partner).forEach((id) => paint(B[id], false));
      if (partner !== null) { paint(B[partner], false); paint(B[f.owner], false); }
      else paint(B[f.owner], true);
    });
    // tidy the seams: each pixel takes the most common owner around it (removes slivers)
    for (let pass = 0; pass < 2; pass++) {
      const next = A.own.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!ink[i]) continue;
        const cnt = new Map();
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * W + dx;
          if (ink[j]) cnt.set(A.own[j], (cnt.get(A.own[j]) || 0) + 1);
        }
        let best = A.own[i], bc = cnt.get(best) || 0;
        cnt.forEach((c, k) => { if (c > bc + 1) { best = k; bc = c; } });
        next[i] = best;
      }
      A.own = next;
    }
    todo.forEach(([id, ids, test]) => {
      const reg = maskPath(A, ids, test);
      if (reg) out[id] = { id, reg, branches: ids };
    });
    const res = { parts: out, A };
    if (key) cache.set(key, res);
    return res;
  }

  return { analyze, detect, maskPath, R };
})();
