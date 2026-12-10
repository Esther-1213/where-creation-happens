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
  function encode(record) {
    const compact = {
      n: record.nickname || "",
      c: record.config,
      b: record.before,
      a: record.after,
      t: record.createdAt,
      l: record.lang
    };
    const bytes = new TextEncoder().encode(JSON.stringify(compact));
    let s = "";
    bytes.forEach(b => (s += String.fromCharCode(b)));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decode(text) {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
    const o = JSON.parse(new TextDecoder().decode(bytes));
    return {
      id: null,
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
    const url = new URL(location.href);
    url.search = "";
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

  function exportLocal() {
    return { exportedAt: new Date().toISOString(), records: read(LOCAL_KEY), pending: read(PENDING_KEY) };
  }

  return { save, get, list, stats, decode, encode, pageLink, exportLocal, connected: () => Boolean(endpoint()) };
})();
