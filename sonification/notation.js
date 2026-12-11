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
  function barText(events, key, chord) {
    // events: [{slot, midis:[...]}], slot 0~7
    const bySlot = new Map();
    for (const e of events) {
      const list = bySlot.get(e.slot) || [];
      list.push(...e.midis);
      bySlot.set(e.slot, list);
    }
    const slots = [...bySlot.keys()].sort((a, b) => a - b);
    const state = {};
    const parts = [];
    let cursor = 0;
    let chordUsed = false;
    const tagChord = () => {
      if (chord && !chordUsed) { chordUsed = true; return `"${chordSymbol(chord)}"`; }
      return "";
    };
    slots.forEach((slot, i) => {
      if (slot > cursor) { parts.push(tagChord() + "z" + len(slot - cursor)); cursor = slot; }
      const next = i + 1 < slots.length ? slots[i + 1] : 8;
      const midis = [...new Set(bySlot.get(slot))].sort((a, b) => a - b);
      const pitches = midis.map(m => pitchToken(m, key, state));
      parts.push(tagChord() + noteText(pitches, next - slot));
      cursor = next;
    });
    if (cursor < 8) parts.push(tagChord() + "z" + len(8 - cursor));
    return parts.join(" ");
  }

  function toAbc(score, { title = "", perLine = 5 } = {}) {
    const key = KEYS[score.config.mode] || KEYS.dusk;
    const eighth = score.beat / 2;
    const bars = score.frames.length;
    const voices = { lead: [], piano: [], bass: [] };

    for (let b = 0; b < bars; b++) {
      const start = score.frames[b].time;
      const inBar = n => n.time >= start - eighth / 2 && n.time < start + score.bar - eighth / 2;
      const slot = n => Math.max(0, Math.min(7, Math.round((n.time - start) / eighth)));
      const lead = score.notes.filter(n => n.voice === "lead" && inBar(n)).map(n => ({ slot: slot(n), midis: [n.midi] }));
      const piano = score.notes.filter(n => n.voice === "piano" && inBar(n) && n.midi >= 55).map(n => ({ slot: slot(n), midis: [n.midi] }));
      const bass = score.notes.filter(n => n.voice === "cello" && inBar(n)).map(n => ({ slot: slot(n), midis: [n.midi] }));
      voices.lead.push(barText(lead, key, score.chords[b]));
      voices.piano.push(barText(piano, key, null));
      voices.bass.push(barText(bass, key, null));
    }

    const lines = [
      "X:1",
      title ? `T:${title.replace(/\n/g, " ")}` : "",
      "M:4/4",
      "L:1/8",
      `Q:1/4=${score.bpm}`,
      "V:1 clef=treble name=\"선율\" snm=\"선율\"",
      "V:2 clef=treble name=\"피아노\" snm=\"피아노\"",
      "V:3 clef=bass name=\"저음\" snm=\"저음\"",
      `K:${key.abc}`
    ].filter(Boolean);

    for (let from = 0; from < bars; from += perLine) {
      const to = Math.min(bars, from + perLine);
      const seg = (arr, last) => arr.slice(from, to).join(" | ") + (last ? " |]" : " |");
      const last = to === bars;
      lines.push(`[V:1] ${seg(voices.lead, last)}`);
      lines.push(`[V:2] ${seg(voices.piano, last)}`);
      lines.push(`[V:3] ${seg(voices.bass, last)}`);
    }
    return lines.join("\n");
  }

  // 그리기 + 지금 마디 표시
  let current = null; // { el, perLine, rects }

  async function render(el, score, { title, perLine } = {}) {
    const ABCJS = await loadAbcjs();
    const abc = toAbc(score, { title, perLine });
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

  return { toAbc, render, markBar, loadAbcjs };
})();

window.Notation = Notation;
