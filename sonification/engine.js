/*
 * 규칙 기반 작곡 + Web Audio 렌더링 엔진 (v3)
 *
 * - 생성형 AI를 사용하지 않습니다. 외부 라이브러리가 필요 없습니다.
 * - 같은 데이터와 같은 선택은 언제나 같은 음표·같은 파형을 만듭니다.
 * - 관객의 선택이 음표 하나하나뿐 아니라 곡의 구조
 *   (속도, 화성의 빛깔, 주인공 악기, 이야기의 흐름)까지 바꿉니다.
 *
 * 피아노 음원: ./assets/piano/ Salamander → 온라인 Salamander → 내장 합성 피아노
 */

window.ScoreEngine = (() => {
  "use strict";

  const BARS = 15;   // d0 … d14, 하루 = 한 마디
  const TAIL = 6;
  const SR = 44100;

  const DEFAULTS = {
    group: "drought",
    tempo: "walk",
    mode: "dusk",
    lead: "piano",
    photo: "pitch",
    cond: "filter",
    water: "sustain",
    pigment: "on",
    story: "protect",
    harmony: "data"
  };

  const OPTIONS = {
    group: ["drought", "nitrogen", "control"],
    tempo: ["slow", "walk", "flow"],
    mode: ["dusk", "dawn", "clear"],
    lead: ["piano", "strings", "glass"],
    photo: ["pitch", "invert", "density"],
    cond: ["filter", "space", "distance"],
    water: ["sustain", "fixed"],
    pigment: ["on", "off"],
    story: ["protect", "pause", "return"],
    harmony: ["data", "author"]
  };

  const BPM = { slow: 60, walk: 72, flow: 86 };

  // 화성의 빛깔: 같은 15일, 다른 음계
  // bass = 베이스 pitch class, tones = 화음 구성음 pitch class
  const c = (bass, tones, name) => ({ bass, tones, name });

  const PROGRESSIONS = {
    // 어스름 · D 에올리안 — 차분하고 그늘진
    dusk: [
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(10, [10, 2, 5, 9], "B♭maj7"),
      c(9, [5, 9, 0, 7], "F/A"), c(0, [0, 2, 7, 9], "Csus2"),
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(7, [7, 10, 2, 5, 9], "Gm9"),
      c(10, [10, 2, 5, 9], "B♭maj7"), c(9, [9, 2, 4, 7], "A7sus4"),
      c(5, [5, 9, 0, 4], "Fmaj7"), c(4, [0, 4, 7, 2], "C/E"),
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(10, [10, 2, 5, 9, 4], "B♭maj7♯11"),
      c(9, [5, 9, 0, 7], "F/A"), c(7, [7, 10, 2, 5, 9], "Gm9"),
      c(10, [10, 2, 5, 9, 0], "B♭maj9")
    ],
    // 새벽 · D 도리안 — 쓸쓸하지만 빛이 스며드는
    dawn: [
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(4, [4, 7, 11, 2], "Em7"),
      c(5, [5, 9, 0, 4], "Fmaj7"), c(7, [7, 11, 2, 4, 9], "G6/9"),
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(9, [9, 0, 4, 7], "Am7"),
      c(0, [0, 4, 7, 11], "Cmaj7"), c(7, [7, 0, 2, 5], "G7sus4"),
      c(5, [5, 9, 0, 4], "Fmaj7"), c(4, [4, 7, 11, 2], "Em7"),
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(11, [7, 11, 2, 9], "G/B"),
      c(0, [0, 4, 7, 11, 2], "Cmaj9"), c(9, [9, 0, 4, 7], "Am7"),
      c(2, [2, 5, 9, 11, 4], "Dm6/9")
    ],
    // 맑음 · F 리디안 — 떠 있는 듯 밝은
    clear: [
      c(5, [5, 9, 0, 4, 11], "Fmaj7♯11"), c(5, [7, 11, 2, 5], "G/F"),
      c(4, [4, 7, 11, 2], "Em7"), c(9, [9, 0, 4, 7], "Am7"),
      c(5, [5, 9, 0, 4, 7], "Fmaj9"), c(2, [2, 5, 9, 0], "Dm7"),
      c(7, [7, 11, 2, 4], "G6"), c(4, [0, 4, 7, 2], "C/E"),
      c(5, [5, 9, 0, 4, 11], "Fmaj7♯11"), c(9, [9, 0, 4, 7], "Am7"),
      c(2, [2, 5, 9, 0, 4], "Dm9"), c(11, [7, 11, 2, 9], "G/B"),
      c(0, [0, 4, 7, 11, 2], "Cmaj9"), c(4, [4, 7, 11, 2], "Em7"),
      c(5, [5, 9, 0, 4, 11], "Fmaj7♯11")
    ]
  };

  // 데이터가 고르는 화성: 같은 음계 안의 화음을 '긴장도'로 나눠 둔 팔레트.
  // 0 쉼(안정) · 1 열림 · 2 긴장 · 3 큰 긴장 · R 풀림(회복기) · END 열린 끝
  // '긴장된 화음 = 힘듦'은 음악 문화에서 배운 약속(은유)이라는 점을 작곡 규칙에 밝혀 둬요.
  const PALETTE = {
    dusk: {
      0: [c(2, [2, 5, 9, 0, 4], "Dm9"), c(5, [5, 9, 0, 4], "Fmaj7"), c(10, [10, 2, 5, 9], "B♭maj7")],
      1: [c(0, [0, 2, 7, 9], "Csus2"), c(9, [5, 9, 0, 7], "F/A"), c(7, [7, 10, 2, 5, 9], "Gm9")],
      2: [c(9, [9, 2, 4, 7], "A7sus4"), c(10, [10, 2, 5, 9, 4], "B♭maj7♯11"), c(4, [4, 7, 10, 2], "Em7♭5")],
      3: [c(9, [9, 2, 4, 7, 10], "A7sus4♭9"), c(4, [4, 7, 10, 2, 5], "Em7♭5♭9"), c(10, [10, 2, 4, 9], "B♭maj7♯11/E")],
      R: [c(7, [7, 10, 2, 5, 9], "Gm9"), c(9, [9, 2, 4, 7], "A7sus4"), c(2, [2, 5, 9, 0, 4], "Dm9"), c(5, [5, 9, 0, 4, 7], "Fmaj9")],
      END: c(10, [10, 2, 5, 9, 0], "B♭maj9")
    },
    dawn: {
      0: [c(2, [2, 5, 9, 0, 4], "Dm9"), c(5, [5, 9, 0, 4], "Fmaj7"), c(0, [0, 4, 7, 11], "Cmaj7")],
      1: [c(7, [7, 11, 2, 4, 9], "G6/9"), c(9, [9, 0, 4, 7], "Am7"), c(4, [4, 7, 11, 2], "Em7")],
      2: [c(7, [7, 0, 2, 5], "G7sus4"), c(11, [11, 2, 5, 9], "Bm7♭5"), c(4, [4, 7, 11, 2, 9], "Em11")],
      3: [c(4, [4, 9, 11, 2, 5], "E7sus4♭9"), c(11, [11, 2, 5, 9, 0], "Bm7♭5♭9"), c(7, [7, 0, 2, 5, 9], "G9sus4")],
      R: [c(9, [9, 0, 4, 7], "Am7"), c(7, [7, 11, 2, 4, 9], "G6/9"), c(2, [2, 5, 9, 0, 4], "Dm9"), c(5, [5, 9, 0, 4], "Fmaj7")],
      END: c(2, [2, 5, 9, 11, 4], "Dm6/9")
    },
    clear: {
      0: [c(5, [5, 9, 0, 4, 11], "Fmaj7♯11"), c(5, [5, 9, 0, 4, 7], "Fmaj9"), c(4, [0, 4, 7, 2], "C/E")],
      1: [c(5, [7, 11, 2, 5], "G/F"), c(9, [9, 0, 4, 7], "Am7"), c(2, [2, 5, 9, 0], "Dm7")],
      2: [c(4, [4, 7, 11, 2], "Em7"), c(7, [7, 11, 2, 4], "G6"), c(11, [11, 2, 5, 9], "Bm7♭5")],
      3: [c(4, [4, 9, 11, 2, 5], "E7sus4♭9"), c(11, [11, 2, 5, 9, 0], "Bm7♭5♭9"), c(5, [7, 11, 2, 5, 9], "G9/F")],
      R: [c(9, [9, 0, 4, 7], "Am7"), c(7, [7, 11, 2, 4], "G6"), c(5, [5, 9, 0, 4, 7], "Fmaj9"), c(0, [0, 4, 7, 11, 2], "Cmaj9")],
      END: c(5, [5, 9, 0, 4, 11], "Fmaj7♯11")
    }
  };
  const tensionLevel = s => (s < 0.12 ? 0 : s < 0.25 ? 1 : s < 0.45 ? 2 : 3);

  function dataChords(config) {
    const pal = PALETTE[config.mode];
    const phases = phasesFor(config.group);
    const firstRecovery = phases.indexOf("recovery");
    const out = [];
    for (let d = 0; d < BARS; d++) {
      let chord;
      if (d === 0) chord = pal[0][0];                              // 기준: 으뜸화음
      else if (d === BARS - 1) chord = pal.END;                    // 회복을 '완결'로 단정하지 않는 열린 끝
      else if (phases[d] === "recovery") {
        chord = pal.R[(d - firstRecovery) % pal.R.length];
      } else {
        const list = pal[tensionLevel(stressIndex(config.group, d))];
        let i = (d * 2 + 1) % list.length;
        if (out[d - 1] && list[i].name === out[d - 1].name) i = (i + 1) % list.length;
        chord = list[i];
      }
      out.push(chord);
    }
    return out;
  }

  // 선율이 머무는 높이의 곡선(반음). 이야기 선택에 따라 회복기의 길이 달라집니다.
  const PHRASE = {
    protect: [7, 9, 5, 7, 9, 5, 4, 2, 2, 4, 5, 7, 9, 9, 10],
    pause:   [7, 9, 5, 7, 9, 5, 4, 2, 4, 7, 9, 12, 10, 12, 10],
    return:  [7, 9, 5, 7, 9, 5, 4, 2, 9, 7, 12, 10, 14, 12, 16]
  };


  /* ── 설정 정리 ───────────────────────── */

  function normalize(config = {}) {
    const out = { ...DEFAULTS };
    for (const key of Object.keys(OPTIONS)) {
      if (OPTIONS[key].includes(config[key])) out[key] = config[key];
    }
    // v2 설정과의 호환
    if (config.photo === "space") out.photo = "density";
    if (config.direction === "invert" && config.photo === "pitch") out.photo = "invert";
    return out;
  }

  function timing(config) {
    const bpm = BPM[normalize(config).tempo];
    const beat = 60 / bpm;
    const bar = beat * 4;
    return { bpm, beat, bar, duration: bar * BARS };
  }


  /* ── 결정적 난수 ─────────────────────── */

  function hash(a, b, c2 = 0) {
    let h =
      Math.imul(a + 11, 374761393) ^
      Math.imul(b + 17, 668265263) ^
      Math.imul(c2 + 23, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }


  /* ── 데이터 정규화 ──────────────────── */

  function allPoints() {
    return Object.values(PLANT_DATA.groups).flat();
  }

  function range(key) {
    const values = allPoints().map(point => point[key].mean);
    return [Math.min(...values), Math.max(...values)];
  }

  function norm(key, value) {
    // 세 처리군·다섯 날짜에 공통인 범위
    const [min, max] = range(key);
    return Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
  }

  function chlNorm(value) {
    const all = allPoints().map(point => point.pigments[0]);
    const min = Math.min(...all), max = Math.max(...all);
    return Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
  }

  function ratios(pigments) {
    const total = pigments.reduce((sum, v) => sum + v, 0) || 1;
    return pigments.map(v => v / total);
  }

  function pigmentNorm(pigments) {
    const current = ratios(pigments);
    const every = allPoints().map(point => ratios(point.pigments));
    return current.map((value, index) => {
      const column = every.map(row => row[index]);
      const min = Math.min(...column);
      const max = Math.max(...column);
      return Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
    });
  }


  /* ── 날짜 사이 보간 ──────────────────── */

  function at(group, day) {
    const points = PLANT_DATA.groups[group];
    const targetDay = Math.max(
      points[0].day,
      Math.min(points[points.length - 1].day, day)
    );
    const index = points.findIndex(point => point.day >= targetDay);
    if (index <= 0) return points[0];

    const before = points[index - 1];
    const after = points[index];
    const amount = (targetDay - before.day) / (after.day - before.day);
    const point = { day: targetDay, interpolated: amount > 0 && amount < 1 };

    for (const key of ["photo", "cond", "npq", "water", "root"]) {
      point[key] = {
        mean: before[key].mean * (1 - amount) + after[key].mean * amount
      };
    }

    point.pigments = before.pigments.map(
      (value, i) => value * (1 - amount) + after.pigments[i] * amount
    );

    return point;
  }


  /* ── 음높이 도구 ─────────────────────── */

  const pc = midi => ((midi % 12) + 12) % 12;

  function inRange(tones, lo, hi) {
    const out = [];
    for (let m = lo; m <= hi; m++) if (tones.includes(pc(m))) out.push(m);
    return out;
  }

  const lowest = (pitchClass, lo) => lo + ((pitchClass - lo) % 12 + 12) % 12;

  function nearest(list, target) {
    let best = list[0];
    for (const m of list) {
      if (Math.abs(m - target) < Math.abs(best - target)) best = m;
    }
    return best;
  }

  // 구간은 날짜가 아니라 그 토마토의 데이터로 정해요.
  // 스트레스 지수 = 처음(D00) 대비 광합성이 준 정도, NPQ가 는 정도, 숨구멍이 닫힌 정도 중 가장 큰 값
  const STRESS_LINE = 0.25;
  function stressIndex(group, day) {
    const p = at(group, day);
    const p0 = PLANT_DATA.groups[group][0];
    return Math.max(
      0,
      1 - p.photo.mean / p0.photo.mean,
      p.npq.mean / p0.npq.mean - 1,
      1 - p.cond.mean / p0.cond.mean
    );
  }
  const phaseCache = {};
  function phasesFor(group) {
    if (phaseCache[group]) return phaseCache[group];
    const out = [];
    let wasStressed = false;
    for (let d = 0; d < BARS; d++) {
      const s = stressIndex(group, d);
      const prev = d > 0 ? stressIndex(group, d - 1) : s;
      const photoUp = d > 0 && at(group, d).photo.mean > at(group, d - 1).photo.mean;
      let phase = "start";
      if (wasStressed && s < prev && photoUp) phase = "recovery";      // 스트레스가 줄고 광합성이 다시 오를 때
      else if (s >= STRESS_LINE) phase = "stress";
      else if (wasStressed) phase = "recovery";
      if (phase === "stress") wasStressed = true;
      out.push(phase);
    }
    return (phaseCache[group] = out);
  }
  const phaseOf = (day, group = "drought") =>
    phasesFor(PLANT_DATA.groups[group] ? group : "drought")[Math.max(0, Math.min(BARS - 1, day))];

  // 변화 폭이 작은 지표(물·뿌리)는 처음 대비 '비율'로: 절반 = 0, 같음 = 0.5, 두 배 = 1
  function ratioScale(value, base) {
    return Math.max(0, Math.min(1, 0.5 + Math.log2(value / base) / 2));
  }


  /* ── 선택과 데이터로 악보 만들기 ──────── */

  function build(input) {
    const config = normalize(input);
    const { beat: BEAT, bar: BAR, duration, bpm } = timing(config);
    const chords = config.harmony === "author" ? PROGRESSIONS[config.mode] : dataChords(config);
    const phrase = PHRASE[config.story];

    const notes = [];
    const frames = [];
    let melody = 74;

    for (let bar = 0; bar < BARS; bar++) {
      const day = bar;
      const phase = phaseOf(day, config.group);
      const point = at(config.group, day);
      const base = PLANT_DATA.groups[config.group][0];
      const next = at(config.group, Math.min(14, day + 1));

      const photo = norm("photo", point.photo.mean);
      const photoNext = norm("photo", next.photo.mean);
      const cond = norm("cond", point.cond.mean);
      const water = ratioScale(point.water.mean, base.water.mean);
      const root = ratioScale(point.root.mean, base.root.mean);
      const npq = norm("npq", point.npq.mean);
      const chl = config.pigment === "on" ? chlNorm(point.pigments[0]) : 0.5;

      const chord = chords[bar];
      const time = bar * BAR;
      const last = bar === BARS - 1;
      const sustain = config.water === "sustain";

      // 이야기 선택 → 세기의 큰 흐름
      let arc = 0.88 + 0.16 * Math.sin(Math.PI * bar / (BARS - 1));
      if (config.story === "protect") {
        if (phase === "stress") arc *= 0.74;
        if (phase === "recovery") {
          const first = phasesFor(config.group).indexOf("recovery");
          arc *= 0.74 + 0.26 * Math.min(1, (bar - first) / Math.max(1, BARS - 1 - first));
        }
      }
      if (config.story === "return" && phase === "recovery") arc *= 1.08;

      const level = config.photo === "invert" ? 1 - photo : photo;

      frames.push({
        time,
        day,
        phase,
        chord: chord.name,
        values: { photo, cond, water, root, npq, chl },
        raw: {
          photo: point.photo.mean,
          cond: point.cond.mean,
          water: point.water.mean,
          root: point.root.mean,
          npq: point.npq.mean,
          chl: point.pigments[0]
        },
        stress: stressIndex(config.group, day),
        interpolated: !PLANT_DATA.days.includes(day),

        // 숨구멍(기공전도도) → 밝기 / 좌우 / 거리
        cutoff: config.cond === "filter" ? 900 + cond * 7600 : 5200,
        stringCutoff: config.cond === "filter" ? 520 + cond * 3600 : 2400,
        // 숨소리: 숨구멍이 열린 만큼 공기 소리가 섞여요 (옵션 이름은 예전 링크 호환을 위해 "space" 유지)
        breath: config.cond === "space" ? 0.004 + cond * 0.032 : 0.0035,
        wet: config.cond === "distance"
          ? 0.14 + (1 - cond) * 0.9
          : config.story === "protect" && phase === "stress" ? 0.5 : 0.34,

        // 엽록소 a → 현악 화음의 두께와 따뜻함
        chl,
        // NPQ → 높은 유리음의 반짝임(떨림)
        shimmer: npq
      });


      /* 피아노 아르페지오 */

      const low = config.photo === "density" ? 55 : 48 + Math.round(level * 17);
      const pool = inRange(chord.tones, low, low + 19);

      const contour = bar % 2 === 0
        ? [0, 2, 4, 3, 5, 3, 4, 2]
        : [0, 3, 2, 4, 3, 5, 4, 1];

      let density = config.photo === "density" ? 2 + Math.round(photo * 6) : 6;
      if (config.story === "pause" && phase === "stress") {
        density = Math.max(1, Math.ceil(density / 2.5));
      }

      const priority = [0, 4, 2, 6, 1, 5, 3, 7];
      const active = new Set(priority.slice(0, density));

      if (!last) {
        for (let slot = 0; slot < 8; slot++) {
          if (!active.has(slot)) continue;
          const idx = Math.min(pool.length - 1, contour[slot]);

          notes.push({
            voice: "piano",
            time: Math.max(0, time + slot * BEAT / 2 +
              (hash(bar, slot) - 0.5) * 0.022 + (slot % 2 ? 0.028 : 0)),
            midi: pool[idx],
            dur: sustain ? BEAT * (0.7 + water * 3.3) : BEAT * 1.5,
            vel: arc * (0.82 + cond * 0.36) * (
              0.34 + (slot === 0 ? 0.1 : 0) + (slot === 4 ? 0.05 : 0) +
              (hash(bar, slot, 1) - 0.5) * 0.08
            )
          });
        }
      }

      // 왼손 저음
      notes.push({
        voice: "piano",
        time,
        midi: lowest(chord.bass, 36),
        dur: last ? BAR * 1.6 : sustain ? BAR * (0.55 + water * 0.5) : BAR * 0.8,
        vel: 0.4 * arc
      });


      /* 선율 (주인공 악기) */

      const melodyPool = inRange(chord.tones, low + 12, low + 28);
      const rising = photoNext >= photo;
      const target = (low + 12 + phrase[bar]) * 0.6 + (melody + (rising ? 2 : -2)) * 0.4;
      let first = nearest(melodyPool, target);

      if (first === melody && melodyPool.length > 1) {
        const i = melodyPool.indexOf(first);
        const j = i + (rising ? 1 : -1);
        first = melodyPool[j >= 0 && j < melodyPool.length ? j : i - (rising ? 1 : -1)];
      }

      // 리듬도 데이터로: 잎이 일하는 힘이 클수록 선율 음이 많아지고(2~6개),
      // 힘든 날(스트레스 지수)에는 쉼표가 늘어요. 해석 '쉬어 가는 중'이면 쉼표가 하나 더.
      const work = norm("photo", point.photo.mean);
      const stressNow = stressIndex(config.group, day);
      let count = last ? 1 : Math.max(2, Math.min(6, 2 + Math.round(work * 4)));
      const RHYTHMS = {
        1: [[0]],
        2: [[0, 5], [0, 4], [0, 6]],
        3: [[0, 3, 6], [0, 3, 5], [0, 2, 5]],
        4: [[0, 2, 4, 6], [0, 3, 4, 6], [0, 2, 5, 6]],
        5: [[0, 2, 3, 5, 6], [0, 1, 3, 4, 6], [0, 2, 4, 5, 7]],
        6: [[0, 1, 2, 4, 5, 6], [0, 2, 3, 4, 6, 7], [0, 1, 3, 4, 5, 7]]
      };
      const options = RHYTHMS[count];
      let slots = options[Math.floor(hash(bar, 11) * options.length) % options.length].slice();
      let rests = last ? 0 : stressNow >= 0.45 ? 2 : stressNow >= STRESS_LINE ? 1 : 0;
      if (config.story === "pause" && phase === "stress") rests += 1;
      for (let k = 0; k < rests && slots.length > 1; k++) {
        // 첫 쉼표는 마디 첫 박을 비워 '숨을 고르고', 그다음은 가운데 음을 비워요
        slots.splice(k === 0 ? 0 : Math.floor(slots.length / 2), 1);
      }
      const leadShift = config.lead === "glass" ? 12 : 0;   // 유리는 한 옥타브 위에서 울려요
      const dyn = 0.82 + cond * 0.36;                       // 숨구멍 → 셈여림(소리 크기)
      const eighthSec = BEAT / 2;
      let idx = melodyPool.indexOf(first);
      const step = rising ? 1 : -1;
      slots.forEach((slot, k) => {
        if (k > 0) {
          let j = idx + step;
          if (j < 0 || j >= melodyPool.length) j = idx - step;
          idx = Math.max(0, Math.min(melodyPool.length - 1, j));
        }
        const nextSlot = k + 1 < slots.length ? slots[k + 1] : 8;
        const gap = (nextSlot - slot) * eighthSec;
        notes.push({
          voice: "lead",
          time: time + slot * eighthSec + 0.014,
          midi: melodyPool[idx] + leadShift,
          dur: last ? BAR * 1.6 : gap * (sustain ? 0.55 + water * 0.9 : 0.6) + (k + 1 === slots.length && sustain ? BEAT * 0.6 : 0),
          vel: (k === 0 ? 0.52 : 0.44) * arc * dyn,
          slot
        });
      });
      melody = melodyPool[idx];
      frames[frames.length - 1].meta = { count: slots.length, rests, dyn: cond, work };


      /* 현악 패드 */

      notes.push({
        voice: "strings",
        time: Math.max(0, time - 0.2),
        midis: inRange(chord.tones, 45, 72).slice(-(3 + Math.round(chl * 3))),
        dur: last ? BAR * 1.9 : sustain ? BAR * (0.55 + water * 0.7) : BAR * 0.95,
        vel: 0.36 + chl * 0.26
      });


      /* 첼로: 뿌리 비율 → 강도 (작가 고정) */

      notes.push({
        voice: "cello",
        time,
        midi: lowest(chord.bass, 33),
        dur: last ? BAR * 1.7 : BAR * 1.02,
        vel: 0.22 + root * 0.6
      });


      /* 유리 반짝임: NPQ(남는 빛을 열로 버리는 힘)가 클수록 촘촘하고 떨리게 */

      {
        const count = 1 + Math.round(npq * 6);                // 마디당 1~7번
        const order = [0, 4, 2, 6, 1, 5, 3, 7];
        const top = inRange(chord.tones, melody + 7, melody + 19);
        for (let k = 0; k < count; k++) {
          const slot = order[k];
          if (last && slot !== 0) continue;
          const flicker = npq > 0.45 && k % 2 === 1;          // 높을 때는 두 음 사이를 오가며 떨려요
          notes.push({
            voice: "glass",
            time: time + slot * BEAT / 2 + 0.03 + (hash(bar, slot, 7) - 0.5) * 0.01,
            midi: Math.min(98, (top[flicker ? 1 : 0] || melody + 12)),
            dur: 1.2 + (1 - npq) * 1.6,
            vel: 0.16 + npq * 0.22
          });
        }
      }
    }

    return {
      notes,
      frames,
      bpm,
      beat: BEAT,
      bar: BAR,
      bars: BARS,
      duration,
      tail: TAIL,
      chords: chords.map(ch => ch.name),
      config,
      version: "plantune-3.0"
    };
  }


  /* ── 피아노 음원 ─────────────────────── */

  let pianoPromise = null;
  let pianoKind = null;

  const SAMPLE_MIDIS = [];
  for (let m = 36; m <= 96; m += 3) SAMPLE_MIDIS.push(m);

  function salamanderName(midi) {
    const names = { 0: "C", 3: "Ds", 6: "Fs", 9: "A" };
    return names[pc(midi)] + (Math.floor(midi / 12) - 1);
  }

  function offline(channels, length) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    return new Offline(channels, length, SR);
  }

  function decode(context, bytes) {
    return new Promise((resolve, reject) => {
      const result = context.decodeAudioData(bytes, resolve, reject);
      if (result && result.then) result.then(resolve, reject);
    });
  }

  async function loadSamples(base, timeoutMs) {
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => controller && controller.abort(), timeoutMs);

    try {
      const context = offline(2, 1);
      return await Promise.all(
        SAMPLE_MIDIS.map(async midi => {
          const response = await fetch(
            base + salamanderName(midi) + ".mp3",
            controller ? { signal: controller.signal } : undefined
          );
          if (!response.ok) throw new Error("sample missing");
          return { midi, buffer: await decode(context, await response.arrayBuffer()) };
        })
      );
    } finally {
      clearTimeout(timer);
    }
  }

  // 합성 피아노: 비조화 배음 + 이중 감쇠 + 복현 디튠 + 해머 잡음
  function synthNote(midi) {
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);
    const length = Math.floor(SR * 6);
    const out = new Float32Array(length);
    const random = rng(midi * 7919 + 13);

    const B = 0.00007 * Math.pow(2, (midi - 36) / 16);
    const detunes = midi < 40 ? [0] : midi < 52 ? [-0.8, 0.8] : [-1.2, 0.1, 1.0];
    const T0 = Math.min(7, 2.6 * Math.pow(261.6 / f0, 0.6));

    for (let n = 1; n <= 20; n++) {
      const fn = n * f0 * Math.sqrt(1 + B * n * n);
      if (fn > 10000) break;

      const comb = Math.abs(Math.sin(Math.PI * n / 7.3)) + 0.15;
      const amp = (1 / Math.pow(n, 1.05)) * Math.exp(-(n - 1) / 4.5) * comb / detunes.length;
      const tauFast = (T0 * 0.16) / (1 + 0.45 * (n - 1));
      const tauSlow = T0 / (1 + 0.28 * (n - 1));
      const dFast = Math.exp(-1 / (tauFast * SR));
      const dSlow = Math.exp(-1 / (tauSlow * SR));
      const limit = Math.min(length, Math.ceil(tauSlow * SR * Math.log(amp / 1e-5 + 1)));

      for (const cents of detunes) {
        const w = (2 * Math.PI * fn * Math.pow(2, cents / 1200)) / SR;
        const k = 2 * Math.cos(w);
        const phase = random() * 2 * Math.PI;
        let y1 = Math.sin(phase - w);
        let y2 = Math.sin(phase - 2 * w);
        let eFast = amp * 0.55;
        let eSlow = amp * 0.45;

        for (let i = 0; i < limit; i++) {
          const y = k * y1 - y2;
          y2 = y1;
          y1 = y;
          out[i] += y * (eFast + eSlow);
          eFast *= dFast;
          eSlow *= dSlow;
        }
      }
    }

    const a = Math.exp((-2 * Math.PI * Math.min(3500, f0 * 7)) / SR);
    let lp = 0;
    let env = 0.06;
    const dEnv = Math.exp(-1 / (0.007 * SR));
    for (let i = 0; i < SR * 0.06; i++) {
      lp = (1 - a) * (random() * 2 - 1) + a * lp;
      out[i] += lp * env;
      env *= dEnv;
    }

    const ramp = Math.floor(SR * 0.0025);
    for (let i = 0; i < ramp; i++) out[i] *= i / ramp;

    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]));
    for (let i = 0; i < length; i++) out[i] *= 0.7 / (peak || 1);
    return out;
  }

  async function synthPiano() {
    const context = offline(2, 1);
    const entries = [];
    for (const midi of SAMPLE_MIDIS) {
      const data = synthNote(midi);
      const buffer = context.createBuffer(1, data.length, SR);
      buffer.getChannelData(0).set(data);
      entries.push({ midi, buffer });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return entries;
  }

  function preparePiano() {
    if (!pianoPromise) {
      pianoPromise = (async () => {
        try {
          const local = await loadSamples("./assets/piano/", 4000);
          pianoKind = "sampled";
          return local;
        } catch {
          try {
            const online = await loadSamples("https://tonejs.github.io/audio/salamander/", 8000);
            pianoKind = "sampled";
            return online;
          } catch {
            pianoKind = "synth";
            return synthPiano();
          }
        }
      })();
    }
    return pianoPromise;
  }


  /* ── 잔향 (결정적) ───────────────────── */

  const irCache = {};

  function impulse(context) {
    const seconds = 3.8;
    const rt60 = 3.2;
    // 잔향 버퍼는 반드시 재생 컨텍스트와 같은 샘플레이트여야 해요 (44.1k / 48k 기기 차이)
    const rate = context.sampleRate || SR;
    const length = Math.floor(rate * seconds);
    const buffer = context.createBuffer(2, length, rate);

    if (!irCache[rate]) {
      irCache[rate] = [0, 1].map(ch => {
        const data = new Float32Array(length);
        const random = rng(9001 + ch * 77);
        const predelay = Math.floor(rate * 0.022);
        let lp = 0;
        for (let i = predelay; i < length; i++) {
          const t = (i - predelay) / rate;
          const cutoff = 9000 * Math.exp(-t * 1.1) + 900;
          const a = Math.exp((-2 * Math.PI * cutoff) / rate);
          lp = (1 - a) * (random() * 2 - 1) + a * lp;
          data[i] = lp * Math.exp((-6.9 * t) / rt60) * Math.min(1, t / 0.012);
        }
        [0.011, 0.019, 0.027, 0.037, 0.049].forEach((tap, i) => {
          data[Math.floor(rate * (tap + ch * 0.0031))] += (ch ? -1 : 1) * 0.45 * Math.pow(0.72, i);
        });
        return data;
      });
    }

    buffer.getChannelData(0).set(irCache[rate][0]);
    buffer.getChannelData(1).set(irCache[rate][1]);
    return buffer;
  }


  /* ── 신호 흐름 ───────────────────────── */

  function graph(context, destination, beat) {
    const node = { sources: [] };

    node.master = context.createGain();
    node.master.gain.value = 0.9;

    const glue = context.createDynamicsCompressor();
    glue.threshold.value = -20;
    glue.knee.value = 12;
    glue.ratio.value = 2.2;
    glue.attack.value = 0.03;
    glue.release.value = 0.35;

    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;

    node.master.connect(glue);
    glue.connect(limiter);
    limiter.connect(destination || context.destination);

    node.reverb = context.createConvolver();
    node.reverb.buffer = impulse(context);
    const reverbOut = context.createGain();
    reverbOut.gain.value = 0.85;
    node.reverb.connect(reverbOut);
    reverbOut.connect(node.master);

    // 점8분 핑퐁 딜레이
    node.delay = context.createGain();
    const dl = context.createDelay(2);
    const dr = context.createDelay(2);
    dl.delayTime.value = beat * 0.75;
    dr.delayTime.value = beat * 0.75;
    const fb = context.createGain();
    fb.gain.value = 0.3;
    const dlp = context.createBiquadFilter();
    dlp.type = "lowpass";
    dlp.frequency.value = 2600;
    const pl = context.createStereoPanner();
    const pr = context.createStereoPanner();
    pl.pan.value = -0.7;
    pr.pan.value = 0.7;
    node.delay.connect(dlp);
    dlp.connect(dl);
    dl.connect(pl);
    dl.connect(dr);
    dr.connect(pr);
    dr.connect(fb);
    fb.connect(dlp);
    for (const p of [pl, pr]) {
      p.connect(node.master);
      p.connect(node.reverb);
    }

    function bus(dry, rev, del) {
      const out = context.createGain();
      out.dry = context.createGain();
      out.dry.gain.value = dry;
      out.connect(out.dry);
      out.dry.connect(node.master);
      out.rev = context.createGain();
      out.rev.gain.value = rev;
      out.connect(out.rev);
      out.rev.connect(node.reverb);
      if (del) {
        const s = context.createGain();
        s.gain.value = del;
        out.connect(s);
        s.connect(node.delay);
      }
      return out;
    }

    // 피아노 버스
    node.pianoIn = context.createGain();
    node.pianoFilter = context.createBiquadFilter();
    node.pianoFilter.type = "lowpass";
    node.pianoFilter.Q.value = 0.5;
    node.pianoPan = context.createStereoPanner();
    node.pianoLevel = bus(0.95, 0.34, 0.1);
    node.pianoIn.connect(node.pianoFilter);
    node.pianoFilter.connect(node.pianoPan);
    node.pianoPan.connect(node.pianoLevel);

    // 현악 버스
    node.stringsIn = context.createGain();
    const shp = context.createBiquadFilter();
    shp.type = "highpass";
    shp.frequency.value = 120;
    node.stringsFilter = context.createBiquadFilter();
    node.stringsFilter.type = "lowpass";
    node.stringsFilter.Q.value = 0.7;
    node.stringsPan = context.createStereoPanner();
    node.stringsLevel = bus(0.5, 0.75, 0);
    node.stringsIn.connect(shp);
    shp.connect(node.stringsFilter);
    node.stringsFilter.connect(node.stringsPan);
    node.stringsPan.connect(node.stringsLevel);

    // 독주 현 (주인공이 현악일 때) — 피아노와 같은 필터·패너를 지납니다
    node.soloIn = context.createGain();
    const soloLp = context.createBiquadFilter();
    soloLp.type = "lowpass";
    soloLp.frequency.value = 3200;
    node.soloIn.connect(soloLp);
    soloLp.connect(node.pianoFilter);

    node.vibrato = context.createOscillator();
    node.vibrato.frequency.value = 4.7;
    node.vibratoDepth = context.createGain();
    node.vibratoDepth.gain.value = 5;
    node.vibrato.connect(node.vibratoDepth);
    node.vibrato.start(0);
    node.sources.push(node.vibrato);

    node.soloVibrato = context.createGain();
    node.soloVibrato.gain.value = 11;
    node.vibrato.connect(node.soloVibrato);

    // 첼로
    node.celloIn = context.createGain();
    const clp = context.createBiquadFilter();
    clp.type = "lowpass";
    clp.frequency.value = 650;
    clp.Q.value = 0.6;
    node.celloLevel = bus(0.8, 0.3, 0);
    node.celloIn.connect(clp);
    clp.connect(node.celloLevel);

    // 유리 배음층
    node.glassLevel = bus(0.45, 0.8, 0.28);

    // 공기
    // 거친 지직거림(흰 소음) 대신 부드러운 갈색 소음: 숨결처럼 들리게
    const air = context.createBuffer(2, SR * 4, SR);
    for (let ch = 0; ch < 2; ch++) {
      const data = air.getChannelData(ch);
      const random = rng(31337 + ch);
      let brown = 0;
      for (let i = 0; i < data.length; i++) {
        brown = (brown + 0.02 * (random() * 2 - 1)) / 1.02;
        data[i] = brown * 3.2;
      }
      // 반복 이음매에서 '틱' 소리가 나지 않게 끝을 처음으로 이어 붙여요
      const seam = Math.floor(SR * 0.05);
      for (let i = 0; i < seam; i++) {
        const k = i / seam;
        data[data.length - seam + i] = data[data.length - seam + i] * (1 - k) + data[i] * k;
      }
    }
    const airSource = context.createBufferSource();
    airSource.buffer = air;
    airSource.loop = true;
    const airBand = context.createBiquadFilter();
    airBand.type = "bandpass";
    airBand.frequency.value = 900;
    airBand.Q.value = 0.7;
    const airSoft = context.createBiquadFilter();
    airSoft.type = "lowpass";
    airSoft.frequency.value = 2400;
    const airGain = context.createGain();
    airGain.gain.value = 0.0035;
    node.airGain = airGain;
    // 들숨·날숨처럼 천천히 부풀었다 가라앉아요 (약 6초 주기)
    const swell = context.createGain();
    swell.gain.value = 0.65;
    const lfo = context.createOscillator();
    lfo.frequency.value = 0.16;
    const lfoDepth = context.createGain();
    lfoDepth.gain.value = 0.35;
    lfo.connect(lfoDepth);
    lfoDepth.connect(swell.gain);
    lfo.start(0);
    node.sources.push(lfo);
    airSource.connect(airBand);
    airBand.connect(airSoft);
    airSoft.connect(airGain);
    airGain.connect(swell);
    swell.connect(node.master);
    airSource.start(0);
    node.sources.push(airSource);

    return node;
  }


  /* ── 악기 ────────────────────────────── */

  function playPiano(context, node, samples, note, time, boost = 1) {
    let best = samples[0];
    for (const sample of samples) {
      if (Math.abs(sample.midi - note.midi) < Math.abs(best.midi - note.midi)) best = sample;
    }

    const source = context.createBufferSource();
    source.buffer = best.buffer;
    source.playbackRate.value = Math.pow(2, (note.midi - best.midi) / 12);

    const vel = Math.max(0.05, Math.min(1, note.vel));
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 900 + vel * vel * 9000;
    tone.Q.value = 0.3;

    const gain = context.createGain();
    gain.gain.setValueAtTime(Math.pow(vel, 1.5) * 0.9 * boost, time);
    gain.gain.setTargetAtTime(0, time + note.dur, 0.18);

    source.connect(tone);
    tone.connect(gain);
    gain.connect(node.pianoIn);
    source.start(time);
    source.stop(time + note.dur + 1.4);
    node.sources.push(source);
  }

  function playSolo(context, node, note, time) {
    const frequency = 440 * Math.pow(2, (note.midi - 69) / 12);
    const env = context.createGain();
    const peak = note.vel * 0.11;
    const end = time + note.dur;
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.22);
    env.gain.setTargetAtTime(peak * 0.8, time + 0.22, 0.6);
    env.gain.setTargetAtTime(0, end, 0.32);
    env.connect(node.soloIn);

    for (const [type, cents, level] of [["sawtooth", -4, 1], ["sawtooth", 5, 1], ["triangle", 0, 1.4]]) {
      const osc = context.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency;
      osc.detune.value = cents;
      node.soloVibrato.connect(osc.detune);
      const g = context.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(env);
      osc.start(time);
      osc.stop(end + 1.8);
      node.sources.push(osc);
    }
  }

  function playStrings(context, node, note, time) {
    const attack = 1.3;
    const hold = time + Math.max(attack, note.dur);

    for (const midi of note.midis) {
      const env = context.createGain();
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(note.vel * 0.09, time + attack);
      env.gain.setValueAtTime(note.vel * 0.09, hold);
      env.gain.setTargetAtTime(0, hold, 0.55);
      env.connect(node.stringsIn);

      for (const cents of [-7, 7]) {
        const osc = context.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
        osc.detune.value = cents;
        node.vibratoDepth.connect(osc.detune);
        osc.connect(env);
        osc.start(time);
        osc.stop(hold + 3);
        node.sources.push(osc);
      }
    }
  }

  function playCello(context, node, note, time) {
    const frequency = 440 * Math.pow(2, (note.midi - 69) / 12);
    const env = context.createGain();
    const peak = note.vel * 0.085;
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.45);
    env.gain.setTargetAtTime(peak * 0.75, time + 0.45, 0.8);
    env.gain.setTargetAtTime(0, time + note.dur, 0.35);
    env.connect(node.celloIn);

    const saw = context.createOscillator();
    saw.type = "sawtooth";
    saw.frequency.value = frequency;
    const sub = context.createOscillator();
    sub.type = "sine";
    sub.frequency.value = frequency / 2;
    const subGain = context.createGain();
    subGain.gain.value = 1.1;
    saw.connect(env);
    sub.connect(subGain);
    subGain.connect(env);

    const end = time + note.dur + 1.6;
    saw.start(time);
    sub.start(time);
    saw.stop(end);
    sub.stop(end);
    node.sources.push(saw, sub);
  }

  function playGlass(context, node, note, time, boost = 1) {
    const frequency = 440 * Math.pow(2, (note.midi - 69) / 12);
    const partials = [[1, 1, 1.5], [2, 0.32, 0.8], [3, 0.12, 0.45], [4.17, 0.06, 0.25]];

    for (const [ratio, amp, tau] of partials) {
      if (frequency * ratio > 14000) continue;
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.value = frequency * ratio;
      const env = context.createGain();
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(note.vel * amp * 0.15 * boost, time + 0.008);
      env.gain.setTargetAtTime(0, time + 0.008, tau * (boost > 1 ? 1.6 : 1));
      osc.connect(env);
      env.connect(node.glassLevel);
      osc.start(time);
      osc.stop(time + 0.004 + tau * (boost > 1 ? 1.6 : 1) * 5.5);
      node.sources.push(osc);
    }
  }


  /* ── 예약 ────────────────────────────── */

  // to: 이 시각(곡 기준 초) 전의 음만 예약해요. notesOnly: 음색 흐름(프레임)은 건너뛰어요.
  function schedule(context, node, score, samples, offset, from = 0, to = Infinity, notesOnly = false) {
    const lead = score.config.lead;
    let count = 0;

    if (!notesOnly) score.frames.forEach((frame, index) => {
      const time = Math.max(0, offset + frame.time);
      const set = (param, value, glide) => {
        if (index === 0 || frame.time <= from) param.setValueAtTime(value, Math.max(0, time));
        else param.setTargetAtTime(value, time, glide);
      };

      set(node.pianoFilter.frequency, frame.cutoff, 0.5);
      set(node.stringsFilter.frequency, frame.stringCutoff * (0.75 + frame.chl * 0.5), 0.8);
      set(node.airGain.gain, frame.breath, 0.6);
      set(node.pianoLevel.rev.gain, frame.wet, 0.7);
      set(node.pianoLevel.dry.gain, 1.05 - frame.wet * 0.55, 0.7);
      set(node.stringsLevel.rev.gain, 0.45 + frame.wet * 0.8, 0.9);
    });

    for (const note of score.notes) {
      if (note.time < from - 0.05 || note.time >= to - 0.05) continue;
      const time = offset + Math.max(0, note.time);
      count++;

      if (note.voice === "piano") playPiano(context, node, samples, note, time);
      else if (note.voice === "lead") {
        if (lead === "strings") playSolo(context, node, note, time);
        else if (lead === "glass") playGlass(context, node, { ...note, midi: Math.min(96, note.midi + 12) }, time, 2.4);
        else playPiano(context, node, samples, note, time, 1.15);
      }
      else if (note.voice === "strings") playStrings(context, node, note, time);
      else if (note.voice === "cello") playCello(context, node, note, time);
      else if (note.voice === "glass") playGlass(context, node, note, time);
    }
    return count;
  }


  /* ── 오프라인 렌더 ───────────────────── */

  const cache = new Map();

  async function renderBuffer(input) {
    const config = normalize(input);
    const samples = await preparePiano();
    const key = pianoKind + JSON.stringify(config);
    if (cache.has(key)) return cache.get(key);

    const score = build(config);
    const context = offline(2, Math.ceil((score.duration + TAIL) * SR));
    const node = graph(context, null, score.beat);
    schedule(context, node, score, samples, 0.05);

    const buffer = await new Promise((resolve, reject) => {
      context.oncomplete = event => resolve(event.renderedBuffer);
      const result = context.startRendering();
      if (result && result.then) result.then(resolve, reject);
    });

    let peak = 0;
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
    }
    const gain = Math.min(2, 0.84 / (peak || 1));
    const fade = Math.floor(SR * 0.5);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) data[i] *= gain;
      for (let i = 0; i < fade; i++) data[data.length - 1 - i] *= i / fade;
    }

    if (cache.size > 8) cache.delete(cache.keys().next().value);
    cache.set(key, buffer);
    return buffer;
  }


  /* ── 파형 분석: 무엇이 어떻게 바뀌었나 ── */

  function analyze(buffer, score, columns = 900) {
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const length = buffer.length;
    const peaks = [];
    const step = Math.floor(length / columns);

    for (let col = 0; col < columns; col++) {
      let min = 0;
      let max = 0;
      const start = col * step;
      for (let i = start; i < start + step; i += 4) {
        const v = (left[i] + right[i]) * 0.5;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      peaks.push([min, max]);
    }

    // 마디별: 크기(RMS dB), 밝기(고역 비율), 좌우(밸런스)
    const bars = score.frames.map((frame, i) => {
      const a = Math.floor((frame.time + 0.05) * SR);
      const b = Math.min(length, Math.floor((frame.time + score.bar + 0.05) * SR));
      let energy = 0;
      let diff = 0;
      let l = 0;
      let r = 0;
      let prev = 0;
      for (let k = a; k < b; k += 2) {
        const v = (left[k] + right[k]) * 0.5;
        energy += v * v;
        diff += (v - prev) * (v - prev);
        prev = v;
        l += left[k] * left[k];
        r += right[k] * right[k];
      }
      const n = Math.max(1, (b - a) / 2);
      const notes = score.notes.filter(
        note => (note.voice === "piano" || note.voice === "lead") &&
          note.time >= frame.time - 0.1 && note.time < frame.time + score.bar - 0.1
      );
      const pitched = notes.filter(note => note.voice === "lead" || note.midi > 48);
      return {
        day: frame.day,
        loud: 10 * Math.log10(energy / n + 1e-12),
        bright: Math.sqrt(diff / (energy + 1e-12)),
        pan: (r - l) / (r + l + 1e-12),
        count: notes.length,
        pitch: pitched.reduce((s, x) => s + x.midi, 0) / (pitched.length || 1),
        index: i
      };
    });

    return { peaks, bars, duration: length / SR };
  }


  /* ── 재생 ────────────────────────────── */

  let context = null;
  let output = null;
  let analyser = null;
  let live = null;
  let startAt = 0;
  let startFrom = 0;
  let token = 0;
  let volumeDb = -6;

  // 아이폰은 무음 스위치가 켜져 있으면 Web Audio 소리를 막아요.
  // 소리를 '재생(미디어)'으로 다루라고 알려 주고, 오래된 iOS에는 무음 오디오 태그를 함께 틀어 둬요.
  let sessionAudio = null;
  function wakeMediaSession() {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* unsupported */ }
    try {
      if (!sessionAudio) {
        sessionAudio = document.createElement("audio");
        sessionAudio.setAttribute("playsinline", "");
        sessionAudio.loop = true;
        // 0.5초 무음 WAV
        sessionAudio.src = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA==";
        sessionAudio.volume = 0.01;
      }
      const p = sessionAudio.play();
      if (p && p.catch) p.catch(() => {});
    } catch { /* ignore */ }
  }

  function unlock() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return Promise.reject(new Error("Web Audio unavailable"));
    wakeMediaSession();

    if (!context) {
      // 가능하면 렌더와 같은 44.1kHz로 열고, 안 되는 기기는 기본값으로
      try {
        context = new AudioContextClass({ latencyHint: "playback", sampleRate: SR });
      } catch {
        context = new AudioContextClass();
      }
      output = context.createGain();
      output.gain.value = Math.pow(10, volumeDb / 20);
      // 실시간 파형을 그리기 위한 분석기
      analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.6;
      output.connect(analyser);
      analyser.connect(context.destination);
    }
    // 앱을 잠깐 나갔다 오면(iOS 'interrupted') 다시 깨워요
    return context.state === "running" ? Promise.resolve() : context.resume();
  }

  function setVolume(decibels) {
    volumeDb = decibels;
    if (output) output.gain.setTargetAtTime(Math.pow(10, decibels / 20), context.currentTime, 0.05);
  }

  function attach(nodeOrSource, fade, limit) {
    if (limit) {
      fade.gain.setValueAtTime(1, startAt + limit - 1.2);
      fade.gain.linearRampToValueAtTime(0, startAt + limit);
    }
  }

  // 실시간 합성 재생: 질문 화면의 미리듣기용. from(초)부터 limit(초)만큼.
  // 피아노 샘플을 아직 받는 중이면(느린 모바일 망) 기다리지 않고 합성 피아노로 바로 시작해요.
  let synthCache = null;
  function quickPiano() {
    if (pianoReady) return Promise.resolve(pianoReady);
    const ready = preparePiano().then(s => (pianoReady = s));
    const fallback = new Promise(resolve => setTimeout(() => resolve(null), 700));
    return Promise.race([ready, fallback]).then(s => s || (synthCache = synthCache || synthPiano()));
  }
  let pianoReady = null;

  async function play(input, options = {}) {
    const mine = ++token;
    await unlock();
    const samples = await quickPiano();
    if (mine !== token) throw new Error("cancelled");

    stop();
    token = mine;

    const score = build(input);
    const from = Math.max(0, options.from || 0);
    const fade = context.createGain();
    fade.connect(output);

    const node = graph(context, fade, score.beat);
    startAt = context.currentTime + 0.25;
    startFrom = from;
    // 곡 전체를 한꺼번에 예약하면 시작할 때 CPU가 몰려 소리가 지직거려요.
    // 몇 초치씩 나눠서, 연주보다 조금 앞서 예약해요. (음과 규칙은 똑같아요)
    const WINDOW = 4, AHEAD = 3;
    const end = options.limit ? from + options.limit : score.duration + 1;
    const offset = startAt - from;
    let next = Math.min(end, from + WINDOW);
    let count = schedule(context, node, score, samples, offset, from, next);
    attach(node, fade, options.limit);

    live = { node, fade, count: () => count };
    const pump = setInterval(() => {
      if (mine !== token || !live || live.node !== node || next >= end) { clearInterval(pump); return; }
      if (context.currentTime - offset + AHEAD < next) return;
      const to = Math.min(end, next + WINDOW);
      count += schedule(context, node, score, samples, offset, next, to, true);
      next = to;
    }, 250);
    return score;
  }

  // 미리 렌더한 버퍼 재생: 결과 화면 (파형과 정확히 같은 소리)
  async function playBuffer(buffer, options = {}) {
    await unlock();
    stop();
    const source = context.createBufferSource();
    source.buffer = buffer;
    const fade = context.createGain();
    source.connect(fade);
    fade.connect(output);
    const from = Math.max(0, options.from || 0);
    startAt = context.currentTime + 0.06;
    startFrom = from;
    source.start(startAt, from);
    attach(source, fade, options.limit);
    source.onended = () => {
      if (live && live.source === source) live = null;
    };
    live = { source, fade, node: { sources: [source] } };
  }

  // 실시간으로 먼저 시작한 연주를, 준비된 음원으로 끊김 없이 바꿔 이어요.
  // (오프라인 렌더는 0.05초 앞에 여유를 두고 시작해요)
  function liveCount() { return live && live.count ? live.count() : null; }

  function handoff(buffer) {
    if (!live || live.source || !context) return false;
    const old = live;
    const when = Math.max(context.currentTime + 0.12, startAt);
    const scoreTime = when - startAt + startFrom;
    const pos = scoreTime + 0.05;
    if (scoreTime < 0 || pos > buffer.duration - 1) return false;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const fade = context.createGain();
    fade.gain.setValueAtTime(0, when);
    fade.gain.linearRampToValueAtTime(1, when + 0.3);
    source.connect(fade);
    fade.connect(output);
    source.start(when, pos);
    old.fade.gain.cancelScheduledValues(when);
    old.fade.gain.setValueAtTime(1, when);
    old.fade.gain.linearRampToValueAtTime(0, when + 0.3);
    setTimeout(() => {
      for (const src of old.node.sources) { try { src.stop(); } catch { /* done */ } }
      old.fade.disconnect();
    }, 600);
    source.onended = () => { if (live && live.source === source) live = null; };
    live = { source, fade, node: { sources: [source] } };
    return true;
  }

  function stop() {
    token++;
    if (!live) return;
    const { node, fade } = live;
    live = null;
    const now = context.currentTime;
    fade.gain.cancelScheduledValues(now);
    fade.gain.setValueAtTime(fade.gain.value, now);
    fade.gain.linearRampToValueAtTime(0, now + 0.08);
    setTimeout(() => {
      for (const source of node.sources) {
        try {
          source.stop();
        } catch {
          /* already stopped */
        }
      }
      fade.disconnect();
    }, 120);
  }


  /* ── WAV ─────────────────────────────── */

  function wav(buffer) {
    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    const view = new DataView(new ArrayBuffer(44 + length * channels * 2));
    const text = (offset, value) => {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };

    text(0, "RIFF");
    view.setUint32(4, 36 + length * channels * 2, true);
    text(8, "WAVE");
    text(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    text(36, "data");
    view.setUint32(40, length * channels * 2, true);

    const data = Array.from({ length: channels }, (_, ch) => buffer.getChannelData(ch));
    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < channels; ch++) {
        const v = Math.max(-1, Math.min(1, data[ch][i]));
        view.setInt16(offset, v < 0 ? v * 32768 : v * 32767, true);
        offset += 2;
      }
    }
    return new Blob([view.buffer], { type: "audio/wav" });
  }

  async function render(config) {
    return wav(await renderBuffer(config));
  }


  return {
    build,
    play,
    playBuffer,
    handoff,
    liveCount,
    dataChords,
    stop,
    render,
    renderBuffer,
    analyze,
    wav,
    unlock,
    setVolume,
    normalize,
    timing,
    warm: () => preparePiano().catch(() => {}),

    DEFAULTS,
    OPTIONS,
    BARS,
    PROGRESSIONS,
    norm,
    range,
    at,
    phaseOf,
    stressIndex,
    STRESS_LINE,

    playing: () => Boolean(live),
    analyser: () => analyser,
    elapsed: () => (live && context ? Math.max(0, context.currentTime - startAt) + startFrom : 0),
    sampled: () => pianoKind === "sampled",
    pianoKind: () => pianoKind
  };
})();
