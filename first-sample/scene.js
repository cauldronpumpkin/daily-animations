/* "How an eval loop works" — a deterministic, time-driven canvas scene.
   draw(ctx, t) paints the frame at time t (seconds). The same file runs in
   Node (@napi-rs/canvas, for MP4/GIF export) and in a browser (interactive page). */
(function (root) {
  const W = 1920, H = 1080, DURATION = 19.5;

  const C = {
    bg0: '#060A16', bg1: '#111A38', panel: '#111930', panel2: '#162040',
    border: '#28345A', text: '#EEF1F8', muted: '#8E98B4', dim: '#4E5878',
    violet: '#8B7CF6', cyan: '#3DD9CB', green: '#4ADE80', red: '#FB7185',
    amber: '#FBBF24', neutral: '#CBD3EA',
  };
  const FONT = 'Inter, "Inter Display", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const MONO = '"JetBrains Mono", "DejaVu Sans Mono", ui-monospace, Menlo, Consolas, monospace';

  // ---------- math + easing ----------
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const eOutCubic = x => 1 - Math.pow(1 - x, 3);
  const eInOutCubic = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const eOutBack = x => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const eOutQuint = x => 1 - Math.pow(1 - x, 5);
  const smooth = x => x * x * (3 - 2 * x);
  const bump = (t, a, b) => { const x = prog(t, a, b); return Math.sin(Math.PI * x); };
  const fadeWindow = (t, a, b, f = 0.35) => Math.min(smooth(prog(t, a, a + f)), 1 - smooth(prog(t, b - f, b)));

  function hex(c) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(c1, c2, t) {
    const a = hex(c1), b = hex(c2);
    return 'rgb(' + a.map((v, i) => Math.round(lerp(v, b[i], clamp(t)))).join(',') + ')';
  }
  function rgba(c, a) { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; }

  // ---------- paths (polyline-sampled cubic béziers) ----------
  function cubic(p0, p1, p2, p3, n = 48) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, v = 1 - u;
      pts.push([
        v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
        v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
      ]);
    }
    return pts;
  }
  function line(p0, p1) { return cubic(p0, p0, p1, p1, 24); }
  function makePath(...segs) {
    const pts = [];
    segs.forEach((s, i) => pts.push(...(i ? s.slice(1) : s)));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  function at(path, u) {
    const d = clamp(u) * path.len, { pts, cum } = path;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < d) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1, f = (d - cum[lo]) / seg;
    return [lerp(pts[lo][0], pts[hi][0], f), lerp(pts[lo][1], pts[hi][1], f)];
  }
  function strokePath(ctx, path, u0, u1) {
    const n = path.pts.length - 1, a = Math.floor(clamp(u0) * n), b = Math.ceil(clamp(u1) * n);
    if (b <= a) return;
    ctx.beginPath();
    ctx.moveTo(...path.pts[a]);
    for (let i = a + 1; i <= b; i++) ctx.lineTo(...path.pts[i]);
    ctx.stroke();
  }

  // ---------- layout ----------
  const A = { x: 330, y: 520, w: 270, h: 360 };   // test set
  const B = { x: 810, y: 520, w: 290, h: 220 };   // model
  const G = { x: 1290, y: 520, w: 290, h: 220 };  // grader
  const D = { x: 1680, y: 520, w: 300, h: 360 };  // score
  const T = { x: 1290, y: 805, w: 290, h: 100 };  // failure tray
  const N = 12;
  const pill = i => ({ x: A.x + (i % 2 ? 62 : -62), y: 448 + Math.floor(i / 2) * 42 });
  const slot = k => [T.x - 96 + k * 64, T.y + 16];

  const RUN1 = 4.2, RUN2 = 11.5, FIX = 8.7, STEP = 0.2;
  const FAILS = [[2, 5, 7, 10], [7]];
  const PASS_COUNT = [N - FAILS[0].length, N - FAILS[1].length];
  const SCORE = PASS_COUNT.map(p => Math.round((100 * p) / N));   // 67, 92

  const pIn = [...Array(N)].map((_, i) => { const p = pill(i); return makePath(cubic([p.x, p.y], [A.x + 200, p.y], [B.x - 260, B.y], [B.x, B.y])); });
  const pMid = makePath(line([B.x, B.y], [G.x, G.y]));
  const pPass = makePath(cubic([G.x, G.y], [G.x + 140, G.y], [D.x - 160, D.y - 30], [D.x, D.y - 30]));
  const pFail = [0, 1, 2, 3].map(k => { const s = slot(k); return makePath(cubic([G.x, G.y], [G.x, G.y + 170], [s[0], s[1] - 140], s)); });
  const ARC = [[T.x - T.w / 2 - 6, T.y], [B.x + 40, T.y + 95], [B.x, T.y + 10], [B.x, B.y + B.h / 2 + 2]];
  const pArc = makePath(cubic(...ARC, 80));
  const pBack = [0, 1, 2, 3].map(k => makePath(line(slot(k), ARC[0]), cubic(...ARC, 80), line(ARC[3], [B.x, B.y])));

  // per-case timing, relative to launch
  const S = { in: 0.7, dwB: 0.25, mid: 0.55, dwG: 0.25, out: 0.5 };
  const tB0 = S.in, tB1 = tB0 + S.dwB, tG0 = tB1 + S.mid, tG1 = tG0 + S.dwG, tEnd = tG1 + S.out;
  const launch = (run, i) => (run ? RUN2 : RUN1) + i * STEP;

  // ---------- drawing helpers ----------
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function text(ctx, s, x, y, { size = 28, weight = 500, color = C.text, align = 'left', font = FONT, alpha = 1, spacing = 0 } = {}) {
    if (alpha <= 0.001) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    if (spacing) {
      const chars = [...s];
      const widths = chars.map(ch => ctx.measureText(ch).width + spacing);
      const total = widths.reduce((a, b) => a + b, 0) - spacing;
      let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
      ctx.textAlign = 'left';
      chars.forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += widths[i]; });
    } else ctx.fillText(s, x, y);
    ctx.restore();
  }
  function card(ctx, box, { appear = 1, glow = 0, glowColor = C.violet, title, sub } = {}) {
    if (appear <= 0) return;
    const s = lerp(0.92, 1, eOutBack(appear)), a = eOutCubic(appear);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(box.x, box.y + (1 - a) * 24); ctx.scale(s, s);
    const x = -box.w / 2, y = -box.h / 2;
    if (glow > 0) { ctx.shadowColor = rgba(glowColor, 0.75 * glow); ctx.shadowBlur = 50 * glow; }
    const g = ctx.createLinearGradient(0, y, 0, y + box.h);
    g.addColorStop(0, C.panel2); g.addColorStop(1, C.panel);
    rr(ctx, x, y, box.w, box.h, 22); ctx.fillStyle = g; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5; ctx.strokeStyle = glow > 0 ? mix(C.border, glowColor, glow) : C.border; ctx.stroke();
    // top sheen
    rr(ctx, x + 1, y + 1, box.w - 2, 60, 21);
    const sh = ctx.createLinearGradient(0, y, 0, y + 60);
    sh.addColorStop(0, 'rgba(255,255,255,0.05)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh; ctx.fill();
    ctx.restore();
  }
  function arrowHead(ctx, x, y, ang, size, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-size, -size * 0.6); ctx.lineTo(-size, size * 0.6); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }
  function dot(ctx, x, y, r, color, alpha = 1, glow = 1) {
    if (alpha <= 0.001 || r <= 0.1) return;
    ctx.save(); ctx.globalAlpha *= alpha;
    ctx.shadowColor = color; ctx.shadowBlur = 22 * glow;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill();
    ctx.restore();
  }
  function glyph(ctx, x, y, ok, k) {
    if (k <= 0) return;
    const s = eOutBack(clamp(k * 1.6)) * 1, a = clamp(k * 3) * (1 - smooth(prog(k, 0.7, 1)));
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(x, y - 46 - k * 14); ctx.scale(s, s);
    const col = ok ? C.green : C.red;
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fillStyle = rgba(col, 0.18); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
    ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
    if (ok) { ctx.moveTo(-7, 0); ctx.lineTo(-2, 5); ctx.lineTo(8, -6); }
    else { ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.moveTo(6, -6); ctx.lineTo(-6, 6); }
    ctx.stroke(); ctx.restore();
  }

  // ---------- state helpers ----------
  function caseState(t, run, i) {
    const L = launch(run, i), tl = t - L;
    const failIdx = FAILS[run].indexOf(i), pass = failIdx < 0;
    if (tl < 0) return null;
    if (tl < tB0) { const u = eInOutCubic(tl / S.in); return { p: at(pIn[i], u), r: lerp(6, 9, eOutCubic(prog(tl, 0, 0.18))), c: C.neutral, a: 1 }; }
    if (tl < tB1) { const k = prog(tl, tB0, tB1); return { p: [B.x, B.y], r: lerp(9, 6, bump(tl, tB0, tB1)), c: mix(C.neutral, C.cyan, k), a: 1 }; }
    if (tl < tG0) { const u = eInOutCubic(prog(tl, tB1, tG0)); return { p: at(pMid, u), r: 9, c: C.cyan, a: 1 }; }
    if (tl < tG1) { const k = prog(tl, tG0, tG1); return { p: [G.x, G.y], r: lerp(9, 11, bump(tl, tG0, tG1)), c: mix(C.cyan, pass ? C.green : C.red, k), a: 1 }; }
    const k = prog(tl, tG1, tEnd);
    if (pass) {
      const u = eInOutCubic(k);
      return { p: at(pPass, u), r: lerp(9, 4, smooth(prog(k, 0.75, 1))), c: C.green, a: 1 - smooth(prog(k, 0.8, 1)) };
    }
    // failure: into tray, then (run 1 only) back along the loop arc during FIX
    if (run === 0) {
      const b0 = FIX + 0.6 + failIdx * 0.15, b1 = b0 + 0.95;
      if (t >= b0) {
        const u = eInOutCubic(prog(t, b0, b1));
        return { p: at(pBack[failIdx], u), r: lerp(9, 5, smooth(prog(u, 0.85, 1))), c: mix(C.red, C.violet, smooth(prog(u, 0.15, 0.7))), a: 1 - smooth(prog(u, 0.9, 1)) };
      }
    }
    return { p: at(pFail[failIdx], eOutQuint(k)), r: 9, c: C.red, a: 1 };
  }
  function scoreAt(t, run) {
    let s = 0;
    for (let i = 0; i < N; i++) {
      if (FAILS[run].includes(i)) continue;
      const arrive = launch(run, i) + tEnd - 0.08;
      s += smooth(prog(t, arrive, arrive + 0.3));
    }
    return (100 * s) / N;
  }
  function trayCount(t) {
    let n = 0;
    for (let run = 0; run < 2; run++) for (const i of FAILS[run]) {
      const st = caseState(t, run, i);
      if (st && st.a > 0.5 && Math.abs(st.p[0] - T.x) < T.w / 2 && Math.abs(st.p[1] - T.y) < T.h / 2) n++;
    }
    return n;
  }

  // ---------- scene ----------
  function background(ctx, t) {
    const g = ctx.createRadialGradient(W * 0.52, H * 0.38, 40, W * 0.52, H * 0.42, 1250);
    g.addColorStop(0, C.bg1); g.addColorStop(1, C.bg0);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // dot grid, drifting very slowly
    ctx.fillStyle = 'rgba(160,175,220,0.07)';
    const off = (t * 6) % 48;
    for (let y = 24; y < H; y += 48) for (let x = 24 - off; x < W + 48; x += 48) { ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); }
    // soft colour washes
    const w1 = ctx.createRadialGradient(260, 980, 0, 260, 980, 700);
    w1.addColorStop(0, 'rgba(139,124,246,0.10)'); w1.addColorStop(1, 'rgba(139,124,246,0)');
    ctx.fillStyle = w1; ctx.fillRect(0, 0, W, H);
    const w2 = ctx.createRadialGradient(1750, 120, 0, 1750, 120, 650);
    w2.addColorStop(0, 'rgba(61,217,203,0.07)'); w2.addColorStop(1, 'rgba(61,217,203,0)');
    ctx.fillStyle = w2; ctx.fillRect(0, 0, W, H);
  }

  function titleGroup(ctx, t) {
    const move = eInOutCubic(prog(t, 2.35, 3.15));
    ctx.save();
    ctx.font = `700 88px ${FONT}`;
    const tw = ctx.measureText('How an eval loop works').width;
    const gx = lerp(W / 2 - tw / 2, 90, move), gy = lerp(540, 138, move), s = lerp(1, 0.5, move);
    ctx.translate(gx, gy); ctx.scale(s, s);
    const e1 = eOutCubic(prog(t, 0.15, 0.85)), e2 = eOutCubic(prog(t, 0.35, 1.1)), e3 = eOutCubic(prog(t, 0.6, 1.35));
    text(ctx, 'EVALS 101', 2, -92 + (1 - e1) * 24, { size: 30, weight: 600, color: C.violet, spacing: 6, alpha: e1 });
    text(ctx, 'How an eval loop works', 0, 0 + (1 - e2) * 30, { size: 88, weight: 700, color: C.text, alpha: e2 });
    const subA = e3 * (1 - smooth(prog(t, 2.2, 2.7)));
    text(ctx, 'Measure a change before you ship it', 2, 72 + (1 - e3) * 30, { size: 38, weight: 400, color: C.muted, alpha: subA });
    ctx.restore();
  }

  const PHASES = [['Run', 4.2, 5.7], ['Grade', 5.7, FIX], ['Fix', FIX, RUN2], ['Re-run', RUN2, 16.0]];
  function stepper(ctx, t) {
    const a = eOutCubic(prog(t, 3.0, 3.7)) * (1 - smooth(prog(t, 16.8, 17.3)) * 0.0);
    if (a <= 0) return;
    ctx.save(); ctx.globalAlpha *= a; ctx.translate((1 - a) * 30, 0);
    const x0 = 1220, gap = 190, y = 120;
    for (let i = 0; i < PHASES.length; i++) {
      const [label, s, e] = PHASES[i];
      const active = t >= s && t < e, done = t >= e;
      const ka = smooth(prog(t, s, s + 0.3)) * (1 - smooth(prog(t, e, e + 0.3)));
      const x = x0 + i * gap;
      if (i < PHASES.length - 1) {
        ctx.strokeStyle = C.border; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 22, y); ctx.lineTo(x + gap - 22, y); ctx.stroke();
        const f = prog(t, s, e);
        if (f > 0) { ctx.strokeStyle = C.violet; ctx.beginPath(); ctx.moveTo(x + 22, y); ctx.lineTo(x + 22 + (gap - 44) * f, y); ctx.stroke(); }
      }
      ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fillStyle = done ? rgba(C.violet, 0.25) : mix(C.panel2, C.violet, ka); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = done || active ? C.violet : C.border; ctx.stroke();
      if (done) {
        ctx.strokeStyle = C.text; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x - 2, y + 4); ctx.lineTo(x + 6, y - 5); ctx.stroke();
      } else text(ctx, String(i + 1), x, y + 6, { size: 16, weight: 700, align: 'center', color: active ? '#fff' : C.muted });
      text(ctx, label, x, y + 48, { size: 20, weight: active ? 600 : 500, align: 'center', color: active ? C.text : done ? C.muted : C.dim });
    }
    ctx.restore();
  }

  const CAPTIONS = [
    [2.9, 4.2, 'Start with a fixed set of test cases.'],
    [4.2, 5.8, 'Run every case through the model.'],
    [5.8, FIX, 'A grader checks each answer: pass or fail.'],
    [FIX, RUN2, 'Read the failures, then change the prompt.'],
    [RUN2, 15.9, 'Re-run the same cases and compare.'],
    [15.9, 16.95, 'Up 25 points. Now the change has earned its place.'],
  ];
  function captions(ctx, t) {
    for (const [a, b, s] of CAPTIONS) {
      const k = fadeWindow(t, a, b, 0.3);
      if (k <= 0) continue;
      const rise = (1 - eOutCubic(prog(t, a, a + 0.4))) * 14;
      ctx.save(); ctx.font = `500 32px ${FONT}`;
      const w = ctx.measureText(s).width + 64;
      ctx.globalAlpha *= k;
      rr(ctx, W / 2 - w / 2, 952 + rise, w, 62, 31); ctx.fillStyle = 'rgba(17,25,48,0.85)'; ctx.fill();
      ctx.strokeStyle = rgba(C.border, 0.9); ctx.lineWidth = 1.2; ctx.stroke();
      ctx.restore();
      text(ctx, s, W / 2, 994 + rise, { size: 32, weight: 500, align: 'center', color: C.text, alpha: k });
    }
  }

  function connectors(ctx, t) {
    const a = eOutCubic(prog(t, 3.3, 3.9));
    if (a <= 0) return;
    ctx.save(); ctx.globalAlpha *= a;
    ctx.setLineDash([2, 12]); ctx.lineDashOffset = -t * 36; ctx.lineCap = 'round';
    ctx.lineWidth = 3; ctx.strokeStyle = rgba(C.muted, 0.45);
    const segs = [[A.x + A.w / 2 + 14, B.x - B.w / 2 - 18], [B.x + B.w / 2 + 14, G.x - G.w / 2 - 18], [G.x + G.w / 2 + 14, D.x - D.w / 2 - 18]];
    segs.forEach(([x0, x1]) => { ctx.beginPath(); ctx.moveTo(x0, A.y); ctx.lineTo(x1, A.y); ctx.stroke(); });
    ctx.strokeStyle = rgba(C.red, 0.35);
    ctx.beginPath(); ctx.moveTo(G.x, G.y + G.h / 2 + 14); ctx.lineTo(G.x, T.y - T.h / 2 - 14); ctx.stroke();
    ctx.setLineDash([]);
    segs.forEach(([, x1]) => arrowHead(ctx, x1 + 8, A.y, 0, 12, rgba(C.muted, 0.6)));
    arrowHead(ctx, G.x, T.y - T.h / 2 - 6, Math.PI / 2, 11, rgba(C.red, 0.55));
    ctx.restore();
  }

  function loopArc(ctx, t) {
    const draw = eInOutCubic(prog(t, FIX, FIX + 0.85));
    if (draw <= 0) return;
    const later = 1 - 0.55 * smooth(prog(t, RUN2, RUN2 + 0.6)) + 0.55 * smooth(prog(t, 16.95, 17.4)) * 0;
    ctx.save(); ctx.globalAlpha *= later;
    ctx.lineCap = 'round';
    ctx.shadowColor = rgba(C.violet, 0.8); ctx.shadowBlur = 16;
    ctx.lineWidth = 4; ctx.strokeStyle = C.violet;
    ctx.setLineDash([14, 10]); ctx.lineDashOffset = t * 30;
    strokePath(ctx, pArc, 0, draw);
    ctx.setLineDash([]); ctx.shadowBlur = 0;
    if (draw > 0.97) arrowHead(ctx, ARC[3][0], ARC[3][1] + 6, -Math.PI / 2, 14, C.violet);
    const la = smooth(prog(t, FIX + 0.45, FIX + 0.95));
    text(ctx, 'Fix what failed', 846, 700, { size: 26, weight: 600, color: C.violet, alpha: la });
    text(ctx, 'read each failure, edit the prompt', 846, 730, { size: 20, weight: 400, color: C.muted, alpha: la * (1 - smooth(prog(t, RUN2 - 0.3, RUN2))) });
    ctx.restore();
  }

  function testSet(ctx, t) {
    const ap = prog(t, 2.7, 3.35);
    card(ctx, A, { appear: ap });
    if (ap <= 0) return;
    const a = eOutCubic(ap);
    text(ctx, 'Test set', A.x - A.w / 2 + 26, A.y - A.h / 2 + 46, { size: 28, weight: 600, alpha: a });
    text(ctx, '12 cases', A.x - A.w / 2 + 26, A.y - A.h / 2 + 76, { size: 19, weight: 400, color: C.muted, alpha: a });
    for (let i = 0; i < N; i++) {
      const p = pill(i);
      const pop = eOutBack(prog(t, 3.5 + i * 0.045, 3.85 + i * 0.045));
      if (pop <= 0) continue;
      let lit = 1;
      lit -= 0.72 * smooth(prog(t, launch(0, i), launch(0, i) + 0.25));
      lit += 0.72 * smooth(prog(t, 10.85 + i * 0.03, 11.2 + i * 0.03));
      lit -= 0.72 * smooth(prog(t, launch(1, i), launch(1, i) + 0.25));
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(pop, pop);
      rr(ctx, -54, -14, 108, 28, 14);
      ctx.fillStyle = rgba('#24304F', 0.5 + 0.5 * lit); ctx.fill();
      ctx.strokeStyle = rgba(C.border, 1); ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(-37, 0, 5, 0, Math.PI * 2); ctx.fillStyle = rgba(C.neutral, 0.25 + 0.75 * lit); ctx.fill();
      rr(ctx, -24, -3, 36 + ((i * 37) % 30), 6, 3); ctx.fillStyle = rgba(C.muted, 0.15 + 0.4 * lit); ctx.fill();
      ctx.restore();
    }
  }

  function modelCard(ctx, t) {
    let glow = 0;
    for (let run = 0; run < 2; run++) for (let i = 0; i < N; i++) { const L = launch(run, i); glow = Math.max(glow, bump(t, L + tB0 - 0.05, L + tB1 + 0.05)); }
    const swap = prog(t, 10.5, 10.95);
    const flash = bump(t, 10.45, 11.25);
    glow = Math.max(glow * 0.7, flash);
    const ap = prog(t, 2.85, 3.5);
    card(ctx, B, { appear: ap, glow, glowColor: C.violet });
    if (ap <= 0) return;
    const a = eOutCubic(ap);
    // tiny network glyph
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(B.x - B.w / 2 + 40, B.y - 48);
    const nodes = [[0, -10], [0, 10], [22, -16], [22, 0], [22, 16], [44, 0]];
    ctx.strokeStyle = rgba(C.violet, 0.6); ctx.lineWidth = 1.4;
    [[0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 5], [3, 5], [4, 5]].forEach(([m, n]) => { ctx.beginPath(); ctx.moveTo(...nodes[m]); ctx.lineTo(...nodes[n]); ctx.stroke(); });
    nodes.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2); ctx.fillStyle = C.violet; ctx.fill(); });
    ctx.restore();
    text(ctx, 'Model', B.x - B.w / 2 + 104, B.y - 38, { size: 30, weight: 600, alpha: a });
    // prompt chip with flip v1 -> v2
    const flipS = Math.abs(Math.cos(Math.PI * swap)), label = swap < 0.5 ? 'prompt v1' : 'prompt v2';
    const v2 = swap >= 0.5;
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(B.x, B.y + 46); ctx.scale(1, Math.max(0.02, flipS));
    rr(ctx, -95, -24, 190, 48, 24);
    ctx.fillStyle = rgba(v2 ? C.violet : '#2A3458', v2 ? 0.28 : 0.8); ctx.fill();
    ctx.strokeStyle = v2 ? C.violet : C.border; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    ctx.save(); ctx.translate(B.x, B.y + 46); ctx.scale(1, Math.max(0.02, flipS));
    text(ctx, label, 0, 8, { size: 22, weight: 600, font: MONO, align: 'center', color: v2 ? '#D9D3FF' : C.muted, alpha: a });
    ctx.restore();
  }

  function graderCard(ctx, t) {
    let glow = 0, col = C.cyan;
    for (let run = 0; run < 2; run++) for (let i = 0; i < N; i++) {
      const L = launch(run, i), g = bump(t, L + tG0, L + tG1 + 0.1);
      if (g > glow) { glow = g; col = FAILS[run].includes(i) ? C.red : C.green; }
    }
    const ap = prog(t, 3.0, 3.65);
    card(ctx, G, { appear: ap, glow: glow * 0.8, glowColor: col });
    if (ap <= 0) return;
    const a = eOutCubic(ap);
    // scale glyph
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(G.x - G.w / 2 + 50, G.y - 48);
    ctx.strokeStyle = C.cyan; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(0, 16); ctx.moveTo(-18, -10); ctx.lineTo(18, -10); ctx.moveTo(-10, 16); ctx.lineTo(10, 16); ctx.stroke();
    ctx.beginPath(); ctx.arc(-18, 2, 7, 0, Math.PI); ctx.moveTo(25, 2); ctx.arc(18, 2, 7, 0, Math.PI); ctx.stroke();
    ctx.restore();
    text(ctx, 'Grader', G.x - G.w / 2 + 92, G.y - 38, { size: 30, weight: 600, alpha: a });
    text(ctx, 'rubric + LLM judge', G.x, G.y + 44, { size: 21, weight: 400, align: 'center', color: C.muted, alpha: a });
  }

  function tray(ctx, t) {
    const ap = prog(t, 3.2, 3.8);
    if (ap <= 0) return;
    const a = eOutCubic(ap);
    ctx.save(); ctx.globalAlpha *= a;
    rr(ctx, T.x - T.w / 2, T.y - T.h / 2 + (1 - a) * 16, T.w, T.h, 18);
    ctx.fillStyle = rgba(C.red, 0.05); ctx.fill();
    ctx.setLineDash([6, 6]); ctx.strokeStyle = rgba(C.red, 0.4); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    const n = trayCount(t);
    text(ctx, 'Failures', T.x - T.w / 2 + 20, T.y - T.h / 2 + 30, { size: 19, weight: 600, color: rgba(C.red, 0.9), alpha: a });
    text(ctx, String(n), T.x + T.w / 2 - 20, T.y - T.h / 2 + 30, { size: 19, weight: 700, align: 'right', color: C.red, alpha: a });
  }

  function scoreCard(ctx, t) {
    const ap = prog(t, 3.15, 3.8);
    card(ctx, D, { appear: ap, glow: 0.6 * bump(t, 15.7, 16.9), glowColor: C.green });
    if (ap <= 0) return;
    const a = eOutCubic(ap);
    const left = D.x - D.w / 2 + 28, right = D.x + D.w / 2 - 28, top = D.y - D.h / 2;
    text(ctx, 'Pass rate', left, top + 50, { size: 28, weight: 600, alpha: a });
    // version chip
    const v2 = t >= RUN2 - 0.15, flip = Math.abs(Math.cos(Math.PI * prog(t, RUN2 - 0.4, RUN2 + 0.1)));
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(right - 34, top + 41); ctx.scale(1, Math.max(0.02, flip));
    rr(ctx, -34, -17, 68, 34, 17); ctx.fillStyle = rgba(v2 ? C.violet : '#2A3458', v2 ? 0.3 : 0.9); ctx.fill();
    text(ctx, v2 ? 'v2' : 'v1', 0, 7, { size: 19, weight: 700, font: MONO, align: 'center', color: v2 ? '#D9D3FF' : C.muted });
    ctx.restore();
    // big number
    const s1 = scoreAt(t, 0), s2 = scoreAt(t, 1);
    const swapK = smooth(prog(t, RUN2 - 0.4, RUN2 + 0.1));
    const big = swapK < 0.5 ? s1 : s2, bigA = Math.abs(1 - 2 * swapK);
    const done = swapK < 0.5 ? prog(t, launch(0, N - 1) + tEnd, launch(0, N - 1) + tEnd + 0.3) : prog(t, launch(1, N - 1) + tEnd, launch(1, N - 1) + tEnd + 0.3);
    const numCol = mix(C.text, swapK < 0.5 ? C.amber : C.green, smooth(done));
    text(ctx, String(Math.round(big)), D.x + 38, D.y + 34, { size: 112, weight: 800, align: 'right', color: numCol, alpha: a * bigA });
    text(ctx, '%', D.x + 44, D.y + 34, { size: 52, weight: 600, color: C.muted, alpha: a * bigA });
    // +25 badge
    const bk = prog(t, 15.85, 16.35);
    if (bk > 0) {
      ctx.save(); ctx.translate(D.x + 92, D.y - 64); const s = eOutBack(bk); ctx.scale(s, s);
      rr(ctx, -56, -20, 112, 40, 20); ctx.fillStyle = rgba(C.green, 0.18); ctx.fill(); ctx.strokeStyle = C.green; ctx.lineWidth = 1.5; ctx.stroke();
      text(ctx, '+25 pts', 0, 8, { size: 20, weight: 700, align: 'center', color: C.green });
      ctx.restore();
    }
    // comparison bars
    const bars = [['v1', s1, C.amber, 1], ['v2', s2, C.green, smooth(prog(t, RUN2 - 0.2, RUN2 + 0.3))]];
    bars.forEach(([lbl, val, col, vis], j) => {
      const y = D.y + 96 + j * 44, bx = left + 40, bw = right - bx - 58;
      const al = a * vis;
      if (al <= 0) return;
      text(ctx, lbl, left, y + 7, { size: 18, weight: 600, font: MONO, color: C.muted, alpha: al });
      ctx.save(); ctx.globalAlpha *= al;
      rr(ctx, bx, y - 7, bw, 14, 7); ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
      if (val > 0.5) { rr(ctx, bx, y - 7, Math.max(14, (bw * val) / 100), 14, 7); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 12; ctx.fill(); }
      ctx.restore();
      text(ctx, Math.round(val) + '%', right, y + 7, { size: 18, weight: 600, align: 'right', color: C.text, alpha: al });
    });
  }

  function outro(ctx, t) {
    const k = smooth(prog(t, 16.95, 17.5));
    if (k <= 0) return;
    ctx.fillStyle = rgba(C.bg0, 0.93 * k); ctx.fillRect(0, 0, W, H);
    const words = [['Measure.', C.cyan], ['Read.', C.amber], ['Fix.', C.violet], ['Re-run.', C.green]];
    ctx.save(); ctx.font = `700 84px ${FONT}`;
    const gap = 34, widths = words.map(([w]) => ctx.measureText(w).width);
    const total = widths.reduce((s, w) => s + w, 0) + gap * (words.length - 1);
    ctx.restore();
    let x = W / 2 - total / 2;
    words.forEach(([w, col], i) => {
      const p = prog(t, 17.2 + i * 0.24, 17.75 + i * 0.24), e = eOutBack(p);
      if (p > 0) {
        ctx.save(); ctx.translate(x + widths[i] / 2, 530 + (1 - eOutCubic(p)) * 40); ctx.scale(lerp(0.8, 1, e), lerp(0.8, 1, e));
        text(ctx, w, 0, 0, { size: 84, weight: 700, align: 'center', color: col, alpha: clamp(p * 2) });
        ctx.restore();
      }
      x += widths[i] + gap;
    });
    const tg = eOutCubic(prog(t, 18.3, 18.9));
    text(ctx, 'Ship the change only when the evals back it.', W / 2, 615 + (1 - tg) * 16, { size: 34, weight: 400, align: 'center', color: C.muted, alpha: tg });
  }

  function draw(ctx, t) {
    t = clamp(t, 0, DURATION);
    ctx.save();
    background(ctx, t);
    connectors(ctx, t);
    loopArc(ctx, t);
    tray(ctx, t);
    testSet(ctx, t);
    modelCard(ctx, t);
    graderCard(ctx, t);
    scoreCard(ctx, t);
    // cases (both runs)
    for (let run = 0; run < 2; run++) for (let i = 0; i < N; i++) {
      const s = caseState(t, run, i);
      if (s) dot(ctx, s.p[0], s.p[1], s.r, s.c, s.a);
      const L = launch(run, i), k = prog(t, L + tG0, L + tG1 + 0.45);
      if (k > 0 && k < 1) glyph(ctx, G.x, G.y - G.h / 2 + 16, !FAILS[run].includes(i), k);
    }
    stepper(ctx, t);
    titleGroup(ctx, t);
    captions(ctx, t);
    outro(ctx, t);
    // final fade so the loop restarts cleanly
    const end = smooth(prog(t, DURATION - 0.35, DURATION));
    if (end > 0) { ctx.fillStyle = rgba(C.bg0, end); ctx.fillRect(0, 0, W, H); }
    const start = 1 - smooth(prog(t, 0, 0.3));
    if (start > 0) { ctx.fillStyle = rgba(C.bg0, start); ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }

  const api = { W, H, DURATION, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EvalScene = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
