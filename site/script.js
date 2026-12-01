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
   * Conceptual model: the policy makes one kind of mistake, at the fourth
   * thought. A state is the prefix before a thought. Resetting to a state
   * resamples four continuations. Before the mistake they end differently,
   * and the difference is made at the fourth thought. After it, they all
   * fail. The bar under a state is the advantage of its best next thought,
   * which is positive only at the state just before the mistake.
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
    const SUB = ['₁', '₂', '₃', '₄', '₅', '₆'];
    const thoughts = SUB.map((digit) => `ỹ${digit}`);
    const STEPS = 6;
    const ERROR_AT = 4;
    const SAMPLES = 4;
    const head = document.getElementById('traj-head');
    const verdict = document.getElementById('traj-verdict');
    const buttons = Array.from(document.querySelectorAll('[data-traj-state]'));
    const verdicts = {
      early: `From this state the outcome is still open, but it is decided later, at ${thoughts[ERROR_AT - 1]}. The best next thought gains little here, so the state is not improvable.`,
      improvable: 'From this state the outcome depends on the next thought. The best next thought gains at least τ, so the state is improvable, and samples drawn here are the informative ones.',
      late: 'At this state the erroneous thought is already in the prefix. The best next thought gains little here, so the state is not improvable.'
    };
    const narrow = window.matchMedia('(max-width: 680px)');
    let selected = ERROR_AT;
    // Accept sets: the states a method is willing to reset to.
    const acceptSets = {
      random: { states: [1, 2, 3, 4, 5, 6], text: 'Random resets accept all six states. One of them is improvable, so one sample in six is drawn where it is informative.' },
      oracle: { states: [4], text: 'The exact oracle accepts the improvable state and nothing else: its accept set is the improvable set. Every sample is drawn where it is informative.' },
      localizer: { states: [4, 5], text: 'This localizer accepts the improvable state and, falsely, the state after it. Half of its samples are drawn where they are informative.' }
    };
    let accept = 'random';
    const acceptButtons = Array.from(document.querySelectorAll('[data-traj-accept]'));
    const acceptText = document.getElementById('traj-accept-text');
    let showAccept = () => {};
    let select = () => {};

    const build = () => {
      while (trajFig.firstChild) trajFig.removeChild(trajFig.firstChild);
      // One layout in logical coordinates: `a` runs along the trajectory and
      // `c` across it. Wide screens map a to x; narrow screens map a to y,
      // so the trajectory runs down the page.
      const small = narrow.matches;
      const L = small
        ? { vbW: 372, vbH: 312, a0: 26, promptLen: 26, boxLen: 26, gap: 10, outLen: 26,
            chainC: 6, chainThick: 64, markerC: 84, rowC0: 104, rowPitch: 44, rowThick: 34,
            base: 298, barLen: 56, barW: 14, font: 'traj-math-small' }
        : { vbW: 760, vbH: 300, a0: 3, promptLen: 62, boxLen: 90, gap: 14, outLen: 54,
            chainC: 8, chainThick: 36, markerC: 58, rowC0: 80, rowPitch: 26, rowThick: 18,
            base: 250, barLen: 48, barW: 26, font: 'traj-math' };
      trajFig.setAttribute('viewBox', `0 0 ${L.vbW} ${L.vbH}`);
      const boxA = (i) => L.a0 + L.promptLen + L.gap + (i - 1) * (L.boxLen + L.gap);
      const stateA = (h) => boxA(h) - L.gap / 2;
      const outA = boxA(STEPS + 1);
      const chainMid = L.chainC + L.chainThick / 2;
      const rect = (cls, a, c, la, lc, parent) => make('rect', small
        ? { class: cls, x: c, y: a, width: lc, height: la, rx: 5 }
        : { class: cls, x: a, y: c, width: la, height: lc, rx: 5 }, parent);
      const line = (cls, a1, c1, a2, c2, parent) => make('path', {
        class: cls, d: small ? `M${c1} ${a1} L${c2} ${a2}` : `M${a1} ${c1} L${a2} ${c2}`
      }, parent);
      const label = (cls, a, c, text, parent, extra) => make('text', Object.assign(
        { class: cls, 'text-anchor': 'middle' },
        small ? { x: c, y: a + 4.5 } : { x: a, y: c + 5 }, extra || {}), parent, text);

      // The failed trajectory.
      line('c-line', L.a0 + L.promptLen, chainMid, outA, chainMid);
      rect('c-node-soft', L.a0, L.chainC, L.promptLen, L.chainThick);
      label(`traj-text ${L.font}`, L.a0 + L.promptLen / 2, chainMid, 'x₀');
      const boxes = [];
      const labels = [];
      thoughts.forEach((text, k) => {
        const i = k + 1;
        const box = rect('traj-thought', boxA(i), L.chainC, L.boxLen, L.chainThick);
        const name = label(`traj-text ${L.font}`, boxA(i) + L.boxLen / 2, chainMid, text);
        // Tapping a thought resets to the state just before it.
        [box, name].forEach((node) => {
          node.style.cursor = 'pointer';
          node.addEventListener('click', () => select(i));
        });
        boxes.push(box);
        labels.push(name);
      });
      rect('c-node-bad', outA, L.chainC, L.outLen, L.chainThick);
      label('svg-bad-ink', outA + L.outLen / 2, chainMid, '✗');

      // Resampled continuations, redrawn on every selection.
      const suffixes = make('g', {});

      // The accept set, as a band behind the bars of the accepted states.
      const bands = [];
      for (let h = 1; h <= STEPS; h += 1) {
        const half = small ? 13 : 20;
        bands.push(rect('loc-window traj-band', stateA(h) - half, small ? L.base - 6 : L.base - L.barLen - 8, 2 * half, L.barLen + 14));
      }
      showAccept = () => {
        const chosen = acceptSets[accept];
        bands.forEach((band, k) => { band.style.display = chosen.states.includes(k + 1) ? '' : 'none'; });
        acceptButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.trajAccept === accept)));
        if (acceptText) acceptText.textContent = chosen.text;
      };

      // Advantage of the best next thought at each state.
      line('loc-axis', stateA(1) - 14, L.base, stateA(STEPS) + 14, L.base);
      for (let h = 1; h <= STEPS; h += 1) {
        if (h === ERROR_AT) {
          rect('traj-bar', stateA(h) - L.barW / 2, small ? L.base : L.base - L.barLen, L.barW, L.barLen).setAttribute('rx', 0);
        } else {
          // Small but not zero: a state outside the improvable set may still
          // admit a slightly better action.
          const stub = L.barLen * 0.09;
          rect('traj-bar low', stateA(h) - L.barW / 2, small ? L.base : L.base - stub, L.barW, stub).setAttribute('rx', 0);
        }
      }
      const tauC = small ? L.base + L.barLen * 0.72 : L.base - L.barLen * 0.72;
      line('loc-zero', stateA(1) - 14, tauC, stateA(STEPS) + 14, tauC);
      make('text', Object.assign({ class: 'svg-loc-tick' }, small
        ? { x: tauC, y: stateA(1) - 18, 'text-anchor': 'middle' }
        : { x: stateA(STEPS) + 20, y: tauC + 4 }), null, 'τ');
      if (small) {
        make('text', { class: 'svg-loc-tick', x: L.chainC + L.chainThick / 2, y: 14, 'text-anchor': 'middle' }, null, 'trajectory');
        make('text', { class: 'svg-loc-tick', x: L.rowC0 + (3 * L.rowPitch + L.rowThick) / 2, y: 14, 'text-anchor': 'middle' }, null, 'continuations');
        make('text', { class: 'svg-loc-tick', x: L.vbW, y: 14, 'text-anchor': 'end' }, null, 'advantage');
      } else {
        make('text', { class: 'svg-row-sub', x: 0, y: L.base - L.barLen - 2 }, null, 'advantage of the best next thought');
        const brace = (from, to, text) => {
          const a = stateA(from) - 16;
          const b = stateA(to) + 16;
          make('path', { class: 'traj-brace', d: `M${a} ${L.base + 10} v6 H${b} v-6` });
          make('text', { class: 'svg-loc-tick', x: (a + b) / 2, y: L.base + 34, 'text-anchor': 'middle' }, null, text);
        };
        brace(1, 3, 'not improvable');
        brace(4, 4, 'improvable');
        brace(5, 6, 'not improvable');
      }

      // Reset markers between the thoughts.
      const markers = [];
      for (let h = 1; h <= STEPS; h += 1) {
        markers.push(make('circle', Object.assign({ class: 'traj-marker', r: small ? 5 : 6 },
          small ? { cx: L.markerC, cy: stateA(h) } : { cx: stateA(h), cy: L.markerC })));
        rect('traj-hit', stateA(h) - 14, L.markerC - 14, 28, 28).addEventListener('click', () => select(h));
      }

      select = (h) => {
        selected = h;
        boxes.forEach((box, k) => {
          const i = k + 1;
          const kept = i < h;
          const error = i === ERROR_AT;
          box.setAttribute('class', `traj-thought${kept ? ' kept' : ''}${error ? ' error' : ''}${kept ? '' : ' dropped'}`);
          labels[k].setAttribute('class', `traj-text ${L.font}${kept ? '' : ' dropped'}`);
        });
        markers.forEach((marker, k) => marker.setAttribute('class', `traj-marker${k + 1 === h ? ' selected' : ''}`));
        buttons.forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.trajState) === h)));

        while (suffixes.firstChild) suffixes.removeChild(suffixes.firstChild);
        const rowMid = (s) => L.rowC0 + s * L.rowPitch + L.rowThick / 2;
        line('traj-branch', stateA(h), L.markerC + 6, stateA(h), rowMid(SAMPLES - 1), suffixes);
        for (let s = 0; s < SAMPLES; s += 1) {
          // Samples alternate between a correct and an erroneous fourth thought.
          const wrong = h > ERROR_AT || s % 2 === 1;
          line('traj-branch', stateA(h), rowMid(s), outA, rowMid(s), suffixes);
          for (let i = h; i <= STEPS; i += 1) {
            const cls = i === ERROR_AT ? (wrong ? 'traj-suffix bad' : 'traj-suffix ok') : 'traj-suffix';
            rect(cls, boxA(i), L.rowC0 + s * L.rowPitch, L.boxLen, L.rowThick, suffixes).setAttribute('rx', 4);
          }
          rect(wrong ? 'traj-suffix bad' : 'traj-suffix ok', outA, L.rowC0 + s * L.rowPitch, L.outLen, L.rowThick, suffixes).setAttribute('rx', 4);
          label(wrong ? 'svg-bad-ink' : 'svg-ok-ink', outA + L.outLen / 2, rowMid(s), wrong ? '✗' : '✓', suffixes, { 'font-size': 12 })
            .setAttribute(small ? 'y' : 'y', small ? outA + L.outLen / 2 + 4.5 : rowMid(s) + 4.5);
        }

        if (head) {
          head.textContent = h === 1
            ? `The state before ${thoughts[0]}: the prompt x₀ alone.`
            : `The state before ${thoughts[h - 1]}: the prompt and ${h > 2 ? `${thoughts[0]} to ${thoughts[h - 2]}` : thoughts[0]}.`;
        }
        if (verdict) verdict.textContent = verdicts[h < ERROR_AT ? 'early' : h === ERROR_AT ? 'improvable' : 'late'];
      };
      select(selected);
      showAccept();
    };

    buttons.forEach((button) => button.addEventListener('click', () => select(Number(button.dataset.trajState))));
    acceptButtons.forEach((button) => button.addEventListener('click', () => {
      accept = button.dataset.trajAccept;
      showAccept();
    }));
    document.getElementById('traj-random')?.addEventListener('click', () => select(1 + Math.floor(Math.random() * STEPS)));
    build();
    narrow.addEventListener?.('change', build);
  }
})();
