/*
 * Plantune — 무대: 모든 화면 뒤에서 살아 움직이는 층
 *
 * 1. Backdrop  깊은 숲색 위로 번지는 연두·노랑 빛, 빛샘, 필름 입자 (사진 같은 흐림)
 * 2. Stage     실제 데이터로 그린 거대한 점묘 토마토 + 데이터 오버레이(원·선·숫자·+표시)
 *              화면에 따라 자리를 옮기고, 식물을 바꾸면 점들이 새 모양으로 흩어졌다 모입니다.
 *              재생 중에는 그날의 잎이 연두색으로 빛납니다.
 * 3. Blooms    천천히 도는 형광 연두 물결 외곽선
 *
 * 움직임 줄이기 설정을 켠 사람에게는 멈춘 화면을 보여 줍니다.
 */

window.Visuals = (() => {
  "use strict";

  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const LIME = "214, 242, 106";
  const CREAM = "246, 239, 214";

  const t0 = performance.now();


  /* ── 1. 배경 빛 ───────────────────────── */

  const MOODS = {
    calm:     { base: [20, 34, 22], c: [[78, 118, 48], [176, 196, 84], [232, 206, 120], [46, 86, 52]] },
    start:    { base: [20, 34, 22], c: [[78, 118, 48], [176, 196, 84], [232, 206, 120], [46, 86, 52]] },
    stress:   { base: [26, 26, 18], c: [[96, 88, 44], [150, 126, 60], [212, 160, 90], [52, 50, 34]] },
    recovery: { base: [18, 40, 24], c: [[70, 140, 64], [200, 226, 90], [246, 226, 128], [40, 96, 56]] }
  };

  let bg;
  let bctx;
  let grain;
  let mood = JSON.parse(JSON.stringify(MOODS.calm));
  let target = MOODS.calm;
  let energy = 0;

  const blobs = [
    { x: 0.15, y: 0.25, r: 0.55, sx: 0.00011, sy: 0.00017, c: 0 },
    { x: 0.85, y: 0.20, r: 0.42, sx: 0.00014, sy: 0.00009, c: 1 },
    { x: 0.60, y: 0.80, r: 0.58, sx: 0.00008, sy: 0.00013, c: 2 },
    { x: 0.05, y: 0.95, r: 0.48, sx: 0.00012, sy: 0.00011, c: 3 },
    { x: 0.45, y: 0.45, r: 0.35, sx: 0.00010, sy: 0.00016, c: 1 }
  ];

  function makeGrain() {
    const g = document.createElement("canvas");
    g.width = g.height = 180;
    const gctx = g.getContext("2d");
    const img = gctx.createImageData(180, 180);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = seed % 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 30;
    }
    gctx.putImageData(img, 0, 0);
    return g;
  }

  function drawBackdrop(t, frame) {
    const w = bg.width;
    const h = bg.height;
    const lerp = (a, b) => a + (b - a) * 0.025;

    mood.base = mood.base.map((v, i) => lerp(v, target.base[i]));
    mood.c = mood.c.map((col, j) => col.map((v, i) => lerp(v, target.c[j][i])));
    energy *= 0.95;

    bctx.globalCompositeOperation = "source-over";
    bctx.fillStyle = `rgb(${mood.base.map(Math.round)})`;
    bctx.fillRect(0, 0, w, h);

    bctx.globalCompositeOperation = "lighter";
    for (const b of blobs) {
      const x = (b.x + Math.sin(t * b.sx + b.c) * 0.18) * w;
      const y = (b.y + Math.cos(t * b.sy + b.c * 2) * 0.15) * h;
      const r = b.r * Math.max(w, h) * (1 + energy * 0.12);
      const col = mood.c[b.c].map(Math.round).join(",");
      const g = bctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${col},0.75)`);
      g.addColorStop(1, `rgba(${col},0)`);
      bctx.fillStyle = g;
      bctx.fillRect(0, 0, w, h);
    }

    // 빛샘
    bctx.globalCompositeOperation = "screen";
    const lx = (0.82 + Math.sin(t * 0.00006) * 0.12) * w;
    const ly = (0.62 + Math.cos(t * 0.00008) * 0.14) * h;
    const leak = bctx.createRadialGradient(lx, ly, 0, lx, ly, w * 0.22);
    leak.addColorStop(0, `rgba(255,252,232,${0.55 + energy * 0.35})`);
    leak.addColorStop(0.35, "rgba(255,246,210,0.18)");
    leak.addColorStop(1, "rgba(255,246,210,0)");
    bctx.fillStyle = leak;
    bctx.fillRect(0, 0, w, h);

    // 가장자리 어둡게 (비네트)
    bctx.globalCompositeOperation = "multiply";
    const v = bctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    v.addColorStop(0, "rgba(255,255,255,1)");
    v.addColorStop(1, "rgba(40,50,40,1)");
    bctx.fillStyle = v;
    bctx.fillRect(0, 0, w, h);

    // 필름 입자
    bctx.globalCompositeOperation = "overlay";
    bctx.save();
    bctx.translate(-((frame * 37) % 180), -((frame * 53) % 180));
    bctx.fillStyle = bctx.createPattern(grain, "repeat");
    bctx.fillRect(0, 0, w + 180, h + 180);
    bctx.restore();
  }


  /* ── 2. 점묘 식물 + 데이터 오버레이 ─────── */

  const SHAPE_W = 500;
  const SHAPE_H = 660;

  let stage;
  let sctx;
  let dots = [];
  let nodes = [];
  let group = null;
  let morphStart = 0;
  let activeDay = null;
  let scene = "home";
  let layout = null;
  let layoutTarget = null;
  let pluses = [];

  // 화면마다 식물이 놓일 자리 (뷰포트 비율)
  const SCENES = {
    home:    { cx: 0.5,  cy: 0.56, h: 1.02, alpha: 1,    over: 1 },
    flow:    { cx: 0.83, cy: 0.56, h: 0.98, alpha: 0.85, over: 0.8 },
    result:  { cx: 0.86, cy: 0.58, h: 0.92, alpha: 0.55, over: 0.55 },
    page:    { cx: 0.86, cy: 0.58, h: 0.92, alpha: 0.55, over: 0.55 },
    gallery: { cx: 0.88, cy: 0.62, h: 0.86, alpha: 0.45, over: 0.4 }
  };

  function sceneFor(name) {
    const s = { ...(SCENES[name] || SCENES.home) };
    if (innerWidth < 760) {
      s.cx = 0.5;
      s.cy = name === "home" ? 0.5 : 0.55;
      s.h = name === "home" ? 0.82 : 0.9;
      s.alpha = name === "home" ? 0.95 : 0.3;
      s.over = name === "home" ? 0.8 : 0.25;
    }
    return s;
  }

  function plantShape(which) {
    const off = document.createElement("canvas");
    off.width = SHAPE_W;
    off.height = SHAPE_H;
    const g = off.getContext("2d");
    const points = PLANT_DATA.groups[which];
    const max = Math.max(...points.map(p => p.photo.mean));
    const leaflet = new Path2D("M0 0C9 -9 30 -11 44 -2C49 1 49 3 44 5C30 13 9 10 0 0Z");

    const ns = points.map((p, i) => ({
      x: 250 + Math.sin(i * 1.3) * 18,
      y: 600 - i * 118,
      flip: i % 2 === 1,
      scale: 0.7 + (p.photo.mean / max) * 1.0,
      tone: p.photo.mean / max,
      day: p.day,
      value: p.photo.mean
    }));

    g.fillStyle = "#000";
    g.strokeStyle = "#000";
    g.lineCap = "round";

    // 줄기
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(244, SHAPE_H);
    for (const n of ns) g.quadraticCurveTo(n.x - 8, n.y + 50, n.x, n.y);
    g.stroke();

    // 잎: 광합성이 낮은 날은 연하게 → 점이 성글게
    for (const n of ns) {
      g.save();
      g.translate(n.x, n.y);
      g.rotate((n.flip ? 16 : -16) * Math.PI / 180);
      g.scale(n.flip ? -n.scale : n.scale, n.scale);
      g.globalAlpha = 0.3 + n.tone * 0.7;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(30, -6, 70, -14, 112, -26);
      g.stroke();
      const leaves = [[28, -5, 0.62, -62], [30, -6, 0.58, 38], [58, -12, 0.8, -58], [60, -12, 0.74, 42],
        [86, -19, 0.9, -52], [88, -19, 0.84, 46], [110, -26, 1.05, -12]];
      for (const [x, y, sc, a] of leaves) {
        g.save();
        g.translate(x, y);
        g.rotate(a * Math.PI / 180);
        g.scale(sc * 1.15, sc * 1.3);
        g.fill(leaflet);
        g.restore();
      }
      g.restore();
    }

    const img = g.getImageData(0, 0, SHAPE_W, SHAPE_H).data;
    const step = 5;
    const out = [];
    let seed = 11;
    for (let y = 0; y < SHAPE_H; y += step) {
      for (let x = 0; x < SHAPE_W; x += step) {
        const a = img[(y * SHAPE_W + x) * 4 + 3] / 255;
        seed = (seed * 16807) % 2147483647;
        const r = seed / 2147483647;
        if (a > 0.05 && r < 0.3 + a * 0.75) {
          let node = 0;
          let best = Infinity;
          ns.forEach((n, i) => {
            const d = (n.x - x) ** 2 + (n.y - y) ** 2 * 1.4;
            if (d < best) {
              best = d;
              node = i;
            }
          });
          out.push({ x: x / SHAPE_W, y: y / SHAPE_H, a, node, ph: r * Math.PI * 2 });
        }
      }
    }

    return {
      dots: out,
      nodes: ns.map(n => ({ x: n.x / SHAPE_W, y: n.y / SHAPE_H, day: n.day, value: n.value, flip: n.flip }))
    };
  }

  function setGroup(next) {
    if (!PLANT_DATA.groups[next] || next === group) return;
    group = next;
    const shape = plantShape(next);
    const old = dots;
    let seed = 99;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    dots = shape.dots.map((d, i) => {
      const prev = old.length ? old[i % old.length] : null;
      return {
        ...d,
        fx: prev ? prev.x + (rand() - 0.5) * 0.3 : d.x + (rand() - 0.5) * 1.6,
        fy: prev ? prev.y + (rand() - 0.5) * 0.3 : d.y + (rand() - 0.5) * 1.6
      };
    });
    nodes = shape.nodes;
    morphStart = performance.now();
  }

  function makePluses() {
    let seed = 5;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    pluses = Array.from({ length: 26 }, () => ({ x: rand() * 1.3 - 0.15, y: rand() * 1.1 - 0.05 }));
  }

  function rectFor(s) {
    const H = innerHeight * s.h;
    const W = H * (SHAPE_W / SHAPE_H);
    return { x: innerWidth * s.cx - W / 2, y: innerHeight * s.cy - H / 2, w: W, h: H, alpha: s.alpha, over: s.over };
  }

  function paintStage(now) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.clearRect(0, 0, innerWidth, innerHeight);

    const goal = rectFor(layoutTarget);
    if (!layout) layout = { ...goal };
    const k = reduce ? 1 : 0.06;
    for (const key of Object.keys(goal)) layout[key] += (goal[key] - layout[key]) * k;
    const L = layout;

    const m = reduce ? 1 : Math.min(1, (now - morphStart) / 2200);
    const ease = 1 - Math.pow(1 - m, 3);
    const size = Math.max(2.2, L.w / 120);
    const t = now - t0;

    // 데이터 오버레이
    if (L.over > 0.05 && nodes.length) {
      sctx.save();
      sctx.globalAlpha = L.over * ease;
      sctx.strokeStyle = `rgba(${CREAM}, 0.5)`;
      sctx.lineWidth = 0.8;
      sctx.font = `${Math.max(11, Math.round(size * 3.2))}px "IBM Plex Mono", monospace`;

      const pts = nodes.map(n => ({ x: L.x + n.x * L.w, y: L.y + n.y * L.h, n }));

      sctx.beginPath();
      pts.forEach((p, i) => {
        pts.forEach((q, j) => {
          if (j > i && j - i <= 2) {
            sctx.moveTo(p.x, p.y);
            sctx.lineTo(q.x, q.y);
          }
        });
        const far = p.n.flip ? L.x + L.w * 1.2 : L.x - L.w * 0.25;
        sctx.moveTo(p.x, p.y);
        sctx.lineTo(far, p.y - L.h * 0.04);
      });
      sctx.stroke();

      pts.forEach(p => {
        const on = activeDay !== null && p.n.day === activeDay;
        const r = (p.n.value / 9) * L.w * 0.16 + (on ? 8 : 0);
        sctx.beginPath();
        sctx.strokeStyle = on ? `rgba(${LIME}, 0.95)` : `rgba(${CREAM}, 0.42)`;
        sctx.lineWidth = on ? 1.6 : 0.8;
        sctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        sctx.stroke();
        sctx.beginPath();
        sctx.fillStyle = on ? `rgb(${LIME})` : `rgba(${CREAM}, 0.9)`;
        sctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        sctx.fill();
        sctx.textAlign = p.n.flip ? "left" : "right";
        sctx.fillText(
          `D${String(p.n.day).padStart(2, "0")} · ${p.n.value.toFixed(2)}`,
          p.n.flip ? p.x + r + 8 : p.x - r - 8,
          p.y + 4
        );
      });

      sctx.strokeStyle = `rgba(${CREAM}, 0.5)`;
      sctx.lineWidth = 1;
      sctx.beginPath();
      for (const p of pluses) {
        const x = L.x + p.x * L.w;
        const y = L.y + p.y * L.h;
        sctx.moveTo(x - 4, y);
        sctx.lineTo(x + 4, y);
        sctx.moveTo(x, y - 4);
        sctx.lineTo(x, y + 4);
      }
      sctx.stroke();
      sctx.restore();
    }

    // 점
    sctx.globalAlpha = L.alpha;
    for (const d of dots) {
      const on = activeDay !== null && nodes[d.node] && nodes[d.node].day === activeDay;
      const wob = reduce ? 0 : Math.sin(t * 0.0011 + d.ph) * 0.0016;
      const x = L.x + (d.fx + (d.x - d.fx) * ease + wob) * L.w;
      const y = L.y + (d.fy + (d.y - d.fy) * ease) * L.h;
      const breathe = reduce ? 1 : 0.82 + Math.sin(t * 0.0018 + d.ph) * 0.18 + energy * 0.25;
      const s = size * (0.45 + d.a * 0.55) * breathe * (on ? 1.25 : 1);
      sctx.fillStyle = on ? `rgb(${LIME})` : `rgba(${CREAM}, ${0.55 + d.a * 0.45})`;
      sctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    sctx.globalAlpha = 1;
  }


  /* ── 3. 연두 물결 외곽선 ─────────────── */

  function bloomPath(R, amp, petals, steps = 240) {
    let d = "";
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      const r = R + amp * Math.sin(petals * th);
      d += (i ? "L" : "M") + (100 + r * Math.cos(th)).toFixed(1) + " " + (100 + r * Math.sin(th)).toFixed(1);
    }
    return d + "Z";
  }

  function makeBlooms() {
    const layer = document.createElement("div");
    layer.className = "blooms";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = [["b1", 8], ["b2", 7], ["b3", 9]].map(([cls, petals]) => `
      <svg class="bloom ${cls}" viewBox="0 0 200 200"><path d="${bloomPath(70, 12, petals)}"/></svg>`).join("");
    document.body.prepend(layer);
  }


  /* ── 루프와 공개 기능 ────────────────── */

  let frame = 0;

  function resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    bg.width = Math.ceil(innerWidth * dpr * 0.3);
    bg.height = Math.ceil(innerHeight * dpr * 0.3);
    stage.width = Math.ceil(innerWidth * dpr);
    stage.height = Math.ceil(innerHeight * dpr);
    stage.style.width = innerWidth + "px";
    stage.style.height = innerHeight + "px";
    layoutTarget = sceneFor(scene);
    layout = null;
  }

  function loop(now) {
    drawBackdrop(now - t0, frame++);
    paintStage(now);
    if (!reduce) requestAnimationFrame(loop);
  }

  function init() {
    bg = document.createElement("canvas");
    bg.className = "backdrop";
    bg.setAttribute("aria-hidden", "true");
    stage = document.createElement("canvas");
    stage.className = "stage";
    stage.setAttribute("aria-hidden", "true");
    document.body.prepend(stage);
    document.body.prepend(bg);
    makeBlooms();
    bctx = bg.getContext("2d");
    sctx = stage.getContext("2d");
    grain = makeGrain();
    makePluses();
    setGroup("drought");
    resize();
    addEventListener("resize", () => {
      resize();
      if (reduce) loop(performance.now());
    });
    if (reduce) loop(performance.now());
    else requestAnimationFrame(loop);
  }

  function setScene(name) {
    scene = name;
    layoutTarget = sceneFor(name);
    document.body.dataset.scene = name;
    if (reduce && bg) loop(performance.now());
  }

  function setMood(name) {
    target = MOODS[name] || MOODS.calm;
    if (name === "calm") activeDay = null;
    if (reduce && bg) loop(performance.now());
  }

  // 재생 중 현재 날짜: 가장 가까운 측정일의 잎을 빛냅니다
  function setDay(day) {
    if (day === null) {
      activeDay = null;
      return;
    }
    const measured = PLANT_DATA.days;
    activeDay = measured.reduce((best, d) => (Math.abs(d - day) < Math.abs(best - day) ? d : best), measured[0]);
  }

  function pulse(amount = 1) {
    energy = Math.min(1, energy + amount);
  }

  return { init, setScene, setGroup, setMood, setDay, pulse };
})();
