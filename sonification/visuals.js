/*
 * Plantune — 움직이는 배경과 점묘 식물
 *
 * Backdrop: 흐릿하게 번지는 초록·연두·노랑 빛 + 필름 입자.
 *           재생 중에는 식물의 상태(처음/힘든 시기/회복기)에 따라 빛의 색이 바뀝니다.
 * Dither:   실제 데이터로 그린 토마토를 점(도트)으로 찍어 보여 줍니다.
 * 움직임 줄이기 설정을 켠 사람에게는 멈춘 화면을 보여 줍니다.
 */

window.Visuals = (() => {
  "use strict";

  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;


  /* ── 배경 ─────────────────────────────── */

  const MOODS = {
    calm:     [[86, 128, 62], [176, 196, 92], [221, 214, 140], [40, 72, 44]],
    start:    [[86, 128, 62], [176, 196, 92], [221, 214, 140], [40, 72, 44]],
    stress:   [[92, 92, 52], [150, 132, 70], [205, 168, 96], [46, 52, 36]],
    recovery: [[70, 140, 72], [196, 214, 88], [242, 222, 120], [36, 84, 52]]
  };

  let canvas;
  let ctx;
  let grain;
  let mood = MOODS.calm.map(c => c.slice());
  let target = MOODS.calm;
  let energy = 0;
  let frame = 0;

  const blobs = [
    { x: 0.18, y: 0.22, r: 0.55, sx: 0.00011, sy: 0.00017, c: 0 },
    { x: 0.82, y: 0.30, r: 0.50, sx: 0.00014, sy: 0.00009, c: 1 },
    { x: 0.55, y: 0.85, r: 0.62, sx: 0.00008, sy: 0.00013, c: 2 },
    { x: 0.10, y: 0.90, r: 0.45, sx: 0.00012, sy: 0.00011, c: 3 },
    { x: 0.95, y: 0.95, r: 0.40, sx: 0.00010, sy: 0.00016, c: 1 }
  ];

  function makeGrain() {
    const g = document.createElement("canvas");
    g.width = g.height = 160;
    const gctx = g.getContext("2d");
    const img = gctx.createImageData(160, 160);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = seed % 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 22;
    }
    gctx.putImageData(img, 0, 0);
    return g;
  }

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // 흐린 배경은 낮은 해상도로 그려도 충분합니다 (성능)
    canvas.width = Math.ceil(innerWidth * dpr * 0.35);
    canvas.height = Math.ceil(innerHeight * dpr * 0.35);
  }

  function draw(t) {
    const w = canvas.width;
    const h = canvas.height;

    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 3; k++) mood[i][k] += (target[i][k] - mood[i][k]) * 0.02;
    }
    energy *= 0.96;

    ctx.globalCompositeOperation = "source-over";
    const base = mood[3];
    ctx.fillStyle = `rgb(${base.map(Math.round).join(",")})`;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "lighter";
    for (const b of blobs) {
      const x = (b.x + Math.sin(t * b.sx + b.c) * 0.16) * w;
      const y = (b.y + Math.cos(t * b.sy + b.c * 2) * 0.14) * h;
      const r = b.r * Math.max(w, h) * (1 + energy * 0.15);
      const col = mood[b.c].map(Math.round).join(",");
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${col},0.85)`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // 빛샘 (light leak)
    ctx.globalCompositeOperation = "screen";
    const lx = (0.75 + Math.sin(t * 0.00007) * 0.2) * w;
    const ly = (0.15 + Math.cos(t * 0.00009) * 0.1) * h;
    const leak = ctx.createRadialGradient(lx, ly, 0, lx, ly, w * 0.35);
    leak.addColorStop(0, `rgba(255,250,225,${0.35 + energy * 0.3})`);
    leak.addColorStop(1, "rgba(255,250,225,0)");
    ctx.fillStyle = leak;
    ctx.fillRect(0, 0, w, h);

    // 필름 입자
    ctx.globalCompositeOperation = "overlay";
    const ox = (frame * 37) % 160;
    const oy = (frame * 53) % 160;
    ctx.save();
    ctx.translate(-ox, -oy);
    ctx.fillStyle = ctx.createPattern(grain, "repeat");
    ctx.fillRect(0, 0, w + 160, h + 160);
    ctx.restore();

    frame++;
  }

  function loop(t) {
    draw(t);
    if (!reduce) requestAnimationFrame(loop);
  }

  function initBackdrop() {
    canvas = document.createElement("canvas");
    canvas.className = "backdrop";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    ctx = canvas.getContext("2d");
    grain = makeGrain();
    resize();
    addEventListener("resize", () => {
      resize();
      if (reduce) draw(0);
    });
    if (reduce) draw(0);
    else requestAnimationFrame(loop);
  }

  // 재생 중 식물의 시기에 따라 빛의 색 바꾸기
  function setMood(name) {
    target = MOODS[name] || MOODS.calm;
    if (reduce && canvas) {
      mood = target.map(c => c.slice());
      draw(0);
    }
  }

  function pulse(amount = 1) {
    energy = Math.min(1, energy + amount);
  }


  /* ── 점묘 식물 ───────────────────────── */

  // engine.js 데이터로 토마토의 모양을 그린 뒤 점으로 바꿉니다.
  function plantShape(group, W, H) {
    const off = document.createElement("canvas");
    off.width = W;
    off.height = H;
    const g = off.getContext("2d");
    const points = PLANT_DATA.groups[group];
    const max = Math.max(...points.map(p => p.photo.mean));

    const leaflet = new Path2D("M0 0C9 -9 30 -11 44 -2C49 1 49 3 44 5C30 13 9 10 0 0Z");
    const s = W / 500;

    g.fillStyle = "#000";
    g.strokeStyle = "#000";
    g.lineCap = "round";

    const nodes = points.map((p, i) => ({
      x: (250 + Math.sin(i * 1.3) * 16) * s,
      y: (560 - i * 104) * s * (H / W / 1.28),
      flip: i % 2 === 1,
      scale: (0.55 + (p.photo.mean / max) * 0.75) * s,
      tone: p.photo.mean / max
    }));

    // 줄기
    g.lineWidth = 7 * s;
    g.beginPath();
    g.moveTo(246 * s, H - 10);
    for (const n of nodes) g.quadraticCurveTo(n.x - 6 * s, n.y + 40 * s, n.x, n.y);
    g.stroke();

    // 잎: 광합성이 낮은 날은 연하게 (점이 성글게)
    for (const n of nodes) {
      g.save();
      g.translate(n.x, n.y);
      g.rotate((n.flip ? 18 : -18) * Math.PI / 180);
      g.scale(n.flip ? -n.scale : n.scale, n.scale);
      g.globalAlpha = 0.35 + n.tone * 0.65;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(30, -6, 70, -14, 112, -26);
      g.stroke();
      const leaves = [[28, -5, 0.62, -62], [30, -6, 0.58, 38], [58, -12, 0.8, -58], [60, -12, 0.74, 42], [86, -19, 0.9, -52], [88, -19, 0.84, 46], [110, -26, 1.05, -12]];
      for (const [x, y, sc, a] of leaves) {
        g.save();
        g.translate(x, y);
        g.rotate(a * Math.PI / 180);
        g.scale(sc * 1.15, sc * 1.25);
        g.fill(leaflet);
        g.restore();
      }
      g.restore();
    }

    return g.getImageData(0, 0, W, H);
  }

  function mountDither(container, group = "drought") {
    if (!container) return;
    const c = document.createElement("canvas");
    container.innerHTML = "";
    container.append(c);
    const cx = c.getContext("2d");

    let dots = [];
    let start = performance.now();
    let raf = null;

    function build() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const W = container.clientWidth;
      const H = container.clientHeight;
      if (!W || !H) return;
      c.width = W * dpr;
      c.height = H * dpr;
      c.style.width = W + "px";
      c.style.height = H + "px";
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const img = plantShape(group, W, H);
      const step = Math.max(4, Math.round(W / 92));
      dots = [];
      let seed = 3;
      for (let y = 0; y < H; y += step) {
        for (let x = 0; x < W; x += step) {
          const a = img.data[(y * W + x) * 4 + 3] / 255;
          seed = (seed * 16807) % 2147483647;
          const r = seed / 2147483647;
          // 오차 확산 대신 확률적 디더: 진한 곳은 크게·촘촘히
          if (a > 0.06 && r < 0.35 + a * 0.75) {
            dots.push({
              x, y,
              size: step * (0.38 + a * 0.42),
              sx: x + (r - 0.5) * W * 0.9,
              sy: y + (((seed % 1000) / 1000) - 0.5) * H * 0.9,
              ph: r * Math.PI * 2
            });
          }
        }
      }
      start = performance.now();
    }

    function paint(now) {
      const W = container.clientWidth;
      const H = container.clientHeight;
      cx.clearRect(0, 0, W, H);
      const k = reduce ? 1 : Math.min(1, (now - start) / 1800);
      const ease = 1 - Math.pow(1 - k, 3);
      cx.fillStyle = "rgba(20, 38, 24, 0.9)";
      for (const d of dots) {
        const wobble = reduce ? 0 : Math.sin(now * 0.0012 + d.ph) * 0.9;
        const x = d.sx + (d.x - d.sx) * ease + wobble;
        const y = d.sy + (d.y - d.sy) * ease;
        const s = d.size * (0.85 + (reduce ? 0.15 : Math.sin(now * 0.002 + d.ph) * 0.15));
        cx.fillRect(x - s / 2, y - s / 2, s, s);
      }
      if (!reduce && container.isConnected) raf = requestAnimationFrame(paint);
    }

    build();
    paint(performance.now());
    const ro = new ResizeObserver(() => {
      build();
      if (reduce) paint(performance.now());
    });
    ro.observe(container);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }

  return { initBackdrop, setMood, pulse, mountDither };
})();
