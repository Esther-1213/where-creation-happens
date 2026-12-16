/*
 * 저장소: 구글 시트(Apps Script)에 응답과 '내 페이지'를 저장합니다.
 * 주소가 없거나 연결이 안 되면 이 브라우저에 저장하고,
 * 나중에 연결되면 밀린 기록을 다시 보냅니다.
 */

window.Store = (() => {
  "use strict";

  const LOCAL_KEY = "living-score-records-v3";
  const PENDING_KEY = "living-score-pending-v3";

  const endpoint = () => (window.SITE_CONFIG && SITE_CONFIG.sheetEndpoint) || "";

  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 저장 공간 없음: 무시 */
    }
  }

  function localId() {
    return "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  // 레코드를 링크에 담기 (서버 없이도 다른 기기에서 열 수 있게)
  // v2 짧은 코드: 음악을 다시 만드는 데 필요한 것만 담아 QR이 단순해져요.
  //   "2" + 선택(3자) + 전후응답(1자) + 언어(1자) + 만든 시각(분, 36진수) [+ "~" + 별명]
  // 같은 선택 → 같은 악보(결정적 작곡)라서 이 코드만으로 음악이 그대로 다시 나와요.
  const KEYS2 = ["group", "tempo", "mode", "lead", "photo", "cond", "water", "pigment", "story"];
  const KEYS = [...KEYS2, "harmony"];  // v3: 화음의 흐름 추가
  const opts = () => window.ScoreEngine.OPTIONS;

  function b64u(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    bytes.forEach(x => (bin += String.fromCharCode(x)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64u(text) {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
  }

  function encode(record) {
    const o = opts();
    const c = record.config || {};
    let n = 0;
    for (const k of KEYS) {
      const i = Math.max(0, o[k].indexOf(c[k]));
      n = n * 3 + i;
    }
    const vote = v => (Number.isInteger(v) && v >= 0 && v < 4 ? v : 4);
    const ba = vote(record.before) * 5 + vote(record.after);
    const minutes = Math.floor(new Date(record.createdAt || Date.now()).getTime() / 60000);
    const name = String(record.nickname || "").trim().slice(0, 12);
    return "3" + n.toString(36).padStart(4, "0") + ba.toString(36) +
      (record.lang === "en" ? "e" : "k") + minutes.toString(36) +
      (name ? "~" + b64u(name) : "");
  }

  function decode(text) {
    if (text[0] === "2" || text[0] === "3") {
      const v3 = text[0] === "3";
      const keys = v3 ? KEYS : KEYS2;
      const w = v3 ? 4 : 3;                 // 선택 칸 글자 수
      const [head, nick] = text.split("~");
      const o = opts();
      let n = parseInt(head.slice(1, 1 + w), 36);
      const config = {};
      for (let i = keys.length - 1; i >= 0; i--) {
        config[keys[i]] = o[keys[i]][n % 3] || o[keys[i]][0];
        n = Math.floor(n / 3);
      }
      if (!v3) config.harmony = "author";   // v2 링크는 그때처럼 작가의 진행으로
      const ba = parseInt(head[1 + w], 36);
      const v = x => (x < 4 ? x : null);
      const minutes = parseInt(head.slice(3 + w), 36);
      return {
        id: null,
        code: text,
        nickname: nick ? unb64u(nick).slice(0, 24) : "",
        config,
        before: v(Math.floor(ba / 5)),
        after: v(ba % 5),
        createdAt: Number.isFinite(minutes) ? new Date(minutes * 60000).toISOString() : null,
        lang: head[2 + w] === "e" ? "en" : "ko"
      };
    }
    // 예전 긴 링크도 계속 열리게
    const o = JSON.parse(unb64u(text));
    return {
      id: null,
      code: text,
      nickname: String(o.n || "").slice(0, 24),
      config: o.c || {},
      before: Number.isInteger(o.b) ? o.b : null,
      after: Number.isInteger(o.a) ? o.a : null,
      createdAt: o.t || null,
      lang: o.l || "ko"
    };
  }

  async function request(params, body) {
    const url = new URL(endpoint());
    Object.entries(params || {}).forEach(([k, v]) => url.searchParams.set(k, v));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);

    try {
      const response = await fetch(url, body
        ? {
            method: "POST",
            // text/plain: 브라우저 사전 요청(CORS preflight) 없이 Apps Script로 보냄
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify(body),
            signal: controller.signal
          }
        : { signal: controller.signal });
      const data = await response.json();
      if (!data.ok) throw new Error(data.error || "request failed");
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function flushPending() {
    if (!endpoint()) return;
    const pending = read(PENDING_KEY);
    if (!pending.length) return;
    const left = [];
    for (const record of pending) {
      try {
        await request(null, { action: "save", record });
      } catch {
        left.push(record);
      }
    }
    write(PENDING_KEY, left);
  }

  // 저장 → { id, link, remote }
  async function save(record) {
    const full = { ...record, createdAt: new Date().toISOString() };

    if (endpoint()) {
      try {
        const data = await request(null, { action: "save", record: full });
        const saved = { ...full, id: data.id };
        write(LOCAL_KEY, [saved, ...read(LOCAL_KEY)].slice(0, 200));
        return { id: data.id, link: pageLink({ id: data.id }), remote: true, record: saved };
      } catch (error) {
        console.warn("Sheet save failed; kept on this device.", error);
        write(PENDING_KEY, [...read(PENDING_KEY), full]);
      }
    }

    const saved = { ...full, id: localId() };
    write(LOCAL_KEY, [saved, ...read(LOCAL_KEY)].slice(0, 200));
    return { id: saved.id, link: pageLink({ record: saved }), remote: false, record: saved };
  }

  function pageLink({ id, record }) {
    const url = new URL(location.origin + location.pathname.replace(/index\.html$/, ""));
    url.hash = id && !id.startsWith("l") ? "p=" + id : "s=" + encode(record);
    return url.toString();
  }

  async function get(id) {
    if (id.startsWith("l")) {
      return read(LOCAL_KEY).find(r => r.id === id) || null;
    }
    const local = read(LOCAL_KEY).find(r => r.id === id);
    if (!endpoint()) return local || null;
    try {
      const data = await request({ action: "get", id });
      return data.record;
    } catch {
      return local || null;
    }
  }

  async function list() {
    const local = read(LOCAL_KEY);
    if (!endpoint()) return { records: local, remote: false };
    try {
      flushPending();
      const data = await request({ action: "list", limit: SITE_CONFIG.galleryLimit || 60 });
      return { records: data.records, remote: true };
    } catch {
      return { records: local, remote: false };
    }
  }

  // 전후 응답 집계: [before 4칸, after 4칸]
  async function stats() {
    const tally = records => {
      const before = [0, 0, 0, 0];
      const after = [0, 0, 0, 0];
      for (const r of records) {
        if (Number.isInteger(r.before) && before[r.before] !== undefined) before[r.before]++;
        if (Number.isInteger(r.after) && after[r.after] !== undefined) after[r.after]++;
      }
      return { before, after, total: records.length };
    };

    if (endpoint()) {
      try {
        const data = await request({ action: "stats" });
        return { ...data.stats, remote: true };
      } catch {
        /* 아래로 */
      }
    }
    return { ...tally(read(LOCAL_KEY)), remote: false };
  }

  // 내 악보함: 이 기기(휴대폰)에 담아 둔 악보들. 개인정보 없이 링크만 보관.
  const SHELF_KEY = "plantune-shelf-v1";
  function shelf() {
    return read(SHELF_KEY);
  }
  function keyOf(record) {
    return record.id && !String(record.id).startsWith("l") ? "p=" + record.id : "s=" + encode(record);
  }
  function inShelf(record) {
    const k = keyOf(record);
    return shelf().some(r => r.key === k);
  }
  function keep(record) {
    const k = keyOf(record);
    const list = shelf().filter(r => r.key !== k);
    list.unshift({
      key: k,
      nickname: record.nickname || "",
      config: record.config,
      createdAt: record.createdAt || new Date().toISOString(),
      keptAt: new Date().toISOString()
    });
    write(SHELF_KEY, list.slice(0, 100));
  }
  function unkeep(key) {
    write(SHELF_KEY, shelf().filter(r => r.key !== key));
  }

  function exportLocal() {
    return { exportedAt: new Date().toISOString(), records: read(LOCAL_KEY), pending: read(PENDING_KEY) };
  }

  return { localRecords: () => read(LOCAL_KEY), save, get, list, stats, decode, encode, pageLink, exportLocal, shelf, keep, unkeep, inShelf, keyOf, connected: () => Boolean(endpoint()) };
})();
