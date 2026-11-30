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
   * Interactive figure: from random resets to an oracle (#localizer-fig)
   *
   * Model: a share p of visited states is improvable. The localizer accepts
   * every improvable state (recall 1) and rules out a share q of the others,
   * so its precision is rho = p / (p + (1 - q)(1 - p)). By Theorem 1 the
   * guaranteed signal is rho * tau, the rollouts needed scale as 1 / rho^2,
   * and the guaranteed improvement is rho times the exact-oracle rate.
   * ------------------------------------------------------------------------ */
  const locSvg = document.getElementById('localizer-fig');
  const locQuality = document.getElementById('loc-quality');
  const locCoverage = document.getElementById('loc-coverage');
  const locCoverageOut = document.getElementById('loc-coverage-out');
  if (locSvg && locQuality && locCoverage) {
    const NS = 'http://www.w3.org/2000/svg';
    let panel = locSvg;
    const make = (tag, attrs, parent, text) => {
      const node = document.createElementNS(NS, tag);
      for (const key in attrs) node.setAttribute(key, attrs[key]);
      if (text !== undefined) node.textContent = text;
      (parent || panel).appendChild(node);
      return node;
    };
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Deterministic pseudo-random order, so the picture is stable across visits.
    const COLS = 25;
    const ROWS = 12;
    const N = COLS * ROWS;
    let seed = 20260527;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const shuffled = () => {
      const order = Array.from({ length: N }, (_, i) => i);
      for (let i = N - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const rank = new Array(N);
      order.forEach((index, r) => { rank[index] = r; });
      return rank;
    };
    const improvableRank = shuffled(); // a state is improvable if its rank is below p * N
    const rejectRank = shuffled();     // order in which other states are ruled out

    // Left panel: visited states.
    const leftPanel = make('g', {}, locSvg);
    const rightPanel = make('g', {}, locSvg);
    panel = leftPanel;
    const GRID_X = 4;
    const GRID_Y = 50;
    const STEP = 14;
    make('text', { class: 'svg-row-title', x: 0, y: 16 }, null, 'States the policy visits');
    make('text', { class: 'svg-row-sub', x: 0, y: 34 }, null, 'A reset lands on one of the filled states.');
    const dots = [];
    for (let i = 0; i < N; i += 1) {
      dots.push(make('circle', {
        class: 'loc-dot loc-dot-acc',
        cx: GRID_X + (i % COLS) * STEP + 3,
        cy: GRID_Y + Math.floor(i / COLS) * STEP + 3,
        r: 4.6
      }));
    }
    const LEG_Y = 236;
    make('circle', { class: 'loc-dot-imp', cx: 7, cy: LEG_Y, r: 4.6 });
    make('text', { class: 'svg-loc-label', x: 18, y: LEG_Y + 4 }, null, 'improvable');
    make('circle', { class: 'loc-dot-acc', cx: 105, cy: LEG_Y, r: 4.6 });
    make('text', { class: 'svg-loc-label', x: 116, y: LEG_Y + 4 }, null, 'eligible, no guaranteed signal');
    make('circle', { class: 'loc-dot-rej', cx: 300, cy: LEG_Y, r: 4.6 });
    make('text', { class: 'svg-loc-label', x: 311, y: LEG_Y + 4 }, null, 'ruled out');

    const BAR_Y = 286;
    const BAR_W = 348;
    make('text', { class: 'svg-loc-label', x: 0, y: BAR_Y - 10 }, null, 'Resets that land on an improvable state');
    make('rect', { class: 'loc-bar-bg', x: 0, y: BAR_Y, width: BAR_W, height: 10, rx: 2 });
    const precisionBar = make('rect', { class: 'loc-bar-imp', x: 0, y: BAR_Y, width: 0, height: 10, rx: 2 });
    const precisionText = make('text', { class: 'svg-loc-value', x: BAR_W, y: BAR_Y - 9, 'text-anchor': 'end' }, null, '');

    // Right panel: the advantage estimate under a fixed rollout budget.
    panel = rightPanel;
    const PX = 410;
    const PW = 350;
    const BASE_Y = 206;
    const TOP_Y = 60;
    const V_MIN = -0.85;
    const V_MAX = 1.85; // in units of tau
    const SIGMA = 1 / 3; // oracle signal sits three standard errors from zero
    const xOf = (v) => PX + ((v - V_MIN) / (V_MAX - V_MIN)) * PW;
    make('text', { class: 'svg-row-title', x: PX, y: 16 }, null, 'Advantage estimate');
    make('text', { class: 'svg-row-sub', x: PX, y: 34 }, null, 'Same rollout budget at every setting.');
    const wrongArea = make('path', { class: 'loc-wrong', d: '' });
    const curve = make('path', { class: 'loc-curve', d: '' });
    make('path', { class: 'loc-axis', d: `M${PX} ${BASE_Y} H${PX + PW}` });
    make('path', { class: 'loc-zero', d: `M${xOf(0)} ${TOP_Y - 8} V${BASE_Y + 5}` });
    make('path', { class: 'loc-zero', d: `M${xOf(1)} ${TOP_Y - 8} V${BASE_Y + 5}` });
    make('text', { class: 'svg-loc-tick', x: xOf(0), y: BASE_Y + 20, 'text-anchor': 'middle' }, null, '0');
    make('text', { class: 'svg-loc-tick', x: xOf(1), y: BASE_Y + 20, 'text-anchor': 'middle' }, null, 'τ');
    make('text', { class: 'svg-loc-tick', x: xOf(0) - 6, y: TOP_Y - 12, 'text-anchor': 'end' }, null, 'no improvement');
    const meanLine = make('path', { class: 'loc-mean', d: '' });
    const meanLabel = make('text', { class: 'svg-loc-gold', x: 0, y: BASE_Y + 20, 'text-anchor': 'middle' }, null, 'signal');

    const ROW1 = 262;
    const ROW2 = 292;
    const ROW3 = 322;
    make('text', { class: 'svg-loc-label', x: PX, y: ROW1 }, null, 'Chance the estimate has the wrong sign');
    const wrongText = make('text', { class: 'svg-loc-value', x: PX + PW, y: ROW1, 'text-anchor': 'end' }, null, '');
    make('text', { class: 'svg-loc-label', x: PX, y: ROW2 }, null, 'Rollouts needed, relative to an oracle');
    const samplesText = make('text', { class: 'svg-loc-value', x: PX + PW, y: ROW2, 'text-anchor': 'end' }, null, '');
    make('text', { class: 'svg-loc-label', x: PX, y: ROW3 }, null, 'Guaranteed improvement, relative to an oracle');
    const improvementText = make('text', { class: 'svg-loc-value', x: PX + PW, y: ROW3, 'text-anchor': 'end' }, null, '');

    const normalCdf = (z) => {
      // Abramowitz and Stegun 26.2.17
      const t = 1 / (1 + 0.2316419 * Math.abs(z));
      const d = 0.3989422804 * Math.exp(-z * z / 2);
      const tail = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
      return z > 0 ? 1 - tail : tail;
    };
    const gaussianPath = (mean, from, to) => {
      const peak = BASE_Y - TOP_Y;
      const height = (v) => peak * Math.exp(-((v - mean) ** 2) / (2 * SIGMA * SIGMA));
      const steps = 90;
      let d = `M${xOf(from).toFixed(1)} ${BASE_Y}`;
      for (let i = 0; i <= steps; i += 1) {
        const v = from + ((to - from) * i) / steps;
        d += ` L${xOf(v).toFixed(1)} ${(BASE_Y - height(v)).toFixed(1)}`;
      }
      return `${d} L${xOf(to).toFixed(1)} ${BASE_Y} Z`;
    };
    const percent = (x) => {
      const value = 100 * x;
      if (value >= 9.95) return `${Math.round(value)}%`;
      if (value >= 0.95) return `${value.toFixed(1)}%`;
      return value < 0.05 ? '<0.1%' : `${value.toFixed(1)}%`;
    };
    const times = (x) => (x >= 9.95 ? `${Math.round(x).toLocaleString('en-US')}×` : `${x.toFixed(1)}×`);

    const render = (quality, coverage) => {
      const improvableCount = Math.max(1, Math.round(coverage * N));
      const others = N - improvableCount;
      const rejectedCount = Math.round(quality * others);
      // Rank the non-improvable states by rejectRank to decide which are ruled out.
      const otherOrder = [];
      for (let i = 0; i < N; i += 1) {
        if (improvableRank[i] >= improvableCount) otherOrder.push(i);
      }
      otherOrder.sort((a, b) => rejectRank[a] - rejectRank[b]);
      const rejected = new Set(otherOrder.slice(0, rejectedCount));
      for (let i = 0; i < N; i += 1) {
        const cls = improvableRank[i] < improvableCount
          ? 'loc-dot loc-dot-imp'
          : rejected.has(i) ? 'loc-dot loc-dot-rej' : 'loc-dot loc-dot-acc';
        if (dots[i].getAttribute('class') !== cls) dots[i].setAttribute('class', cls);
      }

      const precision = coverage / (coverage + (1 - quality) * (1 - coverage));
      precisionBar.setAttribute('width', (BAR_W * precision).toFixed(1));
      precisionText.textContent = percent(precision);

      curve.setAttribute('d', gaussianPath(precision, V_MIN, V_MAX));
      wrongArea.setAttribute('d', gaussianPath(precision, V_MIN, 0));
      const mx = xOf(precision).toFixed(1);
      meanLine.setAttribute('d', `M${mx} ${TOP_Y} V${BASE_Y}`);
      // Keep the label clear of the "0" and "τ" tick labels.
      const nearTick = Math.abs(precision) < 0.16 || Math.abs(precision - 1) < 0.16;
      meanLabel.setAttribute('x', mx);
      meanLabel.setAttribute('y', nearTick ? BASE_Y + 36 : BASE_Y + 20);

      wrongText.textContent = percent(normalCdf(-precision / SIGMA));
      samplesText.textContent = times(1 / (precision * precision));
      improvementText.textContent = percent(precision);
    };

    let shownQuality = Number(locQuality.value) / 100;
    let frame = 0;
    const coverage = () => Number(locCoverage.value) / 100;
    const draw = () => {
      if (locCoverageOut) locCoverageOut.textContent = `${locCoverage.value}%`;
      render(shownQuality, coverage());
    };

    // Play one sweep from random to oracle the first time the figure is seen.
    let sweeping = false;
    let interacted = false;
    const stopSweep = () => {
      sweeping = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const sweep = () => {
      const DURATION = 5200;
      const HOLD = 700;
      let start = 0;
      sweeping = true;
      const tick = (now) => {
        if (!sweeping) return;
        if (!start) start = now;
        const u = Math.min(1, Math.max(0, (now - start - HOLD) / DURATION));
        const eased = u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
        shownQuality = eased;
        locQuality.value = String(Math.round(eased * 100));
        draw();
        if (u < 1) frame = requestAnimationFrame(tick);
        else stopSweep();
      };
      frame = requestAnimationFrame(tick);
    };

    locQuality.addEventListener('input', () => {
      interacted = true;
      stopSweep();
      shownQuality = Number(locQuality.value) / 100;
      draw();
    });
    locCoverage.addEventListener('input', () => {
      interacted = true;
      draw();
    });
    ['pointerdown', 'keydown'].forEach((type) => locQuality.addEventListener(type, stopSweep));

    // On narrow screens, stack the two panels so both stay visible while sliding.
    const narrow = window.matchMedia('(max-width: 680px)');
    const layout = () => {
      if (narrow.matches) {
        locSvg.setAttribute('viewBox', '0 0 372 672');
        rightPanel.setAttribute('transform', 'translate(-410 336)');
      } else {
        locSvg.setAttribute('viewBox', '0 0 760 356');
        rightPanel.removeAttribute('transform');
      }
    };
    layout();
    narrow.addEventListener?.('change', layout);

    draw();
    if (!reducedMotion && 'IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          if (!interacted) sweep();
        }
      }, { threshold: 0.45 });
      observer.observe(locSvg);
    }
  }
})();
