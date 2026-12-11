/**
 * Plantune — 응답·내 페이지·갤러리 저장소 (Google Apps Script)
 *
 * 구글 시트에 붙여 넣고 "웹 앱"으로 배포하면,
 * 전시 페이지가 이 주소로 응답을 보내고 갤러리를 읽어 갑니다.
 * 설정 방법: docs/SETUP-google-sheet.md
 *
 * 운영자 메모
 * - 갤러리에서 숨기고 싶은 응답은 'hidden' 칸에 TRUE를 적으세요.
 * - 개인정보는 받지 않습니다. 닉네임은 선택이며 24자까지입니다.
 */

const SHEET_NAME = 'responses';
const HEADERS = [
  'id', 'createdAt', 'nickname', 'lang', 'before', 'after',
  'story', 'group', 'tempo', 'mode', 'lead', 'photo', 'cond', 'water', 'pigment', 'harmony',
  'config', 'hidden'
];

const ALLOWED = {
  group: ['drought', 'nitrogen', 'control'],
  tempo: ['slow', 'walk', 'flow'],
  mode: ['dusk', 'dawn', 'clear'],
  lead: ['piano', 'strings', 'glass'],
  photo: ['pitch', 'invert', 'density'],
  cond: ['filter', 'space', 'distance'],
  water: ['sustain', 'fixed'],
  pigment: ['on', 'off'],
  story: ['protect', 'pause', 'return'],
  harmony: ['data', 'author']
};

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  // 탭을 직접 만들어 둔 경우에도 첫 줄에 머리글을 넣어요 (없으면 첫 응답이 머리글로 읽혀 사라져요)
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(object) {
  return ContentService
    .createTextOutput(JSON.stringify(object))
    .setMimeType(ContentService.MimeType.JSON);
}

// 시트 수식 주입 방지 + 길이 제한
function clean_(value, max) {
  let s = String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function vote_(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : '';
}

function config_(input) {
  const out = {};
  Object.keys(ALLOWED).forEach(function (key) {
    if (input && ALLOWED[key].indexOf(input[key]) !== -1) out[key] = input[key];
  });
  return out;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    if (body.action !== 'save') return json_({ ok: false, error: 'unknown_action' });

    const r = body.record || {};
    const c = config_(r.config);
    const id = Utilities.getUuid().replace(/-/g, '').slice(0, 10);

    sheet_().appendRow([
      id,
      new Date().toISOString(),
      clean_(r.nickname, 24),
      r.lang === 'en' ? 'en' : 'ko',
      vote_(r.before),
      vote_(r.after),
      c.story || '', c.group || '', c.tempo || '', c.mode || '', c.lead || '',
      c.photo || '', c.cond || '', c.water || '', c.pigment || '', c.harmony || '',
      JSON.stringify(c),
      ''
    ]);

    return json_({ ok: true, id: id });
  } catch (error) {
    return json_({ ok: false, error: String(error) });
  } finally {
    lock.releaseLock();
  }
}

function rows_() {
  const values = sheet_().getDataRange().getValues();
  const head = values.shift();
  return values
    .map(function (row) {
      const o = {};
      head.forEach(function (key, i) { o[key] = row[i]; });
      return o;
    })
    .filter(function (o) { return o.id && String(o.hidden).toUpperCase() !== 'TRUE'; })
    .map(function (o) {
      let config = {};
      try { config = JSON.parse(o.config || '{}'); } catch (err) { config = {}; }
      return {
        id: String(o.id),
        createdAt: o.createdAt instanceof Date ? o.createdAt.toISOString() : String(o.createdAt),
        nickname: String(o.nickname || '').replace(/^'/, ''),
        lang: o.lang || 'ko',
        before: o.before === '' ? null : Number(o.before),
        after: o.after === '' ? null : Number(o.after),
        config: config_(config)
      };
    });
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const rows = rows_();

  if (p.action === 'get') {
    const found = rows.filter(function (r) { return r.id === String(p.id); })[0];
    return json_(found ? { ok: true, record: found } : { ok: false, error: 'not_found' });
  }

  if (p.action === 'stats') {
    const before = [0, 0, 0, 0];
    const after = [0, 0, 0, 0];
    rows.forEach(function (r) {
      if (r.before !== null && before[r.before] !== undefined) before[r.before]++;
      if (r.after !== null && after[r.after] !== undefined) after[r.after]++;
    });
    return json_({ ok: true, stats: { before: before, after: after, total: rows.length } });
  }

  const limit = Math.min(200, Number(p.limit) || 60);
  return json_({ ok: true, records: rows.slice(-limit).reverse() });
}
