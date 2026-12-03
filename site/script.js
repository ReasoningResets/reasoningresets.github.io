(() => {
  'use strict';

  /* Tie an animation to the scroll position. Scrolling sets a target in
   * [0, 1]: 0 before the figure is in view, 1 once it has been revealed. The
   * value shown glides toward the target at a limited speed, so the animation
   * plays smoothly whatever the scrolling is like, and runs backward when the
   * reader scrolls back up. `duration` is the shortest time, in seconds, that
   * a full run may take.
   *
   * When the reader stops scrolling with the figure on screen, the animation
   * rests, then replays itself slowly: it eases back to the start and runs
   * forward again, with a pause at each end. As soon as the reader scrolls,
   * the value glides from wherever the replay is to the scroll target, so
   * there is no jump. */
  const scrollDriven = (element, apply, duration = 2) => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      apply(1);
      return { refresh: () => apply(1) };
    }
    const REST = 3.5;                  // seconds of stillness before a replay
    const REWIND = Math.max(1.6, duration * 0.7);
    const FORWARD = Math.max(7, duration * 2.6);
    const HOLD_START = 0.9;
    const HOLD_END = 4.5;
    const smooth = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
    let target = 0;
    let shown = 0;
    let frame = 0;
    let last = 0;
    let restTimer = 0;
    let replayFrom = 0;
    let replayStart = 0;
    const visible = () => {
      const box = element.getBoundingClientRect();
      const view = window.innerHeight;
      return Math.min(box.bottom, view) - Math.max(box.top, 0) > Math.min(box.height, view) * 0.5;
    };
    const follow = (now) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      const gap = target - shown;
      const limit = dt / duration;
      // Ease out over the last stretch; otherwise move at the speed limit.
      const move = Math.max(-limit, Math.min(limit, gap * (1 - Math.exp(-dt / 0.18))));
      shown = Math.abs(gap) < 0.0015 ? target : shown + move;
      apply(shown);
      frame = shown === target ? 0 : requestAnimationFrame(follow);
    };
    const replay = (now) => {
      if (!visible()) {
        frame = 0;
        return;
      }
      const cycle = REWIND + HOLD_START + FORWARD + HOLD_END;
      let t = (now - replayStart) / 1000;
      const first = t < cycle;
      t %= cycle;
      const from = first ? replayFrom : 1;
      if (t < REWIND) shown = from * (1 - smooth(t / REWIND));
      else if (t < REWIND + HOLD_START) shown = 0;
      else if (t < REWIND + HOLD_START + FORWARD) shown = (t - REWIND - HOLD_START) / FORWARD;
      else shown = 1;
      apply(shown);
      frame = requestAnimationFrame(replay);
    };
    const rest = () => {
      restTimer = 0;
      if (frame) {
        // Still gliding to the scroll target: check again shortly.
        restTimer = setTimeout(rest, 800);
        return;
      }
      if (!visible()) return;
      replayFrom = shown;
      replayStart = performance.now();
      frame = requestAnimationFrame(replay);
    };
    const measure = () => {
      const box = element.getBoundingClientRect();
      const view = window.innerHeight;
      // Start when the top of the figure is well inside the screen. Finish
      // when its bottom has come into view, or after a good stretch of
      // scrolling for a short figure.
      const start = view * 0.7;
      const end = Math.min(view * 0.95 - box.height, start - Math.max(260, view * 0.35));
      target = Math.max(0, Math.min(1, (start - box.top) / (start - end)));
      // Any scrolling hands control back to the scroll position.
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (target !== shown) {
        last = performance.now();
        frame = requestAnimationFrame(follow);
      }
      clearTimeout(restTimer);
      restTimer = setTimeout(rest, REST * 1000);
    };
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    apply(0);
    measure();
    return { refresh: () => apply(shown) };
  };

  const themeRoot = document.documentElement;
  const themeToggle = document.getElementById('theme-toggle');
  const applyTheme = (theme) => {
    const dark = theme === 'dark';
    themeRoot.dataset.theme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#14181c' : '#ffffff');
    if (!themeToggle) return;
    themeToggle.setAttribute('aria-pressed', dark ? 'true' : 'false');
    themeToggle.setAttribute('aria-label', dark ? 'Switch to day mode' : 'Switch to night mode');
  };
  applyTheme(themeRoot.dataset.theme === 'dark' ? 'dark' : 'light');
  themeToggle?.addEventListener('click', () => {
    const next = themeRoot.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('resets-theme', next); } catch (e) {}
    applyTheme(next);
  });

  const copyCite = document.getElementById('copy-cite');
  const bibtex = document.getElementById('bibtex');
  copyCite?.addEventListener('click', async () => {
    const text = bibtex?.textContent || '';
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    copyCite.classList.add('copied');
    copyCite.setAttribute('aria-label', 'Copied BibTeX');
    window.setTimeout(() => {
      copyCite.classList.remove('copied');
      copyCite.setAttribute('aria-label', 'Copy BibTeX');
    }, 1600);
  });

  /* ------------------------------------------------------------------------
   * Interactive figures: the reset window (#localizer-fig) and the map of
   * localizers (#localizer-map). Both draw from one shared state.
   *
   * Model, in the paper's notation and in units of tau. The coverage p_pi is
   * the on-policy mass of the improvable set. The localizer's accept set S
   * has recall gamma and also accepts a share `fa` of the states that are
   * not improvable. Then
   *   p_nu           = p_pi * gamma + fa * (1 - p_pi)   (mass of the accept set)
   *   1 - beta       = p_pi * gamma / p_nu              (precision)
   *   A_nu(pi+)     >= (1 - beta) * tau                 (the signal)
   * and Theorem 1(b) gives, relative to the exact oracle,
   *   samples        = 1 / (1 - beta)^2
   *   improvement    = (1 - beta) * gamma.
   * ------------------------------------------------------------------------ */
  const locFig = document.getElementById('localizer-fig');
  const mapFig = document.getElementById('localizer-map');
  if (locFig || mapFig) {
    const NS = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs, parent, text) => {
      const node = document.createElementNS(NS, tag);
      for (const key in attrs) node.setAttribute(key, attrs[key]);
      if (text !== undefined) node.textContent = text;
      parent.appendChild(node);
      return node;
    };
    const set = (node, attrs) => {
      for (const key in attrs) node.setAttribute(key, attrs[key]);
    };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const narrow = window.matchMedia('(max-width: 680px)');

    const MAX_MISS = 0.95;
    const state = { fa: 1, miss: 0, p: 0.1 };
    const derive = () => {
      const recall = 1 - state.miss;
      const area = state.p * recall;
      const width = area + state.fa * (1 - state.p);
      return { recall, area, width, precision: area / width };
    };

    const percent = (x) => {
      const value = 100 * x;
      if (value < 1e-7) return '0%';
      if (value >= 9.95) return `${Math.round(value)}%`;
      if (value >= 0.095) return `${value.toFixed(1)}%`;
      return value < 0.05 ? '<0.1%' : `${value.toFixed(1)}%`;
    };
    const times = (x) => {
      if (x >= 99.5) return `${Math.round(x).toLocaleString('en-US')}×`;
      if (x >= 9.95) return `${Math.round(x)}×`;
      return `${x.toFixed(1)}×`;
    };

    const faInput = document.getElementById('loc-fa');
    const recallInput = document.getElementById('loc-recall');
    const coverageInputs = Array.from(document.querySelectorAll('[data-loc-coverage]'));
    const outputs = {
      fa: document.getElementById('loc-fa-out'),
      recall: document.getElementById('loc-recall-out'),
      beta: document.getElementById('loc-rd-beta'),
      gamma: document.getElementById('loc-rd-gamma'),
      pnu: document.getElementById('loc-rd-pnu'),
      signal: document.getElementById('loc-rd-signal'),
      area: document.getElementById('loc-rd-area'),
      coverage: Array.from(document.querySelectorAll('[data-loc-coverage-out]'))
    };
    const syncControls = () => {
      const accepted = Math.round(state.fa * 100);
      const recallPct = Math.round((1 - state.miss) * 100);
      const coverage = Math.round(state.p * 100);
      if (faInput) faInput.value = String(100 - accepted);
      if (recallInput) recallInput.value = String(recallPct);
      coverageInputs.forEach((input) => { input.value = String(coverage); });
      if (outputs.fa) outputs.fa.textContent = `${accepted}%`;
      if (outputs.recall) outputs.recall.textContent = `${recallPct}%`;
      outputs.coverage.forEach((node) => { node.textContent = `${coverage}%`; });
      const { recall, width, precision } = derive();
      if (outputs.beta) outputs.beta.textContent = percent(1 - precision);
      if (outputs.gamma) outputs.gamma.textContent = percent(recall);
      if (outputs.pnu) outputs.pnu.textContent = percent(width);
      if (outputs.signal) outputs.signal.textContent = precision.toFixed(2);
      if (outputs.area) outputs.area.textContent = percent(recall);
    };

    /* ---------------- Figure 1: the accept set ---------------- */
    let strip = null;
    const buildStrip = () => {
      if (!locFig) return;
      while (locFig.firstChild) locFig.removeChild(locFig.firstChild);
      const small = narrow.matches;
      const L = small
        ? { vbW: 372, vbH: 552, x0: 30, xw: 330, base: 176, ht: 96,
            legendY: [240, 258, 276],
            measure: { x: 0, w: 372, titleY: 324, top: 368, base: 476, readY: 516 },
            update: { x: 0, w: 372, readY: 544 } }
        : { vbW: 760, vbH: 482, x0: 44, xw: 706, base: 196, ht: 104,
            legendY: [258],
            measure: { x: 0, w: 350, titleY: 304, top: 348, base: 456, readY: 380 },
            update: { x: 410, w: 350, readY: 420 } };
      locFig.setAttribute('viewBox', `0 0 ${L.vbW} ${L.vbH}`);

      // The line of visited states.
      make('text', { class: 'svg-row-title', x: 0, y: 16 }, locFig, 'Where the advantage is');
      make('text', { class: 'svg-row-sub', x: 0, y: 34 }, locFig,
        small ? 'Visited states, by on-policy probability.' : 'Visited states, laid out by on-policy probability. Height: advantage of the best action.');
      const top = L.base - L.ht;
      const windowBand = make('rect', { class: 'loc-window', y: top - 16, height: L.ht + 22 }, locFig);
      const missed = make('rect', { class: 'loc-area-missed', y: top, height: L.ht }, locFig);
      const captured = make('rect', { class: 'loc-area', y: top, height: L.ht }, locFig);
      const level = make('rect', { class: 'loc-level' }, locFig);
      make('path', { class: 'loc-axis', d: `M${L.x0} ${top - 16} V${L.base} H${L.x0 + L.xw}` }, locFig);
      make('text', { class: 'svg-loc-tick', x: L.x0 - 8, y: top + 4, 'text-anchor': 'end' }, locFig, 'τ');
      make('text', { class: 'svg-loc-tick', x: L.x0 - 8, y: L.base + 4, 'text-anchor': 'end' }, locFig, '0');
      make('path', { class: 'loc-tickline', d: `M${L.x0 - 4} ${top} H${L.x0}` }, locFig);
      const bracket = make('path', { class: 'loc-bracket', d: '' }, locFig);
      // A symbol with a subscript, as native SVG text.
      const symbol = (node, base, subscript) => {
        make('tspan', {}, node, base);
        make('tspan', { dy: 4, 'font-size': 9.5 }, node, subscript);
        make('tspan', { dy: -4 }, node, '');
      };
      const bracketLabel = make('text', { class: 'svg-loc-blue', y: L.base + 36, 'text-anchor': 'middle' }, locFig, '');
      make('tspan', {}, bracketLabel, 'accept set, width ');
      symbol(make('tspan', { 'font-style': 'italic' }, bracketLabel), 'p', 'ν');
      // Width of the improvable block.
      const coverageDim = make('path', { class: 'loc-dim', d: '' }, locFig);
      const coverageLabel = make('text', { class: 'svg-loc-math', y: top - 13, 'text-anchor': 'middle' }, locFig, '');
      symbol(coverageLabel, 'p', 'π');
      // Height of the dashed rectangle.
      const levelLabel = make('text', { class: 'svg-loc-math-blue' }, locFig, '(1 − β) τ');

      // Legend.
      const legend = (x, y, cls, label) => {
        make('rect', { class: cls, x, y: y - 10, width: 14, height: 11 }, locFig);
        make('text', { class: 'svg-loc-label', x: x + 20, y }, locFig, label);
      };
      if (small) {
        legend(0, L.legendY[0], 'loc-area', 'advantage in the accept set');
        legend(0, L.legendY[1], 'loc-area-missed', 'missed improvable states');
        legend(0, L.legendY[2], 'loc-level', 'average over the accept set (the signal)');
      } else {
        legend(0, L.legendY[0], 'loc-area', 'advantage in the accept set');
        legend(232, L.legendY[0], 'loc-area-missed', 'missed improvable states');
        legend(446, L.legendY[0], 'loc-level', 'average over the accept set (the signal)');
      }

      // Estimate: the advantage estimate under a fixed sample size.
      const M = L.measure;
      const V_MIN = -0.85;
      const V_MAX = 1.85;
      const SIGMA = 1 / 3; // the oracle's signal sits three standard errors from zero
      const mx = (v) => M.x + ((v - V_MIN) / (V_MAX - V_MIN)) * M.w;
      make('text', { class: 'svg-row-title', x: M.x, y: M.titleY }, locFig, 'Estimate');
      make('text', { class: 'svg-row-sub', x: M.x, y: M.titleY + 18 }, locFig, 'Advantage estimate from a fixed sample size.');
      const wrongArea = make('path', { class: 'loc-wrong', d: '' }, locFig);
      const curve = make('path', { class: 'loc-curve', d: '' }, locFig);
      make('path', { class: 'loc-axis', d: `M${M.x} ${M.base} H${M.x + M.w}` }, locFig);
      make('path', { class: 'loc-zero', d: `M${mx(0)} ${M.top - 6} V${M.base + 5}` }, locFig);
      make('path', { class: 'loc-zero', d: `M${mx(1)} ${M.top - 6} V${M.base + 5}` }, locFig);
      make('text', { class: 'svg-loc-tick', x: mx(0), y: M.base + 19, 'text-anchor': 'middle' }, locFig, '0');
      make('text', { class: 'svg-loc-tick', x: mx(1), y: M.base + 19, 'text-anchor': 'middle' }, locFig, 'τ');
      const meanLine = make('path', { class: 'loc-mean', d: '' }, locFig);
      // The two outcomes, relative to the exact oracle.
      const U = L.update;
      const RX = small ? M.x : U.x;
      const RW = small ? M.w : U.w;
      make('text', { class: 'svg-loc-label', x: RX, y: M.readY }, locFig, 'Samples needed, relative to the exact oracle');
      const rolloutText = make('text', { class: 'svg-loc-value', x: RX + RW, y: M.readY, 'text-anchor': 'end' }, locFig, '');
      make('text', { class: 'svg-loc-label', x: RX, y: U.readY }, locFig, 'Improvement, relative to the exact oracle');
      const improvementText = make('text', { class: 'svg-loc-value', x: RX + RW, y: U.readY, 'text-anchor': 'end' }, locFig, '');
      const gaussian = (mean, from, to) => {
        const peak = M.base - M.top;
        let d = `M${mx(from).toFixed(1)} ${M.base}`;
        for (let i = 0; i <= 80; i += 1) {
          const v = from + ((to - from) * i) / 80;
          const h = peak * Math.exp(-((v - mean) ** 2) / (2 * SIGMA * SIGMA));
          d += ` L${mx(v).toFixed(1)} ${(M.base - h).toFixed(1)}`;
        }
        return `${d} L${mx(to).toFixed(1)} ${M.base} Z`;
      };

      strip = () => {
        const { recall, area, width, precision } = derive();
        const xLeft = L.x0 + state.miss * state.p * L.xw;
        const xBlock = L.x0 + state.p * L.xw;
        const xRight = L.x0 + (state.miss * state.p + width) * L.xw;
        set(missed, { x: L.x0, width: Math.max(0, xLeft - L.x0) });
        set(captured, { x: xLeft, width: Math.max(0, xBlock - xLeft) });
        set(windowBand, { x: xLeft, width: xRight - xLeft });
        set(level, { x: xLeft, width: xRight - xLeft, y: L.base - precision * L.ht, height: precision * L.ht });
        bracket.setAttribute('d', `M${xLeft.toFixed(1)} ${L.base + 8} v8 H${xRight.toFixed(1)} v-8`);
        bracketLabel.setAttribute('x', clamp((xLeft + xRight) / 2, L.x0 + 62, L.x0 + L.xw - 62).toFixed(1));
        coverageDim.setAttribute('d', `M${L.x0} ${top - 10} v4 M${L.x0} ${top - 8} H${xBlock.toFixed(1)} M${xBlock.toFixed(1)} ${top - 10} v4`);
        coverageLabel.setAttribute('x', Math.max(L.x0 + 8, (L.x0 + xBlock) / 2).toFixed(1));
        const levelY = L.base - precision * L.ht;
        const roomRight = xRight + 70 < L.x0 + L.xw;
        set(levelLabel, roomRight
          ? { x: (xRight + 8).toFixed(1), y: (levelY + 4).toFixed(1), 'text-anchor': 'start' }
          : { x: (xRight - 8).toFixed(1), y: (levelY - 7).toFixed(1), 'text-anchor': 'end' });

        curve.setAttribute('d', gaussian(precision, V_MIN, V_MAX));
        wrongArea.setAttribute('d', gaussian(precision, V_MIN, 0));
        meanLine.setAttribute('d', `M${mx(precision).toFixed(1)} ${M.top} V${M.base}`);
        rolloutText.textContent = times(1 / (precision * precision));

        improvementText.textContent = percent(precision * recall);
      };
    };

    /* ---------------- Figure 2: localizers as rectangles ---------------- */
    // A localizer is drawn as a rectangle, recall wide and precision tall.
    // Its area, precision * recall, is proportional to the improvement that
    // Theorem 1 guarantees. Random resets are the strip with recall 1 and
    // precision p_pi; the exact oracle fills the unit square.
    let map = null;
    const buildMap = () => {
      if (!mapFig) return;
      while (mapFig.firstChild) mapFig.removeChild(mapFig.firstChild);
      const small = narrow.matches;
      const G = small
        ? { vbW: 372, vbH: 546, ox: 58, oy: 262, size: 228, tx: 0, ty: 334, tw: 372 }
        : { vbW: 760, vbH: 336, ox: 62, oy: 284, size: 256, tx: 410, ty: 60, tw: 350 };
      mapFig.setAttribute('viewBox', `0 0 ${G.vbW} ${G.vbH}`);
      const px = (recall) => G.ox + recall * G.size;
      const py = (precision) => G.oy - precision * G.size;

      make('rect', { class: 'loc-frame', x: G.ox, y: py(1), width: G.size, height: G.size }, mapFig);
      const randomRect = make('rect', { class: 'loc-rect-random', x: G.ox, width: G.size }, mapFig);
      const ownRect = make('rect', { class: 'loc-rect-own', x: G.ox }, mapFig);
      make('text', { class: 'svg-loc-tick', x: px(1) - 6, y: py(1) + 16, 'text-anchor': 'end' }, mapFig, 'exact oracle: the whole square');
      const randomLabel = make('text', { class: 'svg-loc-tick', x: px(1) - 6, 'text-anchor': 'end' }, mapFig, 'random resets');
      make('text', { class: 'svg-loc-tick', x: G.ox, y: G.oy + 17, 'text-anchor': 'middle' }, mapFig, '0');
      make('text', { class: 'svg-loc-tick', x: px(1), y: G.oy + 17, 'text-anchor': 'middle' }, mapFig, '1');
      make('text', { class: 'svg-loc-tick', x: G.ox - 8, y: py(1) + 4, 'text-anchor': 'end' }, mapFig, '1');
      make('text', { class: 'svg-loc-label', x: G.ox + G.size / 2, y: G.oy + 36, 'text-anchor': 'middle' }, mapFig, 'recall γ: improvable states accepted');
      make('text', {
        class: 'svg-loc-label', 'text-anchor': 'middle',
        transform: `translate(${G.ox - 30} ${G.oy - G.size / 2}) rotate(-90)`
      }, mapFig, 'precision 1 − β');
      // A larger, invisible grab area so the corner is easy to take with a thumb.
      const hit = make('circle', { class: 'loc-hit', r: 24 }, mapFig);
      const handle = make('circle', {
        class: 'loc-handle', r: 8, tabindex: 0, role: 'img',
        'aria-label': 'Corner of the current localizer. Drag, or use the arrow keys, to change its precision and recall.'
      }, mapFig);

      // Areas compared as bars.
      const BAR_X = G.tx + 118;
      const BAR_W = G.tw - 118 - 52;
      make('text', { class: 'svg-row-title', x: G.tx, y: G.ty }, mapFig, 'Area: precision × recall');
      const bar = (i, label, cls) => {
        const y = G.ty + 30 + i * 34;
        make('text', { class: 'svg-loc-label', x: G.tx, y: y + 4 }, mapFig, label);
        make('rect', { class: 'loc-bar-bg', x: BAR_X, y: y - 7, width: BAR_W, height: 12, rx: 2 }, mapFig);
        return {
          fill: make('rect', { class: cls, x: BAR_X, y: y - 7, width: 0, height: 12, rx: 2 }, mapFig),
          value: make('text', { class: 'svg-loc-value', x: G.tx + G.tw, y: y + 5, 'text-anchor': 'end' }, mapFig, '')
        };
      };
      const ownBar = bar(0, 'This localizer', 'loc-bar-own');
      const randomBar = bar(1, 'Random resets', 'loc-bar-random');
      const oracleBar = bar(2, 'Exact oracle', 'loc-bar-random');
      const verdictA = make('text', { class: 'svg-loc-value', x: G.tx, y: G.ty + 146 }, mapFig, '');
      const verdictB = make('text', { class: 'svg-loc-label', x: G.tx, y: G.ty + 168 }, mapFig, '');
      const samplesLine = make('text', { class: 'svg-loc-label', x: G.tx, y: G.ty + 200 }, mapFig, '');

      map = () => {
        const p = state.p;
        const { recall, precision } = derive();
        const product = precision * recall;
        set(randomRect, { y: py(p), height: p * G.size });
        set(randomLabel, { y: py(p) - 6 });
        set(ownRect, { y: py(precision), width: recall * G.size, height: precision * G.size });
        set(handle, { cx: px(recall).toFixed(1), cy: py(precision).toFixed(1) });
        set(hit, { cx: px(recall).toFixed(1), cy: py(precision).toFixed(1) });
        ownBar.fill.setAttribute('width', (BAR_W * product).toFixed(1));
        ownBar.value.textContent = percent(product);
        randomBar.fill.setAttribute('width', (BAR_W * p).toFixed(1));
        randomBar.value.textContent = percent(p);
        oracleBar.fill.setAttribute('width', BAR_W);
        oracleBar.value.textContent = '100%';
        const ratio = product / p;
        verdictA.textContent = Math.abs(ratio - 1) < 0.005
          ? 'Same area as random resets'
          : ratio > 1 ? `${times(ratio)} the area of random resets` : `${percent(ratio)} of the area of random resets`;
        verdictB.textContent = Math.abs(ratio - 1) < 0.005
          ? 'so the same guaranteed improvement per iteration.'
          : ratio > 1 ? 'so more guaranteed improvement per iteration.' : 'so less guaranteed improvement per iteration.';
        samplesLine.textContent = `Samples needed: ${times(1 / (precision * precision))} the exact oracle (set by the height).`;
      };

      // Dragging the corner picks a localizer by its precision and recall.
      const pick = (recall, precision) => {
        const p = state.p;
        const r = clamp(recall, 1 - MAX_MISS, 1);
        const q = clamp(precision, (p * r) / (p * r + 1 - p), 1);
        state.miss = 1 - r;
        state.fa = clamp((p * r * (1 - q)) / q / (1 - p), 0, 1);
        userActed();
      };
      const toLocal = (event) => {
        const box = mapFig.getBoundingClientRect();
        const scale = G.vbW / box.width;
        return [(event.clientX - box.left) * scale, (event.clientY - box.top) * scale];
      };
      let dragging = false;
      // On touch screens a swipe that starts away from the corner scrolls the
      // page; a drag from the corner moves it, and a tap sets it.
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const inSquare = (x, y) => !(x < G.ox - 12 || x > G.ox + G.size + 12 || y > G.oy + 12 || y < G.oy - G.size - 12);
      const nearCorner = (x, y) => Math.hypot(x - Number(handle.getAttribute('cx')), y - Number(handle.getAttribute('cy'))) < 34;
      mapFig.addEventListener('touchstart', (event) => {
        const t = event.touches[0];
        if (!t) return;
        const [x, y] = toLocal(t);
        if (nearCorner(x, y)) event.preventDefault();
      }, { passive: false });
      mapFig.addEventListener('click', (event) => {
        if (!coarse) return;
        const [x, y] = toLocal(event);
        if (inSquare(x, y)) pick((x - G.ox) / G.size, (G.oy - y) / G.size);
      });
      mapFig.addEventListener('pointerdown', (event) => {
        const [x, y] = toLocal(event);
        if (!inSquare(x, y)) return;
        if (coarse && event.pointerType !== 'mouse' && !nearCorner(x, y)) return;
        dragging = true;
        mapFig.setPointerCapture?.(event.pointerId);
        pick((x - G.ox) / G.size, (G.oy - y) / G.size);
        event.preventDefault();
      });
      mapFig.addEventListener('pointermove', (event) => {
        if (!dragging) return;
        const [x, y] = toLocal(event);
        pick((x - G.ox) / G.size, (G.oy - y) / G.size);
      });
      ['pointerup', 'pointercancel'].forEach((type) => mapFig.addEventListener(type, () => { dragging = false; }));
      handle.addEventListener('keydown', (event) => {
        const { recall, precision } = derive();
        const step = event.shiftKey ? 0.1 : 0.02;
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        pick(recall + move[0], precision + move[1]);
      });
    };

    /* ---------------- Shared drawing and controls ---------------- */
    const draw = () => {
      syncControls();
      if (strip) strip();
      if (map) map();
    };
    let interacted = false;
    const stopSweep = () => {};
    function userActed() {
      interacted = true;
      stopSweep();
      draw();
    }
    faInput?.addEventListener('input', () => { state.fa = 1 - Number(faInput.value) / 100; userActed(); });
    recallInput?.addEventListener('input', () => { state.miss = 1 - Number(recallInput.value) / 100; userActed(); });
    coverageInputs.forEach((input) => input.addEventListener('input', () => {
      state.p = Number(input.value) / 100;
      userActed();
    }));
    document.getElementById('loc-preset-random')?.addEventListener('click', () => { state.fa = 1; state.miss = 0; userActed(); });
    document.getElementById('loc-preset-oracle')?.addEventListener('click', () => { state.fa = 0; state.miss = 0; userActed(); });

    const build = () => {
      buildStrip();
      buildMap();
      draw();
    };
    build();
    narrow.addEventListener?.('change', build);

    // Until the reader touches a control, scrolling drives both figures, and
    // scrolling back up rewinds them. They share one state, so whichever
    // figure is on screen owns it.
    const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2);
    const onScreen = (node) => {
      if (!node) return false;
      const box = node.getBoundingClientRect();
      return box.bottom > 0 && box.top < window.innerHeight;
    };
    let owner = '';
    const drivers = {};
    // Accept-set figure: reject non-improvable states, then miss some
    // improvable ones.
    if (locFig) {
      drivers.strip = scrollDriven(locFig, (progress) => {
        if (interacted || owner !== 'strip') return;
        state.fa = 1 - 0.9 * ease(clamp(progress / 0.62, 0, 1));
        state.miss = 0.35 * ease(clamp((progress - 0.62) / 0.38, 0, 1));
        draw();
      }, 3);
    }
    // Rectangle figure: start as the strip of random resets, grow to the
    // exact oracle's square, then settle on an imperfect localizer.
    if (mapFig) {
      drivers.map = scrollDriven(mapFig, (progress) => {
        if (interacted || owner !== 'map') return;
        const up = ease(clamp(progress / 0.5, 0, 1));
        const down = ease(clamp((progress - 0.58) / 0.42, 0, 1));
        const precision = state.p + (1 - state.p) * up - 0.35 * down;
        const recall = 1 - 0.3 * down;
        state.miss = 1 - recall;
        state.fa = clamp((state.p * recall * (1 - precision)) / precision / (1 - state.p), 0, 1);
        draw();
      }, 3.5);
    }
    const chooseOwner = () => {
      const next = onScreen(mapFig) ? 'map' : onScreen(locFig) ? 'strip' : owner;
      if (next === owner) return;
      owner = next;
      drivers[owner]?.refresh();
    };
    window.addEventListener('scroll', chooseOwner, { passive: true });
    chooseOwner();
  }

  /* ------------------------------------------------------------------------
   * Tree figure (#traj-fig): the trajectories a policy can produce.
   *
   * Each node is a state and each edge a possible next thought, drawn as
   * thick as the probability that the policy takes it. A leaf is a correct
   * or an incorrect answer. The value of a node is its chance of ending
   * correct, and its advantage is the value of its best branch minus its
   * own. With tau = 0.25, the first fork (advantage 0.36) is improvable and
   * the second (0.10) is not. Shaded halos mark the accept set, which
   * narrows with the scroll position.
   * ------------------------------------------------------------------------ */
  const trajFig = document.getElementById('traj-fig');
  if (trajFig) {
    const NS = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs, text) => {
      const node = document.createElementNS(NS, tag);
      for (const key in attrs) node.setAttribute(key, attrs[key]);
      if (text !== undefined) node.textContent = text;
      trajFig.appendChild(node);
      return node;
    };
    // depth: steps from the prompt. across: position across the tree, 0 to 1.
    // visit: probability that the policy reaches the node.
    const nodes = {
      root: { depth: 0, across: 0.5, visit: 1 },
      n1: { depth: 1, across: 0.5, visit: 1 },
      fork: { depth: 2, across: 0.5, visit: 1, advantage: 0.36 },
      mild: { depth: 3, across: 0.28, visit: 0.6, advantage: 0.1 },
      bad: { depth: 3, across: 0.78, visit: 0.4 },
      up: { depth: 4, across: 0.14, visit: 0.54 },
      down: { depth: 4, across: 0.42, visit: 0.06 },
      bad2: { depth: 4, across: 0.78, visit: 0.4 },
      win: { depth: 5, across: 0.14, visit: 0.54, leaf: 'ok' },
      slip: { depth: 5, across: 0.42, visit: 0.06, leaf: 'bad' },
      lose: { depth: 5, across: 0.78, visit: 0.4, leaf: 'bad' }
    };
    const edges = [
      ['root', 'n1', 1], ['n1', 'fork', 1], ['fork', 'mild', 0.6, '0.6'], ['fork', 'bad', 0.4, '0.4'],
      ['mild', 'up', 0.54, '0.9'], ['mild', 'down', 0.06, '0.1'], ['up', 'win', 0.54], ['down', 'slip', 0.06],
      ['bad', 'bad2', 0.4], ['bad2', 'lose', 0.4]
    ];
    // Ten resets, followed through three methods. Each entry gives the state
    // a reset lands on under random resets, an imperfect localizer, and the
    // exact oracle. Random resets draw a depth uniformly and then a state by
    // its visit probability. A localizer works on a failed trajectory, so
    // its resets lie on the incorrect branch: at the fork, before it, or
    // just after it.
    const resets = [
      ['root', 'n1', 'fork'], ['root', 'n1', 'fork'], ['n1', 'n1', 'fork'], ['n1', 'fork', 'fork'],
      ['fork', 'fork', 'fork'], ['fork', 'fork', 'fork'], ['mild', 'fork', 'fork'], ['up', 'fork', 'fork'],
      ['bad', 'bad', 'fork'], ['bad2', 'bad', 'fork']
    ];
    // The slider runs from random resets (0) through an imperfect localizer
    // (0.5) to the exact oracle (1). Each reset travels along the tree in two
    // legs, one per half, and the legs overlap so that something is always
    // moving. `order` lists which resets move in each half, first to last.
    const order = [[6, 0, 7, 1, 9, 3], [2, 8, 9, 0, 1]];
    const legStart = [[0.03, 0.04], [0.47, 0.065]];
    const legSpan = [0.26, 0.22];
    const windows = resets.map(() => [null, null]);
    order.forEach((list, half) => list.forEach((i, k) => {
      windows[i][half] = legStart[half][0] + k * legStart[half][1];
    }));
    // Resets that share a state stack up in this order, lowest first.
    const priority = [4, 5, 6, 7, 3, 2, 8, 9, 0, 1];
    const parent = {};
    edges.forEach(([from, to]) => { parent[to] = from; });
    const lineage = (name) => (name ? [name, ...lineage(parent[name])] : []);
    // States passed on the way from one state to another along the tree.
    const route = (from, to) => {
      const up = lineage(from);
      const down = lineage(to);
      const meet = up.find((name) => down.includes(name));
      return [...up.slice(0, up.indexOf(meet) + 1), ...down.slice(0, down.indexOf(meet)).reverse()];
    };
    const legs = resets.map((r) => [route(r[0], r[1]), route(r[1], r[2])]);
    const ease = (u) => u * u * u * (u * (6 * u - 15) + 10);
    const unit = (x) => Math.max(0, Math.min(1, x));
    const qualityInput = document.getElementById('traj-quality');
    const countText = document.getElementById('traj-count');
    let quality = 0;
    let interacted = false;
    const narrow = window.matchMedia('(max-width: 680px)');
    let render = () => {};

    const build = () => {
      while (trajFig.firstChild) trajFig.removeChild(trajFig.firstChild);
      // Narrow screens: the tree grows down the page. Wide: left to right.
      const small = narrow.matches;
      const W = small ? 372 : 760;
      const H = small ? 388 : 296;
      trajFig.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const at = (n) => (small
        ? { x: 56 + n.across * 256, y: 30 + n.depth * 64 }
        : { x: 70 + n.depth * 126, y: 44 + n.across * 216 });
      const radius = (n) => 4 + 5 * Math.sqrt(n.visit);

      edges.forEach(([from, to, weight, label]) => {
        const a = at(nodes[from]);
        const b = at(nodes[to]);
        const d = small
          ? `M${a.x} ${a.y} C${a.x} ${(a.y + b.y) / 2} ${b.x} ${(a.y + b.y) / 2} ${b.x} ${b.y}`
          : `M${a.x} ${a.y} C${(a.x + b.x) / 2} ${a.y} ${(a.x + b.x) / 2} ${b.y} ${b.x} ${b.y}`;
        make('path', { class: 'tree-edge', d, 'stroke-width': (1 + 4.5 * weight).toFixed(1) });
        if (label) {
          const side = nodes[to].across < nodes[from].across ? -1 : 1;
          make('text', Object.assign({ class: 'svg-loc-tick', 'text-anchor': 'middle' }, small
            ? { x: (a.x + b.x) / 2 + side * 16, y: (a.y + b.y) / 2 + 1 }
            : { x: (a.x + b.x) / 2 - 6, y: (a.y + b.y) / 2 + side * 15 + 4 }), label);
        }
      });
      const halos = {};
      Object.entries(nodes).forEach(([name, n]) => {
        const { x, y } = at(n);
        if (n.leaf) {
          make('rect', { class: n.leaf === 'ok' ? 'c-node-ok' : 'c-node-bad', x: x - 15, y: y - 12, width: 30, height: 24, rx: 5 });
          make('text', { class: n.leaf === 'ok' ? 'svg-ok-ink' : 'svg-bad-ink', x, y: y + 5, 'text-anchor': 'middle' }, n.leaf === 'ok' ? '✓' : '✗');
          return;
        }
        halos[name] = make('circle', { class: 'loc-window traj-band', cx: x, cy: y, r: radius(n) + 8 });
        make('circle', { class: `tree-node${n.advantage >= 0.25 ? ' improvable' : ''}`, cx: x, cy: y, r: radius(n) });
      });
      const root = at(nodes.root);
      const fork = at(nodes.fork);
      const mild = at(nodes.mild);
      if (small) {
        make('text', { class: 'svg-loc-tick', x: root.x + 24, y: root.y + 4 }, 'prompt');
        make('text', { class: 'svg-loc-gold', x: fork.x + 24, y: fork.y - 2 }, 'improvable');
        make('text', { class: 'svg-loc-tick', x: fork.x + 24, y: fork.y + 14 }, 'advantage 0.36');
        make('text', { class: 'svg-loc-tick', x: mild.x + 20, y: mild.y + 4 }, 'advantage 0.10');
      } else {
        make('text', { class: 'svg-loc-tick', x: root.x, y: root.y + 30, 'text-anchor': 'middle' }, 'prompt');
        make('text', { class: 'svg-loc-gold', x: fork.x - 16, y: fork.y + 30, 'text-anchor': 'end' }, 'improvable');
        make('text', { class: 'svg-loc-tick', x: fork.x - 16, y: fork.y + 46, 'text-anchor': 'end' }, 'advantage 0.36');
        make('text', { class: 'svg-loc-tick', x: mild.x, y: mild.y - 20, 'text-anchor': 'middle' }, 'advantage 0.10');
      }

      // A point on the edge between two neighbouring states, t of the way
      // from the first to the second, following the drawn curve.
      const along = (from, to, t) => {
        const forward = parent[to] === from;
        const a = at(nodes[forward ? from : to]);
        const b = at(nodes[forward ? to : from]);
        const s = forward ? t : 1 - t;
        const c1 = small ? { x: a.x, y: (a.y + b.y) / 2 } : { x: (a.x + b.x) / 2, y: a.y };
        const c2 = small ? { x: b.x, y: (a.y + b.y) / 2 } : { x: (a.x + b.x) / 2, y: b.y };
        const k = [(1 - s) ** 3, 3 * s * (1 - s) ** 2, 3 * s * s * (1 - s), s ** 3];
        return { x: k[0] * a.x + k[1] * c1.x + k[2] * c2.x + k[3] * b.x, y: k[0] * a.y + k[1] * c1.y + k[2] * c2.y + k[3] * b.y };
      };
      // Resets at a state stack away from it, like a column of a histogram,
      // on the side that is clear of labels and edges.
      const PITCH = 7.6;
      const stack = (name) => {
        const n = nodes[name];
        const gap = radius(n) + 9.5;
        if (small) return { dx: n.across > 0.6 ? 1 : -1, dy: 0, gap };
        return { dx: 0, dy: name === 'mild' || name === 'up' ? 1 : -1, gap };
      };
      const dots = resets.map(() => make('circle', { class: 'cpi-sample', r: 3.3 }));

      render = () => {
        // Where each reset is: on the edge from one state to the next, t of
        // the way along.
        const where = legs.map((pair, i) => {
          const active = windows[i][1] !== null && quality >= windows[i][1] ? 1 : 0;
          const path = pair[active];
          const start = windows[i][active];
          if (start === null || path.length < 2) return { from: resets[i][0], to: resets[i][0], t: 0 };
          const u = ease(unit((quality - start) / legSpan[active])) * (path.length - 1);
          const k = Math.min(path.length - 2, Math.floor(u));
          return { from: path[k], to: path[k + 1], t: u - k };
        });
        const presence = (i, name) => (where[i].from === name ? 1 - where[i].t : 0) + (where[i].to === name ? where[i].t : 0);
        // A reset's place in a stack is the number of resets ahead of it there.
        const rank = (i, name) => {
          let total = 0;
          for (const j of priority) {
            if (j === i) break;
            total += presence(j, name);
          }
          return total;
        };
        let onTarget = 0;
        dots.forEach((dot, i) => {
          const { from, to, t } = where[i];
          const point = from === to ? at(nodes[from]) : along(from, to, t);
          const a = stack(from);
          const b = stack(to);
          const reach = (side, name) => side.gap + rank(i, name) * PITCH;
          const x = point.x + (1 - t) * a.dx * reach(a, from) + t * b.dx * reach(b, to);
          const y = point.y + (1 - t) * a.dy * reach(a, from) + t * b.dy * reach(b, to);
          const hit = presence(i, 'fork') > 0.85;
          if (hit) onTarget += 1;
          dot.setAttribute('cx', x.toFixed(2));
          dot.setAttribute('cy', y.toFixed(2));
          dot.setAttribute('class', `cpi-sample${hit ? ' hit' : ''}`);
        });
        // A state stays in the accept set for as long as resets land on it.
        Object.entries(halos).forEach(([name, halo]) => {
          let held = name === 'fork' ? 1 : name === 'down' ? 1 - ease(unit(quality / 0.3)) : 0;
          if (!held) resets.forEach((_, i) => { held += presence(i, name); });
          halo.setAttribute('opacity', Math.min(1, held).toFixed(3));
        });
        const text = `${onTarget} of ${resets.length}`;
        if (countText && countText.textContent !== text) countText.textContent = text;
        if (qualityInput && !interacted) qualityInput.value = (quality * 100).toFixed(1);
      };
      render();
    };

    build();
    // Scrolling moves the slider until the reader takes hold of it.
    const driver = scrollDriven(trajFig, (value) => {
      if (interacted) return;
      quality = unit((value - 0.04) / 0.92);
      render();
    }, 4.2);
    qualityInput?.addEventListener('input', () => {
      interacted = true;
      quality = Number(qualityInput.value) / 100;
      render();
    });
    narrow.addEventListener?.('change', () => {
      build();
      driver.refresh();
    });
  }

  /* ------------------------------------------------------------------------
   * CPI figure (#cpi-fig): three iterations of conservative policy iteration.
   *
   * Each iteration has two phases. Estimation: reset samples land on the
   * line of visited states. Improvement: the update rises where they landed.
   * Three samplers are compared: random resets, an imperfect localizer, and
   * the exact oracle. A staircase accumulates the improvement that Theorem 1
   * guarantees per iteration, which is proportional to p_pi, to
   * (1 - beta) * gamma, and to 1, in that order. Schematic: coverage and
   * localizer quality are held fixed across iterations. The animation is
   * driven by the scroll position.
   * ------------------------------------------------------------------------ */
  const cpiFig = document.getElementById('cpi-fig');
  if (cpiFig) {
    const NS = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs, text) => {
      const node = document.createElementNS(NS, tag);
      for (const key in attrs) node.setAttribute(key, attrs[key]);
      if (text !== undefined) node.textContent = text;
      cpiFig.appendChild(node);
      return node;
    };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2);
    const narrow = window.matchMedia('(max-width: 680px)');
    const PI_HAT = 'π<tspan dx="-7.5" dy="-2.5">ˆ</tspan><tspan dx="2" dy="2.5">⁺</tspan>';
    const COVERAGE = 0.16;   // p_pi
    const RECALL = 0.75;     // gamma of the imperfect localizer
    const PRECISION = 0.6;   // 1 - beta of the imperfect localizer
    const FOUND = COVERAGE * RECALL;                       // improvable mass it accepts
    const FALSE_MASS = (FOUND * (1 - PRECISION)) / PRECISION; // non-improvable mass it accepts
    const ITERATIONS = 3;
    const SAMPLES = 10;
    const ITER_TIME = 2.8;
    const ANIM = ITERATIONS * ITER_TIME;
    // Each sampler: where it accepts states, how far it steps (relative to the
    // oracle), and the improvement it is guaranteed (relative to the oracle).
    const samplers = [
      { name: 'CPI-RR', short: 'random resets', cls: 'rr', segments: [[0, 1]], step: COVERAGE, gain: COVERAGE,
        place: (u) => u },
      { name: 'CPI-CARO, imperfect localizer', short: 'imperfect localizer', cls: 'mid',
        segments: [[0, FOUND], [COVERAGE, COVERAGE + FALSE_MASS]], step: PRECISION, gain: PRECISION * RECALL,
        place: (u, i) => (i % 5 < 3 ? u * FOUND : COVERAGE + u * FALSE_MASS) },
      { name: 'CPI-CARO, exact oracle', short: 'exact oracle', cls: 'caro', segments: [[0, COVERAGE]], step: 1, gain: 1,
        place: (u) => u * COVERAGE }
    ];
    // Deterministic sample positions in [0, 1), one set per iteration.
    let seed = 7;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const positions = Array.from({ length: ITERATIONS }, () =>
      Array.from({ length: SAMPLES }, (_, i) => (i + 0.15 + 0.7 * rand()) / SAMPLES));

    let render = () => {};
    const build = () => {
      while (cpiFig.firstChild) cpiFig.removeChild(cpiFig.firstChild);
      const small = narrow.matches;
      const L = small
        ? { vbW: 372, vbH: 806, loop: { cx: 186, cy: 78, r: 50 }, key: { x: 4, y: 186 },
            strip: { x: 4, y: 304, w: 364 }, stair: { x: 40, y: 762, w: 300, h: 130, titleY: 614 } }
        : { vbW: 760, vbH: 316, loop: { cx: 168, cy: 92, r: 56 }, key: { x: 0, y: 200 },
            strip: { x: 336, y: 26, w: 220 }, stair: { x: 612, y: 264, w: 140, h: 192, titleY: 26 } };
      cpiFig.setAttribute('viewBox', `0 0 ${L.vbW} ${L.vbH}`);
      make('defs', {}).innerHTML = '<marker id="cpi-head" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L9 5 L0 9 z" fill="context-stroke"></path></marker>';

      // The loop.
      const { cx, cy, r } = L.loop;
      const dx = r * 0.36;
      const dy = r * 0.93;
      make('text', { class: 'cpi-sym', x: cx, y: cy - r - 8, 'text-anchor': 'middle' }, 'π');
      make('text', { class: 'cpi-sym', x: cx, y: cy + r + 24, 'text-anchor': 'middle' }, 'Q̂');
      const estArc = make('path', { class: 'cpi-arc loop', d: `M${cx + dx} ${cy - dy} A${r} ${r} 0 0 1 ${cx + dx} ${cy + dy}`, 'marker-end': 'url(#cpi-head)' });
      const impArc = make('path', { class: 'cpi-arc loop', d: `M${cx - dx} ${cy + dy} A${r} ${r} 0 0 1 ${cx - dx} ${cy - dy}`, 'marker-end': 'url(#cpi-head)' });
      const estLabel = make('text', { class: 'svg-row-title', x: cx + r + 10, y: cy + 5 }, 'estimation');
      const impLabel = make('text', { class: 'svg-row-title', x: cx - r - 10, y: cy + 5, 'text-anchor': 'end' }, 'improvement');
      const key = (i, html) => { make('text', { class: 'svg-loc-tick', x: L.key.x, y: L.key.y + i * 19 }).innerHTML = html; };
      key(0, '<tspan class="cpi-key">Q̂</tspan>  fitted from rollouts at reset states');
      key(1, `<tspan class="cpi-key">${PI_HAT}</tspan>  the greedy policy for Q̂`);
      key(2, `<tspan class="cpi-key">α̂</tspan>  step size: π ← (1 − α̂) π + α̂ ${PI_HAT}`);
      const counter = make('text', { class: 'svg-loc-blue', x: L.key.x, y: L.key.y + 3 * 19 + 8 }, '');

      // One strip of visited states per sampler.
      const S = L.strip;
      const BAR_HIGH = 34;
      make('text', { class: 'svg-row-title', x: S.x, y: S.y - 10 }, 'One update, over the visited states');
      const rows = samplers.map((sampler, n) => {
        const base = S.y + 72 + n * 86;
        make('text', { class: `cpi-name ${sampler.cls}`, x: S.x, y: base - BAR_HIGH - 12 }, sampler.name);
        const bars = sampler.segments.map(([from, to]) =>
          make('rect', { class: 'cpi-move', x: S.x + from * S.w, y: base, width: (to - from) * S.w, height: 0 }));
        make('path', { class: 'loc-axis', d: `M${S.x} ${base} H${S.x + S.w}` });
        make('path', { class: 'cpi-improvable', d: `M${S.x} ${base + 6} H${S.x + COVERAGE * S.w}` });
        const dots = Array.from({ length: SAMPLES }, () => make('circle', { class: 'cpi-sample', r: 3 }));
        return { sampler, base, bars, dots, height: Math.max(5, BAR_HIGH * sampler.step) };
      });
      const lastBase = rows[rows.length - 1].base;
      make('text', { class: 'svg-loc-gold', x: S.x, y: lastBase + 22 }, 'improvable');
      make('text', { class: 'svg-loc-tick', x: S.x + S.w, y: lastBase + 22, 'text-anchor': 'end' }, 'visited states');

      // The staircase of guaranteed improvement.
      const T = L.stair;
      make('text', { class: 'svg-row-title', x: small ? 4 : T.x - 26, y: T.titleY - 10 }, small ? 'Guaranteed improvement, added up' : 'Return, added up');
      make('path', { class: 'loc-axis', d: `M${T.x} ${T.y - T.h} V${T.y} H${T.x + T.w}` });
      make('text', { class: 'svg-loc-tick', x: T.x + T.w / 2, y: T.y + 36, 'text-anchor': 'middle' }, 'iteration');
      const stepW = T.w / (ITERATIONS + 0.5);
      for (let k = 1; k <= ITERATIONS; k += 1) {
        make('text', { class: 'svg-loc-tick', x: T.x + k * stepW, y: T.y + 18, 'text-anchor': 'middle' }, String(k));
      }
      const stairs = samplers.map((sampler) => ({
        rise: ((T.h * 0.88) / ITERATIONS) * sampler.gain,
        path: make('path', { class: `cpi-stair ${sampler.cls}`, d: '' }),
        label: make('text', { class: `cpi-stair-label ${sampler.cls}`, x: T.x + T.w, 'text-anchor': 'end' }, sampler.short)
      }));

      render = (t) => {
        const done = t >= ANIM;
        const k = done ? ITERATIONS - 1 : clamp(Math.floor(t / ITER_TIME), 0, ITERATIONS - 1);
        const u = done ? ITER_TIME : t - k * ITER_TIME;
        // The two arcs take turns, fading in and out without a hard switch.
        const soft = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
        const settled = soft((t - ANIM) / (ANIM * 0.06));
        const est = Math.max(settled, soft(u / 0.35) * (1 - soft((u - 0.9) / 0.4)));
        const imp = Math.max(settled, soft((u - 0.9) / 0.4) * (1 - soft((u - 1.9) / 0.5)));
        estArc.setAttribute('opacity', (0.28 + 0.72 * est).toFixed(3));
        impArc.setAttribute('opacity', (0.28 + 0.72 * imp).toFixed(3));
        estLabel.setAttribute('opacity', (0.45 + 0.55 * est).toFixed(3));
        impLabel.setAttribute('opacity', (0.45 + 0.55 * imp).toFixed(3));
        counter.textContent = `Iteration ${k + 1} of ${ITERATIONS}`;
        const grow = ease(clamp((u - 1.1) / 0.8, 0, 1));
        const fade = done ? 1 : 1 - clamp((u - 2.45) / 0.3, 0, 1);
        rows.forEach((row) => {
          const h = row.height * grow;
          row.bars.forEach((bar) => {
            bar.setAttribute('y', (row.base - h).toFixed(1));
            bar.setAttribute('height', h.toFixed(1));
            bar.setAttribute('opacity', fade);
          });
          row.dots.forEach((dot, i) => {
            const fall = ease(clamp((u - i * 0.04) / 0.75, 0, 1));
            const at = row.sampler.place(positions[k][i], i);
            dot.setAttribute('cx', (S.x + at * S.w).toFixed(1));
            dot.setAttribute('cy', (row.base - 4 - (1 - fall) * (BAR_HIGH + 2)).toFixed(1));
            dot.setAttribute('class', `cpi-sample${at < COVERAGE ? ' hit' : ''}`);
            dot.setAttribute('opacity', Math.min(clamp(u / 0.15, 0, 1), fade) * (grow > 0.98 ? 0.55 : 1));
          });
        });
        stairs.forEach((stair) => {
          let d = `M${T.x} ${T.y - 4}`;
          let y = T.y - 4;
          for (let n = 0; n <= k; n += 1) {
            const current = n === k && !done;
            const tread = current ? ease(clamp(u / 1.1, 0, 1)) : 1;
            d += ` H${(T.x + (n + tread) * stepW).toFixed(1)}`;
            y -= stair.rise * (current ? grow : 1);
            d += ` V${y.toFixed(1)}`;
          }
          if (done) d += ` H${(T.x + (ITERATIONS + 0.5) * stepW).toFixed(1)}`;
          stair.path.setAttribute('d', d);
          stair.label.setAttribute('y', (y - 7).toFixed(1));
          stair.label.setAttribute('opacity', done ? 1 : 0);
        });
      };
    };

    build();
    // A little past 1 so that the final, held state is reached before the end.
    const driver = scrollDriven(cpiFig, (progress) => render(progress * ANIM * 1.08), 6.5);
    narrow.addEventListener?.('change', () => {
      build();
      driver.refresh();
    });
  }
})();
