/*
 * Plantune — Where does creation happen? 화면과 흐름 (v3)
 *
 * 화면: 첫 화면 → 질문을 하나씩 → 나의 악보(파형과 해설) → 저장 → 내 페이지 / 갤러리
 * 주소: #gallery  갤러리
 *       #p=ID     저장된 내 페이지 (서버 연결 시, 현재 미사용)
 *       #s=…      링크에 담긴 내 페이지 (서버 없이)
 */

"use strict";

const $ = selector => document.querySelector(selector);
const app = $("#app");
const E = ScoreEngine;
const C = CONTENT;


/* ── 언어 ─────────────────────────────── */

function readLocal(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 무시 */
  }
}

let lang = readLocal("living-lang", "ko") === "en" ? "en" : "ko";
const t = (ko, en) => (lang === "ko" ? ko : en);
const tx = pair => (pair ? pair[lang] ?? pair.ko : "");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]);
}


/* ── 상태 ─────────────────────────────── */

const STEPS = C.STEPS;

const state = {
  view: "home",          // home | flow | result | page | gallery
  step: 0,
  answered: new Set(),
  before: null,
  after: null,
  config: { ...E.DEFAULTS },
  nickname: "",
  saved: null,           // 저장 결과 { id, link, remote }
  record: null,          // 내 페이지에 보여줄 기록
  audio: null,           // 지금 재생 중인 것의 키
  render: {}             // 설정별 { buffer, analysis } 캐시
};

let timer = null;
let busy = false;


/* ── 공통 도구 ───────────────────────── */

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("on");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("on"), 3600);
}

function fmt(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function saveMusic(blob, filename) {
  try {
    const file = new File([blob], filename, { type: "audio/wav" });
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Plantune" });
      return "shared";
    }
  } catch (error) {
    if (error && error.name === "AbortError") return "cancelled";
  }
  saveFile(blob, filename);
  return "saved";
}

function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const pct = (a, b) => Math.round((b / a) * 100);
const configKey = config => JSON.stringify(E.normalize(config));

function storyTitle(config) {
  return tx(C.STEPS.find(s => s.id === "story").options[E.normalize(config).story].title);
}

function optionLabel(key, value) {
  const step = STEPS.find(s => s.id === key);
  if (key === "group") return tx(C.GROUPS[value].short);
  return step && step.options[value] ? tx(step.options[value].label) : value;
}

// 선택 내용을 쉬운 말로
function receiptRows(config) {
  const c = E.normalize(config);
  const term = key => tx(C.TERMS[key].plain);
  return [
    [t("식물", "Plant"), tx(C.GROUPS[c.group].label)],
    [t("속도", "Pace"), optionLabel("tempo", c.tempo)],
    [t("화음의 빛깔", "Harmony"), optionLabel("mode", c.mode)],
    [t("화음의 흐름", "Harmony moves by"), optionLabel("harmony", c.harmony)],
    [term("photo"), optionLabel("photo", c.photo)],
    [term("cond"), optionLabel("cond", c.cond)],
    [term("water"), optionLabel("water", c.water)],
    [term("pigment"), optionLabel("pigment", c.pigment)],
    [t("선율의 목소리", "Melody voice"), optionLabel("lead", c.lead)],
    [t("나의 해석", "My reading"), optionLabel("story", c.story)],
    [term("root"), t("첼로의 크기 (작가가 정한 규칙)", "Cello volume (fixed by the author)")]
  ];
}

function receipt(config) {
  return `
    <dl class="receipt">
      ${receiptRows(config).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}
    </dl>
  `;
}


/* ── 오디오 ──────────────────────────── */

function stopAudio() {
  clearInterval(timer);
  timer = null;
  clearTimeout(state.switchTimer);
  state.switching = false;
  state.playing = null;
  E.stop();
  state.audio = null;
  Visuals.setMood("calm");
  document.querySelectorAll(".record .now").forEach(el => el.classList.remove("now"));
  if (window.Notation) Notation.markBar(-1);
  requestAnimationFrame(() => { if ($("#scope") && !scopeRaf) drawScope(); });
  document.querySelectorAll("[data-playing]").forEach(el => el.removeAttribute("data-playing"));
  document.querySelectorAll(".play-main").forEach(el => (el.textContent = "▶ " + t("듣기", "Play")));
  updatePlayhead(0);
}

// 질문 화면 미리듣기
async function preview(key, value, button) {
  const id = key + ":" + value;
  if (state.audio === id) {
    stopAudio();
    return;
  }
  stopAudio();
  E.unlock();

  const step = STEPS.find(s => s.id === key);
  const config = { ...state.config, [key]: value };
  const { bar } = E.timing(config);
  const [fromDay, days] = step.preview || [0, 4];

  state.audio = id;
  button.setAttribute("data-playing", "");
  button.querySelector(".pv-label").textContent = t("멈추기", "Stop");

  try {
    await E.play(config, { from: fromDay * bar, limit: days * bar + 1.2 });
    if (state.audio !== id) return;
    clearTimeout(preview.timer);
    preview.timer = setTimeout(() => {
      if (state.audio === id) stopAudio();
      resetPreviewLabels();
    }, (days * bar + 1.4) * 1000);
  } catch (error) {
    if (String(error).includes("cancelled")) return;
    stopAudio();
    toast(t("재생하지 못했습니다. 다시 눌러 주세요.", "Couldn't play. Please tap again."));
    console.error(error);
  }
}

function resetPreviewLabels() {
  document.querySelectorAll(".pv").forEach(el => {
    if (!el.hasAttribute("data-playing")) {
      el.querySelector(".pv-label").textContent = t("들어보기", "Listen");
    }
  });
}

// 결과·내 페이지 전체 재생
async function playFull(config) {
  const key = "full:" + configKey(config);
  if (state.audio === key) {
    stopAudio();
    return;
  }
  stopAudio();
  E.unlock();
  state.audio = key;
  state.playing = E.normalize(config);
  document.querySelectorAll(".play-main").forEach(el => (el.textContent = "■ " + t("멈추기", "Stop")));

  try {
    // 준비된 음원이 있으면 바로, 없으면 실시간 합성으로 '바로' 시작하고
    // 음원이 완성되는 순간 끊김 없이 넘겨받아요.
    const cached = state.render[configKey(config)];
    if (cached && cached.buffer) await E.playBuffer(cached.buffer);
    else {
      await E.play(config);
      handOffWhenReady(config, key);
    }
    startTicker();
  } catch (error) {
    if (String(error).includes("cancelled")) return;
    stopAudio();
    toast(t("재생하지 못했습니다. 다시 눌러 주세요.", "Couldn't play. Please tap again."));
    console.error(error);
  }
}

function handOffWhenReady(config, key) {
  ensureRender(config).then(r => {
    if (state.audio === key && r && r.buffer) E.handoff(r.buffer);
    refreshScore(config);
  }).catch(() => {});
}

// 재생 중 화면 갱신 (지금 연주 중인 설정을 매번 읽어요: 실시간으로 바뀔 수 있으니까)
function startTicker() {
  clearInterval(timer);
  let lastDay = -1;
  let lastKey = "";
  if (!scopeRaf) scopeRaf = requestAnimationFrame(drawScope);
  timer = setInterval(() => {
    const config = state.playing;
    if (!config) return;
    const { duration } = E.timing(config);
    const s = E.elapsed();
    updatePlayhead(s, duration);
    const day = Math.min(14, Math.floor(s / (duration / E.BARS)));
    const k = configKey(config);
    if (day !== lastDay || k !== lastKey) {
      lastDay = day;
      lastKey = k;
      updateLive(config, day);
      Visuals.setMood(E.phaseOf(day, config.group));
      Visuals.setDay(day);
      Visuals.pulse(0.6);
    }
    if (s > duration + 5 || (!E.playing() && !state.switching)) stopAudio();
  }, 80);
}

// 재생 중에 화성(빛깔·흐름)이나 해석을 바꾸면, 다음 마디부터 새 규칙으로 이어서 연주해요.
function changeLive(key, value) {
  if (state.view !== "result") return;
  state.config = { ...state.config, [key]: value };
  const next = E.normalize(state.config);
  // 화면: 선택 칩, 영수증, 파형·해설·악보
  document.querySelectorAll(`[data-live="${key}"]`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.value === value)));
  const rc = app.querySelector(".receipt");
  if (rc) rc.outerHTML = receipt(next);
  const title = app.querySelector(".score-title");
  if (title) title.textContent = storyTitle(next);
  const metas = app.querySelectorAll(".win-meta span");
  if (metas.length > 1) metas[metas.length - 1].innerHTML = `RULES<br><b>${esc(optionLabel("mode", next.mode))} · ${esc(optionLabel("lead", next.lead))}</b>`;
  if ($("#staff")) $("#staff").dataset.title = storyTitle(next);
  const staffEl = $("#staff");
  if (staffEl) { staffEl.outerHTML = staffSection(next, storyTitle(next)); staffKey = null; const pb = $("#printStaff"); if (pb) pb.addEventListener("click", doPrintStaff); }
  drawStaff(next);
  ensureRender(next).then(() => refreshScore(next)).catch(() => {});
  refreshScore(next);

  if (!(state.audio && String(state.audio).startsWith("full:"))) { updateLive(next, 0); return; }

  // 다음 마디 경계에서 갈아타기
  const { duration } = E.timing(next);
  const bar = duration / E.BARS;
  const s = E.elapsed();
  const nextBar = Math.min(E.BARS - 1, Math.ceil((s + 0.35) / bar));
  const from = nextBar * bar;
  const wait = Math.max(0, (from - s - 0.15) * 1000);
  const myKey = "full:" + configKey(next);
  state.audio = myKey;
  state.switching = true;
  clearTimeout(state.switchTimer);
  toast(t(`D${String(nextBar).padStart(2, "0")}부터 바뀐 규칙으로 이어서 연주해요.`, `Switching from day ${nextBar}.`));
  state.switchTimer = setTimeout(async () => {
    if (state.audio !== myKey) return;
    try {
      const cached = state.render[configKey(next)];
      if (cached && cached.buffer) await E.playBuffer(cached.buffer, { from: from + 0.05 });
      else {
        await E.play(next, { from });
        handOffWhenReady(next, myKey);
      }
      state.playing = next;
    } catch (error) {
      if (!String(error).includes("cancelled")) console.error(error);
    } finally {
      state.switching = false;
    }
  }, wait);
}

function livePanelControls(config) {
  const c = E.normalize(config);
  const group = (key, title) => {
    const step = STEPS.find(st => st.id === key);
    return `<div class="lc-group" role="group" aria-label="${esc(title)}">
      <span class="lc-title">${esc(title)}</span>
      ${Object.keys(step.options).map(v => `<button type="button" class="lc-chip" data-live="${key}" data-value="${v}" aria-pressed="${c[key] === v}">${esc(tx(step.options[v].label))}</button>`).join("")}
    </div>`;
  };
  return `
    <section class="live-ctl" aria-label="${t("실시간으로 바꿔 보기", "Change it live")}">
      <p class="lc-head"><b>${t("실시간으로 바꿔 보기", "Change it live")}</b> ${t("듣는 중에 바꾸면 다음 마디부터 적용됩니다.", "Tap while listening; the next bar follows the new rule.")}</p>
      ${group("harmony", t("화음의 흐름", "Harmony moves by"))}
      ${group("mode", t("화음의 빛깔", "Harmony colour"))}
      ${group("story", t("나의 해석", "My reading"))}
    </section>`;
}

function updatePlayhead(seconds, duration) {
  const head = $("#playhead");
  const time = $("#ptime");
  const day = $("#pday");
  if (!head) return;
  const total = (duration || 1) + 3;
  const x = 40 + Math.min(1, seconds / total) * 940;
  head.setAttribute("transform", `translate(${seconds ? x : -100} 0)`);
  if (time && duration) time.textContent = `${fmt(seconds)} / ${fmt(duration)}`;
  if (day && duration) {
    const bar = duration / E.BARS;
    const d = Math.min(14, Math.floor(seconds / bar));
    const phase = E.phaseOf(d, E.normalize(state.view === "flow" ? state.config : currentScoreConfig()).group);
    day.textContent = seconds ? `d${d} · ${tx(C.PHASES[phase].name)}` : "";
  }
}

// 오프라인 렌더 (파형용) — 같은 설정은 한 번만
function ensureRender(config) {
  const key = configKey(config);
  if (!state.render[key]) {
    state.render[key] = { promise: null, buffer: null, analysis: null };
    state.render[key].promise = E.renderBuffer(config).then(buffer => {
      state.render[key].buffer = buffer;
      state.render[key].analysis = E.analyze(buffer, E.build(config));
      return state.render[key];
    });
  }
  return state.render[key].promise;
}


/* ── 작은 그래프: 데이터 한 가지의 14일 ── */

function miniChart(key, group) {
  const W = 640;
  const H = 210;
  const x = day => 48 + (day / 14) * (W - 80);
  const days = PLANT_DATA.days;

  if (key === "pigment") {
    const colors = ["#2f7d6b", "#9bb33c", "#e39a1f"];
    const names = [t("엽록소 a", "Chl a"), t("엽록소 b", "Chl b"), t("β카로틴", "β-carotene")];
    const cols = PLANT_DATA.groups[group].map(point => {
      const total = point.pigments.reduce((a, b) => a + b, 0);
      let y = 170;
      return point.pigments.map((v, i) => {
        const h = (v / total) * 140;
        y -= h;
        return `<rect x="${x(point.day) - 16}" y="${y}" width="32" height="${h}" fill="${colors[i]}"/>`;
      }).join("") + `<text x="${x(point.day)}" y="192" text-anchor="middle">d${point.day}</text>`;
    }).join("");
    return `
      <figure class="mini">
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("날짜별 세 색소의 비율", "Share of the three pigments by day")}">${cols}</svg>
        <figcaption>${names.map((n, i) => `<span><i style="background:${colors[i]}"></i>${n}</span>`).join("")}
          <span class="dim">${t("막대 = 세 색소의 비율", "Bar = share of the three pigments")}</span></figcaption>
      </figure>`;
  }

  const [min, max] = E.range(key);
  const pad = (max - min) * 0.12;
  const y = v => 170 - ((v - (min - pad)) / (max - min + pad * 2)) * 140;
  const line = pts => pts.map((p, i) => `${i ? "L" : "M"}${x(p.day)},${y(p[key].mean)}`).join(" ");
  const sel = PLANT_DATA.groups[group];
  const ctl = PLANT_DATA.groups.control;
  const show = v => key === "water" ? (v * 100).toFixed(1) + "%" : key === "cond" ? v.toFixed(3) : v.toFixed(2);

  return `
    <figure class="mini">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tx(C.TERMS[key].plain))}">
        <rect x="${x(7)}" y="16" width="${x(14) - x(7)}" height="158" class="band-rec"/>
        <text x="${x(7) + 8}" y="34" class="band-label">${t("다시 돌보기 시작", "Care resumes")}</text>
        ${group !== "control" ? `<path d="${line(ctl)}" class="l-ctl"/>` : ""}
        <path d="${line(sel)}" class="l-sel"/>
        ${sel.map(p => `
          <circle cx="${x(p.day)}" cy="${y(p[key].mean)}" r="5" class="d-sel"/>
          <text x="${x(p.day)}" y="${y(p[key].mean) - 12}" text-anchor="middle" class="v">${show(p[key].mean)}</text>
        `).join("")}
        ${days.map(d => `<text x="${x(d)}" y="196" text-anchor="middle">d${d}</text>`).join("")}
      </svg>
      <figcaption>
        <span><i class="k-sel"></i>${esc(tx(C.GROUPS[group].short))}</span>
        ${group !== "control" ? `<span><i class="k-ctl"></i>${t("평소처럼 돌본 토마토", "Cared for as usual")}</span>` : ""}
      </figcaption>
    </figure>`;
}

function termCard(key) {
  const term = C.TERMS[key];
  return `
    <aside class="term">
      <p class="term-name">${esc(tx(term.plain))} <span>${esc(tx(term.term))} · ${term.unit}</span></p>
      <p>${esc(tx(term.what))}</p>
      <p class="term-why">${esc(tx(term.why))}</p>
    </aside>`;
}


/* ── 첫 화면 ─────────────────────────── */

// 레퍼런스의 "창": 점 세 개 + 폴더 탭 + 정보 줄 + 점선 + 아래 정보 줄
function win({ tabs = [], active = -1, meta = [], body = "", foot = "", cls = "", label = "" }) {
  return `
    <section class="win ${cls}" ${label ? `aria-label="${esc(label)}"` : ""}>
      <div class="win-top">
        <span class="lights" aria-hidden="true"><i></i><i></i><i></i></span>
        <div class="tabs">
          ${tabs.map((tab, i) => `<span class="tab ${i === active ? "on" : ""}">${tab}</span>`).join("")}
        </div>
      </div>
      <div class="win-body">
        ${meta.length ? `<div class="win-meta">${meta.map(m => `<span>${m}</span>`).join("")}</div>` : ""}
        ${body}
      </div>
      ${foot ? `<div class="win-foot">${foot}</div>` : ""}
    </section>`;
}

const ICON = {
  leaf: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14C2 7 6 2 14 2C14 10 9 14 2 14ZM2 14L9 7"/></svg>`,
  sound: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6v4h3l4 3V3L5 6H2ZM11 5.5c1 .8 1 4.2 0 5M12.8 3.8c2 1.8 2 6.6 0 8.4"/></svg>`,
  archive: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12v9H2zM2 4l1.5-2h9L14 4M6 7h4"/></svg>`,
  grid: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z"/></svg>`
};

function homeView() {
  return `
    <div class="hero">
      <h1 class="brand" aria-label="PLANTUNE"><span>PLAN</span><span><em>T</em>UNE</span></h1>
      <p class="hero-q">Where does<br>creation happen?</p>
      <p class="sr-only">${t(
        "뒤의 픽셀 그림은 가뭄을 겪은 토마토. 잎 다섯 장이 측정한 다섯 날이고, 잎의 크기가 그날 광합성의 크기다.",
        "The pixel drawing is the drought tomato: five measured days as five leaves, sized by how hard the leaf worked."
      )}</p>

      ${win({
        cls: "hero-win",
        tabs: [
          `${ICON.leaf} ${t("표본", "Specimen")}`,
          `<a href="#gallery">${ICON.archive} ${t("기록", "Archive")}</a>`
        ],
        active: 0,
        meta: [
          `SPECIMEN<br><b>Solanum lycopersicum</b>`,
          `DATA<br><b>ZENODO 12800065</b>`
        ],
        body: `
          <p class="lede">${t(
            "실험 하나. 연구원이 되어 변수 12개를 정하고, 토마토 한 그루의 14일을 음악으로 옮깁니다. 끝에서 그 곡을 누가 만들었는지 잽니다.",
            "One experiment: turn a tomato's 14 days into music, then measure who made it. You are the researcher; there are 12 variables."
          )}</p>
          <div class="actions">
            <button type="button" class="primary big" id="begin">${t("실험 시작", "Start the experiment")} →</button>
          </div>`,
        foot: `
          <span>${t("변수 12개", "12 VARIABLES")}</span>
          <span>${t("약 4분", "≈ 4 MIN")}</span>
          <a href="#gallery">${t("연구 기록", "ARCHIVE")} ${ICON.grid}</a>`
      })}
    </div>
  `;
}


/* ── 질문 화면 (하나씩) ───────────────── */

function progress() {
  const total = STEPS.length;
  return `
    <ol class="progress" aria-label="${t(`진행 ${state.step + 1} / ${total}`, `Step ${state.step + 1} of ${total}`)}">
      ${STEPS.map((s, i) => `<li class="${i < state.step ? "done" : i === state.step ? "now" : ""}"></li>`).join("")}
    </ol>`;
}

function optionButton({ key, value, label, detail, selected, extra = "", previewable }) {
  return `
    <div class="opt ${selected ? "on" : ""}">
      <button type="button" class="opt-main" data-pick="${key}:${value}" aria-pressed="${selected}">
        <span class="opt-radio" aria-hidden="true"></span>
        <span class="opt-text">
          <strong>${esc(label)}</strong>
          ${detail ? `<span>${esc(detail)}</span>` : ""}
          ${extra}
        </span>
      </button>
      ${previewable ? `
        <button type="button" class="pv" data-preview="${key}:${value}" aria-label="${esc(label)} ${t("들어보기", "listen")}">
          <span aria-hidden="true">♪</span> <span class="pv-label">${t("들어보기", "Listen")}</span>
        </button>` : ""}
    </div>`;
}

function sparkline(group) {
  const pts = PLANT_DATA.groups[group];
  const [min, max] = E.range("photo");
  const x = d => 4 + (d / 14) * 152;
  const y = v => 40 - ((v - min) / (max - min)) * 34;
  return `<svg class="spark" viewBox="0 0 160 44" aria-hidden="true">
    <path d="${pts.map((p, i) => `${i ? "L" : "M"}${x(p.day)},${y(p.photo.mean)}`).join(" ")}"/>
    ${pts.map(p => `<circle cx="${x(p.day)}" cy="${y(p.photo.mean)}" r="2.5"/>`).join("")}
  </svg>`;
}

function flowView() {
  const step = STEPS[state.step];
  const answered = state.answered.has(step.id) || step.kind === "explain";
  let body = "";

  if (step.kind === "vote") {
    body = `<div class="opts">${C.VOTE.map((v, i) => optionButton({
      key: "before", value: i, label: tx(v.label), detail: tx(v.detail), selected: state.before === i
    })).join("")}</div>`;
  }

  if (step.kind === "group") {
    body = `<div class="opts">${Object.keys(C.GROUPS).map(g => optionButton({
      key: "group", value: g, label: tx(C.GROUPS[g].label), detail: tx(C.GROUPS[g].story),
      selected: state.answered.has("group") && state.config.group === g,
      extra: `<span class="spark-wrap">${sparkline(g)}<em>${t("잎이 일하는 힘, 14일", "Leaf work, 14 days")}</em></span>`
    })).join("")}</div>`;
  }

  if (step.kind === "explain") {
    const g = state.config.group;
    const pts = PLANT_DATA.groups[g];
    const d0 = pts[0];
    const d7 = pts.find(p => p.day === 7);
    const d14 = pts.find(p => p.day === 14);
    body = `
      <div class="facts">
        <p class="fact-lede">${esc(tx(C.GROUPS[g].story))}</p>
        <div class="fact-row">
          <div class="fact"><span>${esc(tx(C.TERMS.photo.plain))}</span>
            <strong>${pct(d0.photo.mean, d7.photo.mean)}%</strong>
            <em>${t("7일째, 처음과 비교", "on day 7, vs day 0")}</em></div>
          <div class="fact"><span>${esc(tx(C.TERMS.cond.plain))}</span>
            <strong>${pct(d0.cond.mean, d7.cond.mean)}%</strong>
            <em>${t("7일째, 처음과 비교", "on day 7, vs day 0")}</em></div>
          <div class="fact"><span>${t("14일째 일하는 힘", "Leaf work on day 14")}</span>
            <strong>${pct(d0.photo.mean, d14.photo.mean)}%</strong>
            <em>${t("다시 돌본 뒤", "after care resumed")}</em></div>
        </div>
        ${miniChart("photo", g)}
        ${termCard("photo")}
        ${recordTable(g)}
        <p class="note">${t(
          "점은 실제로 잰 날(D00, 02, 04, 07, 14)의 평균. 그 사이의 날은 재지 않았다. 숫자는 식물의 감정이 아니라 생리 반응이다. 이야기는 마지막에 직접 붙인다.",
          "Dots are averages from the days actually measured (d0, 2, 4, 7, 14); days in between were not measured. The numbers are not feelings. You add the story at the end."
        )}</p>
      </div>`;
  }

  if (step.kind === "choice") {
    const keys = Object.keys(step.options);
    body = `
      ${step.term ? `<div class="explain">${termCard(step.term)}${miniChart(step.term, state.config.group)}</div>` : ""}
      <div class="opts">${keys.map(v => optionButton({
        key: step.id, value: v, label: tx(step.options[v].label), detail: tx(step.options[v].detail),
        selected: state.answered.has(step.id) && state.config[step.id] === v,
        previewable: true
      })).join("")}</div>
      <p class="hint">${t(
        "♪ 지금까지 고른 규칙에서 이 선택만 바꿔 몇 초 들려줍니다.",
        "♪ Listen plays a few seconds with your rules so far and only this choice changed."
      )}</p>`;
  }

  const last = state.step === STEPS.length - 1;
  const chapters = [
    [t("가설·표본", "Hypothesis"), 0, 2],
    [t("변수 · 뼈대", "Variables · frame"), 3, 5],
    [t("변수 · 데이터", "Variables · data"), 6, 9],
    [t("변수 · 악기·해석", "Variables · voice"), 10, 11]
  ];
  const active = chapters.findIndex(([, a, z]) => state.step >= a && state.step <= z);

  return win({
    cls: "flow",
    tabs: chapters.map(([name]) => name),
    active,
    meta: [
      `PROTOCOL<br><b>${String(state.step + 1).padStart(2, "0")} / ${STEPS.length}</b>`,
      `${esc(tx(step.chapter))}<br><b>${esc(tx(C.GROUPS[state.config.group].short))}</b>`
    ],
    body: `
      ${progress()}
      <h2 class="q">${esc(tx(step.question))}</h2>
      ${step.help ? `<p class="q-help">${esc(tx(step.help))}</p>` : ""}
      ${body}`,
    foot: `
      <button type="button" class="secondary" id="prev">← ${state.step ? t("이전", "Back") : t("처음으로", "Home")}</button>
      <button type="button" class="primary" id="next" ${answered ? "" : "disabled"}>
        ${last ? t("실험 결과 보기", "See the result") : t("다음", "Next")} →
      </button>`
  });
}



/* ── 생리학 해설: 그날 식물에게 일어난 일 ── */

const pigTotal = point => point.pigments.reduce((a, b) => a + b, 0);
const level = v => (v < 0.34 ? t("낮음", "low") : v < 0.67 ? t("중간", "mid") : t("높음", "high"));

function measuredAt(group, day) {
  let best = PLANT_DATA.groups[group][0];
  for (const point of PLANT_DATA.groups[group]) if (point.day <= day) best = point;
  return best;
}

function physiology(group, day) {
  const pts = PLANT_DATA.groups[group];
  const d0 = pts[0];
  const d7 = pts.find(p => p.day === 7);
  const d14 = pts.find(p => p.day === 14);
  const p = measuredAt(group, day);
  const measured = PLANT_DATA.days.includes(day);
  const lines = [];

  if (day <= 1) {
    lines.push(t(
      `세 토마토의 출발점은 같다. 잎이 일하는 힘 ${d0.photo.mean.toFixed(2)}, 숨구멍 ${d0.cond.mean.toFixed(3)}, 줄기와 잎의 물 ${(d0.water.mean * 100).toFixed(1)}%.`,
      `All three tomatoes start from the same point: leaf work ${d0.photo.mean.toFixed(2)}, pores ${d0.cond.mean.toFixed(3)}, shoot water ${(d0.water.mean * 100).toFixed(1)}%.`
    ));
    lines.push(tx(C.CAUSE[group]));
  } else if (day <= 7) {
    const condP = pct(d0.cond.mean, p.cond.mean);
    const photoP = pct(d0.photo.mean, p.photo.mean);
    const npqX = p.npq.mean / d0.npq.mean;
    const pigP = pct(pigTotal(d0), pigTotal(p));
    const waterD = (p.water.mean - d0.water.mean) * 100;

    if (group !== "control") lines.push(tx(C.CAUSE[group]));
    if (condP < 90) lines.push(t(
      `숨구멍은 처음의 ${condP}%만 열려 있다. 물은 덜 새지만 이산화탄소도 덜 들어온다.`,
      `The pores are only ${condP}% as open as day 0. Less water escapes, but less carbon dioxide gets in.`
    ));
    else if (condP > 110) lines.push(t(
      `숨구멍이 처음보다 더 열려 있다(${condP}%).`,
      `The pores are more open than on day 0 (${condP}%); air moves freely.`
    ));
    if (photoP < 92) lines.push(t(
      `그래서 광합성은 처음의 ${photoP}%로 줄었다.`,
      `So leaf work (photosynthesis) has fallen to ${photoP}% of day 0.`
    ));
    else if (photoP > 108) lines.push(t(
      `광합성은 처음보다 높다(${photoP}%).`,
      `The leaf is working harder than on day 0 (${photoP}%).`
    ));
    if (npqX > 1.2) lines.push(t(
      `쓰지 못한 빛을 열로 흘려보내는 보호 반응(NPQ)은 처음의 ${npqX.toFixed(1)}배. 빛에 다치지 않으려는 반응이다.`,
      `The safety valve that sheds unused light as heat (NPQ) is ${npqX.toFixed(1)}× stronger than on day 0, protecting the leaf from light damage.`
    ));
    if (pigP < 85) lines.push(t(
      `엽록소 총량은 처음의 ${pigP}%. 잎이 옅어지는 중이다.`,
      `Total leaf pigment (chlorophyll) is ${pigP}% of day 0; the leaf is paling.`
    ));
    if (waterD < -2) lines.push(t(
      `줄기와 잎의 물은 처음보다 ${Math.abs(waterD).toFixed(1)}%p 적다.`,
      `Shoot water is down ${Math.abs(waterD).toFixed(1)} points from day 0.`
    ));
  } else if (group === "control") {
    lines.push(t(
      `평소처럼 돌본 토마토도 14일째 광합성이 ${d14.photo.mean.toFixed(2)}로 내려왔다. 잎이 나이 들며 느려지는 변화다.`,
      `The normally cared-for tomato reaches leaf work ${d14.photo.mean.toFixed(2)} by day 14, as ageing leaves slow down.`
    ));
  } else {
    lines.push(group === "drought"
      ? t("7일째에 다시 물을 받았어요.", "On day 7 the plant was watered again.")
      : t("7일째에 질소를 다시 받았어요.", "On day 7 nitrogen was restored."));
    lines.push(t(
      `숨구멍이 다시 열려 14일째엔 7일째의 ${pct(d7.cond.mean, d14.cond.mean)}%. 광합성도 ${d7.photo.mean.toFixed(2)}에서 ${d14.photo.mean.toFixed(2)}로 돌아왔다.`,
      `The pores reopened to ${pct(d7.cond.mean, d14.cond.mean)}% of their day-7 level, and leaf work came back from ${d7.photo.mean.toFixed(2)} to ${d14.photo.mean.toFixed(2)}.`
    ));
    lines.push(t(
      `NPQ도 ${d7.npq.mean.toFixed(2)}에서 ${d14.npq.mean.toFixed(2)}로 내려왔다. 빛을 다시 광합성에 쓴다는 뜻이다.`,
      `The heat-shedding safety valve (NPQ) eased from ${d7.npq.mean.toFixed(2)} to ${d14.npq.mean.toFixed(2)}: the leaf can put light to work again.`
    ));
    lines.push(t(
      `처음으로 완전히 돌아가지는 않았다. 14일째 광합성은 처음의 ${pct(d0.photo.mean, d14.photo.mean)}%.`,
      `But it doesn't return to where it began: on day 14 leaf work is ${pct(d0.photo.mean, d14.photo.mean)}% of day 0.`
    ));
  }

  if (!measured) {
    const next = PLANT_DATA.days.find(d => d > day);
    lines.push(t(
      `※ ${day}일째는 재지 않은 날이에요. D${String(p.day).padStart(2, "0")}와 D${String(next).padStart(2, "0")} 측정값 사이를 이어서 연주해요.`,
      `※ Day ${day} wasn't measured; the music bridges the D${String(p.day).padStart(2, "0")} and D${String(next).padStart(2, "0")} measurements.`
    ));
  }
  return lines;
}

// 지금 이 순간: 데이터 → 나의 선택 → 소리 (연결 지도)
const midiName = m => ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"][m % 12] + (Math.floor(m / 12) - 1);

function liveRows(config, day) {
  const c = E.normalize(config);
  const score = E.build(c);
  const d = Math.max(0, Math.min(14, day));
  const f = score.frames[d];
  const v = f.values;
  const r = f.raw;
  const base = PLANT_DATA.groups[c.group][0];
  const measured = PLANT_DATA.days.includes(d);
  const inBar = n => n.time >= f.time - 0.1 && n.time < f.time + score.bar - 0.1;
  const barNotes = score.notes.filter(inBar);
  const count = barNotes.filter(n => n.voice === "piano" || n.voice === "lead").length;
  const lead = barNotes.find(n => n.voice === "lead");
  const glass = barNotes.filter(n => n.voice === "glass").length;
  const pad = barNotes.find(n => n.voice === "strings");
  const phase = E.phaseOf(d, c.group);

  // [이름, 데이터 비율(D00 대비), 선택 라벨, 선택 종류, 소리 설명, 소리 미터 0~1]
  const rows = [
    ["photo", r.photo / base.photo.mean, optionLabel("photo", c.photo), "you",
      c.photo === "density" ? t(`마디에 음 ${count}개`, `${count} notes this bar`)
        : t(`선율 ${lead ? midiName(lead.midi) : "—"}`, `melody ${lead ? midiName(lead.midi) : "—"}`),
      c.photo === "density" ? (count - 3) / 7 : (lead ? (lead.midi - 60) / 30 : 0.5)],
    ["cond", r.cond / base.cond.mean, optionLabel("cond", c.cond), "you",
      c.cond === "filter" ? t(`밝기 ${Math.round(v.cond * 100)}%`, `brightness ${Math.round(v.cond * 100)}%`)
        : c.cond === "space" ? t(`숨소리 ${level(v.cond)}`, `breath ${level(v.cond)}`)
        : t(v.cond < 0.4 ? "멀리" : v.cond > 0.7 ? "가까이" : "중간 거리", v.cond < 0.4 ? "far" : v.cond > 0.7 ? "near" : "mid distance"),
      c.cond === "distance" ? 1 - (f.wet - 0.14) / 0.9 : v.cond],
    ["npq", r.npq / base.npq.mean, t("유리음 반짝임", "Glass shimmer"), "author",
      t(`반짝임 ${glass}번`, `${glass} glints`), (glass - 1) / 6],
    ["water", r.water / base.water.mean, optionLabel("water", c.water), c.water === "sustain" ? "you" : "off",
      c.water === "sustain" ? t(`음 길이 ${level(v.water)}`, `note length ${level(v.water)}`) : t("쓰지 않음", "not used"),
      c.water === "sustain" ? v.water : 0],
    ["pigment", r.chl / base.pigments[0], optionLabel("pigment", c.pigment), c.pigment === "on" ? "you" : "off",
      c.pigment === "on" ? t(`현악 ${pad ? pad.midis.length : 4}겹`, `${pad ? pad.midis.length : 4}-note strings`) : t("쓰지 않음", "not used"),
      c.pigment === "on" ? v.chl : 0],
    ["root", r.root / base.root.mean, t("첼로 세기", "Cello loudness"), "author",
      t(`첼로 ${level(v.root)}`, `cello ${level(v.root)}`), v.root]
  ];
  const name = key => key === "pigment" ? t("햇빛을 받는 색소", "Light-catching pigment") : tx(C.TERMS[key].plain);
  const whoLabel = { you: t("나의 선택", "your choice"), author: t("작가 고정", "fixed"), off: t("끔", "off") };

  const storyFx = phase === "stress"
    ? (c.story === "protect" ? t("힘든 시기 → 소리를 작고 멀게", "hard days → smaller, farther")
      : c.story === "pause" ? t("힘든 시기 → 쉼표를 늘림", "hard days → more rests")
      : t("힘든 시기 → 그대로 견딤", "hard days → holds steady"))
    : phase === "recovery"
      ? (c.story === "protect" ? t("회복기 → 천천히 원래 크기로", "recovery → slowly regains size")
        : c.story === "pause" ? t("회복기 → 음이 다시 채워짐", "recovery → notes return")
        : t("회복기 → 더 높은 길로", "recovery → a higher path"))
      : t("처음 → 기준 소리", "start → baseline");

  return `
    <div class="map" data-day="${d}">
      <div class="map-head"><span>${t("데이터", "DATA")} · D${String(d).padStart(2, "0")}${measured ? "" : " ≈"}</span><span>${t("연결", "LINK")}</span><span>${t("지금 소리", "SOUND NOW")}</span></div>
      ${rows.map(([key, ratio, choice, kind, fx, meter]) => {
        const pc = Math.round(ratio * 100);
        return `
        <div class="mrow k-${kind}">
          <div class="m-data">
            <span class="m-name">${esc(name(key))}</span>
            <span class="m-bar" title="D00 = 100%"><i style="width:${Math.min(100, pc / 2)}%"></i><b></b></span>
            <span class="m-pc ${pc > 102 ? "up" : pc < 98 ? "down" : ""}">${measured ? "" : "≈"}${pc}%</span>
          </div>
          <div class="m-link"><span class="m-line"></span><span class="m-chip">${esc(choice)}<small>${whoLabel[kind]}</small></span><span class="m-line"></span></div>
          <div class="m-sound">
            <span class="m-fx">${esc(fx)}</span>
            <span class="m-meter"><i style="width:${Math.round(Math.max(0, Math.min(1, meter)) * 100)}%"></i></span>
          </div>
        </div>`;
      }).join("")}
      <div class="map-global">
        <span><small>${t("속도", "Tempo")}</small>${score.bpm} BPM</span>
        <span><small>${t("화음", "Harmony")} · ${c.harmony === "data" ? t("데이터가 고름", "picked by data") : t("작가의 진행", "author's")}</small>${esc(optionLabel("mode", c.mode))} · ${esc(f.chord)}${c.harmony === "data" ? ` <i class="tension t${Math.min(3, f.stress < 0.12 ? 0 : f.stress < 0.25 ? 1 : f.stress < 0.45 ? 2 : 3)}">${[t("안정", "stable"), t("열림", "open"), t("긴장", "tense"), t("큰 긴장", "very tense")][f.stress < 0.12 ? 0 : f.stress < 0.25 ? 1 : f.stress < 0.45 ? 2 : 3]}</i>` : ""}</span>
        <span><small>${t("주인공 악기", "Lead")}</small>${esc(optionLabel("lead", c.lead))}</span>
        <span class="g-story ph-${phase}"><small>${t("나의 해석", "Your reading")} · ${esc(optionLabel("story", c.story))}</small>${esc(storyFx)}</span>
      </div>
    </div>`;
}

function liveNote(group, day) {
  return `<h4>${t("이 날 토마토에게 일어난 일", "What was happening to the tomato")}</h4>` +
    physiology(group, day).map(l => `<p>${esc(l)}</p>`).join("");
}

function livePanel(config) {
  const g = E.normalize(config).group;
  return `
    <section class="live" aria-label="${t("실시간 해설", "Live commentary")}">
      <div class="live-head">
        <span class="live-tag">● LIVE</span>
        <span id="liveDay">D00 · ${esc(tx(C.PHASES.start.name))}</span>
        <span id="liveEvent">${esc(tx(C.EVENTS[g][0]))}</span>
      </div>
      <div class="live-grid">
        <figure class="scope"><canvas id="scope" aria-hidden="true"></canvas>
          <figcaption>${t("지금 나오는 소리의 파형", "The waveform playing right now")}</figcaption></figure>
        <div class="live-read" id="liveRead">${liveRows(config, 0)}</div>
      </div>
      <div class="live-note" id="liveNote" aria-live="polite">${liveNote(g, 0)}</div>
    </section>`;
}

function updateLive(config, day) {
  const g = E.normalize(config).group;
  if (state.audio && String(state.audio).startsWith("full:")) Notation.markBar(day);
  const d = $("#liveDay");
  if (!d) return;
  d.textContent = `D${String(day).padStart(2, "0")} · ${tx(C.PHASES[E.phaseOf(day, g)].name)}`;
  const ev = C.EVENTS[g][day];
  $("#liveEvent").textContent = ev ? tx(ev) : "";
  $("#liveRead").innerHTML = liveRows(config, day);
  $("#liveNote").innerHTML = liveNote(g, day);
  document.querySelectorAll(".record [data-col]").forEach(el => el.classList.toggle("now", Number(el.dataset.col) === day));
}

// 실시간 파형 (오실로스코프)
let scopeRaf = null;
let scopeData = null;

function drawScope() {
  const canvas = $("#scope");
  if (!canvas) {
    scopeRaf = null;
    return;
  }
  const analyser = E.analyser();
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  g.strokeStyle = "rgba(17,17,17,0.14)";
  g.lineWidth = 1;
  for (let i = 1; i < 8; i++) {
    g.beginPath();
    g.moveTo((W * i) / 8, 0);
    g.lineTo((W * i) / 8, H);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(0, H / 2);
  g.lineTo(W, H / 2);
  g.stroke();

  const playing = analyser && state.audio && state.audio.startsWith("full:");
  let rms = 0;
  g.lineWidth = 3;
  g.strokeStyle = "#111";
  g.beginPath();
  if (playing) {
    if (!scopeData || scopeData.length !== analyser.fftSize) scopeData = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(scopeData);
    for (let i = 0; i < scopeData.length; i++) {
      const x = (i / (scopeData.length - 1)) * (W - 16);
      const y = H / 2 - scopeData[i] * H * 1.8;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
      rms += scopeData[i] * scopeData[i];
    }
    rms = Math.sqrt(rms / scopeData.length);
  } else {
    g.moveTo(0, H / 2);
    g.lineTo(W - 16, H / 2);
  }
  g.stroke();

  const lv = Math.min(1, rms * 5);
  g.fillStyle = "#ff4a1c";
  g.fillRect(W - 10, H - lv * H, 10, lv * H);

  scopeRaf = playing ? requestAnimationFrame(drawScope) : null;
}


/* ── 토마토의 14일 기록 (표) ─────────────── */

/* 픽셀 그림: 10×10 비트맵 아이콘 */
const BITMAPS = {
  photo: [
    "....##....", "...####...", "..######..", ".########.", "##########",
    "##########", ".########.", "..######..", "...####...", "....##...."
  ],
  npq: [
    "#...##...#", ".#..##..#.", "..######..", ".########.", "##########",
    "##########", ".########.", "..######..", ".#..##..#.", "#...##...#"
  ],
  pigment: [
    "......####", "....######", "...#######", "..########", ".#########",
    ".########.", "#########.", "########..", "#.#####...", "#........."
  ],
  water: [
    "....##....", "....##....", "...####...", "..######..", ".########.",
    ".########.", "##########", "##########", ".########.", "..######.."
  ],
  root: [
    "....##....", "....##....", "...####...", "..##..##..", ".#..##..#.",
    "#..#..#..#", "..#.##.#..", ".#..##..#.", "#..#..#..#", "..#....#.."
  ]
};

// 아이콘이 아래에서부터 차오른 만큼 = 처음(D00) 대비 비율
function pixelIcon(kind, ratio, estimated = false) {
  const P = 6;
  const over = ratio > 1.02;
  if (kind === "cond") {
    // 숨구멍: 두 공변세포(초록) 사이의 구멍(검정)이 열린 만큼 넓어집니다
    const open = Math.max(0, Math.min(1.5, ratio));
    const w = Math.round(open * 3);
    const cells = [];
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) {
        const dx = Math.abs(x - 4.5);
        const dy = Math.abs(y - 4.5);
        const inEye = (dx * dx) / 25 + (dy * dy) / 25 <= 1;
        const inHole = dx <= w / 2 && dy <= 3.2 && w > 0;
        if (inHole) cells.push(`<rect x="${x * P}" y="${y * P}" width="${P}" height="${P}" class="px-ink"/>`);
        else if (inEye) cells.push(`<rect x="${x * P}" y="${y * P}" width="${P}" height="${P}" class="px-leaf"/>`);
      }
    }
    return `<svg class="pix ${estimated ? "pix-est" : ""}" viewBox="0 0 60 60" aria-hidden="true">${cells.join("")}</svg>`;
  }
  const map = BITMAPS[kind];
  const filledFrom = 10 - Math.round(Math.max(0, Math.min(1, ratio)) * 10);
  const cells = [];
  map.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== "#") return;
    const cls = y >= filledFrom ? (over && y < 3 ? "px-over" : "px-ink") : "px-empty";
    cells.push(`<rect x="${x * P}" y="${y * P}" width="${P}" height="${P}" class="${cls}"/>`);
  }));
  return `<svg class="pix ${estimated ? "pix-est" : ""}" viewBox="0 0 60 60" aria-hidden="true">${cells.join("")}</svg>`;
}

// 그날의 픽셀 토마토: 잎 크기 = 일하는 힘, 잎 색 = 엽록소, 잎 처짐 = 물
function pixelPlant(point, d0, estimated = false) {
  const P = 5;
  const photo = Math.min(1.2, point.photo.mean / d0.photo.mean);
  const chl = Math.min(1.2, point.pigments[0] / d0.pigments[0]);
  const waterDrop = (d0.water.mean - point.water.mean) * 100;
  const droop = waterDrop > 4.5 ? 2 : waterDrop > 2 ? 1 : 0;
  const pale = Math.max(0, Math.min(1, 1 - chl));
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const leaf = `rgb(${mix([34, 139, 58], [205, 196, 70], Math.min(1, pale * 1.6))})`;
  const len = Math.max(1, Math.round(1 + photo * 4));
  const cells = [];
  const px = (x, y, fill) => cells.push(`<rect x="${x * P}" y="${y * P}" width="${P}" height="${P}" fill="${fill}"/>`);

  for (let y = 3; y < 20; y++) px(8, y, "#1f5a2a");                    // 줄기
  [[15, -1], [11, 1], [7, -1], [4, 1]].forEach(([y, dir], i) => {     // 잎 네 장
    for (let k = 1; k <= len; k++) {
      const yy = y - Math.round(k * 0.35) + (k > len - 2 ? droop : 0);
      px(8 + dir * k, yy, leaf);
      if (k < len) px(8 + dir * k, yy + 1, leaf);
    }
  });
  // 열매 (토마토)
  [[10, 17], [11, 17], [10, 18], [11, 18]].forEach(([x, y]) => px(x, y, "#ff4a1c"));
  px(10, 16, "#1f5a2a");
  return `<svg class="pplant ${estimated ? "pplant-est" : ""}" viewBox="0 0 85 100" aria-hidden="true">${cells.join("")}</svg>`;
}

// 잰 날 사이의 날: 앞뒤 측정일을 직선으로 이어 추정 (음악도 같은 방식으로 이어져요)
function estimateAt(group, day) {
  const pts = PLANT_DATA.groups[group];
  const exact = pts.find(p => p.day === day);
  if (exact) return { point: exact, measured: true };
  let a = pts[0], b = pts[pts.length - 1];
  for (let i = 0; i < pts.length - 1; i++) {
    if (pts[i].day < day && pts[i + 1].day > day) { a = pts[i]; b = pts[i + 1]; break; }
  }
  const k = (day - a.day) / (b.day - a.day);
  const mix = (x, y) => x + (y - x) * k;
  const m = key => ({ mean: mix(a[key].mean, b[key].mean) });
  return {
    measured: false,
    point: {
      day,
      photo: m("photo"), cond: m("cond"), npq: m("npq"), water: m("water"), root: m("root"),
      pigments: a.pigments.map((v, i) => mix(v, b.pigments[i]))
    }
  };
}

const RECORD_ROWS = [
  ["photo", p => p.photo.mean, v => v.toFixed(2), L2("광합성", "Photosynth.")],
  ["cond", p => p.cond.mean, v => v.toFixed(3), L2("숨구멍", "Pores")],
  ["npq", p => p.npq.mean, v => v.toFixed(2), L2("열로 버림", "Heat")],
  ["pigment", p => p.pigments[0], v => String(Math.round(v)), L2("엽록소", "Chlorophyll")],
  ["water", p => p.water.mean, v => (v * 100).toFixed(1) + "%", L2("물", "Water")],
  ["root", p => p.root.mean, v => v.toFixed(3), L2("뿌리 몫", "Roots")]
];
function L2(ko, en) { return { ko, en }; }

function recordTable(group) {
  const pts = PLANT_DATA.groups[group];
  const d0 = pts[0];
  const days = Array.from({ length: 15 }, (_, i) => i);
  const est = days.map(d => estimateAt(group, d));
  const dd = d => "D" + String(d).padStart(2, "0");
  const pcOf = (get, p) => Math.round((get(p) / get(d0)) * 100);
  const trend = pc => (pc > 102 ? "up" : pc < 98 ? "down" : "");

  const head = days.map(d =>
    `<th scope="col" data-col="${d}" class="ph-${E.phaseOf(d, group)} ${est[d].measured ? "m" : "e"}"><button type="button" data-day="${d}" aria-label="${t(`${d}일째 해설 보기`, `Show day ${d}`)}">${dd(d)}</button></th>`
  ).join("");

  const events = days.map(d => {
    const ev = C.EVENTS[group][d];
    return `<td data-col="${d}" class="ev">${ev ? `<span>${esc(tx(ev))}</span>` : ""}</td>`;
  }).join("");

  const plants = days.map(d =>
    `<td data-col="${d}" class="plant-cell ${est[d].measured ? "" : "est"}">${pixelPlant(est[d].point, d0, !est[d].measured)}</td>`
  ).join("");

  const body = RECORD_ROWS.map(([key, get, fmtValue]) => {
    const cells = days.map(d => {
      const { point, measured } = est[d];
      const pc = pcOf(get, point);
      return `<td data-col="${d}" class="val ${measured ? "" : "est"}">
        ${pixelIcon(key, get(point) / get(d0), !measured)}
        <strong class="${trend(pc)}">${measured ? "" : "≈"}${pc}%</strong>
        ${measured ? `<small>${fmtValue(get(point))}</small>` : ""}
      </td>`;
    }).join("");
    const label = key === "pigment" ? t("햇빛을 받는 색소", "Light-catching pigment") : tx(C.TERMS[key].plain);
    const term = key === "pigment"
      ? t("엽록소 a · nmol/cm²", "Chlorophyll a · nmol/cm²")
      : `${tx(C.TERMS[key].term)} · ${C.TERMS[key].unit}`;
    return `<tr><th scope="row"><strong>${esc(label)}</strong><small>${esc(term)}</small></th>${cells}</tr>`;
  }).join("");

  // 휴대폰: 날짜가 한 줄씩 내려가는 목록 (옆으로 밀 필요 없음)
  const legend = RECORD_ROWS.map(([key, , , short]) =>
    `<span>${pixelIcon(key, 1)}<b>${esc(tx(short))}</b></span>`).join("");
  const list = days.map(d => {
    const { point, measured } = est[d];
    const ev = C.EVENTS[group][d];
    return `<li data-col="${d}" class="ph-${E.phaseOf(d, group)} ${measured ? "m" : "est"}">
      <button type="button" data-day="${d}" class="rl-day">
        <b>${dd(d)}</b>
        <span class="rl-tag">${measured ? t("잰 날", "measured") : t("추정", "estimate")}</span>
        ${ev ? `<span class="rl-ev">${esc(tx(ev))}</span>` : ""}
      </button>
      <div class="rl-cells">
        <span class="rl-plant">${pixelPlant(point, d0, !measured)}</span>
        ${RECORD_ROWS.map(([key, get]) => {
          const pc = pcOf(get, point);
          return `<span class="rl-cell">${pixelIcon(key, get(point) / get(d0), !measured)}<strong class="${trend(pc)}">${measured ? "" : "≈"}${pc}</strong></span>`;
        }).join("")}
      </div>
    </li>`;
  }).join("");

  return `
    <section class="record">
      <h3>${t(`${tx(C.GROUPS[group].short)} 토마토의 14일 기록`, `14-day record: ${tx(C.GROUPS[group].short)}`)}</h3>
      <div class="record-key">
        <p>${t(
          "처음 잰 날(D00)이 100%. <b>아이콘이 차오른 만큼</b>이 그날의 양이고, 100%를 넘은 부분은 <span class=\"k-over\">주황</span>.",
          "Day 0 is 100%. <b>How full the icon is</b> shows that day's amount; above 100% the top turns <span class=\"k-over\">orange</span>."
        )}</p>
        <p>${t(
          "맨 위 픽셀 토마토는 그날의 모습. 잎 크기는 광합성, 잎 색은 엽록소, 처진 잎끝은 줄어든 물.",
          "The pixel tomato on top is that day's look: leaf size = leaf work, leaf colour = chlorophyll (paler = yellower), drooping tips = less water."
        )}</p>
        <p class="record-legend-key"><span class="k-m">${t("검정", "Black")}</span> ${t(
          "= 실제로 잰 날(D00·02·04·07·14). ",
          "= measured days (D00, 02, 04, 07, 14). "
        )}<span class="k-e">${t("회색 ≈", "Grey ≈")}</span> ${t(
          "= 앞뒤 측정값을 이어 추정한 날. 음악도 이 값을 따른다. 날짜를 누르면 그날의 설명이 나온다.",
          "= in-between days estimated from the measurements on either side; the music follows the same line. Tap a day to read what happened."
        )}</p>
      </div>
      <div class="record-fit">
        <table>
          <colgroup><col class="c-label">${days.map(() => "<col>").join("")}</colgroup>
          <thead>
            <tr><th scope="col" class="corner">${t("날짜", "Day")}</th>${head}</tr>
            <tr><th scope="row" class="corner">${t("일어난 일", "Event")}</th>${events}</tr>
            <tr><th scope="row" class="corner">${t("토마토 모습", "The tomato")}</th>${plants}</tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="record-list">
        <div class="rl-legend">${legend}</div>
        <ol>${list}</ol>
      </div>
      <div class="live-note record-note" id="recordNote" aria-live="polite"></div>
    </section>`;
}


/* ── 파형: 크기(높이) × 밝기(색) × 날짜 ── */

function brightColor(v) {
  // 어두움(검정) → 밝음(토마토 레드)
  const a = [17, 17, 17];
  const b = [255, 74, 28];
  return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * v)).join(",")})`;
}

function waveform(config, compareOn) {
  const key = configKey(config);
  const r = state.render[key];
  const score = E.build(config);
  const W = 1000;
  const H = 260;
  const total = score.duration + 3;
  const x = s => 40 + (s / total) * 940;
  const mid = 120;

  const bands = [["start", 0, 2], ["stress", 2, 8], ["recovery", 8, 15]].map(([p, a, b]) => `
    <rect x="${x(a * score.bar)}" y="8" width="${x(b * score.bar) - x(a * score.bar)}" height="224" class="ph ph-${p}"/>
    <text x="${x(a * score.bar) + 8}" y="26" class="ph-label">${esc(tx(C.PHASES[p].name))}</text>`).join("");

  const ticks = Array.from({ length: 15 }, (_, d) => `
    <line x1="${x(d * score.bar)}" x2="${x(d * score.bar)}" y1="${mid + 100}" y2="${mid + 108}" class="tick"/>
    ${d % 2 === 0 || d === 7 ? `<text x="${x(d * score.bar)}" y="${mid + 124}" text-anchor="middle" class="tick-label">d${d}</text>` : ""}`).join("");

  let wave = `<text x="500" y="${mid + 4}" text-anchor="middle" class="wave-wait">${t("파형을 그리는 중이에요…", "Drawing the waveform…")}</text>`;
  let ghost = "";

  if (r && r.analysis) {
    const a = r.analysis;
    const brightMax = Math.max(...a.bars.map(b => b.bright));
    const brightMin = Math.min(...a.bars.map(b => b.bright));
    const colW = 940 / a.peaks.length;
    wave = a.peaks.map(([min, max], i) => {
      const s = (i / a.peaks.length) * a.duration;
      const barIndex = Math.min(14, Math.max(0, Math.floor((s - 0.05) / score.bar)));
      const v = (a.bars[barIndex].bright - brightMin) / (brightMax - brightMin || 1);
      const top = mid - max * 95;
      const h = Math.max(1, (max - min) * 95);
      return `<rect x="${(40 + i * colW).toFixed(1)}" y="${top.toFixed(1)}" width="${(colW + 0.3).toFixed(2)}" height="${h.toFixed(1)}" fill="${brightColor(v)}"/>`;
    }).join("");
  }

  if (compareOn) {
    const ck = configKey({ ...config, group: "control" });
    const cr = state.render[ck];
    if (cr && cr.analysis) {
      const p = cr.analysis.peaks;
      const step = 940 / p.length;
      ghost = `<path class="ghost" d="${p.map(([, max], i) => `${i ? "L" : "M"}${(40 + i * step).toFixed(1)},${(mid - max * 95).toFixed(1)}`).join(" ")}"/>`;
    } else {
      ghost = `<text x="970" y="${mid - 100}" text-anchor="end" class="wave-wait">${t("비교할 파형을 그리는 중…", "Drawing comparison…")}</text>`;
    }
  }

  return `
    <figure class="wave">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t(
        "내 악보의 파형. 가로는 시간과 날짜, 높이는 소리의 크기, 색은 소리의 밝기",
        "Waveform of my score. Across: time and days. Height: loudness. Colour: brightness"
      )}">
        ${bands}
        <line x1="40" x2="980" y1="${mid}" y2="${mid}" class="axis"/>
        ${wave}
        ${ghost}
        ${ticks}
        <g id="playhead" transform="translate(-100 0)"><line x1="0" x2="0" y1="8" y2="232"/></g>
      </svg>
      <figcaption>
        <span>${t("높이 = 소리의 크기", "Height = loudness")}</span>
        <span class="grad">${t("색 = 소리의 밝기", "Colour = brightness")} <i></i></span>
        ${compareOn ? `<span><i class="k-ghost"></i>${t("평소처럼 돌본 토마토였다면", "If it had been cared for as usual")}</span>` : ""}
      </figcaption>
    </figure>`;
}

// 데이터 줄: 파형과 같은 가로축에서, 데이터가 어떻게 움직였는지
function dataLanes(config) {
  const c = E.normalize(config);
  const score = E.build(c);
  const total = score.duration + 3;
  const x = s => 40 + (s / total) * 940;
  const lanes = [
    ["photo", optionLabel("photo", c.photo)],
    ["cond", optionLabel("cond", c.cond)],
    ["water", c.water === "fixed" ? t("쓰지 않음", "not used") : optionLabel("water", c.water)]
  ];
  return `
    <div class="lanes">
      ${lanes.map(([key, mapping]) => {
        const path = score.frames.map((f, i) => `${i ? "L" : "M"}${x(f.time + score.bar / 2).toFixed(1)},${(30 - f.values[key] * 24).toFixed(1)}`).join(" ");
        return `
          <div class="lane">
            <p><strong>${esc(tx(C.TERMS[key].plain))}</strong> <span>→ ${esc(mapping)}</span></p>
            <svg viewBox="0 0 1000 34" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>
          </div>`;
      }).join("")}
    </div>`;
}


/* ── 해설: 무엇이 바뀌었고, 무슨 뜻인가 ── */

function explain(config, analysis) {
  const c = E.normalize(config);
  const score = E.build(c);
  const f = score.frames;
  const bars = analysis ? analysis.bars : null;
  const avg = (arr, from, to, fn) => {
    const xs = arr.slice(from, to);
    return xs.reduce((s, v) => s + fn(v), 0) / xs.length;
  };
  const raw = day => f[day].raw;
  const stressDay = 7;

  const blocks = [];

  // 1. 처음
  blocks.push({
    phase: "start",
    lines: [t(
      `처음 이틀은 기준이 되는 소리. ${tx(C.GROUPS[c.group].short)} 토마토는 광합성 ${raw(0).photo.toFixed(2)}, 숨구멍 ${raw(0).cond.toFixed(3)}에서 출발한다.`,
      `The first two days set the baseline. Leaf work starts at ${raw(0).photo.toFixed(2)}, pore opening at ${raw(0).cond.toFixed(3)}.`
    )]
  });

  // 2. 힘든 시기
  const s = [];
  const photoP = pct(raw(0).photo, raw(stressDay).photo);
  const condP = pct(raw(0).cond, raw(stressDay).cond);

  if (bars) {
    const pitch0 = avg(bars, 0, 2, b => b.pitch);
    const pitchS = avg(bars, 5, 8, b => b.pitch);
    const bright0 = avg(bars, 0, 2, b => b.bright);
    const brightS = avg(bars, 5, 8, b => b.bright);
    const loud0 = avg(bars, 0, 2, b => b.loud);
    const loudS = avg(bars, 5, 8, b => b.loud);
    const count0 = avg(bars, 0, 2, b => b.count);
    const countS = avg(bars, 5, 8, b => b.count);
    const dPitch = Math.round(pitchS - pitch0);
    const dBright = Math.round((1 - brightS / bright0) * 100);

    if (c.photo === "density") {
      s.push(t(
        `광합성이 처음의 ${photoP}%로 줄자 마디당 음이 ${count0.toFixed(0)}개에서 ${countS.toFixed(0)}개로 줄고 쉼표가 늘었다.`,
        `As leaf work fell to ${photoP}% of day 0, notes per bar went from ${count0.toFixed(0)} to ${countS.toFixed(0)}, leaving more silence.`
      ));
    } else if (Math.abs(dPitch) >= 1) {
      s.push(t(
        `잎이 일하는 힘이 처음의 ${photoP}%로 줄자, 선율이 평균 ${Math.abs(dPitch)}반음 ${dPitch < 0 ? "내려앉았어요" : "떠올랐어요"}.${c.photo === "invert" ? " 거꾸로 된 높이를 골랐기 때문에 힘든 날 오히려 높아져요." : ""}`,
        `As leaf work fell to ${photoP}% of day 0, the melody moved ${Math.abs(dPitch)} semitones ${dPitch < 0 ? "down" : "up"} on average.${c.photo === "invert" ? " You chose inverted pitch, so hard days rise instead." : ""}`
      ));
    }

    if (c.cond === "filter") {
      s.push(t(
        `7일째 숨구멍은 처음의 ${condP}%. 소리의 밝기가 약 ${Math.max(0, dBright)}% 어두워졌다. 파형 색이 바뀌는 구간이다.`,
        `By day 7 the pores were only ${condP}% as open as on day 0, so the sound grew about ${Math.max(0, dBright)}% darker, where the waveform changes colour.`
      ));
    } else if (c.cond === "space") {
      s.push(t(
        `숨구멍이 처음의 ${condP}%로 닫히자 숨소리도 그만큼 잦아들었다.`,
        `With the pores only ${condP}% as open as day 0, the breath of air in the sound faded with them.`
      ));
    } else {
      s.push(t(
        `숨구멍이 처음의 ${condP}%로 닫히자 소리가 멀어지고 울림이 커졌다.`,
        `With the pores only ${condP}% as open as day 0, the sound moved away and the echo grew.`
      ));
    }

    if (c.story === "protect") {
      s.push(t(
        `'자신을 지키는 중'으로 읽었기 때문에 이 시기는 약 ${Math.max(1, Math.round(loud0 - loudS))}dB 작게 연주된다.`,
        `Because you read it as 'protecting itself', this stretch plays about ${Math.max(1, Math.round(loud0 - loudS))} dB quieter.`
      ));
    } else if (c.story === "pause") {
      s.push(t(
        "'잠시 쉬어 가는 중'으로 읽었기 때문에 이 시기엔 쉼표가 늘어난다.",
        "Because you read it as 'taking a pause', notes thin out and rests fill this stretch."
      ));
    }
  }

  const npqX = raw(stressDay).npq / raw(0).npq;
  if (npqX > 1.1) {
    const glassAt = day => score.notes.filter(n => n.voice === "glass" && n.time >= f[day].time - 0.05 && n.time < f[day].time + score.bar - 0.05).length;
    s.push(t(
      `NPQ가 처음의 ${npqX.toFixed(1)}배로 오르자 높은 유리음이 마디당 ${glassAt(0)}번에서 ${glassAt(stressDay)}번으로 잦아졌다.`,
      `As NPQ (shedding spare light as heat) rose to ${npqX.toFixed(1)}× day 0, the high glass glints went from ${glassAt(0)} to ${glassAt(stressDay)} per bar.`
    ));
  }

  blocks.push({ phase: "stress", lines: s });

  // 3. 회복기
  const r = [];
  const photoR = pct(raw(stressDay).photo, raw(14).photo);
  r.push(c.group === "control" ? t(
    `평소처럼 돌본 토마토도 7일째 이후 광합성이 줄었다(14일째는 7일째의 ${photoR}%). 데이터에 회복이 없으므로 이 곡에도 회복기가 없다.`,
    `Even the cared-for tomato's leaf work eased after day 7 (day 14 is ${photoR}% of day 7). The data says so, so this piece has no separate recovery.`
  ) : t(
    `7일째부터 다시 돌보자 14일째 광합성은 7일째의 ${photoR}%가 되었다.`,
    `After care resumed on day 7, leaf work on day 14 reached ${photoR}% of day 7.`
  ));
  if (c.story === "return") {
    r.push(t(
      "'다른 길로 돌아오는 중'으로 읽었기 때문에 선율은 처음보다 높은 길로 가고 소리도 조금 커진다.",
      "Because you read it as 'coming back another way', the melody climbs a higher path than before and grows a little louder."
    ));
  } else if (c.story === "protect") {
    r.push(t("소리는 원래 크기를 조금씩 되찾는다.", "Recovery doesn't come at once; the sound regains its size gradually."));
  } else {
    r.push(t("비어 있던 자리에 음이 다시 들어온다.", "Notes return to the rests and movement comes back."));
  }
  r.push(t(
    `곡은 ${score.chords[14]}에서 닫히지 않고 끝난다. 회복을 결말로 단정하지 않는 작가의 규칙이다.`,
    `The piece ends open on ${score.chords[14]}. The author's rule: recovery is not declared a happy ending.`
  ));
  blocks.push({ phase: "recovery", lines: r });

  const meaning = c.group === "control" ? t(
    "평소처럼 돌본 토마토도 날마다 조금씩 달라진다. 같은 규칙으로 다른 두 토마토를 들어 보면 스트레스가 소리를 얼마나 바꾸는지 비교할 수 있다.",
    "Even a tomato cared for as usual changes a little every day; those small shifts are this piece's movement. Try the other two plants with the same rules to hear how much stress changes the sound."
  ) : t(
    `소리가 바뀐 것은 식물이 슬퍼서가 아니다. 물과 양분이 모자라 잎이 일을 줄이고 숨구멍을 닫았기 때문이다. 그 변화를 어떻게 들을지('${optionLabel("photo", c.photo)}', '${optionLabel("cond", c.cond)}')는 직접 정했다. 데이터는 토마토의 것이고, 듣는 방식은 만든 사람의 것이다.`,
    `The sound changed not because the plant was sad, but because its leaves really did slow down and close their pores. How to hear it (${optionLabel("photo", c.photo).toLowerCase()}, ${optionLabel("cond", c.cond).toLowerCase()}) was your decision. The data belongs to the tomato; the way of listening belongs to you.`
  );

  return `
    <section class="explain-result">
      <h3>${t("이 곡에서 들리는 것", "What you're hearing")}</h3>
      ${analysis ? "" : `<p class="hint">${t("파형 분석이 끝나면 숫자가 채워져요.", "Numbers appear once the waveform is analysed.")}</p>`}
      <ol class="phases">
        ${blocks.map(b => `
          <li class="phase-${b.phase}">
            <h4>${esc(tx(C.PHASES[b.phase].label))}</h4>
            ${b.lines.map(l => `<p>${esc(l)}</p>`).join("")}
          </li>`).join("")}
      </ol>
      <p class="meaning">${esc(meaning)}</p>
    </section>`;
}


/* ── 결과 화면 ──────────────────────── */

let compareOn = false;

function scorePanel(config, { title, sub, live = false }) {
  const key = configKey(config);
  const r = state.render[key];
  const { duration } = E.timing(config);
  return `
    <div class="score-head">
      <p class="kicker">${sub}</p>
      <h2 class="score-title">${esc(title)}</h2>
    </div>
    <div class="player">
      <button type="button" class="primary big play-main" id="playFull">▶ ${t("듣기", "Play")}</button>
      <span class="ptime" id="ptime">0:00 / ${fmt(duration)}</span>
      <span class="pday" id="pday"></span>
      <label class="vol">${t("음량", "Volume")}
        <input id="volume" type="range" min="-30" max="0" value="-6">
      </label>
    </div>
    ${live ? livePanelControls(config) : ""}
    ${livePanel(config)}
    ${waveform(config, compareOn)}
    ${dataLanes(config)}
    <div class="row-actions">
      ${config.group !== "control" ? `
        <button type="button" class="secondary" id="compare" aria-pressed="${compareOn}">
          ${compareOn ? t("비교 끄기", "Hide comparison") : t("평소처럼 돌본 토마토와 비교하기", "Compare with the tomato cared for as usual")}
        </button>` : ""}
      <button type="button" class="secondary" id="download" ${r && r.buffer ? "" : "disabled"}>${t("음악 파일로 저장", "Save music file")}</button>
    </div>
    ${explain(config, r && r.analysis)}
    ${staffSection(config, title)}
    ${recordTable(E.normalize(config).group)}
  `;
}

/* ── 공동 작곡가 크레딧: 토마토 · 연구원 · 작가 ──
   '누가 무엇을 정하나' 표의 소리 요소 14개를 하나씩 나눠 가져요.
   데이터가 값을 정하고 연결 방법을 연구원이 골랐다면 반씩, 작가가 고정했다면 데이터와 작가가 반씩. */
function creditParts(config) {
  const c = E.normalize(config);
  const D = "tomato", Y = "you", A = "author";
  return [
    [t("선율의 높이", "Melody pitch"), { [D]: 0.5, [Y]: 0.5 }, t("광합성 값 · 연결 방법 선택", "photosynthesis · mapping chosen")],
    [t("선율의 리듬", "Melody rhythm"), { [D]: 0.5, [A]: 0.5 }, t("광합성·스트레스 값 · 리듬 틀은 작가", "photosynthesis & stress · rhythm patterns by the author")],
    [t("밝기·숨소리·거리", "Brightness · breath · distance"), { [D]: 0.5, [Y]: 0.5 }, t("숨구멍 값 · 연결 방법 선택", "pores · mapping chosen")],
    [t("셈여림", "Dynamics"), { [D]: 0.5, [A]: 0.5 }, t("숨구멍 값 · 작가 고정", "pores · fixed by the author")],
    [t("음 길이", "Note length"), c.water === "sustain" ? { [D]: 0.5, [Y]: 0.5 } : { [Y]: 0.5, [A]: 0.5 }, c.water === "sustain" ? t("물 값 · 쓰기로 선택", "water · chosen to use") : t("쓰지 않기로 선택 · 고정 길이", "chosen not to use · fixed length")],
    [t("현악의 두께", "String thickness"), c.pigment === "on" ? { [D]: 0.5, [Y]: 0.5 } : { [Y]: 0.5, [A]: 0.5 }, c.pigment === "on" ? t("엽록소 값 · 쓰기로 선택", "chlorophyll · chosen to use") : t("쓰지 않기로 선택 · 고정 두께", "chosen not to use · fixed thickness")],
    [t("유리음 반짝임", "Glass shimmer"), { [D]: 0.5, [A]: 0.5 }, t("NPQ 값 · 작가 고정", "NPQ · fixed by the author")],
    [t("첼로 세기", "Cello loudness"), { [D]: 0.5, [A]: 0.5 }, t("뿌리 값 · 작가 고정", "roots · fixed by the author")],
    [t("화음 진행", "Chord progression"), c.harmony === "data" ? { [D]: 0.5, [A]: 0.5 } : { [A]: 1 }, c.harmony === "data" ? t("스트레스 값 · 화음 팔레트는 작가", "stress · palettes by the author") : t("작가가 쓴 진행", "the author's progression")],
    [t("화음의 빛깔", "Harmony colour"), { [Y]: 1 }, optionLabel("mode", c.mode)],
    [t("속도", "Tempo"), { [Y]: 1 }, optionLabel("tempo", c.tempo)],
    [t("선율 악기", "Lead instrument"), { [Y]: 1 }, optionLabel("lead", c.lead)],
    [t("곡의 흐름", "Shape of the piece"), { [D]: 0.5, [Y]: 0.5 }, t("구간은 데이터 · 해석은 선택", "sections from data · reading chosen")],
    [t("형식", "Form"), { [A]: 1 }, t("4/4, 하루 = 한 마디, 열린 끝", "4/4, a day per bar, open ending")]
  ];
}

function credits(config) {
  const parts = creditParts(config);
  const sum = { tomato: 0, you: 0, author: 0 };
  parts.forEach(([, share]) => Object.entries(share).forEach(([k, v]) => (sum[k] += v)));
  const total = parts.length;
  const pct = {
    tomato: Math.round((sum.tomato / total) * 100),
    author: Math.round((sum.author / total) * 100)
  };
  pct.you = 100 - pct.tomato - pct.author;
  return { pct, sum, parts };
}

function creditsBlock(config, name, { detail = true } = {}) {
  const c = E.normalize(config);
  const { pct, parts } = credits(c);
  const who = {
    tomato: t(`${tx(C.GROUPS[c.group].short)} 토마토`, `${tx(C.GROUPS[c.group].short)} tomato`),
    you: name || t("연구원", "Researcher"),
    author: t("작가", "Author")
  };
  const COL = { tomato: "var(--tomato)", you: "var(--lime)", author: "var(--ink)" };
  const chip = share => {
    const e = Object.entries(share);
    const bg = e.length === 1 ? COL[e[0][0]] : `linear-gradient(90deg, ${COL[e[0][0]]} 50%, ${COL[e[1][0]]} 50%)`;
    return `<i class="cr-chip" style="background:${bg}" title="${esc(e.map(([k, v]) => `${who[k]} ${v === 1 ? "1" : "½"}`).join(" · "))}"></i>`;
  };
  return `
    <section class="credits" aria-label="${t("공동 작곡가 크레딧", "Co-composer credits")}">
      <p class="cr-line"><b>${t("작곡", "Composed by")}</b>
        <span class="cr-tomato">${esc(who.tomato)} ${pct.tomato}%</span>
        <span class="cr-you">${esc(who.you)} ${pct.you}%</span>
        <span class="cr-author">${esc(who.author)} ${pct.author}%</span>
      </p>
      <div class="cr-bar" role="img" aria-label="${esc(`${who.tomato} ${pct.tomato}%, ${who.you} ${pct.you}%, ${who.author} ${pct.author}%`)}">
        <i class="cr-tomato" style="width:${pct.tomato}%"></i><i class="cr-you" style="width:${pct.you}%"></i><i class="cr-author" style="width:${pct.author}%"></i>
      </div>
      ${detail ? `<details class="cr-detail">
        <summary>${t("어떻게 계산했나요? 소리 요소 14개", "How is this counted? 14 parts of the sound")}</summary>
        <p>${t(
          "소리 요소 하나를 1로 보고 정한 쪽이 나눠 가진다. 데이터가 값을 정하고 연결 방법을 연구원이 골랐으면 반씩, 작가가 고정했으면 데이터와 작가가 반씩, 순수한 선택은 연구원이 전부. 색 칸이 둘로 나뉘면 반씩.",
          "Each part counts as 1, split among whoever decides it. Data value + mapping chosen by you: half each. Fixed by the author: data and author half each. A pure choice is all yours. A split square means half each."
        )}</p>
        <ul>${parts.map(([label, share, how]) => `<li><span>${chip(share)}</span><b>${esc(label)}</b><small>${esc(how)}</small></li>`).join("")}</ul>
      </details>` : ""}
    </section>`;
}

// 음표를 바꾸는 선택 8가지 → 서로 다른 악보 1,944가지 (속도는 빠르기 표시만, 숨구멍 연결은 음표를 바꾸지 않아요)
const FIELD_KEYS = ["group", "mode", "harmony", "photo", "story", "water", "pigment", "lead"];
function fieldIndex(config) {
  const c = E.normalize(config);
  return FIELD_KEYS.reduce((n, k) => n * E.OPTIONS[k].length + E.OPTIONS[k].indexOf(c[k]), 0);
}
function possibleField(config, others = []) {
  const c = E.normalize(config);
  const mine = fieldIndex(c);
  const per = 648, cols = 24, size = 7, gap = 1, cell = size + gap;
  const taken = new Map();
  others.forEach(r => { const i = fieldIndex(r.config || {}); taken.set(i, (taken.get(i) || 0) + 1); });
  const panels = E.OPTIONS.group.map((g, gi) => {
    let rects = "";
    for (let k = 0; k < per; k++) {
      const i = gi * per + k;
      const x = (k % cols) * cell, y = Math.floor(k / cols) * cell;
      const cls = i === mine ? "f-me" : taken.has(i) ? "f-other" : "f-empty";
      rects += `<rect class="${cls}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;
    }
    const w = cols * cell - gap, h = Math.ceil(per / cols) * cell - gap;
    return `<figure class="${g === c.group ? "on" : ""}"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(tx(C.GROUPS[g].short))}">${rects}</svg><figcaption>${esc(tx(C.GROUPS[g].short))}</figcaption></figure>`;
  }).join("");
  const others1 = [...taken.keys()].filter(i => i !== mine).length;
  return `
    <section class="field-1944" aria-label="${t("가능했던 1,944곡", "1,944 possible scores")}">
      <h3>${t("가능했던 1,944곡 중 하나", "One of 1,944 possible scores")}</h3>
      <p class="q-help">${t(
        `음표를 바꾸는 선택 8가지가 만드는 서로 다른 악보는 1,944가지. 칸 하나가 악보 하나다. 주황이 이 곡, 검정은 이 기기에서 다른 연구원이 만든 곡(${others1}곡), 빈칸은 아직 아무도 만들지 않은 곡.`,
        `The 8 choices that change the notes make 1,944 different scores, one per square. Orange is this piece, black are pieces other researchers made on this device (${others1}), empty squares nobody has made yet.`
      )}</p>
      <div class="field-panels">${panels}</div>
    </section>`;
}

/* ── 악보 메모: 나의 선택이 이 악보에 어떻게 담겼나 ── */
function staffMemo(config) {
  const c = E.normalize(config);
  const score = E.build(c);
  const f = score.frames;
  const dd = d => "D" + String(d).padStart(2, "0");
  const stress = f.map((_, d) => E.stressIndex(c.group, d));
  const peak = stress.indexOf(Math.max(...stress));
  const firstStress = Math.max(1, f.findIndex(x => x.phase === "stress"));
  const firstRec = f.findIndex(x => x.phase === "recovery");
  const pcOf = (k, d) => Math.round((f[d].raw[k] / f[0].raw[k]) * 100);
  const dyn = d => Notation.DYN(f[d].meta.dyn);
  const firstDynChange = Math.max(1, f.findIndex((x, d) => d > 0 && dyn(d) !== dyn(d - 1)));
  const pad = d => (score.notes.find(n => n.voice === "strings" && Math.abs(n.time - (f[d].time - 0.2)) < 0.3) || { midis: [] }).midis.length;
  const items = [];
  const marks = {};
  const mark = (bar, voice, n) => { (marks[bar] = marks[bar] || {}); marks[bar][voice] = marks[bar][voice] ? marks[bar][voice] + n : n; };

  items.push({ n: "①", bar: peak, title: t("선율의 리듬 ← 잎이 일하는 힘", "Melody rhythm ← leaf work"),
    text: t(`${dd(0)} 광합성 100% → 음 ${f[0].meta.count}개. ${dd(peak)} ${pcOf("photo", peak)}% → 음 ${f[peak].meta.count}개, 쉼표 ${f[peak].meta.rests}개(힘든 날은 첫 박을 비운다).`,
      `${dd(0)} photosynthesis 100% → ${f[0].meta.count} notes. ${dd(peak)} ${pcOf("photo", peak)}% → ${f[peak].meta.count} notes, ${f[peak].meta.rests} rests (hard days leave the downbeat empty).`) });
  mark(peak, "lead", "①");

  items.push({ n: "②", bar: firstDynChange, title: t(`셈여림 ← 숨구멍 (${optionLabel("cond", c.cond)})`, `Dynamics ← pores (${optionLabel("cond", c.cond)})`),
    text: t(`숨구멍이 열린 만큼 세게. ${dd(0)} ${dyn(0)} → ${dd(peak)} 숨구멍 ${pcOf("cond", peak)}% → ${dyn(peak)}. <는 다음 날 더 열림, >는 더 닫힘.`,
      `Louder as pores open: ${dd(0)} ${dyn(0)} → ${dd(peak)} pores ${pcOf("cond", peak)}% → ${dyn(peak)}. < means more open tomorrow, > more closed.`) });
  mark(firstDynChange, "lead", "②");

  items.push({ n: "③", bar: 2, title: t(`음 길이 ← 물 (${optionLabel("water", c.water)})`, `Note length ← water (${optionLabel("water", c.water)})`),
    text: c.water === "sustain"
      ? t(`음이 다음 음까지 이어진다. 물은 14일 동안 ${Math.min(...f.map((_, d) => pcOf("water", d)))}~100%로 거의 변하지 않아서 길이 차이도 아주 작아요.`, `Notes ring into the next. Water stayed between ${Math.min(...f.map((_, d) => pcOf("water", d)))}% and 100%, so lengths barely change.`)
      : t("물을 쓰지 않아 음을 짧게 끊었고, 남는 자리는 쉼표다.", "Water not used: notes are cut short, the gaps are rests.") });
  mark(2, "piano", "③");

  items.push({ n: "④", bar: peak, title: t(`현악 화음의 두께 ← 엽록소 (${optionLabel("pigment", c.pigment)})`, `String thickness ← chlorophyll (${optionLabel("pigment", c.pigment)})`),
    text: c.pigment === "on"
      ? t(`${dd(0)} ${pad(0)}겹 → ${dd(peak)} 엽록소 ${pcOf("chl", peak)}% → ${pad(peak)}겹. 엽록소가 줄면 화음이 얇아진다.`, `${dd(0)} ${pad(0)} notes → ${dd(peak)} chlorophyll ${pcOf("chl", peak)}% → ${pad(peak)}. Less chlorophyll, thinner chord.`)
      : t("엽록소를 쓰지 않아 현악 화음은 늘 같은 두께다.", "Chlorophyll not used: the strings keep one thickness.") });
  mark(peak, "strings", "④");

  items.push({ n: "⑤", bar: firstStress, title: t(`화음 기호 ← ${optionLabel("harmony", c.harmony)} · ${optionLabel("mode", c.mode)}`, `Chords ← ${optionLabel("harmony", c.harmony)} · ${optionLabel("mode", c.mode)}`),
    text: c.harmony === "data"
      ? t(`스트레스 지수가 오르면 긴장된 화음: ${dd(firstStress)} ${score.chords[firstStress]}, 가장 힘든 ${dd(peak)} ${score.chords[peak]}. 조표는 화음의 빛깔에서 온다.`, `Tension rises with stress: ${dd(firstStress)} ${score.chords[firstStress]}, hardest ${dd(peak)} ${score.chords[peak]}. The key signature comes from the colour.`)
      : t("작가가 쓴 15개의 화음. 조표는 화음의 빛깔에서 온다.", "Follows the author's 15 chords. The key signature comes from the colour.") });
  mark(firstStress, "lead", "⑤");

  items.push({ n: "⑥", bar: 0, title: t(`선율 단 ← 주인공 악기 (${optionLabel("lead", c.lead)})`, `Melody staff ← lead (${optionLabel("lead", c.lead)})`),
    text: c.lead === "strings" ? t("현악기는 이음줄로 음을 잇는다.", "Strings: notes joined by slurs.")
      : c.lead === "glass" ? t("유리는 한 옥타브 위(8va)에서 울린다.", "Glass rings an octave higher (8va).")
      : t("피아노는 음을 하나씩 짚는다.", "Piano: each note struck clearly.") });

  if (firstRec > 0) {
    items.push({ n: "⑦", bar: firstRec, title: t(`회복기 ← 나의 해석 (${optionLabel("story", c.story)})`, `Recovery ← your reading (${optionLabel("story", c.story)})`),
      text: t(`${dd(firstRec)}부터 다시 나아진다. 선율이 머무는 높이와 세기는 고른 해석을 따른다.`, `From ${dd(firstRec)} things improve. Where the melody rests and how loud it grows follow your reading.`) });
    mark(firstRec, "lead", "⑦");
  }
  return { items, marks };
}

/* ── 오선지 악보 ── */
function staffSection(config, title) {
  const memo = staffMemo(config);
  return `
    <section class="staff" id="staff" data-title="${esc(title || "")}">
      <div class="staff-head">
        <h3>${t("오선지 악보", "Sheet music")}</h3>
        <button type="button" class="secondary" id="printStaff">${t("악보 인쇄하기", "Print the score")}</button>
      </div>
      <p class="q-help">${t(
        "한 마디가 하루. 위에서부터 선율, 피아노, 현악, 저음(첼로). 메모 번호는 악보 속 같은 번호를 가리킨다. 재생 중에는 지금 마디에 연두색 띠가 지나간다.",
        "One bar is one day. From the top: melody · piano · strings · bass (cello). Memo numbers (①–⑦) point to the same numbers in the score. During playback a lime band marks the current bar."
      )}</p>
      <ol class="staff-memo" aria-label="${t("이 악보에 담긴 나의 선택", "How your choices appear in this score")}">
        ${memo.items.map(m => `<li><b>${m.n}</b><div><strong>${esc(m.title)}</strong><span>${esc(m.text)}</span></div></li>`).join("")}
      </ol>
      <div class="staff-paper" id="staffPaper" aria-label="${t("오선지 악보", "Sheet music")}"><p class="dim">${t("악보를 그리는 중…", "Drawing the score…")}</p></div>
      <p class="staff-note">${t(
        "악보는 8분음표 단위로 정리했다. 실제 소리에는 미세한 박자 흔들림, 유리음, 숨소리가 더 있다.",
        "Notes are rounded to eighth notes. The audio also has tiny human timing shifts, glass glints and breath that aren't written here."
      )}</p>
    </section>`;
}

let staffKey = null;
async function drawStaff(config) {
  const el = $("#staffPaper");
  if (!el) return;
  const perLine = matchMedia("(max-width: 700px)").matches ? 3 : 5;
  const key = configKey(config) + perLine + lang;
  if (staffKey === key && el.querySelector("svg")) return;
  staffKey = key;
  try {
    const title = ($("#staff") && $("#staff").dataset.title) || "Plantune";
    await Notation.render(el, E.build(E.normalize(config)), { perLine, title, marks: staffMemo(config).marks });
  } catch {
    staffKey = null;
    el.innerHTML = `<p class="dim">${t("악보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.", "Couldn't load the score. Check your connection.")}</p>`;
  }
}

function resultView() {
  const c = state.config;
  return win({
    cls: "result",
    tabs: [
      `<button type="button" data-jump=".score-head">${ICON.sound} ${t("악보", "Score")}</button>`,
      `<button type="button" data-jump=".explain-result">${t("해설", "Notes")}</button>`,
      `<button type="button" data-jump=".credits">${t("크레딧", "Credits")}</button>`,
      `<button type="button" data-jump=".save">${t("가설 검증", "Hypothesis")}</button>`
    ],
    active: 0,
    meta: [
      `SPECIMEN<br><b>${esc(tx(C.GROUPS[c.group].short))}</b>`,
      `RULES<br><b>${esc(optionLabel("mode", c.mode))} · ${esc(optionLabel("lead", c.lead))}</b>`
    ],
    body: `
      ${scorePanel(c, {
        title: storyTitle(c),
        sub: t("실험 결과", "Result"),
        live: true
      })}

      <section class="card">
        <h3>${t("이 곡을 만든 셋", "Who made this piece")}</h3>
        ${creditsBlock(c, state.nickname)}
      </section>

      <section class="card">${possibleField(c, galleryRecordsCache())}</section>

      <section class="card">
        <h3>${t("변수 설정 기록", "Variables set")}</h3>
        ${receipt(c)}
        <button type="button" class="link-btn" id="edit">${t("← 선택 바꾸기", "← Change my choices")}</button>
      </section>

      <section class="card save">
        ${state.saved ? savedBlock() : `
          <h3>${t("가설 검증", "Testing the hypothesis")}</h3>
          <p class="q-help">${t(
            "직접 만들어 본 지금, 창작에서 가장 중요한 건 무엇일까요?",
            "Now that you've made one, what matters most in creating something?"
          )}</p>
          <div class="opts compact">${C.VOTE.map((v, i) => optionButton({
            key: "after", value: i, label: tx(v.label), detail: tx(v.detail), selected: state.after === i
          })).join("")}</div>
          ${state.before !== null && state.after !== null && state.before !== state.after ? `
            <p class="shift">${t(
              `처음엔 '${tx(C.VOTE[state.before].label)}', 지금은 '${tx(C.VOTE[state.after].label)}'. 생각이 옮겨 갔습니다.`,
              `First '${tx(C.VOTE[state.before].label)}', now '${tx(C.VOTE[state.after].label)}'. Your view moved.`
            )}</p>` : ""}
          <label class="field">
            <span>${t("연구원 이름 (별명 가능, 선택)", "Researcher name (nickname ok, optional)")}</span>
            <input id="nickname" maxlength="24" autocomplete="off" value="${esc(state.nickname)}"
              placeholder="${t("연구원 이름으로 표시돼요", "Shown as the researcher")}">
          </label>
          <button type="button" class="primary big" id="save" ${state.after === null ? "disabled" : ""}>
            ${t("연구일지 저장하기", "Save my journal")}
          </button>
          <p class="hint">${t(
            "저장하면 연구일지 링크와 QR이 만들어지고, 이 기기의 갤러리에 올라갑니다. 개인정보는 받지 않습니다.",
            "Saving creates your own page link and QR code and adds it to the gallery. No personal data is collected."
          )}</p>`}
      </section>`
  });
}

function galleryRecordsCache() {
  try { return Store.localRecords(); } catch { return []; }
}

function savedBlock() {
  const s = state.saved;
  return `
    <h3>${t("저장했어요", "Saved")}</h3>
    <p class="q-help">${t(
      "QR을 찍으면 연구일지가 열립니다. 가설과 결론, 14일의 기록, 곡과 악보가 한 장에 담겨 있고, 음악 파일과 PDF로 저장할 수 있습니다.",
      "Scan the QR with your phone to open 'My research journal': hypothesis and conclusion, the 14-day log, the piece and its score in one page, with music download and PDF print."
    )}</p>
    <div class="share">
      <div class="qr" id="qr" aria-label="QR">${qrSvg(s.link)}</div>
      <div>
        <p class="link-box"><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.link.length > 64 ? s.link.slice(0, 61) + "…" : s.link)}</a></p>
        <div class="actions">
          <button type="button" class="secondary" id="copyLink">${t("링크 복사", "Copy link")}</button>
          <a class="secondary as-btn" href="#gallery">${t("갤러리에서 보기", "See it in the gallery")}</a>
          <button type="button" class="primary" id="restart">${t("다음 사람 시작", "Start for the next person")}</button>
        </div>
        ${s.remote ? "" : `<p class="hint">${t(
          "기록은 링크 안에 담겨 있어서 다른 기기에서도 그대로 열립니다.",
          "Not connected to the Google Sheet, so it was saved on this device. The link carries your choices, so it opens on other devices too."
        )}</p>`}
      </div>
    </div>`;
}

function qrSvg(text) {
  try {
    const qr = qrcode(0, "L");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  } catch {
    return `<p class="hint">${t("QR을 만들지 못했습니다. 링크를 복사해 주세요.", "Link too long for a QR. Please copy it.")}</p>`;
  }
}


/* ── 내 페이지 (저장된 악보) ──────────── */

function pageView() {
  const rec = state.record;
  if (!rec) {
    return `<div class="flow"><h2 class="q">${t("악보를 불러오는 중이에요…", "Loading the score…")}</h2></div>`;
  }
  if (rec.missing) {
    return `<div class="flow">
      <h2 class="q">${t("이 악보를 찾을 수 없어요", "This score couldn't be found")}</h2>
      <p class="q-help">${t("링크가 잘렸을 수 있습니다.", "The link may be cut off, or the score was hidden.")}</p>
      <div class="actions"><a class="primary as-btn" href="#">${t("나도 만들어 보기", "Make my own")}</a></div></div>`;
  }
  return journalView(rec);
}

/* ── 나의 연구일지 (QR로 가져가는 페이지) ── */
function journalView(rec) {
  const c = E.normalize(rec.config);
  const g = C.GROUPS[c.group];
  const name = rec.nickname || t("이름 없는 연구원", "Unnamed researcher");
  const cr = credits(c).pct;
  const peakDay = (() => { let best = 0, bi = 0; for (let d = 0; d < 15; d++) { const v = E.stressIndex(c.group, d); if (v > best) { best = v; bi = d; } } return bi; })();
  const photoPeak = Math.round((estimateAt(c.group, peakDay).point.photo.mean / pts0().photo.mean) * 100);
  function pts0() { return PLANT_DATA.groups[c.group][0]; }
  const when = rec.createdAt ? new Date(rec.createdAt) : null;
  const date = when ? when.toLocaleDateString(lang === "ko" ? "ko-KR" : "en-GB", { year: "numeric", month: "long", day: "numeric" }) : "—";
  const code = (rec.id && !String(rec.id).startsWith("l") ? String(rec.id) : Store.encode(rec)).replace(/[^0-9a-z]/gi, "").slice(0, 7).toUpperCase();
  const title = storyTitle(c);
  const r = state.render[configKey(c)];
  const { duration } = E.timing(c);
  const pts = PLANT_DATA.groups[c.group];
  const d0 = pts[0];
  const score = E.build(c);
  const has = v => v !== null && v !== undefined && C.VOTE[v];
  const vote = v => has(v) ? `<b>${esc(tx(C.VOTE[v].label))}</b><span>${esc(tx(C.VOTE[v].detail))}</span>` : `<b>—</b><span>${t("답하지 않음", "Not answered")}</span>`;
  const changed = has(rec.before) && has(rec.after) && rec.before !== rec.after;

  // 14일 관찰 띠
  const strip = Array.from({ length: 15 }, (_, d) => {
    const ph = E.phaseOf(d, c.group);
    const ev = C.EVENTS[c.group][d];
    const measured = PLANT_DATA.days.includes(d);
    return `<li class="ph-${ph} ${measured ? "m" : ""}" title="${esc(tx(C.PHASES[ph].name))}">
      <b>${String(d).padStart(2, "0")}</b>
      <span class="j-chord">${esc(score.chords[d])}</span>
      ${ev ? `<em>${esc(tx(ev))}</em>` : ""}
    </li>`;
  }).join("");

  const specimen = [0, 7, 14].map(d => {
    const { point, measured } = estimateAt(c.group, d);
    return `<figure><div>${pixelPlant(point, d0, !measured)}</div><figcaption>D${String(d).padStart(2, "0")} · ${esc(tx(C.PHASES[E.phaseOf(d, c.group)].name))}</figcaption></figure>`;
  }).join("");

  return `
  <article class="journal" aria-label="${t("나의 연구일지", "My research journal")}">
    <header class="j-head">
      <div class="j-mast"><b>PLANTUNE</b><span>${t("연구일지", "Research journal")} · No. ${esc(code)}</span></div>
      <h1 class="j-title">${esc(title)}</h1>
      <dl class="j-meta">
        <div><dt>${t("연구원", "Researcher")}</dt><dd>${esc(name)}</dd></div>
        <div><dt>${t("날짜", "Date")}</dt><dd>${esc(date)}</dd></div>
        <div><dt>${t("표본", "Specimen")}</dt><dd>${esc(tx(g.short))}</dd></div>
        <div><dt>${t("관찰 기간", "Period")}</dt><dd>${t("14일 · 15마디", "14 days · 15 bars")}</dd></div>
      </dl>
    </header>

    <section class="j-sec j-abstract">
      <h2><span>초록</span>${t("요약", "Abstract")}</h2>
      <p>${t(
        `${tx(g.short)} 토마토의 14일 생리 기록을 12개의 변수로 소리에 옮겼다. 가장 힘든 날(D${String(peakDay).padStart(2, "0")}) 광합성은 처음의 ${photoPeak}%였고, 곡에서는 선율의 음이 줄고 쉼표가 늘었다. 이 곡의 작곡 몫은 토마토 ${cr.tomato}%, 연구원 ${cr.you}%, 작가 ${cr.author}%로 나뉘었다.`,
        `Fourteen days of the ${tx(g.short).toLowerCase()} tomato's physiology were turned into sound through 12 variables. On the hardest day (D${String(peakDay).padStart(2, "0")}) photosynthesis was ${photoPeak}% of day 0; in the piece the melody thinned and rests grew. Composition shares: tomato ${cr.tomato}%, researcher ${cr.you}%, author ${cr.author}%.`
      )}</p>
    </section>

    <section class="j-sec j-question">
      <h2><span>01</span>${t("연구 질문과 가설", "Question and hypothesis")}</h2>
      <p class="j-big">${t("창작은 어디에서 일어날까?", "Where does creation happen?")}</p>
      <div class="j-hyp">
        <div><small>${t("실험 전 · 가설", "Before · hypothesis")}</small>${vote(rec.before)}</div>
        <span class="j-arrow" aria-hidden="true">→</span>
        <div class="${changed ? "changed" : ""}"><small>${t("실험 후 · 결론", "After · conclusion")}</small>${vote(rec.after)}</div>
      </div>
      ${changed ? `<p class="j-note">${t("가설이 기각되었다. 실험 중에 생각이 옮겨 갔다.", "Hypothesis rejected: the view moved during the experiment.")}</p>` : has(rec.before) && has(rec.after) ? `<p class="j-note">${t("가설이 유지되었다.", "Hypothesis held.")}</p>` : ""}
    </section>

    <section class="j-sec">
      <h2><span>02</span>${t("표본", "Specimen")}</h2>
      <p>${esc(tx(g.label))}. ${esc(tx(g.story))}</p>
      <div class="j-specimen">${specimen}</div>
    </section>

    <section class="j-sec">
      <h2><span>03</span>${t("방법 · 변수 설정", "Method · variables")}</h2>
      ${receipt(c)}
    </section>

    <section class="j-sec">
      <h2><span>04</span>${t("결과 · 14일 관찰", "Results · 14 days")}</h2>
      <ol class="j-strip">${strip}</ol>
      <p class="j-legend"><i class="ph-start"></i>${t("처음", "Start")} <i class="ph-stress"></i>${t("힘든 시기", "Hard days")} <i class="ph-recovery"></i>${t("회복기", "Recovery")} · ${t("굵은 날짜 = 실제로 잰 날, 칸 안 글자 = 그날의 화음", "Bold = measured day, text = that day's chord")}</p>
      ${explain(c, r && r.analysis)}
    </section>

    <section class="j-sec">
      <h2><span>05</span>${t("결과 · 곡과 악보", "Results · the piece and its score")}</h2>
      <div class="player">
        <button type="button" class="primary big play-main" id="playFull">▶ ${t("듣기", "Play")}</button>
        <span class="ptime" id="ptime">0:00 / ${fmt(duration)}</span>
        <span class="pday" id="pday"></span>
        <label class="vol">${t("음량", "Volume")}
          <input id="volume" type="range" min="-30" max="0" value="-6">
        </label>
      </div>
      ${livePanel(c)}
      ${waveform(c, false)}
      ${staffSection(c, `${name} · ${title}`)}
    </section>

    <section class="j-sec">
      <h2><span>06</span>${t("고찰 · 창작은 어디에서 일어났나", "Discussion · where creation happened")}</h2>
      ${creditsBlock(c, rec.nickname)}
      <p>${t(
        `가설은 '${has(rec.before) ? tx(C.VOTE[rec.before].label) : "—"}', 검증 뒤 결론은 '${has(rec.after) ? tx(C.VOTE[rec.after].label) : "—"}'.`,
        `Hypothesis '${has(rec.before) ? tx(C.VOTE[rec.before].label) : "—"}', conclusion after testing '${has(rec.after) ? tx(C.VOTE[rec.after].label) : "—"}'.`
      )}</p>
      ${possibleField(c, (() => { try { return Store.localRecords(); } catch { return []; } })())}
    </section>

    <section class="j-sec j-keep">
      <h2><span>07</span>${t("보관", "Keep it")}</h2>
      <div class="actions">
        ${Store.inShelf(rec)
          ? `<a class="secondary big as-btn" href="#mine">${t("담았어요 · 내 악보함 열기", "Kept · Open My scores")}</a>`
          : `<button type="button" class="primary big" id="keepMine">${t("내 악보함에 담기", "Keep in My scores")}</button>`}
        <button type="button" class="secondary big" id="download2" ${r && r.buffer ? "" : "disabled"}>${t("음악 파일로 저장", "Save music file")}</button>
        <button type="button" class="secondary big" id="printJournal">${t("일지 인쇄 · PDF로 저장", "Print · save as PDF")}</button>
      </div>
      <p class="q-help">${t(
        "'내 악보함에 담기'는 이 기기에 링크만 저장합니다. 같은 링크는 언제 열어도 같은 곡을 연주합니다.",
        "'Keep' stores only the link on this device; no name or contact details are collected. The same link always plays the same piece."
      )}</p>
    </section>

    <footer class="j-foot">
      <span>${t("데이터", "Data")}: Van Wittenberghe et al., PHOTOFLUX · Zenodo 12800065</span>
      <a class="as-link" href="#" id="makeOwn">${t("나도 만들어 보기", "Make my own")}</a>
    </footer>
  </article>`;
}


/* ── 내 악보함 (이 기기에 담아 둔 악보) ── */

function mineView() {
  const list = Store.shelf();
  const fmt = iso => (iso ? new Date(iso).toLocaleDateString(lang === "ko" ? "ko-KR" : "en-GB") : "—");
  return win({
    cls: "gallery mine",
    tabs: [`${ICON.archive} ${t("내 악보함", "My scores")}`],
    active: 0,
    meta: [`MY SCORES<br><b>${list.length}</b>`, `${t("저장 위치", "STORED")}<br><b>${t("이 기기", "THIS DEVICE")}</b>`],
    body: `
      <h2 class="q">${t("내 악보함", "My scores")}</h2>
      <p class="q-help">${t(
        "이 기기에 담아 둔 악보. 링크만 보관하며, 같은 링크는 언제나 같은 곡을 연주합니다.",
        "Scores kept on this device. Only the score links are stored, no personal data, and the same link always plays the same music."
      )}</p>
      ${list.length ? `<ul class="shelf">
        ${list.map(r => {
          const c = E.normalize(r.config || {});
          return `<li>
            <a class="shelf-open" href="#${esc(r.key)}">
              <span class="shelf-roll">${miniRoll(c)}</span>
              <b>${esc(r.nickname || t("이름 없는 악보", "Untitled score"))}</b>
              <span class="dim">${esc(tx(C.GROUPS[c.group].short))} · ${esc(fmt(r.createdAt))}</span>
            </a>
            <button type="button" class="secondary" data-unkeep="${esc(r.key)}">${t("빼기", "Remove")}</button>
          </li>`;
        }).join("")}
      </ul>` : `<div class="card"><p>${t(
        "담아 둔 악보가 없습니다. 전시장에서 받은 QR로 연구일지를 열고 '내 악보함에 담기'를 누르세요.",
        "Nothing kept yet. Scan the QR from the exhibition and tap 'Keep in My scores', or make your own."
      )}</p></div>`}
      <div class="actions">
        <a class="primary big as-btn" href="#">${t("새로 만들기", "Make a new one")}</a>
      </div>`
  });
}


/* ── 갤러리 ─────────────────────────── */

let galleryData = null;

function miniRoll(config) {
  const s = E.build(config);
  const total = s.duration;
  const marks = s.notes.filter(n => n.voice === "lead" || n.voice === "piano").map(n =>
    `<rect x="${(n.time / total * 200).toFixed(1)}" y="${(70 - (n.midi - 36) / 60 * 64).toFixed(1)}" width="${n.voice === "lead" ? 4 : 2.5}" height="${n.voice === "lead" ? 3 : 2}" class="${n.voice === "lead" ? "m-lead" : "m-pno"}"/>`
  ).join("");
  return `<svg viewBox="0 0 200 74" aria-hidden="true">${marks}</svg>`;
}

function galleryView() {
  if (!galleryData) {
    return win({ cls: "gallery", tabs: [`${ICON.archive} ${t("기록", "Archive")}`], active: 0,
      body: `<h2 class="q">${t("갤러리", "Gallery")}</h2><p class="q-help">${t("불러오는 중…", "Loading…")}</p>` });
  }
  const { records, remote, stats } = galleryData;
  const max = Math.max(1, ...stats.before, ...stats.after);
  return win({
    cls: "gallery",
    tabs: [`${ICON.archive} ${t("기록", "Archive")}`, t("응답", "Answers")],
    active: 0,
    meta: [`ARCHIVE<br><b>${records.length} ${t("개의 악보", "SCORES")}</b>`, `SOURCE<br><b>${remote ? "GOOGLE SHEET" : t("이 기기", "THIS DEVICE")}</b>`],
    body: `
      <h2 class="q">${t("연구 기록", "Research archive")}</h2>
      <p class="q-help">${t(
        `같은 토마토 세 그루의 기록에서 ${records.length}개의 서로 다른 곡이 나왔습니다.`,
        `${records.length} different pieces from the same tomato records.`
      )}${remote ? "" : " " + t("(이 기기에 저장된 것만 보여요)", "(showing only this device)")}</p>

      <section class="card poll">
        <h3>${t("창작에서 가장 중요한 것: 체험 전과 후", "What matters most in creating: before and after")}</h3>
        ${C.VOTE.map((v, i) => `
          <div class="poll-row">
            <span>${esc(tx(v.label))}</span>
            <div class="poll-bars">
              <i class="b" style="width:${(stats.before[i] / max) * 100}%"></i>
              <i class="a" style="width:${(stats.after[i] / max) * 100}%"></i>
            </div>
            <span class="n">${stats.before[i]} → ${stats.after[i]}</span>
          </div>`).join("")}
        <p class="legend"><span><i class="b"></i>${t("체험 전", "Before")}</span><span><i class="a"></i>${t("체험 후", "After")}</span></p>
      </section>

      ${records.length ? (() => {
        const avg = { tomato: 0, you: 0, author: 0 };
        records.forEach(r => { const p = credits(r.config || {}).pct; avg.tomato += p.tomato; avg.you += p.you; avg.author += p.author; });
        Object.keys(avg).forEach(k => (avg[k] = Math.round(avg[k] / records.length)));
        return `<section class="card">
          <h3>${t("관객들의 곡에서 창작이 일어난 곳", "Where creation happened in visitors' pieces")}</h3>
          <p class="q-help">${t(`저장된 ${records.length}곡의 크레딧 평균.`, `Average credits of ${records.length} saved pieces.`)}</p>
          <div class="credits"><p class="cr-line"><b>${t("평균", "Average")}</b>
            <span class="cr-tomato">${t("토마토", "Tomato")} ${avg.tomato}%</span><span class="cr-you">${t("연구원", "Researchers")} ${avg.you}%</span><span class="cr-author">${t("작가", "Author")} ${avg.author}%</span></p>
            <div class="cr-bar"><i class="cr-tomato" style="width:${avg.tomato}%"></i><i class="cr-you" style="width:${avg.you}%"></i><i class="cr-author" style="width:${avg.author}%"></i></div>
          </div>
        </section>
        <section class="card">${possibleField(records[0].config, records.slice(1)).replace("가능했던 1,944곡 중 하나", "관객들이 만든 곡의 자리").replace("One of 1,944 possible scores", "Where visitors' pieces sit")}</section>`;
      })() : ""}

      ${records.length ? `
        <ul class="cards-grid">
          ${records.map(r => {
            const c = E.normalize(r.config);
            const href = r.id && !String(r.id).startsWith("l") ? "#p=" + encodeURIComponent(r.id) : "#s=" + Store.encode(r);
            return `
              <li><a class="g-card" href="${href}">
                ${miniRoll(c)}
                <strong>${esc(storyTitle(c))}</strong>
                <span>${esc(r.nickname || t("이름 없는 연구원", "A researcher"))}</span>
                <span class="chips">
                  <em>${esc(tx(C.GROUPS[c.group].short))}</em>
                  <em>${esc(optionLabel("mode", c.mode))}</em>
                  <em>${esc(optionLabel("lead", c.lead))}</em>
                </span>
              </a></li>`;
          }).join("")}
        </ul>` : `<p class="empty">${t("저장된 악보가 없습니다.", "No scores yet. Make the first one.")}</p>`}

      <div class="actions">
        <a class="primary big as-btn" href="#" id="makeOwn">${t("나도 만들어 보기", "Make my own")}</a>
        ${remote ? "" : `<button type="button" class="secondary" id="exportLocal">${t("이 기기의 기록 내려받기 (JSON)", "Download this device's records (JSON)")}</button>`}
      </div>`
  });
}

async function loadGallery() {
  const [list, stats] = await Promise.all([Store.list(), Store.stats()]);
  galleryData = { records: list.records, remote: list.remote, stats };
  if (state.view === "gallery") render();
}


/* ── 작곡 규칙 ───────────────────────── */

function showRules() {
  const rows = [
    [t("데이터", "Data"), t(
      "Zenodo 12800065(PHOTOFLUX) 토마토 실험. 빛 세기 PAR 300 조건, 날짜·처리군별 평균. 0일째는 세 그루 공통 기준값.",
      "Tomato experiment, Zenodo 12800065 (PHOTOFLUX). Light level PAR 300; day × treatment means. Day 0 is a shared baseline."
    )],
    [t("시간", "Time"), t(
      "하루가 한 마디, 0일부터 14일까지 15마디. 재지 않은 날은 앞뒤 측정값을 이어 채우며, 그 값은 측정값이 아니다.",
      "One bar per day, 15 bars from day 0 to 14. Unmeasured days are interpolated and are not observations."
    )],
    [t("비교의 기준", "Scale"), t(
      "광합성·숨구멍·NPQ·엽록소는 세 그루, 다섯 날짜 전체의 범위로 맞추고, 물과 뿌리는 처음 대비 비율로 맞춘다. 그래서 식물끼리 소리를 비교할 수 있다.",
      "Values are scaled across all three plants and five days, so plants can be compared by ear."
    )],
    [t("관객이 정하는 것", "Yours to decide"), t(
      "식물, 속도, 화음의 빛깔과 흐름, 데이터 네 가지를 소리로 바꾸는 방법, 선율의 악기, 해석. 조합은 17,496가지.",
      "Plant, pace, harmony, how four kinds of data become sound, the melody's instrument and the reading. 17,496 combinations."
    )],
    [t("작가가 정한 것", "Fixed by the author"), t(
      "4/4박자, 하루 = 한 마디, 화음 구성음만 쓰는 선율, 뿌리 → 첼로, NPQ → 유리음, 열린 화음으로 끝나기. 생성형 AI는 쓰지 않으며, 같은 선택은 언제나 같은 곡이 된다.",
      "4/4 time, one bar per day, chord tones only, root ratio → cello volume, an open final chord. No generative AI; the same choices always make the same piece."
    )],
    [t("사실과 해석", "Fact and metaphor"), t(
      "숫자는 잎의 생리 반응이지 감정이 아니다. 이야기는 관객의 해석이다.",
      "The numbers are leaf physiology, not emotion. The story is the visitor's reading."
    )],
    [t("소리", "Sound"), t(
      "브라우저의 Web Audio로 연주한다. 피아노는 Salamander 그랜드피아노 샘플, 불러오지 못하면 합성 피아노. 현악, 첼로, 유리는 합성음.",
      "Played with the browser's Web Audio. Piano uses Salamander grand piano samples when available, else a built-in synthesized piano. Strings, cello and glass are synthesized."
    )],
    [t("저장", "Saving"), t(
      "별명(선택), 고른 규칙, 체험 전후 응답만 이 기기와 링크에 저장한다. 서버로 보내지 않는다.",
      "Only an optional nickname, the chosen rules and before/after answers are saved. The operator can hide entries."
    )]
  ];

  // 누가 무엇을 정하나: 데이터 / 관객 / 작가 (소니피케이션의 투명성)
  const NONE = `<span class="who-none">—</span>`;
  const who = [
    [t("음높이 · 음표 수", "Pitch · note count"),
      t("광합성(잎이 일하는 힘)", "Photosynthesis (leaf work)"),
      t("높이로 / 거꾸로 된 높이로 / 음표 밀도로", "As pitch / inverted pitch / note density"),
      t("음역 범위", "Pitch range")],
    [t("선율이 오르고 내리는 방향", "Melody going up or down"),
      t("다음 날 광합성이 늘면 오르고, 줄면 내려간다", "Up if tomorrow's photosynthesis rises, down if it falls"),
      t("선율이 머무는 높이 곡선(해석 선택)", "The height curve the melody rests on (your reading)"),
      t("화음 구성음만 사용", "Chord tones only")],
    [t("소리의 밝기 · 숨소리 · 거리", "Brightness · breath · distance"),
      t("기공전도도(숨구멍이 열린 정도)", "Stomatal conductance (how open the pores are)"),
      t("셋 중 하나", "One of the three"),
      NONE],
    [t("음이 끌리는 길이", "How long notes ring"),
      t("줄기와 잎의 물 (처음 대비 비율이라 작은 변화는 작게 들린다)", "Water in stems and leaves (ratio to day 0: small changes sound small)"),
      t("쓰기 / 쓰지 않기", "Use / don't use"),
      t("쓰지 않으면 고정 길이", "Fixed length if unused")],
    [t("현악 화음의 두께 · 따뜻함", "Thickness and warmth of the strings"),
      t("엽록소 a (햇빛을 받는 색소)", "Chlorophyll a (light-catching pigment)"),
      t("쓰기 / 쓰지 않기", "Use / don't use"),
      NONE],
    [t("높은 유리음의 반짝임", "High glass shimmer"),
      t("NPQ (남는 빛을 열로 버리는 힘): 클수록 촘촘하고 떨리게", "NPQ (shedding spare light as heat): higher means denser, trembling"),
      NONE,
      t("이 연결은 작가 고정", "This link is fixed by the author")],
    [t("첼로의 세기", "Cello loudness"),
      t("뿌리에 쓴 몫 (처음 대비 비율)", "Share invested in roots (ratio to day 0)"),
      NONE,
      t("이 연결은 작가 고정", "This link is fixed by the author")],
    [t("속도", "Tempo"), NONE, t("60 / 72 / 86 BPM", "60 / 72 / 86 BPM"), NONE],
    [t("화음 진행", "Chord progression"),
      t("'데이터'를 고르면 스트레스 지수가 화음의 긴장도를 고른다 (0.12 미만 안정, 0.25 미만 열림, 0.45 미만 긴장, 그 이상 큰 긴장, 회복기엔 해결). 은유적 연결.", "With 'data': the stress index picks chord tension (<0.12 stable · <0.25 open · <0.45 tense · above, very tense; recovery resolves). A metaphorical link."),
      t("빛깔 3가지, 흐름(데이터 / 작가). 듣는 중에도 바꿀 수 있다", "Colour (3) · source (data / author), changeable while listening"),
      t("빛깔마다 긴장도별 화음 팔레트와 15개 진행을 작가가 씀, 첫 화음과 열린 끝 화음", "Per colour: chord palettes by tension and a 15-chord progression, the first chord and the open ending")],
    [t("주인공 악기", "Lead voice"), NONE, t("피아노 / 현악기 / 유리", "Piano / strings / glass"), NONE],
    [t("세기의 큰 흐름", "Overall dynamics"),
      t("힘든 시기 · 회복기 구간: 스트레스 지수(광합성 감소, NPQ 증가, 숨구멍 닫힘 중 가장 큰 값)가 0.25를 넘는 날이 '힘든 시기', 그 뒤 다시 나아지는 날이 '회복기'", "Hard / recovery sections: days whose stress index (largest of photosynthesis drop, NPQ rise, pore closing) exceeds 0.25 are 'hard'; later improving days are 'recovery'"),
      t("해석(지키는 중 / 쉬어 가는 중 / 돌아오는 중)", "Your reading (protecting / pausing / returning)"),
      t("구간마다 얼마나 바꿀지", "How strongly each section changes")],
    [t("재지 않은 날", "Unmeasured days"),
      t("앞뒤 측정값을 직선으로 이은 추정값", "Straight-line estimate between measured days"),
      NONE, NONE],
    [t("주의", "Caveat"),
      t("물과 뿌리는 측정이 4번뿐이고, 광합성과 숨구멍은 같은 날에도 개체 차이가 크다. 작은 소리 차이를 큰 의미로 읽지 않기를.", "Water and roots have only 4 samples, and photosynthesis and pores vary a lot between plants on the same day. Don't read small sound differences as big ones."),
      NONE, NONE]
  ];

  $("#rulesContent").innerHTML = `
    <section class="who">
      <h3>${t("누가 무엇을 정하나", "Who decides what")}</h3>
      <p>${t(
        "소리의 각 요소가 데이터에서 오는지, 관객이 고르는지, 작가가 정했는지. 같은 선택이면 언제나 같은 소리가 난다.",
        "Each part of the sound, split by where it comes from: the data, your choice, or the author. Given the same choices, the data column always produces the same sound."
      )}</p>
      <div class="who-scroll">
        <table>
          <thead><tr>
            <th scope="col">${t("소리", "Sound")}</th>
            <th scope="col" class="w-data">${t("데이터가 정함", "Set by the data")}</th>
            <th scope="col" class="w-you">${t("관객이 고름", "Chosen by you")}</th>
            <th scope="col" class="w-author">${t("작가가 정함", "Set by the author")}</th>
          </tr></thead>
          <tbody>${who.map(([k, d, y, a]) => `<tr><th scope="row">${k}</th><td>${d}</td><td>${y}</td><td>${a}</td></tr>`).join("")}</tbody>
        </table>
      </div>
    </section>
    <dl class="rules">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
    <p class="hint">
      <a href="${PLANT_DATA.source}" target="_blank" rel="noopener">Van Wittenberghe et al., PHOTOFLUX · Zenodo 12800065</a> · doi:10.1111/nph.20253<br>
      Salamander Grand Piano — Alexander Holm, CC BY 3.0 · ${t("서체", "Fonts")}: Unbounded, Black Han Sans, IBM Plex Sans KR, IBM Plex Mono (OFL)
    </p>`;
  $("#rules").showModal();
}


/* ── 그리기와 연결 ───────────────────── */

function render() {
  document.documentElement.lang = lang;
  $("#langBtn").textContent = lang === "ko" ? "EN" : "한국어";
  $("#rulesBtn").textContent = t("작곡 규칙", "Rules");
  $("#galleryLink").textContent = t("연구 기록", "Archive");
  if ($("#mineLink")) $("#mineLink").textContent = t("내 악보함", "My scores");
  $("#footnote").textContent = t("생리 반응은 토마토의 것, 해석은 만든 사람의 것.", "From physiological fact to your interpretation.");

  const views = { home: homeView, flow: flowView, result: resultView, page: pageView, gallery: galleryView, mine: mineView };
  app.dataset.view = state.view;
  app.innerHTML = views[state.view]();
  bind();
  if ($("#staffPaper")) drawStaff(currentScoreConfig());
  if ($("#scope")) requestAnimationFrame(drawScope);
  Visuals.setScene(state.view);
  const shown = state.view === "page" && state.record && state.record.config ? E.normalize(state.record.config).group
    : state.view === "home" ? "drought" : state.config.group;
  Visuals.setGroup(shown);
}

function go(view, options = {}) {
  stopAudio();
  state.view = view;
  if (options.hash !== undefined && location.hash !== options.hash) {
    history.pushState(null, "", options.hash || location.pathname + location.search);
  }
  render();
  window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  const heading = app.querySelector("h1, h2");
  if (heading && view !== "home") {
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }
}

function startResult(config) {
  ensureRender(config).then(() => {
    if (["result", "page"].includes(state.view)) refreshScore(config);
  }).catch(error => console.error(error));
}

// 재생을 끊지 않고 파형·해설만 다시 그리기
function refreshScore(config) {
  const wave = app.querySelector(".wave");
  const ex = app.querySelector(".explain-result");
  if (wave) wave.outerHTML = waveform(config, compareOn);
  if (ex) ex.outerHTML = explain(config, state.render[configKey(config)]?.analysis);
  if (state.render[configKey(config)]?.buffer) {
    ["#download", "#download2"].forEach(sel => { const b = $(sel); if (b) b.disabled = false; });
  }
}

matchMedia("(max-width: 700px)").addEventListener("change", () => { if ($("#staffPaper")) drawStaff(currentScoreConfig()); });

function doPrintStaff() {
    const paper = $("#staffPaper svg");
    if (!paper) return;
    const c = E.normalize(currentScoreConfig());
    const sheet = document.createElement("div");
    sheet.id = "printSheet";
    const who = state.view === "page" && state.record ? state.record.nickname : state.nickname;
    sheet.innerHTML = `
      <header><b>PLANTUNE</b><span>${esc(who ? t(`${who}님의 악보`, `${who}'s score`) : t("나의 악보", "My score"))} · ${new Date().toLocaleDateString(lang === "ko" ? "ko-KR" : "en-GB")}</span></header>
      <p class="ps-sub">${esc(tx(C.GROUPS[c.group].short))} · ${esc(optionLabel("photo", c.photo))} · ${esc(optionLabel("cond", c.cond))} · ${esc(optionLabel("mode", c.mode))} · ${esc(optionLabel("lead", c.lead))} · ${esc(optionLabel("story", c.story))}</p>`;
    const clone = paper.cloneNode(true);
    clone.querySelectorAll(".now-band").forEach(n => n.remove());
    clone.querySelectorAll(".now-bar").forEach(n => n.classList.remove("now-bar"));
    clone.removeAttribute("style");          // abcjs 반응형 svg는 absolute라 인쇄 흐름에서 빼요
    clone.removeAttribute("height");
    clone.setAttribute("width", "100%");
    sheet.appendChild(clone);
    const foot = document.createElement("footer");
    foot.textContent = t("한 마디 = 하루 · 데이터: Van Wittenberghe et al., PHOTOFLUX (Zenodo 12800065)", "One bar = one day · Data: Van Wittenberghe et al., PHOTOFLUX (Zenodo 12800065)");
    sheet.appendChild(foot);
    document.body.appendChild(sheet);
    document.body.classList.add("print-staff");
    const done = () => { document.body.classList.remove("print-staff"); sheet.remove(); removeEventListener("afterprint", done); };
    addEventListener("afterprint", done);
    window.print();
    setTimeout(done, 1500);
  }

function currentScoreConfig() {
  return state.view === "page" && state.record ? E.normalize(state.record.config) : state.config;
}

function onClick(selector, handler) {
  app.querySelectorAll(selector).forEach(el => el.addEventListener("click", handler));
}

function bind() {
  onClick("#begin", async event => {
    event.currentTarget.disabled = true;
    await Visuals.scatter();
    state.step = 0;
    go("flow", { hash: "" });
  });

  onClick("[data-pick]", event => {
    const [key, value] = event.currentTarget.dataset.pick.split(":");
    if (key === "before") state.before = Number(value);
    else if (key === "after") state.after = Number(value);
    else state.config[key] = value;
    if (key === "group") Visuals.setGroup(value);
    state.answered.add(key === "after" ? "after" : STEPS[state.step]?.id || key);

    // 다시 그리되 재생 중인 미리듣기는 유지
    app.querySelectorAll(`[data-pick^="${key}:"]`).forEach(el => {
      const on = el === event.currentTarget;
      el.setAttribute("aria-pressed", on);
      el.closest(".opt").classList.toggle("on", on);
    });
    const next = $("#next");
    if (next) next.disabled = false;
    const save = $("#save");
    if (save && key === "after") {
      save.disabled = false;
      if (state.before !== null && state.before !== state.after) render();
    }
  });

  onClick("[data-preview]", event => {
    const [key, value] = event.currentTarget.dataset.preview.split(":");
    resetPreviewLabels();
    preview(key, value, event.currentTarget);
  });

  onClick("#prev", () => {
    if (state.step === 0) go("home");
    else {
      state.step--;
      go("flow");
    }
  });

  onClick("#next", () => {
    if (state.step < STEPS.length - 1) {
      state.step++;
      go("flow");
      // 마지막 질문 즈음 미리 파형 준비
      if (state.step >= STEPS.length - 2) E.warm();
    } else {
      state.saved = null;
      go("result");
      startResult(state.config);
    }
  });

  onClick("#playFull", () => playFull(currentScoreConfig()));

  onClick("[data-live]", event => {
    const b = event.currentTarget;
    if (b.getAttribute("aria-pressed") === "true") return;
    changeLive(b.dataset.live, b.dataset.value);
  });

  onClick(".record [data-day]", event => {
    const day = Number(event.currentTarget.dataset.day);
    const config = state.view === "flow" ? state.config : currentScoreConfig();
    if ($("#liveNote")) {
      updateLive(config, day);
      if (!state.audio) $(".live").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    } else {
      document.querySelectorAll(".record [data-col]").forEach(el => el.classList.toggle("now", Number(el.dataset.col) === day));
      const box = $("#recordNote");
      if (box) box.innerHTML = liveNote(E.normalize(config).group, day);
    }
  });

  onClick("[data-jump]", event => {
    const target = app.querySelector(event.currentTarget.dataset.jump);
    if (target) target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  });

  onClick("#compare", () => {
    compareOn = !compareOn;
    const config = currentScoreConfig();
    const button = $("#compare");
    button.setAttribute("aria-pressed", compareOn);
    button.textContent = compareOn
      ? t("비교 끄기", "Hide comparison")
      : t("평소처럼 돌본 토마토와 비교하기", "Compare with the tomato cared for as usual");
    refreshScore(config);
    if (compareOn) {
      ensureRender({ ...config, group: "control" }).then(() => refreshScore(config));
    }
  });

  onClick("#printJournal", () => {
    document.body.classList.add("print-journal");
    const done = () => { document.body.classList.remove("print-journal"); removeEventListener("afterprint", done); };
    addEventListener("afterprint", done);
    window.print();
    setTimeout(done, 1500);
  });

  onClick("#printStaff", doPrintStaff);

  onClick("#keepMine", () => {
    if (!state.record) return;
    Store.keep(state.record);
    render();
    toast(t("내 악보함에 담았어요.", "Kept in My scores."));
  });

  onClick("[data-unkeep]", event => {
    Store.unkeep(event.currentTarget.dataset.unkeep);
    render();
  });

  onClick("#download, #download2", async () => {
    const config = currentScoreConfig();
    const r = state.render[configKey(config)];
    if (!r || !r.buffer) return;
    const who = (state.view === "page" && state.record && state.record.nickname) || state.nickname || "";
    const safe = who.replace(/[^0-9A-Za-z가-힣 _-]/g, "").trim().replace(/\s+/g, "-");
    const result = await saveMusic(E.wav(r.buffer), "plantune" + (safe ? "-" + safe : "") + ".wav");
    if (result !== "cancelled") toast(t("음악 파일을 저장했어요.", "Music file saved."));
  });

  onClick("#edit", () => {
    state.step = 3;
    go("flow");
  });

  onClick("#save", async event => {
    if (busy || state.after === null) return;
    busy = true;
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = t("저장하는 중…", "Saving…");
    state.nickname = ($("#nickname")?.value || "").trim().slice(0, 24);
    try {
      state.saved = await Store.save({
        nickname: state.nickname,
        lang,
        config: E.normalize(state.config),
        before: state.before,
        after: state.after,
        version: 3
      });
      galleryData = null;
      render();
      toast(t("내 악보를 저장했어요.", "Your score is saved."));
    } catch (error) {
      console.error(error);
      button.disabled = false;
      button.textContent = t("내 악보 저장하기", "Save my score");
      toast(t("저장하지 못했어요. 다시 눌러 주세요.", "Couldn't save. Please try again."));
    } finally {
      busy = false;
    }
  });

  onClick("#copyLink", async () => {
    try {
      await navigator.clipboard.writeText(state.saved.link);
      toast(t("링크를 복사했어요.", "Link copied."));
    } catch {
      toast(t("복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요.", "Couldn't copy. Long-press the link instead."));
    }
  });

  onClick("#restart", () => {
    state.step = 0;
    state.answered = new Set();
    state.before = null;
    state.after = null;
    state.config = { ...E.DEFAULTS };
    state.nickname = "";
    state.saved = null;
    compareOn = false;
    go("home", { hash: "" });
  });

  onClick("#makeOwn", event => {
    event.preventDefault();
    state.step = 0;
    state.answered = new Set();
    state.config = { ...E.DEFAULTS };
    state.saved = null;
    go("home", { hash: "" });
  });

  onClick("#exportLocal", () => {
    saveFile(new Blob([JSON.stringify(Store.exportLocal(), null, 2)], { type: "application/json" }), "plantune-records.json");
  });

  const volume = $("#volume");
  if (volume) volume.addEventListener("input", e => E.setVolume(Number(e.target.value)));

  const nickname = $("#nickname");
  if (nickname) nickname.addEventListener("input", e => (state.nickname = e.target.value));
}


/* ── 주소에 따라 화면 열기 ───────────── */

async function route() {
  const hash = location.hash.slice(1);

  if (hash === "gallery") {
    state.view = "gallery";
    galleryData = null;
    render();
    loadGallery();
    return;
  }

  if (hash === "mine") {
    state.view = "mine";
    render();
    return;
  }

  if (hash.startsWith("p=") || hash.startsWith("s=")) {
    state.view = "page";
    state.record = null;
    compareOn = false;
    render();
    try {
      state.record = hash.startsWith("s=")
        ? Store.decode(hash.slice(2))
        : (await Store.get(decodeURIComponent(hash.slice(2)))) || { missing: true };
      if (!state.record.missing && hash.startsWith("p=")) state.record.id = state.record.id || decodeURIComponent(hash.slice(2));
    } catch {
      state.record = { missing: true };
    }
    render();
    if (!state.record.missing) startResult(E.normalize(state.record.config));
    return;
  }

  if (["gallery", "page", "mine"].includes(state.view)) {
    state.view = "home";
  }
  render();
}

window.addEventListener("hashchange", () => {
  stopAudio();
  route();
});

$("#langBtn").addEventListener("click", () => {
  lang = lang === "ko" ? "en" : "ko";
  writeLocal("living-lang", lang);
  const playingKey = state.audio;
  render();
  if (playingKey && playingKey.startsWith("full:")) {
    document.querySelectorAll(".play-main").forEach(el => (el.textContent = "■ " + t("멈추기", "Stop")));
  }
});

$("#rulesBtn").addEventListener("click", showRules);
$("#closeRules").addEventListener("click", () => $("#rules").close());
window.addEventListener("pagehide", stopAudio);

Visuals.init();
route();
setTimeout(() => E.warm(), 800);
