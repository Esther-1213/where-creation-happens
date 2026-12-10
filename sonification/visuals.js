/*
 * Plantune — 무대 (Dutch Design Week 방향)
 *
 * - 배경은 납작한 색 면 하나. 재생 중에는 식물의 시기에 따라 통째로 바뀝니다
 *   (처음 흰색 → 힘든 시기 토마토 레드 → 회복기 연두). 색은 style.css의 [data-phase]가 정합니다.
 * - 실제 데이터로 그린 토마토를 검정 픽셀(격자 점)로 그립니다.
 *   식물을 고르면 픽셀이 흩어졌다 새 모양으로 모이고, 재생 중에는 그날의 잎이 강조색으로 바뀝니다.
 * - 잎 마디마다 원·선·측정값을 얹은 데이터 오버레이.
 *
 * 움직임 줄이기 설정을 켠 사람에게는 멈춘 화면을 보여 줍니다.
 */

window.Visuals = (() => {
  "use strict";

  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t0 = performance.now();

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
  let energy = 0;
  let burst = null;     // { start, resolve }
  let colors = { ink: "#111111", hi: "#ff4a1c" };

  // 화면마다 식물이 놓일 자리 (뷰포트 비율)
  const SCENES = {
    home:    { cx: 0.74, cy: 0.56, h: 1.0,  alpha: 1,    over: 1 },
    flow:    { cx: 0.84, cy: 0.58, h: 0.96, alpha: 1,    over: 0.9 },
    result:  { cx: 0.88, cy: 0.6,  h: 0.9,  alpha: 0.9,  over: 0.6 },
    page:    { cx: 0.88, cy: 0.6,  h: 0.9,  alpha: 0.9,  over: 0.6 },
    gallery: { cx: 0.9,  cy: 0.64, h: 0.84, alpha: 0.85, over: 0.4 },
    mine:    { cx: 0.9,  cy: 0.64, h: 0.84, alpha: 0.85, over: 0.4 }
  };

  function sceneFor(name) {
    const s = { ...(SCENES[name] || SCENES.home) };
    if (innerWidth < 900) {
      s.cx = name === "home" ? 0.62 : 0.78;
      s.cy = name === "home" ? 0.46 : 0.5;
      s.h = name === "home" ? 0.62 : 0.8;
      s.alpha = name === "home" ? 1 : 0.16;
      s.over = name === "home" ? 0.7 : 0;
    }
    return s;
  }

  function readColors() {
    const css = getComputedStyle(document.body);
    colors = {
      ink: css.getPropertyValue("--dot").trim() || "#111111",
      hi: css.getPropertyValue("--hi").trim() || "#ff4a1c"
    };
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

    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(244, SHAPE_H);
    for (const n of ns) g.quadraticCurveTo(n.x - 8, n.y + 50, n.x, n.y);
    g.stroke();

    // 잎: 광합성이 낮은 날은 연하게 → 픽셀이 성글게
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
    const step = 6;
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
          // 깊이: 잎마다 앞뒤로 엇갈리게, 줄기는 가운데 → 회전하면 입체로 보입니다
          const onStem = Math.abs(x - ns[node].x) < 10;
          const depth = onStem ? 0 : (ns[node].flip ? 0.16 : -0.16) * Math.min(1, Math.abs(x - 250) / 120) + (r - 0.5) * 0.06;
          out.push({ x: x / SHAPE_W, y: y / SHAPE_H, z: depth, a, node, ph: r * Math.PI * 2 });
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
        fx: prev ? prev.cx ?? prev.x : d.x + (rand() - 0.5) * 2.4,
        fy: prev ? prev.cy ?? prev.y : d.y + (rand() - 0.5) * 2.4,
        // 처음에는 아주 먼 곳(깊이 2~5)에서 날아옵니다
        fz: prev ? prev.cz ?? prev.z : 2 + rand() * 3
      };
    });
    nodes = shape.nodes;
    morphStart = performance.now();
  }

  function rectFor(s) {
    const H = innerHeight * s.h;
    const W = H * (SHAPE_W / SHAPE_H);
    return { x: innerWidth * s.cx - W / 2, y: innerHeight * s.cy - H / 2, w: W, h: H, alpha: s.alpha, over: s.over };
  }

  function paint(now) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.clearRect(0, 0, innerWidth, innerHeight);

    const goal = rectFor(layoutTarget);
    if (!layout) layout = { ...goal };
    const k = reduce ? 1 : 0.07;
    for (const key of Object.keys(goal)) layout[key] += (goal[key] - layout[key]) * k;
    const L = layout;

    const m = reduce ? 1 : Math.min(1, (now - morphStart) / 1800);
    const ease = 1 - Math.pow(1 - m, 4);
    const cell = Math.max(3, Math.round(L.w / 84));
    const t = now - t0;
    energy *= 0.94;

    // 데이터 오버레이
    if (L.over > 0.05 && nodes.length && !burst) {
      sctx.save();
      sctx.globalAlpha = L.over * ease;
      sctx.strokeStyle = colors.ink;
      sctx.fillStyle = colors.ink;
      sctx.lineWidth = 1;
      sctx.font = `500 ${Math.max(11, Math.round(cell * 2.1))}px "IBM Plex Mono", monospace`;

      const pts = nodes.map(n => ({ x: L.x + n.x * L.w, y: L.y + n.y * L.h, n }));

      pts.forEach(p => {
        const on = activeDay !== null && p.n.day === activeDay;
        const r = (p.n.value / 9) * L.w * 0.15 + (on ? 6 + energy * 10 : 0);
        sctx.beginPath();
        sctx.lineWidth = on ? 3 : 1;
        sctx.strokeStyle = on ? colors.hi : colors.ink;
        sctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        sctx.stroke();

        // 가로 지시선 + 측정값
        const end = p.n.flip ? p.x + r + L.w * 0.32 : p.x - r - L.w * 0.32;
        sctx.beginPath();
        sctx.lineWidth = 1;
        sctx.strokeStyle = colors.ink;
        sctx.moveTo(p.n.flip ? p.x + r : p.x - r, p.y);
        sctx.lineTo(end, p.y);
        sctx.stroke();
        sctx.fillStyle = on ? colors.hi : colors.ink;
        sctx.textAlign = p.n.flip ? "right" : "left";
        sctx.fillText(
          `D${String(p.n.day).padStart(2, "0")}  ${p.n.value.toFixed(2)}`,
          end + (p.n.flip ? -2 : 2),
          p.y - 6
        );
      });
      sctx.restore();
    }

    // 픽셀 (원근 투영: 천천히 좌우로 도는 입체)
    const yaw = reduce ? 0.18 : Math.sin(t * 0.00035) * 0.32;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const persp = 1.25;
    const bt = burst ? Math.min(1, (now - burst.start) / 1400) : 0;
    const be = 1 - Math.pow(1 - bt, 2);

    for (const d of dots) {
      const on = activeDay !== null && nodes[d.node] && nodes[d.node].day === activeDay;
      // 모이는 중: 먼 곳 → 제자리
      let x = d.fx + (d.x - d.fx) * ease;
      let y = d.fy + (d.y - d.fy) * ease;
      let z = d.fz + (d.z - d.fz) * ease;

      // 흩어지는 중: 화면 앞쪽(카메라 쪽)으로 터져 나감
      if (burst) {
        x += d.vx * be;
        y += d.vy * be;
        z += d.vz * be;
      }
      d.cx = x;
      d.cy = y;
      d.cz = z;

      const rx = 0.5 + (x - 0.5) * cos + z * sin;
      const rz = -(x - 0.5) * sin + z * cos;
      const k = 1 / Math.max(0.15, 1 + rz * persp);
      const sx = L.x + (0.5 + (rx - 0.5) * k) * L.w;
      const sy = L.y + (0.5 + (y - 0.5) * k) * L.h;
      if (k < 0.08) continue;

      const pulse = reduce ? 1 : 0.86 + 0.14 * Math.sin(t * 0.002 + d.ph) + energy * 0.2;
      const s = Math.max(1.2, cell * (0.42 + d.a * 0.5) * pulse * (on ? 1.15 : 1) * Math.min(3.5, k));
      const gx = burst || ease < 1 ? sx : Math.round(sx / cell) * cell;
      const gy = burst || ease < 1 ? sy : Math.round(sy / cell) * cell;
      sctx.globalAlpha = L.alpha * (burst ? 1 - bt * bt * 0.8 : Math.min(1, 0.25 + k * 0.75));
      sctx.fillStyle = on ? colors.hi : colors.ink;
      sctx.fillRect(gx - s / 2, gy - s / 2, s, s);
    }

    if (burst && bt >= 1) {
      // 흩어진 자리에서 새 화면의 자리로 다시 모입니다
      for (const d of dots) {
        d.fx = d.cx;
        d.fy = d.cy;
        d.fz = d.cz;
      }
      morphStart = now;
      burst = null;
    }
    sctx.globalAlpha = 1;
  }

  // Frame lock: phones resize the viewport when the address bar slides in/out
  // or when the keyboard opens. Those height-only changes must not rescale the
  // stage, so we only re-layout when the width really changes.
  let frameW = 0, frameH = 0;
  function resize(force) {
    const w = document.documentElement.clientWidth || innerWidth;
    const h = Math.max(innerHeight, document.documentElement.clientHeight || 0);
    const widthChanged = Math.abs(w - frameW) > 2;
    if (!force && !widthChanged) {
      // height-only change (address bar / keyboard): keep the tallest frame, no re-layout
      if (h <= frameH) return false;
      if (h - frameH < 160) { frameH = h; sizeCanvas(); return false; }
    }
    frameW = w;
    frameH = h;
    sizeCanvas();
    layoutTarget = sceneFor(scene);
    layout = null;
    return true;
  }
  function sizeCanvas() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    stage.width = Math.ceil(frameW * dpr);
    stage.height = Math.ceil(frameH * dpr);
    stage.style.width = frameW + "px";
    stage.style.height = frameH + "px";
  }

  function loop(now) {
    paint(now);
    if (!reduce) requestAnimationFrame(loop);
  }

  function init() {
    stage = document.createElement("canvas");
    stage.className = "stage";
    stage.setAttribute("aria-hidden", "true");
    document.body.prepend(stage);
    sctx = stage.getContext("2d");
    document.body.dataset.phase = "calm";
    readColors();
    setGroup("drought");
    resize(true);
    let rt = 0;
    addEventListener("resize", () => {
      clearTimeout(rt);
      rt = setTimeout(() => { resize(false); if (reduce) paint(performance.now()); }, 120);
    });
    addEventListener("orientationchange", () => setTimeout(() => { resize(true); if (reduce) paint(performance.now()); }, 250));
    if (reduce) paint(performance.now());
    else requestAnimationFrame(loop);
  }

  function setScene(name) {
    scene = name;
    layoutTarget = sceneFor(name);
    document.body.dataset.scene = name;
    if (reduce && stage) paint(performance.now());
  }

  // 시기에 따라 화면 전체 색 바꾸기
  function setMood(name) {
    document.body.dataset.phase = name === "start" ? "calm" : name;
    if (name === "calm") activeDay = null;
    // CSS 색 전환(0.6초)이 끝난 뒤 픽셀 색도 맞춥니다
    readColors();
    setTimeout(readColors, 650);
    if (reduce && stage) paint(performance.now());
  }

  function setDay(day) {
    if (day === null) {
      activeDay = null;
      return;
    }
    const measured = PLANT_DATA.days;
    activeDay = measured.reduce((best, d) => (Math.abs(d - day) < Math.abs(best - day) ? d : best), measured[0]);
  }

  // "시작하기": 점들이 뿔뿔이 흩어진 뒤 다음 화면으로
  function scatter() {
    if (reduce || !dots.length) return Promise.resolve();
    let seed = 1234;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const d of dots) {
      const ang = Math.atan2(d.y - 0.5, d.x - 0.5) + (rand() - 0.5) * 1.2;
      const sp = 0.25 + rand() * 0.9;
      d.vx = Math.cos(ang) * sp;
      d.vy = Math.sin(ang) * sp - 0.2;
      d.vz = -0.25 - rand() * 0.45;
    }
    burst = { start: performance.now() };
    return new Promise(resolve => setTimeout(resolve, 750));
  }

  function pulse(amount = 1) {
    energy = Math.min(1, energy + amount);
  }

  return { init, setScene, setGroup, setMood, setDay, pulse, scatter };
})();
