/*
 * Where Does Creation Happen?
 * 규칙 기반 작곡 + Web Audio 렌더링 엔진 (v2 · ambient / neoclassical)
 *
 * - 생성형 AI를 사용하지 않습니다.
 * - 외부 라이브러리가 필요 없습니다. (Tone.js 의존성 제거)
 * - 같은 데이터와 선택은 언제나 같은 음표와 같은 파형을 만듭니다.
 *   (잡음·잔향·휴머나이즈 모두 고정된 시드에서 생성)
 * - 재생과 WAV 저장은 같은 오프라인 렌더 결과를 사용합니다.
 *
 * 피아노 음원:
 *   1) ./assets/piano/ 에 Salamander 샘플(mp3)이 있으면 사용
 *   2) 없으면 온라인 Salamander 샘플 시도 (tonejs.github.io)
 *   3) 둘 다 불가하면 내장 물리 모델링풍 합성 피아노 사용
 */

window.ScoreEngine = (() => {
  "use strict";

  /* ── 작가가 고정한 음악 규칙 ───────────── */

  const BPM = 72;
  const BEAT = 60 / BPM;
  const BAR = BEAT * 4;
  const BARS = 15;              // d0 … d14, 하루 = 한 마디
  const DURATION = BARS * BAR;  // 50초
  const TAIL = 6;               // 마지막 잔향
  const SR = 44100;

  // D 에올리안(F장조 공통 음집합) 위의 15마디 진행
  // bass: 베이스 음 pitch class, tones: 화음 구성음 pitch class
  const CHORDS = [
    { name: "Dm9",      bass: 2,  tones: [2, 5, 9, 0, 4] },
    { name: "B♭maj7",   bass: 10, tones: [10, 2, 5, 9] },
    { name: "F/A",      bass: 9,  tones: [5, 9, 0, 7] },
    { name: "Csus2",    bass: 0,  tones: [0, 2, 7, 9] },
    { name: "Dm9",      bass: 2,  tones: [2, 5, 9, 0, 4] },
    { name: "Gm9",      bass: 7,  tones: [7, 10, 2, 5, 9] },
    { name: "B♭maj7",   bass: 10, tones: [10, 2, 5, 9] },
    { name: "A7sus4",   bass: 9,  tones: [9, 2, 4, 7] },
    { name: "Fmaj7",    bass: 5,  tones: [5, 9, 0, 4] },
    { name: "C/E",      bass: 4,  tones: [0, 4, 7, 2] },
    { name: "Dm9",      bass: 2,  tones: [2, 5, 9, 0, 4] },
    { name: "B♭maj7♯11",bass: 10, tones: [10, 2, 5, 9, 4] },
    { name: "F/A",      bass: 9,  tones: [5, 9, 0, 7] },
    { name: "Gm9",      bass: 7,  tones: [7, 10, 2, 5, 9] },
    { name: "B♭maj9",   bass: 10, tones: [10, 2, 5, 9, 0] }
  ];


  // 선율이 머무는 높이의 큰 곡선 (반음 단위, 음역 기준점에서의 거리)
  // 중반에 가라앉았다가 후반에 천천히 떠오르되, 장조로 해결하지 않고 열린 채 끝납니다.
  const PHRASE = [7, 9, 5, 7, 9, 5, 4, 2, 4, 7, 9, 12, 10, 12, 10];


  /* ── 결정적 난수 ─────────────────────── */

  function hash(a, b, c = 0) {
    let h =
      Math.imul(a + 11, 374761393) ^
      Math.imul(b + 17, 668265263) ^
      Math.imul(c + 23, 2246822519);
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

  function norm(key, value) {
    // 세 처리군·다섯 날짜에 공통인 범위를 사용합니다.
    const values = allPoints().map(point => point[key].mean);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const normalized = (value - min) / (max - min || 1);
    return Math.max(0, Math.min(1, normalized));
  }

  function ratios(pigments) {
    const total = pigments.reduce((sum, v) => sum + v, 0) || 1;
    return pigments.map(v => v / total);
  }

  // 세 색소 구성비를 전체 데이터 범위에서 0–1로 다시 정규화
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


  /* ── 날짜 사이의 음악적 보간 ──────────── */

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

    const point = { day: targetDay };

    for (const key of ["photo", "cond", "npq", "water", "root"]) {
      point[key] = {
        mean: before[key].mean * (1 - amount) + after[key].mean * amount
      };
    }

    point.pigments = before.pigments.map(
      (value, i) => value * (1 - amount) + after.pigments[i] * amount
    );

    // 보간한 값은 실제 중간 날짜의 측정값이 아닙니다.
    return point;
  }


  /* ── 음높이 도구 ─────────────────────── */

  const pc = midi => ((midi % 12) + 12) % 12;

  function inRange(tones, lo, hi) {
    const out = [];
    for (let m = lo; m <= hi; m++) {
      if (tones.includes(pc(m))) out.push(m);
    }
    return out;
  }

  function lowest(pitchClass, lo) {
    return lo + ((pitchClass - lo) % 12 + 12) % 12;
  }

  function nearest(list, target) {
    let best = list[0];
    for (const m of list) {
      if (Math.abs(m - target) < Math.abs(best - target)) best = m;
    }
    return best;
  }


  /* ── 선택과 데이터로 악보 만들기 ──────── */

  function build(config) {
    const notes = [];
    const frames = [];

    let melody = 74;

    for (let bar = 0; bar < BARS; bar++) {
      const day = bar;
      const point = at(config.group, day);
      const next = at(config.group, Math.min(14, day + 1));

      const photo = norm("photo", point.photo.mean);
      const photoNext = norm("photo", next.photo.mean);
      const cond = norm("cond", point.cond.mean);
      const water = norm("water", point.water.mean);
      const root = norm("root", point.root.mean);

      const chord = CHORDS[bar];
      const time = bar * BAR;
      const last = bar === BARS - 1;

      const level = config.direction === "invert" ? 1 - photo : photo;
      const sustain = config.water === "sustain";

      // 마디 전체의 프레이즈 다이내믹 (작은 아치)
      const arc = 0.88 + 0.16 * Math.sin(Math.PI * bar / (BARS - 1));

      /* 마디별 음향 제어값 */
      frames.push({
        time,
        day,

        // 기공전도도 → 밝기(필터) 또는 공간(좌우)
        cutoff: config.cond === "filter" ? 900 + cond * 7600 : 5200,
        stringCutoff: config.cond === "filter" ? 520 + cond * 3600 : 2400,
        pan: config.cond === "space" ? (cond - 0.5) * 1.3 : 0,

        // 세 색소 구성비(데이터 전체 범위로 정규화)
        timbre: config.pigment === "on"
          ? pigmentNorm(point.pigments)
          : [0.5, 0.5, 0.5]
      });


      /* 피아노 오른손: 분산화음 아르페지오 */

      // 광합성률 → 음역(연속) 또는 발음 밀도
      const low = config.photo === "pitch"
        ? 48 + Math.round(level * 17)
        : 55;

      const pool = inRange(chord.tones, low, low + 19);

      const contour = bar % 2 === 0
        ? [0, 2, 4, 3, 5, 3, 4, 2]
        : [0, 3, 2, 4, 3, 5, 4, 1];

      const density = config.photo === "space"
        ? 2 + Math.round(photo * 6)
        : 6;

      const priority = [0, 4, 2, 6, 1, 5, 3, 7];
      const active = new Set(priority.slice(0, density));

      if (!last) {
        for (let slot = 0; slot < 8; slot++) {
          if (!active.has(slot)) continue;

          const idx = Math.min(pool.length - 1, contour[slot]);
          const jitter = (hash(bar, slot) - 0.5) * 0.022;
          const lilt = slot % 2 ? 0.028 : 0;

          notes.push({
            voice: "piano",
            time: time + slot * BEAT / 2 + jitter + lilt,
            midi: pool[idx],
            // 수분 질량 비율 → 지속시간 (페달처럼 머무름)
            dur: sustain ? BEAT * (0.7 + water * 3.3) : BEAT * 1.5,
            vel: arc * (
              0.34 +
              (slot === 0 ? 0.1 : 0) +
              (slot === 4 ? 0.05 : 0) +
              (hash(bar, slot, 1) - 0.5) * 0.08
            )
          });
        }
      }


      /* 피아노 왼손: 저음 한 음 */

      notes.push({
        voice: "piano",
        time,
        midi: lowest(chord.bass, 36),
        dur: last
          ? BAR * 1.6
          : sustain ? BAR * (0.55 + water * 0.5) : BAR * 0.8,
        vel: 0.4 * arc
      });


      /* 피아노 선율: 화음 구성음 위에서 순차 진행 */

      const melodyPool = inRange(chord.tones, low + 12, low + 27);
      const rising = photoNext >= photo;

      // 작가가 고정한 프레이즈 곡선 + 직전 음과의 순차 진행
      const target =
        (low + 12 + PHRASE[bar]) * 0.6 + (melody + (rising ? 2 : -2)) * 0.4;
      let first = nearest(melodyPool, target);

      if (first === melody && melodyPool.length > 1) {
        const i = melodyPool.indexOf(first);
        const j = i + (rising ? 1 : -1);
        first = melodyPool[j >= 0 && j < melodyPool.length ? j : i - (rising ? 1 : -1)];
      }

      notes.push({
        voice: "piano",
        time: time + 0.014,
        midi: first,
        dur: last
          ? BAR * 1.6
          : BEAT * (sustain ? 1.6 + water * 2.2 : 2.4),
        vel: 0.52 * arc,
        lead: true
      });

      melody = first;

      if (!last && (config.photo === "pitch" || density >= 5)) {
        const i = melodyPool.indexOf(first);
        const step = rising ? 1 : -1;
        let j = i + step;
        if (j < 0 || j >= melodyPool.length) j = i - step;
        const second = melodyPool[Math.max(0, Math.min(melodyPool.length - 1, j))];

        notes.push({
          voice: "piano",
          time: time + BEAT * 2.5 + 0.02,
          midi: second,
          dur: BEAT * (sustain ? 1.2 + water * 1.8 : 1.6),
          vel: 0.44 * arc,
          lead: true
        });

        melody = second;
      }


      /* 현악 패드 */

      const voicing = inRange(chord.tones, 50, 67).slice(-4);

      notes.push({
        voice: "strings",
        time: Math.max(0, time - 0.2),
        midis: voicing,
        dur: last
          ? BAR * 1.9
          : sustain ? BAR * (0.55 + water * 0.7) : BAR * 0.95,
        vel: 0.5
      });


      /* 첼로 저음: 뿌리 건조중량 배분 비율 → 강도 */

      notes.push({
        voice: "cello",
        time,
        midi: lowest(chord.bass, 33),
        dur: last ? BAR * 1.7 : BAR * 1.02,
        vel: 0.22 + root * 0.6
      });


      /* 유리 배음층 (β카로틴 비율이 음량을 조절) */

      const glassSlots = bar % 2 === 0 ? [0, 6] : [0];

      for (const slot of glassSlots) {
        if (last && slot !== 0) continue;

        notes.push({
          voice: "glass",
          time: time + slot * BEAT / 2 + 0.03,
          midi: Math.min(96, melody + 12),
          dur: 2.4,
          vel: 0.32
        });
      }
    }

    return {
      notes,
      frames,
      duration: DURATION,
      tail: TAIL,
      chords: CHORDS.map(chord => chord.name),
      config: { ...config },
      version: "living-score-2.0"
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

  function decoder() {
    const Offline =
      window.OfflineAudioContext || window.webkitOfflineAudioContext;
    return new Offline(2, 1, SR);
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
      const context = decoder();
      const entries = await Promise.all(
        SAMPLE_MIDIS.map(async midi => {
          const response = await fetch(
            base + salamanderName(midi) + ".mp3",
            controller ? { signal: controller.signal } : undefined
          );
          if (!response.ok) throw new Error("sample missing");
          const bytes = await response.arrayBuffer();
          return { midi, buffer: await decode(context, bytes) };
        })
      );
      return entries;
    } finally {
      clearTimeout(timer);
    }
  }

  // 합성 피아노: 비조화 배음 + 이중 감쇠 + 복현 디튠 + 해머 잡음
  function synthNote(midi) {
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);
    const seconds = 6;
    const length = Math.floor(SR * seconds);
    const out = new Float32Array(length);
    const random = rng(midi * 7919 + 13);

    const B = 0.00007 * Math.pow(2, (midi - 36) / 16);
    const detunes = midi < 40 ? [0] : midi < 52 ? [-0.8, 0.8] : [-1.2, 0.1, 1.0];
    const T0 = Math.min(7, 2.6 * Math.pow(261.6 / f0, 0.6));
    const strike = 1 / 7.3;

    for (let n = 1; n <= 20; n++) {
      const fn = n * f0 * Math.sqrt(1 + B * n * n);
      if (fn > 10000) break;

      const comb = Math.abs(Math.sin(Math.PI * n * strike)) + 0.15;
      const amp =
        (1 / Math.pow(n, 1.05)) * Math.exp(-(n - 1) / 4.5) * comb /
        detunes.length;

      const tauFast = (T0 * 0.16) / (1 + 0.45 * (n - 1));
      const tauSlow = T0 / (1 + 0.28 * (n - 1));
      const dFast = Math.exp(-1 / (tauFast * SR));
      const dSlow = Math.exp(-1 / (tauSlow * SR));

      const limit = Math.min(
        length,
        Math.ceil(tauSlow * SR * Math.log(amp / 1e-5 + 1))
      );

      for (const cents of detunes) {
        const f = fn * Math.pow(2, cents / 1200);
        const w = (2 * Math.PI * f) / SR;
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

    // 해머 접촉 잡음 (펠트 느낌으로 부드럽게)
    const cutoff = Math.min(3500, f0 * 7);
    const a = Math.exp((-2 * Math.PI * cutoff) / SR);
    let lp = 0;
    let env = 0.06;
    const dEnv = Math.exp(-1 / (0.007 * SR));
    for (let i = 0; i < SR * 0.06; i++) {
      lp = (1 - a) * (random() * 2 - 1) + a * lp;
      out[i] += lp * env;
      env *= dEnv;
    }

    // 2.5ms 어택 램프
    const ramp = Math.floor(SR * 0.0025);
    for (let i = 0; i < ramp; i++) out[i] *= i / ramp;

    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]));
    const scale = 0.7 / (peak || 1);
    for (let i = 0; i < length; i++) out[i] *= scale;

    return out;
  }

  async function synthPiano() {
    const context = decoder();
    const entries = [];
    for (const midi of SAMPLE_MIDIS) {
      const data = synthNote(midi);
      const buffer = context.createBuffer(1, data.length, SR);
      buffer.getChannelData(0).set(data);
      entries.push({ midi, buffer });
      // 화면이 멈추지 않도록 잠시 양보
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
            const online = await loadSamples(
              "https://tonejs.github.io/audio/salamander/",
              8000
            );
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


  /* ── 잔향 임펄스 응답 (결정적) ─────────── */

  function impulse(context, seconds = 4.6, rt60 = 3.4) {
    const length = Math.floor(SR * seconds);
    const buffer = context.createBuffer(2, length, SR);
    const predelay = Math.floor(SR * 0.022);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      const random = rng(9001 + ch * 77);
      let lp = 0;

      for (let i = predelay; i < length; i++) {
        const t = (i - predelay) / SR;
        const decay = Math.exp((-6.9 * t) / rt60);
        // 시간이 지날수록 고역이 먼저 사라지는 감쇠
        const cutoff = 9000 * Math.exp(-t * 1.1) + 900;
        const a = Math.exp((-2 * Math.PI * cutoff) / SR);
        lp = (1 - a) * (random() * 2 - 1) + a * lp;
        const fadeIn = Math.min(1, t / 0.012);
        data[i] = lp * decay * fadeIn;
      }

      // 초기 반사음
      const taps = [0.011, 0.019, 0.027, 0.037, 0.049];
      taps.forEach((tap, i) => {
        const index = Math.floor(SR * (tap + ch * 0.0031));
        data[index] += (ch ? -1 : 1) * 0.45 * Math.pow(0.72, i);
      });
    }

    return buffer;
  }


  /* ── 신호 흐름 ───────────────────────── */

  function graph(context, destination) {
    const node = { sources: [] };

    // 마스터: 버스 → 글루 컴프 → 리미터 → 출력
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

    // 잔향
    node.reverb = context.createConvolver();
    node.reverb.buffer = impulse(context);
    const reverbOut = context.createGain();
    reverbOut.gain.value = 0.85;
    node.reverb.connect(reverbOut);
    reverbOut.connect(node.master);

    // 스테레오 핑퐁 딜레이 (점8분)
    node.delay = context.createGain();
    const dl = context.createDelay(2);
    const dr = context.createDelay(2);
    dl.delayTime.value = BEAT * 0.75;
    dr.delayTime.value = BEAT * 0.75;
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
    pl.connect(node.master);
    pr.connect(node.master);
    pl.connect(node.reverb);
    pr.connect(node.reverb);

    function bus(dry, rev, del) {
      const out = context.createGain();
      const d = context.createGain();
      d.gain.value = dry;
      out.connect(d);
      d.connect(node.master);
      const r = context.createGain();
      r.gain.value = rev;
      out.connect(r);
      r.connect(node.reverb);
      if (del) {
        const s = context.createGain();
        s.gain.value = del;
        out.connect(s);
        s.connect(node.delay);
      }
      return out;
    }

    // 피아노 버스: 필터(기공전도도·엽록소a) → 패너 → 레벨(엽록소b)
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

    // 현악 비브라토
    node.vibrato = context.createOscillator();
    node.vibrato.frequency.value = 4.7;
    node.vibratoDepth = context.createGain();
    node.vibratoDepth.gain.value = 5;
    node.vibrato.connect(node.vibratoDepth);
    node.vibrato.start(0);
    node.sources.push(node.vibrato);

    // 첼로 버스
    node.celloIn = context.createGain();
    const clp = context.createBiquadFilter();
    clp.type = "lowpass";
    clp.frequency.value = 650;
    clp.Q.value = 0.6;
    node.celloLevel = bus(0.8, 0.3, 0);
    node.celloIn.connect(clp);
    clp.connect(node.celloLevel);

    // 유리 배음층 버스 (β카로틴)
    node.glassLevel = bus(0.45, 0.8, 0.28);

    // 공기 (아주 작은 실내 잡음, 결정적)
    const air = context.createBuffer(2, SR * 4, SR);
    for (let ch = 0; ch < 2; ch++) {
      const data = air.getChannelData(ch);
      const random = rng(31337 + ch);
      for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    }
    const airSource = context.createBufferSource();
    airSource.buffer = air;
    airSource.loop = true;
    const airBand = context.createBiquadFilter();
    airBand.type = "bandpass";
    airBand.frequency.value = 1400;
    airBand.Q.value = 0.4;
    const airGain = context.createGain();
    airGain.gain.value = 0.0035;
    airSource.connect(airBand);
    airBand.connect(airGain);
    airGain.connect(node.master);
    airSource.start(0);
    node.sources.push(airSource);

    return node;
  }


  /* ── 악기 연주 ───────────────────────── */

  function playPiano(context, node, samples, note, time) {
    let best = samples[0];
    for (const sample of samples) {
      if (Math.abs(sample.midi - note.midi) < Math.abs(best.midi - note.midi)) {
        best = sample;
      }
    }

    const source = context.createBufferSource();
    source.buffer = best.buffer;
    source.playbackRate.value = Math.pow(2, (note.midi - best.midi) / 12);

    const vel = Math.max(0.05, Math.min(1, note.vel));

    // 세기에 따라 밝기가 바뀌는 해머
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 900 + vel * vel * 9000;
    tone.Q.value = 0.3;

    const gain = context.createGain();
    const peak = Math.pow(vel, 1.5) * (note.lead ? 1.15 : 1) * 0.9;
    gain.gain.setValueAtTime(peak, time);
    // 댐퍼: 지속시간 뒤 부드럽게 소멸
    gain.gain.setTargetAtTime(0, time + note.dur, 0.18);

    source.connect(tone);
    tone.connect(gain);
    gain.connect(node.pianoIn);

    source.start(time);
    source.stop(time + note.dur + 1.4);
    node.sources.push(source);
  }

  function playStrings(context, node, note, time) {
    const attack = 1.3;
    const release = 1.6;

    for (const midi of note.midis) {
      const frequency = 440 * Math.pow(2, (midi - 69) / 12);
      const env = context.createGain();
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(note.vel * 0.068, time + attack);
      env.gain.setValueAtTime(note.vel * 0.068, time + Math.max(attack, note.dur));
      env.gain.setTargetAtTime(0, time + Math.max(attack, note.dur), release / 3);
      env.connect(node.stringsIn);

      for (const cents of [-9, 0, 8]) {
        const osc = context.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = frequency;
        osc.detune.value = cents;
        node.vibratoDepth.connect(osc.detune);
        osc.connect(env);
        osc.start(time);
        osc.stop(time + Math.max(attack, note.dur) + release * 2.5);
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

  function playGlass(context, node, note, time) {
    const frequency = 440 * Math.pow(2, (note.midi - 69) / 12);
    const partials = [
      [1, 1, 1.5],
      [2, 0.32, 0.8],
      [3, 0.12, 0.45],
      [4.17, 0.06, 0.25]
    ];

    for (const [ratio, amp, tau] of partials) {
      if (frequency * ratio > 14000) continue;
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.value = frequency * ratio;
      const env = context.createGain();
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(note.vel * amp * 0.15, time + 0.004);
      env.gain.setTargetAtTime(0, time + 0.004, tau);
      osc.connect(env);
      env.connect(node.glassLevel);
      osc.start(time);
      osc.stop(time + tau * 7);
      node.sources.push(osc);
    }
  }


  /* ── 악보를 오디오 시간에 예약 ─────────── */

  function schedule(context, node, score, samples, offset) {
    score.frames.forEach((frame, index) => {
      const time = offset + frame.time;
      const [chlA, chlB, carotene] = frame.timbre;
      const set = (param, value, glide) => {
        if (index === 0) param.setValueAtTime(value, 0);
        else param.setTargetAtTime(value, time, glide);
      };

      set(node.pianoFilter.frequency, frame.cutoff * (0.7 + chlA * 0.6), 0.5);
      set(node.stringsFilter.frequency, frame.stringCutoff * (0.8 + chlA * 0.4), 0.8);
      set(node.pianoPan.pan, frame.pan, 0.6);
      set(node.stringsPan.pan, -frame.pan * 0.5, 0.8);
      set(node.pianoLevel.gain, 0.72 + chlB * 0.56, 0.5);
      set(node.glassLevel.gain, 0.08 + carotene * 0.9, 0.5);
    });

    for (const note of score.notes) {
      const time = offset + Math.max(0, note.time);

      if (note.voice === "piano") playPiano(context, node, samples, note, time);
      else if (note.voice === "strings") playStrings(context, node, note, time);
      else if (note.voice === "cello") playCello(context, node, note, time);
      else if (note.voice === "glass") playGlass(context, node, note, time);
    }
  }


  /* ── 오프라인 렌더 ───────────────────── */

  const cache = new Map();

  async function renderBuffer(config) {
    const samples = await preparePiano();
    const key = pianoKind + JSON.stringify(config);

    if (cache.has(key)) return cache.get(key);

    const score = build(config);
    const Offline =
      window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const length = Math.ceil((score.duration + TAIL) * SR);
    const context = new Offline(2, length, SR);

    const node = graph(context);
    schedule(context, node, score, samples, 0.05);

    const buffer = await new Promise((resolve, reject) => {
      context.oncomplete = event => resolve(event.renderedBuffer);
      const result = context.startRendering();
      if (result && result.then) result.then(resolve, reject);
    });

    // 피크 -1.5 dBFS로 정규화 (최대 2배까지만 증폭)
    let peak = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
    }
    const gain = Math.min(2, 0.84 / (peak || 1));
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) data[i] *= gain;
    }

    // 끝부분 0.5초 페이드
    const fade = Math.floor(SR * 0.5);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < fade; i++) {
        data[data.length - 1 - i] *= i / fade;
      }
    }

    if (cache.size > 12) cache.delete(cache.keys().next().value);
    cache.set(key, buffer);
    return buffer;
  }


  /* ── 실시간 재생·정지 ────────────────── */

  // 오프라인 렌더의 평균 정규화 배율과 맞춘 실시간 음량
  const LIVE_TRIM = 1.0;

  let context = null;
  let output = null;
  let live = null;
  let startAt = 0;
  let token = 0;
  let volumeDb = -6;

  function unlock() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      return Promise.reject(new Error("Web Audio unavailable"));
    }

    if (!context) {
      context = new AudioContextClass({ latencyHint: "playback" });
      output = context.createGain();
      output.gain.value = Math.pow(10, volumeDb / 20);
      output.connect(context.destination);
    }

    return context.resume();
  }

  function setVolume(decibels) {
    volumeDb = decibels;
    if (output) {
      output.gain.setTargetAtTime(
        Math.pow(10, decibels / 20),
        context.currentTime,
        0.05
      );
    }
  }

  async function play(config, options = {}) {
    const mine = ++token;
    await unlock();
    const samples = await preparePiano();

    if (mine !== token) {
      throw new Error("cancelled");
    }

    stop();
    token = mine;

    const score = build(config);

    const fade = context.createGain();
    fade.gain.value = LIVE_TRIM;
    fade.connect(output);

    const node = graph(context, fade);
    startAt = context.currentTime + 0.15;

    schedule(context, node, score, samples, startAt);

    const end = options.limit || score.duration + TAIL;

    if (options.limit) {
      fade.gain.setValueAtTime(LIVE_TRIM, startAt + options.limit - 1.5);
      fade.gain.linearRampToValueAtTime(0, startAt + options.limit);
    }

    live = { node, fade, end };
    return score;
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
          /* not started or already stopped */
        }
      }
      fade.disconnect();
    }, 120);
  }


  /* ── AudioBuffer → WAV ───────────────── */

  function wav(buffer) {
    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    const arrayBuffer = new ArrayBuffer(44 + length * channels * 2);
    const view = new DataView(arrayBuffer);

    const text = (offset, value) => {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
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

    const data = Array.from({ length: channels }, (_, ch) =>
      buffer.getChannelData(ch)
    );

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < channels; ch++) {
        const v = Math.max(-1, Math.min(1, data[ch][i]));
        view.setInt16(offset, v < 0 ? v * 32768 : v * 32767, true);
        offset += 2;
      }
    }

    return new Blob([arrayBuffer], { type: "audio/wav" });
  }

  async function render(config) {
    return wav(await renderBuffer(config));
  }


  /* ── 다른 파일에서 사용하는 기능 ──────── */

  return {
    build,
    play,
    stop,
    render,
    unlock,
    setVolume,

    // 첫 화면에서 미리 피아노 음원을 준비합니다.
    warm: () => preparePiano().catch(() => {}),

    BPM,
    BAR,
    BARS,
    DURATION,
    CHORDS,
    norm,
    at,

    playing: () => Boolean(live),

    elapsed: () =>
      live && context
        ? Math.max(0, context.currentTime - startAt)
        : 0,

    sampled: () => pianoKind === "sampled",
    pianoKind: () => pianoKind
  };
})();
