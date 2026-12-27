/* Every animation in the piece, by name. All times are in seconds.

   assets() lists what is on the page right now: each asset has an id, a plain name and its effects,
   and each effect has a start time and a length. To change one moment, add a line to SET:
     'letter-3.write': [1.6, 1.2]     // [start, length]
   The timeline page (timeline/) reads this same list, so what it shows is what plays. */
(() => {
  const SET = {};

  // played only when Replay is clicked: the page fades out before the intro starts again
  const REPLAY_OUT = 0.35;

  const DRAW = 'cubic-bezier(.2,.7,.2,1)', SETTLE = 'cubic-bezier(.2,.8,.2,1)', GLIDE = 'cubic-bezier(.45,0,.2,1)', SWELL = 'cubic-bezier(.3,0,.2,1)';
  // a single keyframe at 0 (or 1) animates from (or to) whatever the stylesheet says
  const from = (o, easing) => [{ ...o, offset: 0, easing }];
  const FX = {
    outline: { label: 'Draws itself', frames: (n) => [{ strokeDashoffset: getComputedStyle(n).getPropertyValue('--len').trim(), easing: DRAW }, { strokeDashoffset: '0px' }] },
    swell: { label: 'Swells', frames: () => [{ transform: 'none', easing: SWELL }, { transform: 'scale(1.12)', offset: 0.5, easing: SWELL }, { transform: 'none' }] },
    turn: { label: 'Swells and turns', frames: () => [{ transform: 'none', easing: SWELL }, { transform: 'scale(1.14) rotate(-9deg)', offset: 0.5, easing: SWELL }, { transform: 'none' }] },
    out: { label: 'Fades out', frames: () => [{ opacity: 1, easing: 'ease' }, { opacity: 0 }] },
    slideR: { label: 'Slides in from the left', frames: () => [{ opacity: 0, transform: 'translateX(-60%) scaleX(.15)', easing: SETTLE }, { opacity: 1, transform: 'none' }] },
    slideL: { label: 'Slides in from the right', frames: () => [{ opacity: 0, transform: 'translateX(60%) scaleX(.15)', easing: SETTLE }, { opacity: 1, transform: 'none' }] },
    fade: { label: 'Fades in', frames: () => from({ opacity: 0 }, 'ease') },
    show: { label: 'Fades in', frames: () => [{ opacity: 0, visibility: 'hidden', offset: 0, easing: 'ease' }, { visibility: 'visible', offset: 1 }] },
    line: { label: 'Fades in', frames: () => from({ borderColor: 'transparent' }, 'ease') },
    rise: { label: 'Rises into place', frames: () => [{ transform: 'translateY(14%)', easing: SETTLE }, { transform: 'none' }] },
    write: { label: 'Writes its outline', frames: () => [{ strokeDashoffset: 1, easing: DRAW }, { strokeDashoffset: 0 }] },
    fill: { label: 'Fills white', frames: () => [{ fillOpacity: 0, strokeWidth: 1.5, easing: 'ease' }, { fillOpacity: 1, strokeWidth: 0 }] },
    grow: { label: 'Grows', frames: () => [{ opacity: 0, transform: 'scaleY(0)', easing: SETTLE }, { opacity: 1, transform: 'none' }] },
    enter: { label: 'Fades in and settles', frames: () => [{ opacity: 0, transform: 'translateY(14px)', easing: SETTLE }, { opacity: 1, transform: 'none' }] },
    up: { label: 'Slides up', frames: () => [{ translate: '0 ' + lift + 'px', easing: GLIDE }, { translate: '0 0' }] }
  };

  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const round = (x) => Math.round(x * 1000) / 1000;
  let lift = 0;

  function assets() {
    const out = [];
    // effects: [name, start, length]
    const add = (group, id, name, els, ...fx) => {
      els = [].concat(els).filter((n) => n && n.getClientRects().length);
      if (!els.length) return;
      out.push({ group, id, name, els, fx: fx.map(([k, start, dur]) => {
        const base = [round(start), dur], now = SET[id + '.' + k] || base;
        return { k, label: FX[k].label, base, start: now[0], dur: now[1] };
      }) });
    };
    const UP = [7, 0.9], IN = [7.55, 0.6];

    add('Title', 'title', 'Title', $('#title'), ['enter', 1.2, 1.1], ['up', ...UP]);

    add('Circle and square', 'circle', 'Circle', $('#stage .deco circle'), ['outline', 0, 1.5], ['swell', 5.5, 1.3], ['out', 7, 0.6]);
    add('Circle and square', 'square', 'Square', $('#stage .deco rect'), ['outline', 0.35, 1.5], ['turn', 5.5, 1.3], ['out', 7, 0.6]);

    $$('#stage .gl').forEach((n, i) => add('Guide lines', n.dataset.a, n.dataset.name, n, [i % 2 ? 'slideL' : 'slideR', 0.9 + i * 0.14, 1]));
    $$('#stage .gltext').forEach((n) => add('Guide lines', n.dataset.a, n.dataset.name, n, ['fade', 1.5 + n.dataset.i * 0.14, 0.5]));

    $$('#stage .glyph').forEach((n, i) => add('Letters', 'letter-' + (i + 1), 'Letter ' + (i + 1) + ': ' + n.dataset.name, n,
      ['write', 1.8 + i * 0.11, 1.2], ['rise', 1.8 + i * 0.11, 0.9], ['fill', 2.9 + i * 0.11, 0.5]));

    $$('#stage .measure').forEach((n) => add('Height arrows', n.dataset.a, n.dataset.name, n, ['grow', 3.6, 0.7]));

    $$('#stage .hl').map((n) => [n, +n.dataset.x]).sort((a, b) => a[1] - b[1])
      .forEach(([n, x]) => add('Highlights', 'part-' + n.dataset.k, n.dataset.name, n, ['fade', 4.2 + x * 0.9, 0.45]));

    add('Whole word', 'word', 'Whole word and its lines', $('#stage'), ['up', ...UP]);

    const show = (group, id, name, sel) => add(group, id, name, typeof sel === 'string' ? $$(sel) : sel, ['show', ...IN]);
    show('Under the word', 'show-all', 'Show all labels button', '#reveal-all');
    show('Under the word', 'prev', 'Previous part link', '#prev-part');
    show('Under the word', 'next', 'Next part link', '#next-part');
    show('Under the word', 'legend', 'Numbered parts list', '#legend');
    show('Explanation', 'loupe', 'Enlarged letter', '#loupe:not(.empty)');
    add('Explanation', 'explain-bar', 'Raspberry line', $('#definition'), ['line', ...IN]);
    show('Explanation', 'explain-heading', 'Heading (Pick a part)', '#definition > h3');
    show('Explanation', 'explain-text', 'Text beside the heading', '#definition > :not(h3)');
    add('Controls', 'divider', 'Divider line', $('#controls'), ['line', ...IN]);
    show('Controls', 'typeface-label', 'Typeface label', '.tf > legend');
    $$('#fonts label').forEach((n) => { const f = n.querySelector('input'); show('Controls', 'font-' + f.value, n.textContent.trim() + ' button', [n]); });
    show('Controls', 'word-label', 'Your word label', '.word .lbl');
    show('Controls', 'word-box', 'Your word box', '#word-input');
    show('Controls', 'word-show', 'Show button', '.word-row button');
    show('Controls', 'word-note', 'Your word note', '#word-note, #word-msg');
    show('Controls', 'word-reset', 'Back to Typography link', '#word-reset');
    show('Controls', 'challenge-note', 'Challenge note', '#challenge-note');
    show('Controls', 'challenge', 'Take the challenge button', '#to-practice');
    show('Links', 'about', 'About this typeface', '#about-wrap');
    show('Links', 'missing', 'Not in this typeface', '#missing-wrap');
    show('Links', 'keys', 'Accessibility (experimental)', '#controls .more > .disclosure:last-child');
    show('Challenge', 'quiz', 'Challenge panel', '#quiz');
    return out;
  }

  /* ---------- playing ---------- */

  let run = null; // { list, anims, clock, total, skipTo, onEnd }

  // how far the title and word must move down for the pair to sit in the middle of the screen
  function measureLift() {
    const t = $('#title').getBoundingClientRect(), st = $('#stage').getBoundingClientRect();
    lift = Math.max(0, Math.round(innerHeight / 2 - (t.top + st.bottom) / 2));
  }
  function build(at, playing) {
    if (run.clock) run.clock.onfinish = null;
    run.anims.forEach((a) => a.cancel());
    measureLift();
    run.list = assets();
    run.anims = [];
    run.total = 0;
    run.skipTo = Infinity;
    const make = (n, frames, start, dur) => new Animation(new KeyframeEffect(n, frames, { delay: start * 1000, duration: Math.max(1, dur * 1000), fill: 'both' }), document.timeline);
    run.list.forEach((a) => a.fx.forEach((f) => {
      run.total = Math.max(run.total, f.start + f.dur);
      if (f.k === 'up') run.skipTo = Math.min(run.skipTo, f.start);
      a.els.forEach((n) => run.anims.push(make(n, FX[f.k].frames(n), f.start, f.dur)));
    }));
    if (run.skipTo === Infinity) run.skipTo = run.total;
    run.clock = make(document.body, null, 0, run.total);
    if (!run.hold) run.clock.onfinish = stop;
    run.anims.push(run.clock);
    if (window.MOTION.onBuild) window.MOTION.onBuild(run); // the timeline page listens here
    // one clock: every animation starts from the same moment, or waits at it
    run.anims.forEach((a) => { a.playbackRate = run.rate; if (playing) a.play(); else a.pause(); a.currentTime = at * 1000; });
  }
  const time = () => (run ? Math.min(run.total, (run.clock.currentTime || 0) / 1000) : 0);
  function play(opts = {}) {
    stop();
    $('#stage').classList.add('intro');
    run = { anims: [], rate: 1, playing: true, hold: !!opts.hold, onEnd: opts.onEnd };
    build(0, true);
  }
  function stop() {
    if (!run) return;
    const r = run;
    run = null;
    r.clock.onfinish = null;
    r.anims.forEach((a) => a.cancel());
    $('#stage').classList.remove('intro');
    if (r.onEnd) r.onEnd();
  }
  function seek(t) { if (run) run.anims.forEach((a) => { a.currentTime = t * 1000; }); }
  // a click or key jumps to the slide up, which still plays
  function skip() { if (run && time() < run.skipTo) seek(run.skipTo); }
  function setPlaying(on, rate) {
    if (!run) return;
    if (rate) run.rate = rate;
    run.playing = on;
    const t = time();
    run.anims.forEach((a) => { a.playbackRate = run.rate; if (on) a.play(); else a.pause(); a.currentTime = t * 1000; });
  }
  // the page was drawn again (a resize, say): pick up at the same moment on the new elements
  function refresh() { if (run) build(time(), run.playing); }

  function fadeOut(done) {
    const els = [$('#title'), $('#stage'), $('#side'), ...$$('#stage-wrap > .pactions'), $('#legend')];
    const anims = els.map((n) => n.animate([{}, { opacity: 0 }], { duration: REPLAY_OUT * 1000, easing: 'ease', fill: 'forwards' }));
    anims[0].onfinish = () => { done(); anims.forEach((a) => a.cancel()); };
  }

  window.MOTION = { SET, REPLAY_OUT, play, stop, seek, skip, setPlaying, refresh, fadeOut, time, get run() { return run; } };
})();
