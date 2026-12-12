/* Plantune — 오선지 악보
   ScoreEngine이 만든 음표를 ABC 악보 문법으로 바꿔 abcjs로 그려요.
   세 단: 선율(높은음자리) · 피아노(높은음자리) · 저음(낮은음자리), 4/4, 한 마디 = 하루.
   음은 8분음표 칸에 맞춰 정리해요(사람이 연주하는 미세한 흔들림은 악보에서 뺐어요). */

const Notation = (() => {
  const ABCJS_URL = "https://cdn.jsdelivr.net/npm/abcjs@6.4.4/dist/abcjs-basic-min.js";
  let loading = null;

  function loadAbcjs() {
    if (window.ABCJS) return Promise.resolve(window.ABCJS);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = ABCJS_URL;
        s.async = true;
        s.onload = () => (window.ABCJS ? resolve(window.ABCJS) : reject(new Error("abcjs missing")));
        s.onerror = () => { loading = null; reject(new Error("abcjs failed to load")); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  // 음계(조표). 어스름 = D 에올리안(♭1개), 새벽 = D 도리안, 맑음 = F 리디안(조표 없음)
  const KEYS = {
    dusk: { abc: "Dm", alter: { B: -1 } },
    dawn: { abc: "Ddor", alter: {} },
    clear: { abc: "Flyd", alter: {} }
  };
  // 반음 → (글자, 올림/내림). 레 단조권에서 자연스러운 철자
  const SPELL = [["C", 0], ["C", 1], ["D", 0], ["E", -1], ["E", 0], ["F", 0], ["F", 1], ["G", 0], ["G", 1], ["A", 0], ["B", -1], ["B", 0]];

  function pitchToken(midi, key, barState) {
    const [letter, alter] = SPELL[((midi % 12) + 12) % 12];
    let octave = Math.floor(midi / 12) - 1;
    const id = letter + octave;
    const current = id in barState ? barState[id] : key.alter[letter] || 0;
    let acc = "";
    if (alter !== current) {
      acc = alter === 1 ? "^" : alter === -1 ? "_" : "=";
      barState[id] = alter;
    }
    let name;
    if (octave >= 5) name = letter.toLowerCase() + "'".repeat(octave - 5);
    else name = letter + ",".repeat(Math.max(0, 4 - octave));
    return acc + name;
  }

  // 8분음표 길이를 abc 길이로 (5, 7은 붙임줄로 나눠요)
  const PARTS = { 1: [1], 2: [2], 3: [3], 4: [4], 5: [4, 1], 6: [6], 7: [6, 1], 8: [8] };
  const len = n => (n === 1 ? "" : String(n));

  function noteText(pitches, eighths) {
    const body = pitches.length > 1 ? `[${pitches.join("")}]` : pitches[0];
    return PARTS[eighths].map((p, i, all) => {
      const chunk = (pitches.length > 1 ? `[${pitches.join("")}]` : body) + len(p);
      return i < all.length - 1 ? chunk + "-" : chunk;
    }).join(" ");
  }

  const chordSymbol = name => String(name || "").replace(/♭/g, "b").replace(/♯/g, "#");

  // 한 마디 안의 음표들 → abc 한 마디
  // events: [{slot, midis, len?}]  len = 실제 음 길이(8분음표 수). 다음 음까지 남는 자리는 쉼표.
  function barText(events, key, opt = {}) {
    const bySlot = new Map();
    for (const e of events) {
      const cur = bySlot.get(e.slot) || { midis: [], len: 0 };
      cur.midis.push(...e.midis);
      cur.len = Math.max(cur.len, e.len || 0);
      bySlot.set(e.slot, cur);
    }
    const slots = [...bySlot.keys()].sort((a, b) => a - b);
    const state = {};
    const parts = [];
    let cursor = 0;
    let first = true;
    const head = () => {
      if (!first) return "";
      first = false;
      let h = "";
      if (opt.chord) h += `"${chordSymbol(opt.chord)}"`;
      if (opt.mark) h += `"^${opt.mark}"`;
      return h;
    };
    const noteCount = slots.length;
    slots.forEach((slot, i) => {
      if (slot > cursor) { parts.push(head() + "z" + len(slot - cursor)); cursor = slot; }
      const next = i + 1 < slots.length ? slots[i + 1] : 8;
      const room = next - slot;
      const { midis, len: want } = bySlot.get(slot);
      const n = want ? Math.max(1, Math.min(room, want)) : room;
      const pitches = [...new Set(midis)].sort((a, b) => a - b).map(m => pitchToken(m, key, state));
      let deco = "";
      if (i === 0 && opt.dynamic) deco += `!${opt.dynamic}!`;
      if (i === 0 && opt.hairpin && noteCount > 1) deco += `!${opt.hairpin}(!`;
      if (i === noteCount - 1 && opt.hairpin && noteCount > 1) deco += `!${opt.hairpin})!`;
      let text = head() + deco + noteText(pitches, n);
      if (opt.slur && noteCount > 1) {
        if (i === 0) text = text.replace(/^((?:"[^"]*")*(?:![^!]*!)*)/, "$1(");
        if (i === noteCount - 1) text += ")";
      }
      parts.push(text);
      if (n < room) parts.push("z" + len(room - n));
      cursor = next;
    });
    if (cursor < 8) parts.push(head() + "z" + len(8 - cursor));
    return parts.join(" ");
  }

  const DYN = d => (d < 0.3 ? "p" : d < 0.55 ? "mp" : d < 0.8 ? "mf" : "f");
  const DYN_ORDER = ["p", "mp", "mf", "f"];
  const LEAD_NAME = { piano: "피아노 선율", strings: "현악 선율", glass: "유리 선율 (8va)" };

  function toAbc(score, { title = "", perLine = 5, marks = {} } = {}) {
    const key = KEYS[score.config.mode] || KEYS.dusk;
    const eighth = score.beat / 2;
    const bars = score.frames.length;
    const voices = { lead: [], piano: [], strings: [], bass: [] };
    const dyns = score.frames.map(f => DYN(f.meta ? f.meta.dyn : f.values.cond));
    const cfg = score.config;

    for (let b = 0; b < bars; b++) {
      const start = score.frames[b].time;
      const inBar = n => n.time >= start - eighth / 2 && n.time < start + score.bar - eighth / 2;
      const slot = n => Math.max(0, Math.min(7, Math.round((n.time - start) / eighth)));
      const lenOf = n => Math.max(1, Math.round(n.dur / eighth));
      const lead = score.notes.filter(n => n.voice === "lead" && inBar(n))
        .map(n => ({ slot: n.slot !== undefined ? n.slot : slot(n), midis: [n.midi], len: lenOf(n) }));
      const piano = score.notes.filter(n => n.voice === "piano" && inBar(n) && n.midi >= 55).map(n => ({ slot: slot(n), midis: [n.midi] }));
      const pad = score.notes.filter(n => n.voice === "strings" && n.time >= start - 0.4 && n.time < start + score.bar - 0.4)
        .map(n => ({ slot: 0, midis: n.midis }));
      const bass = score.notes.filter(n => n.voice === "cello" && inBar(n)).map(n => ({ slot: slot(n), midis: [n.midi] }));

      const prev = b > 0 ? dyns[b - 1] : null;
      const nextD = b + 1 < bars ? dyns[b + 1] : dyns[b];
      const diff = DYN_ORDER.indexOf(nextD) - DYN_ORDER.indexOf(dyns[b]);
      const m = marks[b] || {};
      voices.lead.push(barText(lead, key, {
        chord: score.chords[b],
        dynamic: dyns[b] !== prev ? dyns[b] : "",
        hairpin: diff > 0 ? "crescendo" : diff < 0 ? "diminuendo" : "",
        slur: cfg.lead === "strings",
        mark: m.lead
      }));
      voices.piano.push(barText(piano, key, { mark: m.piano }));
      voices.strings.push(barText(pad, key, { mark: m.strings }));
      voices.bass.push(barText(bass, key, { mark: m.bass }));
    }

    const lines = [
      "X:1",
      title ? `T:${title.replace(/\n/g, " ")}` : "",
      "M:4/4",
      "L:1/8",
      `Q:1/4=${score.bpm}`,
      `V:1 clef=treble name="${LEAD_NAME[cfg.lead] || "선율"}" snm="선율"`,
      "V:2 clef=treble name=\"피아노\" snm=\"피아노\"",
      `V:3 clef=alto name="현악${cfg.pigment === "on" ? " (엽록소)" : ""}" snm="현악"`,
      "V:4 clef=bass name=\"저음\" snm=\"저음\"",
      `K:${key.abc}`
    ].filter(Boolean);

    for (let from = 0; from < bars; from += perLine) {
      const to = Math.min(bars, from + perLine);
      const last = to === bars;
      const seg = arr => arr.slice(from, to).join(" | ") + (last ? " |]" : " |");
      lines.push(`[V:1] ${seg(voices.lead)}`);
      lines.push(`[V:2] ${seg(voices.piano)}`);
      lines.push(`[V:3] ${seg(voices.strings)}`);
      lines.push(`[V:4] ${seg(voices.bass)}`);
    }
    return lines.join("\n");
  }

  // 그리기 + 지금 마디 표시
  let current = null; // { el, perLine, rects }

  async function render(el, score, { title, perLine, marks } = {}) {
    const ABCJS = await loadAbcjs();
    const abc = toAbc(score, { title, perLine, marks });
    el.innerHTML = "";
    ABCJS.renderAbc(el, abc, {
      add_classes: true,
      responsive: "resize",
      staffwidth: perLine >= 5 ? 1040 : 640,
      paddingtop: 6,
      paddingbottom: 6,
      paddingleft: 4,
      paddingright: 4,
      foregroundColor: "#111111",
      format: {
        titlefont: "Black Han Sans 22",
        gchordfont: "IBM Plex Mono 11",
        voicefont: "IBM Plex Sans KR 12",
        tempofont: "IBM Plex Mono 11"
      }
    });
    current = { el, perLine, bars: score.frames.length };
    markBar(-1);
    return abc;
  }

  // 마디 번호(0~14)의 음표·쉼표를 강조하고, 뒤에 연두색 띠를 깔아요
  function markBar(bar) {
    if (!current || !current.el.isConnected) return;
    const svg = current.el.querySelector("svg");
    if (!svg) return;
    svg.querySelectorAll(".now-bar").forEach(n => n.classList.remove("now-bar"));
    svg.querySelectorAll(".now-band").forEach(n => n.remove());
    if (bar < 0 || bar >= current.bars) return;
    const items = [...svg.querySelectorAll(`.abcjs-mm${bar}`)]
      .filter(n => n.classList.contains("abcjs-note") || n.classList.contains("abcjs-rest") || n.classList.contains("abcjs-chord"));
    if (!items.length) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const n of items) {
      n.classList.add("now-bar");
      const b = n.getBBox();
      x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.width);
      y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y + b.height);
    }
    const band = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    band.setAttribute("class", "now-band");
    band.setAttribute("x", x0 - 8);
    band.setAttribute("y", y0 - 6);
    band.setAttribute("width", x1 - x0 + 16);
    band.setAttribute("height", y1 - y0 + 12);
    svg.insertBefore(band, svg.firstChild.nextSibling);
  }

  return { toAbc, render, markBar, loadAbcjs, DYN };
})();

window.Notation = Notation;
