(() => {
  'use strict';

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
        ? { vbW: 372, vbH: 756, x0: 30, xw: 330, base: 176, ht: 96,
            legendY: [240, 258, 276],
            measure: { x: 0, w: 372, titleY: 324, top: 368, base: 476, readY: 516 },
            update: { x: 0, w: 372, titleY: 560, top: 604, base: 712, readY: 748 } }
        : { vbW: 760, vbH: 508, x0: 44, xw: 706, base: 196, ht: 104,
            legendY: [258],
            measure: { x: 0, w: 350, titleY: 304, top: 348, base: 456, readY: 498 },
            update: { x: 410, w: 350, titleY: 304, top: 348, base: 456, readY: 498 } };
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
      make('text', { class: 'svg-loc-label', x: M.x, y: M.readY }, locFig, 'Samples needed, relative to the exact oracle');
      const rolloutText = make('text', { class: 'svg-loc-value', x: M.x + M.w, y: M.readY, 'text-anchor': 'end' }, locFig, '');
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

      // Update: guaranteed improvement as a function of the step size.
      const U = L.update;
      const STEP_MAX = 1.08;
      const ux = (x) => U.x + (x / STEP_MAX) * U.w;
      make('text', { class: 'svg-row-title', x: U.x, y: U.titleY }, locFig, 'Update');
      make('text', { class: 'svg-row-sub', x: U.x, y: U.titleY + 18 }, locFig, 'Improvement against step size α.');
      const oracleCurve = make('path', { class: 'loc-ref', d: '' }, locFig);
      const randomCurve = make('path', { class: 'loc-ref', d: '' }, locFig);
      make('text', { class: 'svg-loc-tick', x: U.x + U.w, y: U.titleY + 18, 'text-anchor': 'end' }, locFig, 'dashed: oracle, random');
      const netCurve = make('path', { class: 'loc-net', d: '' }, locFig);
      make('path', { class: 'loc-axis', d: `M${U.x} ${U.top - 6} V${U.base} H${U.x + U.w}` }, locFig);
      make('text', { class: 'svg-loc-tick', x: U.x + U.w, y: U.base + 19, 'text-anchor': 'end' }, locFig, 'α');
      const peakDrop = make('path', { class: 'loc-zero', d: '' }, locFig);
      const peakDot = make('circle', { class: 'loc-peak', r: 4.5 }, locFig);
      make('text', { class: 'svg-loc-label', x: U.x, y: U.readY }, locFig, 'Improvement, relative to the exact oracle');
      const improvementText = make('text', { class: 'svg-loc-value', x: U.x + U.w, y: U.readY, 'text-anchor': 'end' }, locFig, '');
      // net(x) = x * area - x^2 * width, zero again at x = area / width.
      const netPath = (area, width, yScale) => {
        const end = area / width;
        let d = '';
        for (let i = 0; i <= 60; i += 1) {
          const x = (end * i) / 60;
          const y = x * area - x * x * width;
          d += `${i ? ' L' : 'M'}${ux(x).toFixed(1)} ${(U.base - y * yScale).toFixed(1)}`;
        }
        return d;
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

        const yScale = (U.base - U.top - 14) / (state.p / 4);
        oracleCurve.setAttribute('d', netPath(state.p, state.p, yScale));
        randomCurve.setAttribute('d', netPath(state.p, 1, yScale));
        netCurve.setAttribute('d', netPath(area, width, yScale));
        const bestStep = precision / 2;
        const bestGain = (area * area) / (4 * width);
        set(peakDot, { cx: ux(bestStep).toFixed(1), cy: (U.base - bestGain * yScale).toFixed(1) });
        peakDrop.setAttribute('d', `M${ux(bestStep).toFixed(1)} ${(U.base - bestGain * yScale).toFixed(1)} V${U.base}`);
        improvementText.textContent = percent(precision * recall);
      };
    };

    /* ---------------- Figure 2: the map of localizers ---------------- */
    let map = null;
    let mapGeometry = null;
    const buildMap = () => {
      if (!mapFig) return;
      while (mapFig.firstChild) mapFig.removeChild(mapFig.firstChild);
      const small = narrow.matches;
      const G = small
        ? { vbW: 372, vbH: 546, ox: 56, oy: 272, size: 230, tx: 0, ty: 352, tw: 372 }
        : { vbW: 760, vbH: 352, ox: 62, oy: 296, size: 262, tx: 420, ty: 62, tw: 340 };
      mapFig.setAttribute('viewBox', `0 0 ${G.vbW} ${G.vbH}`);
      const px = (recall) => G.ox + recall * G.size;
      const py = (precision) => G.oy - precision * G.size;
      mapGeometry = { G, px, py };

      const better = make('path', { class: 'loc-better', d: '' }, mapFig);
      const impossible = make('path', { class: 'loc-impossible', d: '' }, mapFig);
      const contours = [0.25, 0.5, 0.75].map((level) => ({
        level,
        path: make('path', { class: 'loc-contour', d: '' }, mapFig),
        label: make('text', { class: 'svg-loc-tick', 'text-anchor': 'end' }, mapFig, `${level * 100}%`)
      }));
      const boundary = make('path', { class: 'loc-boundary', d: '' }, mapFig);
      make('rect', { class: 'loc-frame', x: G.ox, y: G.oy - G.size, width: G.size, height: G.size }, mapFig);
      make('text', { class: 'svg-loc-tick', x: G.ox, y: G.oy + 17, 'text-anchor': 'middle' }, mapFig, '0');
      make('text', { class: 'svg-loc-tick', x: G.ox + G.size, y: G.oy + 17, 'text-anchor': 'middle' }, mapFig, '1');
      make('text', { class: 'svg-loc-tick', x: G.ox - 8, y: G.oy - G.size + 4, 'text-anchor': 'end' }, mapFig, '1');
      make('text', { class: 'svg-loc-label', x: G.ox + G.size / 2, y: G.oy + 36, 'text-anchor': 'middle' }, mapFig, 'recall γ');
      make('text', {
        class: 'svg-loc-label', 'text-anchor': 'middle',
        transform: `translate(${G.ox - 30} ${G.oy - G.size / 2}) rotate(-90)`
      }, mapFig, 'precision 1 − β');
      make('circle', { class: 'loc-ref-point', cx: px(1), cy: py(1), r: 4 }, mapFig);
      make('text', { class: 'svg-loc-tick', x: px(1) + 9, y: py(1) + 4 }, mapFig, 'exact oracle');
      const randomPoint = make('circle', { class: 'loc-ref-point', cx: px(1), r: 4 }, mapFig);
      const randomLabel = make('text', { class: 'svg-loc-tick', x: px(1) + 9 }, mapFig, 'random resets');
      const betterLabel = make('text', { class: 'svg-loc-blue', 'text-anchor': 'middle' }, mapFig, 'more improvement than random resets');
      const handle = make('circle', {
        class: 'loc-handle', r: 8, tabindex: 0, role: 'img',
        'aria-label': 'The current localizer. Drag, or use the arrow keys, to change its precision and recall.'
      }, mapFig);

      const line = (i, cls, text) => make('text', { class: cls, x: G.tx, y: G.ty + i }, mapFig, text);
      line(0, 'svg-row-title', 'This localizer');
      const prText = line(22, 'svg-loc-label', '');
      line(62, 'svg-row-title', 'Improvement per iteration');
      const impOracle = line(84, 'svg-loc-label', '');
      const impRandom = line(104, 'svg-loc-label', '');
      line(144, 'svg-row-title', 'Samples needed');
      const rollOracle = line(166, 'svg-loc-label', '');
      const rollRandom = line(186, 'svg-loc-label', '');

      map = () => {
        const p = state.p;
        const { recall, precision } = derive();
        // Lowest precision possible at each recall: every non-improvable state accepted.
        const floor = (r) => (p * r) / (p * r + 1 - p);
        let d = `M${px(0)} ${py(0)}`;
        for (let i = 0; i <= 40; i += 1) d += ` L${px(i / 40).toFixed(1)} ${py(floor(i / 40)).toFixed(1)}`;
        impossible.setAttribute('d', `${d} L${px(1)} ${py(0)} Z`);
        // Precision * recall = level.
        const hyperbola = (level) => {
          let h = '';
          for (let i = 0; i <= 50; i += 1) {
            const r = level + ((1 - level) * i) / 50;
            h += `${i ? ' L' : 'M'}${px(r).toFixed(1)} ${py(level / r).toFixed(1)}`;
          }
          return h;
        };
        boundary.setAttribute('d', hyperbola(p));
        better.setAttribute('d', `${hyperbola(p)} L${px(1)} ${py(1)} L${px(p).toFixed(1)} ${py(1)} Z`);
        contours.forEach(({ level, path, label }) => {
          const show = level > p + 0.04;
          path.setAttribute('d', show ? hyperbola(level) : '');
          label.textContent = show ? `${level * 100}%` : '';
          set(label, { x: px(1) - 5, y: py(level) - 5 });
        });
        randomPoint.setAttribute('cy', py(p));
        randomLabel.setAttribute('y', py(p) + 4);
        set(betterLabel, { x: px((1 + Math.min(p * 2.2, 0.5)) / 2), y: py(1) + 20 });
        betterLabel.textContent = p < 0.36 ? 'better than random resets' : '';
        set(handle, { cx: px(recall).toFixed(1), cy: py(precision).toFixed(1) });

        const product = precision * recall;
        prText.textContent = `Precision ${percent(precision)}, recall ${percent(recall)}`;
        impOracle.textContent = `${percent(product)} of the exact oracle`;
        impRandom.textContent = Math.abs(product / p - 1) < 0.005
          ? 'the same as random resets'
          : `${times(product / p)} random resets`;
        rollOracle.textContent = `${times(1 / (precision * precision))} the exact oracle`;
        const versusRandom = (p * p) / (precision * precision);
        rollRandom.textContent = Math.abs(versusRandom - 1) < 0.005
          ? 'the same as random resets'
          : `${percent(versusRandom)} of random resets`;
      };

      // Dragging the point picks a localizer by its precision and recall.
      const pick = (recall, precision) => {
        const p = state.p;
        const r = clamp(recall, 1 - MAX_MISS, 1);
        const q = clamp(precision, (p * r) / (p * r + 1 - p), 1);
        state.miss = 1 - r;
        state.fa = clamp((p * r * (1 - q)) / q / (1 - p), 0, 1);
        userActed();
      };
      const fromPointer = (event) => {
        const box = mapFig.getBoundingClientRect();
        const scale = G.vbW / box.width;
        const x = (event.clientX - box.left) * scale;
        const y = (event.clientY - box.top) * scale;
        pick((x - G.ox) / G.size, (G.oy - y) / G.size);
      };
      let dragging = false;
      mapFig.addEventListener('pointerdown', (event) => {
        const box = mapFig.getBoundingClientRect();
        const scale = G.vbW / box.width;
        const x = (event.clientX - box.left) * scale;
        const y = (event.clientY - box.top) * scale;
        if (x < G.ox - 12 || x > G.ox + G.size + 12 || y > G.oy + 12 || y < G.oy - G.size - 12) return;
        dragging = true;
        mapFig.setPointerCapture?.(event.pointerId);
        fromPointer(event);
        event.preventDefault();
      });
      mapFig.addEventListener('pointermove', (event) => { if (dragging) fromPointer(event); });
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
    let sweepFrame = 0;
    let interacted = false;
    const stopSweep = () => {
      if (sweepFrame) cancelAnimationFrame(sweepFrame);
      sweepFrame = 0;
    };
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

    // The first time the figure is seen, tighten the accept set once: first
    // reject non-improvable states, then let it miss some improvable ones.
    if (locFig && !reducedMotion && 'IntersectionObserver' in window) {
      const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2);
      const sweep = () => {
        let start = 0;
        const tick = (now) => {
          if (interacted) return;
          if (!start) start = now;
          const t = now - start;
          const a = ease(clamp((t - 800) / 3600, 0, 1));
          const b = ease(clamp((t - 5000) / 2200, 0, 1));
          state.fa = 1 - 0.9 * a;
          state.miss = 0.35 * b;
          draw();
          sweepFrame = t < 7300 ? requestAnimationFrame(tick) : 0;
        };
        sweepFrame = requestAnimationFrame(tick);
      };
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          if (!interacted) sweep();
        }
      }, { threshold: 0.4 });
      observer.observe(locFig);
    }
  }

  /* ------------------------------------------------------------------------
   * Trajectory figure (#traj-fig): reset states along one failed trajectory.
   *
   * Toy model: the policy makes one kind of mistake, at the fourth thought,
   * half of the time. A state is the prefix before a thought. The value of a
   * state is the chance of reaching the correct answer from it, and the bar
   * under a state is the advantage of its best next thought.
   * ------------------------------------------------------------------------ */
  const trajFig = document.getElementById('traj-fig');
  if (trajFig) {
    const NS = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs, parent, text) => {
      const node = document.createElementNS(NS, tag);
      for (const key in attrs) node.setAttribute(key, attrs[key]);
      if (text !== undefined) node.textContent = text;
      (parent || trajFig).appendChild(node);
      return node;
    };
    const thoughts = ['8 trays', '6 per tray', 'baked: 8 × 6', '8 × 6 = 43', '6 unsold', '43 − 6 = 37'];
    const ERROR_AT = 4;
    // Candidate next thoughts at each state, with the share of their
    // continuations that reach the correct answer.
    const candidates = {
      1: [['There are 8 trays.', 0.5], ['8 trays were baked.', 0.5], ['Start from the 8 trays.', 0.5], ['Trays: 8.', 0.5]],
      2: [['Each tray holds 6.', 0.5], ['6 muffins per tray.', 0.5], ['A tray has 6 muffins.', 0.5], ['Per tray: 6.', 0.5]],
      3: [['Baked: 8 × 6.', 0.5], ['Total is 8 times 6.', 0.5], ['Multiply 8 by 6.', 0.5], ['Baked = 8 × 6.', 0.5]],
      4: [['8 × 6 = 48', 1], ['8 × 6 = 43', 0], ['8 × 6 = 48', 1], ['8 × 6 = 46', 0]],
      5: [['6 were left unsold.', 0], ['Unsold: 6.', 0], ['Subtract the 6 unsold.', 0], ['6 remain at closing.', 0]],
      6: [['43 − 6 = 37', 0], ['Sold: 43 − 6 = 37.', 0], ['37 were sold.', 0], ['43 minus 6 is 37.', 0]]
    };
    const value = (h) => (h <= ERROR_AT ? 0.5 : 0);
    const bestAdvantage = (h) => Math.max(...candidates[h].map((c) => c[1])) - value(h);

    const BOX_W = 90;
    const GAP = 14;
    const BOX_Y = 26;
    const BOX_H = 40;
    const PROMPT_W = 62;
    const boxX = (i) => PROMPT_W + GAP + (i - 1) * (BOX_W + GAP);
    const stateX = (h) => boxX(h) - GAP / 2;
    const BASE = 164;
    const UNIT = 96; // pixels per unit of advantage

    make('defs', {}).innerHTML = '<marker id="traj-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L9 5 L0 9 z" fill="#495057"></path></marker>';
    make('rect', { class: 'c-node-soft', x: 0, y: BOX_Y, width: PROMPT_W, height: BOX_H, rx: 5 });
    make('text', { class: 'traj-text', x: PROMPT_W / 2, y: BOX_Y + 25, 'text-anchor': 'middle' }, null, 'problem');
    const boxes = [];
    const labels = [];
    thoughts.forEach((text, k) => {
      const i = k + 1;
      make('text', { class: 'traj-index', x: boxX(i) + BOX_W / 2, y: BOX_Y - 8, 'text-anchor': 'middle' }, null, `thought ${i}`);
      boxes.push(make('rect', { class: 'traj-thought', x: boxX(i), y: BOX_Y, width: BOX_W, height: BOX_H, rx: 5 }));
      labels.push(make('text', { class: 'traj-text', x: boxX(i) + BOX_W / 2, y: BOX_Y + 25, 'text-anchor': 'middle' }, null, text));
    });
    const answerX = boxX(7);
    make('rect', { class: 'c-node-bad', x: answerX, y: BOX_Y, width: 54, height: BOX_H, rx: 5 });
    make('text', { class: 'svg-bad-ink', x: answerX + 27, y: BOX_Y + 25, 'text-anchor': 'middle' }, null, '37 ✗');
    make('path', { class: 'c-line', d: `M${boxX(6) + BOX_W} ${BOX_Y + BOX_H / 2} H${answerX - 2}`, 'marker-end': 'url(#traj-arrow)' });

    // Advantage bars under each state.
    make('text', { class: 'svg-row-sub', x: 0, y: BASE - UNIT * 0.5 - 6 }, null, 'advantage of the');
    make('text', { class: 'svg-row-sub', x: 0, y: BASE - UNIT * 0.5 + 9 }, null, 'best next thought');
    make('path', { class: 'loc-axis', d: `M${stateX(1) - 20} ${BASE} H${stateX(6) + 34}` });
    const guide = make('path', { class: 'traj-guide', d: '' });
    for (let h = 1; h <= 6; h += 1) {
      const adv = bestAdvantage(h);
      if (adv > 0) {
        make('rect', { class: 'traj-bar', x: stateX(h) - 13, y: BASE - adv * UNIT, width: 26, height: adv * UNIT });
        make('text', { class: 'svg-loc-value', x: stateX(h) + 20, y: BASE - adv * UNIT + 12 }, null, `+${adv.toFixed(1)}`);
      } else {
        make('path', { class: 'traj-zero', d: `M${stateX(h) - 11} ${BASE} h22` });
      }
    }
    const brace = (from, to, text) => {
      const a = stateX(from) - 16;
      const b = stateX(to) + 16;
      make('path', { class: 'traj-brace', d: `M${a} ${BASE + 12} v6 H${b} v-6` });
      make('text', { class: 'svg-loc-tick', x: (a + b) / 2, y: BASE + 36, 'text-anchor': 'middle' }, null, text);
    };
    brace(1, 3, 'every next thought does equally well');
    brace(4, 4, 'improvable');
    brace(5, 6, 'error already in the prefix');

    // Arrows and reset markers between the boxes.
    const markers = [];
    for (let h = 1; h <= 6; h += 1) {
      const from = h === 1 ? PROMPT_W : boxX(h - 1) + BOX_W;
      make('path', { class: 'c-line', d: `M${from} ${BOX_Y + BOX_H / 2} H${boxX(h) - 2}`, 'marker-end': 'url(#traj-arrow)' });
    }
    for (let h = 1; h <= 6; h += 1) {
      markers.push(make('circle', { class: 'traj-marker', cx: stateX(h), cy: BOX_Y + BOX_H + 16, r: 6 }));
      const hit = make('rect', { class: 'traj-hit', x: stateX(h) - 22, y: BOX_Y + BOX_H + 2, width: 44, height: BASE - BOX_Y - BOX_H + 6 });
      hit.addEventListener('click', () => select(h));
    }

    const head = document.getElementById('traj-head');
    const list = document.getElementById('traj-cands');
    const verdict = document.getElementById('traj-verdict');
    const buttons = Array.from(document.querySelectorAll('[data-traj-state]'));
    const verdicts = {
      early: 'Every candidate leaves the same chance of success. The continuations will still differ in outcome, but not because of the thought chosen here, so this reset attributes nothing to it.',
      improvable: 'The candidates differ: one next thought leads to the correct answer and another does not. Outcome differences among the continuations identify the better action. This is the improvable state.',
      late: 'Every continuation fails, because the wrong product is already in the prefix. All outcomes agree, so there is no difference to attribute.'
    };
    function select(h) {
      boxes.forEach((box, k) => {
        const i = k + 1;
        const cls = i < h ? 'kept' : 'dropped';
        box.setAttribute('class', `traj-thought ${cls}${i === ERROR_AT && i < h ? ' error' : ''}${i === ERROR_AT && i >= h ? ' error dropped' : ''}`);
        labels[k].setAttribute('class', `traj-text${i < h ? '' : ' dropped'}`);
      });
      markers.forEach((marker, k) => marker.setAttribute('class', `traj-marker${k + 1 === h ? ' selected' : ''}`));
      guide.setAttribute('d', `M${stateX(h)} ${BOX_Y + BOX_H + 22} V${BASE - bestAdvantage(h) * UNIT - 2}`);
      buttons.forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.trajState) === h)));
      if (head) {
        head.textContent = h === 1
          ? 'Reset before thought 1: keep only the problem and resample thought 1.'
          : `Reset before thought ${h}: keep thought${h > 2 ? 's 1 to ' + (h - 1) : ' 1'} and resample thought ${h}.`;
      }
      if (list) {
        list.textContent = '';
        candidates[h].forEach(([text, rate]) => {
          const item = document.createElement('li');
          const label = document.createElement('span');
          label.className = 'cand-text';
          label.textContent = text;
          const track = document.createElement('span');
          track.className = 'cand-track';
          const fill = document.createElement('span');
          fill.className = 'cand-fill';
          fill.style.width = `${rate * 100}%`;
          track.appendChild(fill);
          const value = document.createElement('span');
          value.className = 'cand-rate';
          value.textContent = `${Math.round(rate * 100)}%`;
          item.append(label, track, value);
          list.appendChild(item);
        });
      }
      if (verdict) verdict.textContent = verdicts[h < ERROR_AT ? 'early' : h === ERROR_AT ? 'improvable' : 'late'];
    }
    buttons.forEach((button) => button.addEventListener('click', () => select(Number(button.dataset.trajState))));
    document.getElementById('traj-random')?.addEventListener('click', () => select(1 + Math.floor(Math.random() * 6)));
    select(ERROR_AT);
  }
})();
