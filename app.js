/* 시대를 건너 살아남기 — 화면(app.js). 판정은 logic.js, 콘텐츠는 data.js.
 * 주소 옵션: ?sid=30512&name=이름 / ?preview=1(저장 안 함)
 *   길이 조절: ?mode=1|2|3(시대마다 사건 2개 | 3개(셋째는 학생마다 다름) | 4개, 기본 2. 시대를 새로 시작할 때마다 지금 주소의 값을 따른다)
 *            ?upto=1~4(이번 시간에 열어 둘 마지막 시대, 기본 4) / ?all=2026-12-30(이날부터는 upto와 상관없이 모두 열림) / ?write=0(마지막 글을 안 써도 제출) */
const CONFIG = {
  SHEET_WEBAPP_URL: "https://script.google.com/macros/s/AKfycbyXSjCfWY_HiZFqW_OBR-FQDoIfF1z_STqyKWUI31MacHeY3u7hbirFSFDvW-5yuUHaJQ/exec",
  /* 포털 커리큘럼 관리에 이 id 하나로 등록한다(글자까지 같아야 진행률에 잡힌다). */
  GAME_NAME: "총복습_시대를건너살아남기",
  ESSAY_MIN: 30,
  RELIC_MIN: 10,
  TYPE_MS: 24
};

const S = { sid: "", name: "", grade: 0, ban: 0, preview: false, mode: 2, urlMode: 2, upto: 4, write: true, exploreFrom: "start", relicPick: "", run: 0, exploreN: {}, openSpot: "", padletUrl: "", sending: false, outText: "", queue: [], playing: false, typing: null, onDone: null };
let st = Logic.newState();   // 저장되는 진행
let G = st;                  // 지금 움직이는 상태(자유 탐험이면 임시 상태)
let exploreEvent = null;

const $ = id => document.getElementById(id);
const skip = () => S.preview;
const noMotion = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
/* 효과음(2026-11-09): 파일 없이 브라우저가 짧은 음을 만든다. 교실이 시끄럽지 않게 기본은 꺼짐, 머리띠 🔇 버튼으로 켠다.
 * 켬·끔은 이 기기에만 기억한다. 소리가 막힌 기기에서는 조용히 넘어간다. */
const Sound = (() => {
  const KEY = "survive_eras_sound";
  const SEQ = {
    slip: [[247, 0, .16, "square"], [185, .15, .34, "square"]],   // 어긋난 죽음: 낮게 두 번 떨어짐
    memory: [[330, 0, 1.1, "sine"]],                               // 역사 속 죽음: 낮은 종 한 번
    rescue: [[392, 0, .14, "triangle"], [494, .12, .14, "triangle"], [587, .24, .34, "triangle"]], // 등불 다시 켜짐: 오름
    survive: [[523, 0, .14, "triangle"], [659, .12, .14, "triangle"], [784, .24, .4, "triangle"]], // 갈림길을 건너 살아남음
    pass: [[659, 0, .12, "triangle"], [880, .11, .28, "triangle"]], // 심판 통과
    on: [[523, 0, .18, "sine"]]
  };
  let on = false, ctx = null;
  try { on = localStorage.getItem(KEY) === "1"; } catch (e) { /* 막히면 꺼짐 */ }
  function play(kind) {
    if (!on || !SEQ[kind]) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = ctx || new AC();
      if (ctx.state === "suspended") { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      const t0 = ctx.currentTime + .02;
      SEQ[kind].forEach(([f, at, dur, type]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + at);
        g.gain.exponentialRampToValueAtTime(type === "square" ? .05 : .12, t0 + at + .02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0 + at); o.stop(t0 + at + dur + .05);
      });
    } catch (e) { /* 소리 없이 진행 */ }
  }
  function toggle() {
    on = !on;
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (e) { /* 이번 화면에서만 */ }
    play("on");
    return on;
  }
  return { play, toggle, isOn: () => on };
})();

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function parseSid(sid) { return /^\d{5}$/.test(sid) ? { grade: Number(sid[0]), ban: Number(sid.slice(1, 3)) } : null; }
function countChars(t) { return String(t || "").replace(/\s/g, "").length; }

/* ── 저장: 학번별. 죽음·등불은 고르는 즉시 저장해 새로고침으로 되돌릴 수 없다 ── */
function storeKey() { return "survive_eras_v3:" + CONFIG.GAME_NAME + ":" + S.sid; }
function save() {
  if (S.preview || !S.sid) return;
  try { localStorage.setItem(storeKey(), JSON.stringify(st)); } catch (e) { /* 저장소가 막히면 메모리만 */ }
}
function load() {
  if (S.preview) return false;
  try {
    const v = JSON.parse(localStorage.getItem(storeKey()) || "null");
    if (!v || !v.charName) return false;
    st = Object.assign(Logic.newState(), v); G = st;
    return true;
  } catch (e) { return false; }
}

/* 몇 번째 판인지: «처음부터 다시 하기»를 누르면 1 늘어 새 상황이 나온다. 진행을 지워도 남게 따로 저장한다 */
function runKey() { return storeKey() + ":run"; }
function loadRun() {
  if (S.preview) return Math.floor(submitRand() * 1000000); // 선생님 미리보기는 열 때마다 다른 상황
  try { return Number(localStorage.getItem(runKey())) || 0; } catch (e) { return 0; }
}
function nextRun() {
  S.run += 1;
  if (!S.preview) try { localStorage.setItem(runKey(), String(S.run)); } catch (e) { /* 막히면 이번 화면에서만 */ }
}
function seed() { return S.sid + "#" + S.run; }

/* ── 화면 전환 ── */
const SCREENS = ["s0", "s1", "sPrac", "s2", "sPlay", "sDeath", "sMemory", "sRescue", "sReal", "s5", "sOrder", "s6", "sExplore", "sUnfair"]; // s5 = 유품, sOrder = 연표 맞추기
function show(key) {
  SCREENS.forEach(k => { $(k).hidden = k !== key; });
  $("topbar").hidden = !["s2", "sPlay", "sDeath", "sMemory", "sRescue", "sReal", "s5"].includes(key);
  renderTop();
  window.scrollTo(0, 0);
}
function eraOf(id) { return id === 0 ? EXTRA_ERA : ERAS.find(e => e.id === id); }
function curEra() { return exploreEvent && EVENTS[exploreEvent].extra ? EXTRA_ERA : ERAS[Math.min(G.eraIdx, ERAS.length - 1)]; }
function lampText(n) { return "🏮".repeat(n) + "<span class='off'>" + "🏮".repeat(Math.max(0, Logic.LAMPS - n)) + "</span>"; }
function renderTop() {
  const era = exploreEvent ? eraOf(EVENTS[exploreEvent].era) : curEra();
  $("tbEra").textContent = era.name;
  $("tbLamps").innerHTML = G.explore ? "🧭 탐험 중" : lampText(G.lamps);
  $("tbHint").hidden = !Logic.relicFor(G, era.id) || !$("s5").hidden; // 남은 힌트(유품)가 있을 때만. 새로 고르는 화면에서는 숨긴다
  $("tbCardN").textContent = G.cards.length;
  $("tbDexN").textContent = Logic.summary(st, ERAS, DEATHS).dex; // 덤에서 겪은 죽음은 세지 않는다
  renderMood();
  renderSound();
}
/* 등불이 줄수록 밤이 어두워진다(이야기·죽음 화면만). 실제 피해를 다루는 사건과 자유 탐험에서는 그대로 둔다 */
function renderMood() {
  const on = (!$("sPlay").hidden || !$("sDeath").hidden) && !G.explore && !quietEvent();
  if (on) document.body.dataset.lamps = Math.max(1, Math.min(G.lamps, Logic.LAMPS)); else delete document.body.dataset.lamps;
}
function renderSound() {
  const b = $("tbSound"), on = Sound.isOn();
  b.textContent = on ? "🔊" : "🔇";
  b.setAttribute("aria-pressed", on ? "true" : "false");
  b.setAttribute("aria-label", on ? "효과음 끄기" : "효과음 켜기");
}
/* 의미 있는 순간에만 한 번 눈에 띄게: 등불이 다시 켜질 때 머리띠 등불이 반짝 */
function pulseLamps() {
  if (noMotion()) return;
  const t = $("tbLamps");
  t.classList.remove("relit"); void t.offsetWidth; t.classList.add("relit");
}

/* ── 시트 전송 ── */
/* v183 (2026-11-17) 저장 재시도 — history26 snippets/submit_retry.js 원본을 복사(설명은 원본에).
 * 오류 화면·HTTP 오류·네트워크 끊김·30초 초과면 1~3초 쉬고 최대 2번 더(기본 제출만, 같은 clientId로). 정상 JSON 오류는 다시 안 보냄. */
async function postWithRetry(url, payload) {
  const body = Object.assign({}, payload);
  const canRetry = !body.action;
  if (canRetry && !body.clientId) body.clientId = newClientId();
  let lastErr = null;
  for (let i = 0; i < (canRetry ? 3 : 1); i++) {
    if (i) await new Promise(r => setTimeout(r, 1000 + submitRand() * 2000));
    const ctl = typeof AbortController === "function" ? new AbortController() : null; // 30초 넘게 멈추면 끊고 다시
    const timer = ctl ? setTimeout(() => ctl.abort(), 30000) : null;
    try {
      const res = await fetch(url, { method: "POST", body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) { /* 구글 오류 화면(HTML) */ }
      if (res.ok && json && typeof json === "object") return json;
      lastErr = new Error("서버가 붐벼 저장하지 못했어. 잠시 뒤 다시 눌러 줘.");
    } catch (e) {
      lastErr = new Error("인터넷 연결이 불안정해 저장하지 못했어. 잠시 뒤 다시 눌러 줘.");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr;
}
/* 제출 하나를 알아보는 무작위 값(영숫자·하이픈 8~64자 — 백엔드 submitClientId_ 규칙). */
function newClientId() {
  try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* 아래로 */ }
  let s = "c" + Date.now().toString(36);
  for (let i = 0; i < 3; i++) s += Math.floor(submitRand() * 4294967296).toString(36);
  return s;
}
/* 0 이상 1 미만 무작위. Math.random을 안 쓰는 까닭: 일부 앱(survive-eras)의 검사기가 app.js 안 Math.random을 막는다(게임 판정은 학번으로만). */
function submitRand() {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; } catch (e) { return (Date.now() % 1000) / 1000; }
}

async function postToSheet(payload) {
  if (S.preview) return { result: "success", preview: true };
  const json = await postWithRetry(CONFIG.SHEET_WEBAPP_URL, payload);
  if (json.result !== "success") { const err = new Error(json.message || "저장 실패"); err.locked = !!json.locked; throw err; }
  return json;
}
function ensureUrlScheme(u) { u = String(u || "").trim(); return u && !/^https?:\/\//i.test(u) ? "https://" + u : u; }
/* 패들렛 링크는 백엔드 학년정보(포트폴리오)에서 가져온다(반 정보가 든 링크라 레포에 적지 않는다). */
async function loadPadletUrl(grade, ban) {
  try {
    const res = await fetch(CONFIG.SHEET_WEBAPP_URL + "?mode=curriculum");
    const json = await res.json();
    const pf = json && json.grades && json.grades[String(grade)] && json.grades[String(grade)].portfolio;
    if (!pf) return "";
    return ensureUrlScheme(pf.urlByBan ? (pf.urlByBan[ban] || pf.urlByBan[String(ban)] || "") : (pf.url || ""));
  } catch (e) { return ""; }
}
function renderPadlet() {
  const a = $("padletBtn");
  if (!st.submitted) { a.hidden = true; $("padletMsg").textContent = S.padletUrl ? "제출하면 패들렛 버튼이 열려." : ""; }
  else if (S.padletUrl) { a.href = S.padletUrl; a.hidden = false; $("padletMsg").textContent = ""; }
  else { a.hidden = true; $("padletMsg").textContent = "패들렛 링크는 선생님이 알려 준 곳을 써 줘."; }
}

/* ── 시작 ── */
function startApp() {
  const sid = $("sid").value.trim(), name = $("sname").value.trim();
  const p = parseSid(sid);
  if (!p) { $("startErr").textContent = "학번은 숫자 5자리로 써 줘."; return; }
  if (!name) { $("startErr").textContent = "이름을 써 줘."; return; }
  $("startErr").textContent = "";
  S.sid = sid; S.name = name; S.grade = p.grade; S.ban = p.ban;
  FocusGuard.start({ key: CONFIG.GAME_NAME + ":" + sid }); // 작성 중 화면 이탈·붙여넣기 기록
  loadPadletUrl(p.grade, p.ban).then(u => { S.padletUrl = u; renderPadlet(); });
  try { localStorage.removeItem("survive_eras_v2:" + CONFIG.GAME_NAME + ":" + sid); } catch (e) { /* 옛 판(2026-11) 저장은 순서가 달라 이어 쓸 수 없다 */ }
  S.run = loadRun();
  if (load()) { S.mode = st.mode || S.mode; resume(); return; }
  show("s1");
}
function makeChar() {
  const n = $("charName").value.trim();
  if ((n.length < 2 || n.length > 8) && !skip()) { $("s1Err").textContent = "이름은 2~8자로 지어 줘."; return; }
  $("s1Err").textContent = "";
  st = Logic.newState(); G = st;
  st.charName = n || "나그네"; st.mode = S.urlMode; st.practice = "todo";
  save();
  showPractice();
}
/* 연습 갈림길: «그때 할 수 있었던 일을 고른다»를 첫 시대 전에 한 번 겪는다(2026-12-28, 효니 «이해를 잘 못하는 듯») */
function showPractice() {
  $("pracNow").textContent = "📅 지금은 " + PRACTICE.now;
  $("pracQ").textContent = PRACTICE.q;
  $("pracReply").hidden = true; $("pracNext").hidden = true;
  const body = $("pracBody"); body.innerHTML = "";
  PRACTICE.opts.forEach((o, i) => {
    const b = panelButton(i + 1, o.t, "", () => {
      $("pracReply").textContent = (o.ok ? "⭕ " : "❌ ") + (o.ok || o.no); $("pracReply").hidden = false;
      if (!o.ok) { b.classList.add("dead"); b.disabled = true; return; }
      b.classList.add("picked");
      body.querySelectorAll(".choice").forEach(x => { x.disabled = true; });
      $("pracNext").hidden = false; $("pracNext").focus({ preventScroll: true });
      $("pracNext").scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "nearest" });
    }, "show");
    body.appendChild(b);
  });
  show("sPrac");
}
function leavePractice() { st.practice = "done"; save(); enterEra(); }
/* 이어하기: 죽음 화면·구출을 건너뛸 수 없게 저장된 자리로 돌아간다 */
function resume() {
  if (st.submitted) { try { S.outText = sessionStorage.getItem(storeKey() + ":out") || ""; } catch (e) { S.outText = ""; } }
  if (st.submitted || st.atEnding) { goEnding(); return; }
  if (st.pendingDeath) { showDeathScreen(st.pendingDeath); return; }
  if (st.practice === "todo") { showPractice(); return; }
  enterEra();
}

/* ── 시대 카드 ── */
function enterEra() {
  const era = curEra(), locked = era.id > S.upto;
  const fresh = !st.stepIdx && !st.node;
  if (fresh) { st.mode = S.urlMode; Logic.fixFlow(st, era, EVENTS, st.mode, seed()); } // 다음 차시에 선생님이 길이를 바꾸면 새 시대부터 따른다
  S.mode = st.mode || S.urlMode;
  save();
  if (locked && fresh && orderWaits(1)) { showOrder(1); return; } // 1차시 끝: 다음 시대가 잠겨 있으면 연표 ①부터
  $("eraCard").style.setProperty("--era", era.color);
  $("eraArt").src = "scenes/era" + era.id + ".webp";
  $("eraNo").textContent = era.id + " / " + ERAS.length + " 번째 시대 · 교과서 " + era.pages + "쪽";
  $("eraTitle").textContent = era.name;
  $("eraSpan").textContent = era.span;
  $("eraIntro").textContent = st.charName + ", " + era.intro;
  const rl = Logic.relicFor(st, era.id);
  $("eraRelic").hidden = !rl;
  if (rl) {
    $("eraRelicT").textContent = "🎁 지난 생의 유품: " + CARDS[rl.card].title;
    $("eraRelicS").textContent = rl.text ? "«" + rl.text + "»" : "";
  }
  $("eraLocked").hidden = !locked;
  $("eraGo").hidden = locked;
  $("eraGo").textContent = fresh ? "이 시대에서 눈을 뜬다" : "이어서 건너기";
  $("eraWait").hidden = $("eraUnfair").hidden = !(locked && st.doneEvents.length);
  $("eraFinish").hidden = locked || !fresh || st.eraIdx < 2; // 두 시대를 건넌 뒤부터
  show("s2");
}
/* 시간이 모자랄 때: 건넌 시대까지만 가지고 마무리로 간다. 제출 전이면 돌아와 이어 갈 수 있다 */
function askFinish(go) {
  openSheet("여기까지 하고 마무리할까?", b => {
    b.appendChild(el("p", "", "건넌 시대 " + crossedEras().length + "개로 마무리해. 제출하기 전이면 다시 돌아와서 이어 갈 수 있어."));
    const row = el("div", "row");
    const yes = el("button", "btn", "마무리하러 가기"); yes.type = "button"; yes.id = "finishYes";
    yes.addEventListener("click", () => { $("sheet").hidden = true; if (go) { go(); return; } st.early = true; goEnding(); });
    const no = el("button", "btn ghost", "계속 건너기"); no.type = "button";
    no.addEventListener("click", () => { $("sheet").hidden = true; });
    row.appendChild(yes); row.appendChild(no); b.appendChild(row);
  });
}
function keepGoing() { st.atEnding = false; st.early = false; delete st.orders[2]; save(); enterEra(); } // 더 건너고 오면 연표 ②도 새로 맞춘다
/* 마무리: 연표를 다 맞춘 뒤 마지막 글로. 이미 제출한 기록은 바로 마지막 화면 */
function goEnding() {
  st.atEnding = true;
  if (!st.submitted && orderWaits(2)) { showOrder(2); return; }
  save(); renderEnding(); show("s6");
}

/* ── 연표 맞추기(2026-12-29, 효니 «3은 좋은데»): 카드를 끌거나, 카드를 누르고 자리를 누른다. 등불은 안 꺼진다 ── */
let O = null, orderNo = 1, orderTest = false, orderPick = "", orderWhy = null, orderHelped = "", orderDrag = null, orderShut = 0;
/* n번 연표를 아직 안 맞췄나. 처음 물을 때 겪은 사건으로 만들어 저장한다. 재배포로 없어진 사건이 있으면 새로 만든다 */
function orderWaits(n) {
  const o = st.orders[n];
  if (!o || (!o.done && !Logic.orderAnswer(o).every(e => CHRON[e]))) st.orders[n] = Logic.newOrder(st.doneEvents, ORDERS[n]);
  save();
  return !st.orders[n].done;
}
function showOrder(n, test) {
  orderNo = n; orderTest = !!test;
  O = test ? Logic.newOrder([].concat(...ORDERS[n]), ORDERS[n]) : st.orders[n]; // 미리보기의 «골라서 보기»는 임시로만
  if (!O.s) O.s = Date.now();
  orderPick = ""; orderWhy = null; orderHelped = "";
  saveOrder(); renderOrder();
  show("sOrder");
}
function saveOrder() { if (!orderTest) save(); }
function orderRight() { return O.fixed.length === O.slots.length; }
function orderCard(eid, n, fixed) {
  const b = el("button", "o-card"); b.type = "button"; b.dataset.eid = eid;
  const im = document.createElement("img"); im.src = "scenes/" + eid + ".webp"; im.alt = ""; im.draggable = false;
  b.appendChild(im);
  const t = el("span", "o-t"); t.appendChild(el("b", "", CHRON[eid].t));
  if (fixed && orderRight()) t.appendChild(el("span", "o-year", CHRON[eid].y || EVENTS[eid].year.split(" · ")[0])); // 다 맞으면 때가 나타난다
  else if (!fixed || eid === orderHelped) t.appendChild(el("span", "o-d", CHRON[eid].d));
  b.appendChild(t);
  if (fixed) { b.disabled = true; b.classList.add("right"); if (orderRight()) b.style.animationDelay = n * 120 + "ms"; return b; }
  b.classList.toggle("picked", orderPick === eid);
  b.setAttribute("aria-pressed", orderPick === eid ? "true" : "false");
  if (orderWhy && orderWhy.includes(eid)) b.classList.add("check");
  b.addEventListener("click", () => tapOrder(eid));
  b.addEventListener("pointerdown", e => startDrag(e, eid, b));
  return b;
}
function renderOrder(focusId) {
  const right = orderRight(), more = O.i + 1 < O.sets.length;
  const left = Logic.shuffled(O.sets[O.i], S.sid + ":order:" + orderNo + O.i).filter(e => !O.slots.includes(e));
  $("orderHelp").textContent = right ? (more ? "맞았어! 이 뒤에 놓을 카드가 더 있어." : "맞았어! 이 순서로 일어났어.") : orderPick ? "이제 놓을 자리를 눌러." : O.i && !O.miss[O.i] ? "이어서 놓아 봐. 카드를 끌거나, 카드를 누르고 자리를 눌러." : "카드를 끌어서 놓거나, 카드를 누르고 자리를 눌러.";
  const tray = $("orderTray"); tray.innerHTML = "";
  left.forEach(e => tray.appendChild(orderCard(e, 0, false)));
  if (!left.length && !right) tray.appendChild(el("p", "o-none", "다 놓았어. 바꾸고 싶으면 놓은 카드를 움직여."));
  $("orderGrid").classList.toggle("whole", right);
  const box = $("orderSlots"); box.innerHTML = "";
  O.slots.forEach((e, n) => {
    const li = el("li", "o-slot"); if (!O.fixed.includes(n)) li.dataset.slot = n;
    li.appendChild(el("span", "o-n", String(n + 1)));
    if (e) li.appendChild(orderCard(e, n, O.fixed.includes(n)));
    else {
      const b = el("button", "o-empty" + (orderPick ? " on" : ""), n === 0 ? "가장 먼저" : n === O.slots.length - 1 ? "가장 나중" : ""); b.type = "button";
      b.setAttribute("aria-label", (n + 1) + "번째 자리");
      b.addEventListener("click", () => dropOrder(orderPick, n));
      li.appendChild(b);
    }
    box.appendChild(li);
  });
  $("orderCheck").hidden = right; $("orderCheck").disabled = O.slots.some(x => !x);
  $("orderCheck").textContent = left.length ? "카드 " + left.length + "장이 남았어" : "이 순서가 맞는지 보기";
  $("orderNext").hidden = !right;
  $("orderNext").textContent = more ? "카드 더 받기" : orderTest ? "목록으로 돌아가기" : orderNo === 2 ? "마지막 글 쓰러 가기" : "다음으로";
  $("orderSkip").hidden = right || !(orderTest || st.early || S.preview); // 시간이 모자라 일찍 마무리하는 학생
  $("orderSkip").textContent = orderTest ? "목록으로 돌아가기" : "시간이 없으면 건너뛰기";
  $("orderWhy").hidden = !orderWhy;
  if (orderWhy) {
    const a = CHRON[orderWhy[0]].t, h = orderHelped && CHRON[orderHelped].t;
    $("orderWhyT").textContent = "«" + a + "»" + (hasBatchim(a) ? "이" : "가") + " «" + CHRON[orderWhy[1]].t + "»보다 먼저야.";
    $("orderWhyP").textContent = WHY[orderWhy.join(">")] || whyEra(orderWhy);
    $("orderWhyH").textContent = h ? "🎁 «" + h + "» 카드는 제자리에 놓아 줄게." + (right ? " 그랬더니 나머지도 맞았어." : " 나머지를 맞춰 봐.") : "";
  }
  if (focusId) { const b = document.querySelector('#sOrder [data-eid="' + focusId + '"]'); if (b) b.focus({ preventScroll: true }); }
}
/* 서로 다른 시대의 사건이 한 묶음에 섞였을 때(사건을 적게 뽑는 mode 1·2) */
function whyEra(pair) { return "네가 건너온 차례를 떠올려 봐. 앞의 것은 «" + eraOf(EVENTS[pair[0]].era).name + "», 뒤의 것은 «" + eraOf(EVENTS[pair[1]].era).name + "»에서 겪었어."; }
function tapOrder(eid) {
  if (Date.now() < orderShut) return; // 끌어 놓은 바로 뒤에 따라오는 누름은 버린다
  const at = O.slots.indexOf(eid);
  if (orderPick === eid) orderPick = "";
  else if (orderPick && at >= 0) { dropOrder(orderPick, at); return; } // 놓인 카드 위를 누르면 그 자리에 놓는다
  else orderPick = eid;
  renderOrder(eid);
}
function dropOrder(eid, to) {
  if (!eid) { $("orderHelp").textContent = "놓을 카드를 먼저 눌러."; return; }
  if (!Logic.orderPlace(O, eid, to)) return;
  orderPick = ""; saveOrder();
  renderOrder(eid);
}
function checkOrder() {
  const r = Logic.orderCheck(O);
  if (r.type === "empty") return;
  orderPick = "";
  orderWhy = r.type === "wrong" ? r.pair : null; orderHelped = r.help || "";
  /* 놓아 준 카드로 나머지까지 맞았으면 바로 맞은 것으로 친다 */
  if (r.help && O.slots.every((e, i) => e === Logic.orderAnswer(O)[i])) O.fixed = O.slots.map((e, i) => i);
  if (orderRight()) {
    if (!quietOrder()) Sound.play("pass");
  }
  saveOrder(); renderOrder();
  const go = $(orderWhy ? "orderWhy" : "orderNext");
  if (!orderWhy) go.focus({ preventScroll: true });
  go.scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "nearest" });
}
/* 실제 피해를 다루는 사건이 섞인 묶음에서는 소리를 내지 않는다 */
function quietOrder() { return O.sets[O.i].some(e => Object.values(DEATHS).some(d => d.event === e && d.tone === "calm")); }
function nextOrder() {
  orderWhy = null; orderHelped = "";
  Logic.orderNext(O);
  if (O.done) { leaveOrder(); return; }
  saveOrder(); renderOrder(); window.scrollTo(0, 0);
}
function skipOrder() { O.done = true; O.skipped = true; leaveOrder(); }
function leaveOrder() {
  if (O.done && !O.e) O.e = Date.now();
  saveOrder(); O = null;
  if (orderTest) renderExplore(); else if (orderNo === 2) goEnding(); else enterEra();
}
/* 제출 기록에 남길 것: 낸 사건, 묶음마다 틀린 횟수, 걸린 초 */
function orderLog() {
  const out = {};
  Object.entries(st.orders).forEach(([n, o]) => { if (o.sets.length) out[n] = { sets: o.sets, miss: o.miss, sec: o.s && o.e ? Math.round((o.e - o.s) / 1000) : null, skipped: !!o.skipped }; });
  return out;
}
/* 끌기: 손가락·펜·마우스 모두 pointer 이벤트 하나로. 8px 넘게 움직여야 끌기이고, 그보다 짧으면 누름이다 */
function startDrag(e, eid, b) {
  orderShut = 0; // 새로 누르기 시작했으면 진짜 누름이다
  if (e.button || orderDrag) return;
  orderDrag = { eid, b, id: e.pointerId, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, ghost: null, over: null };
}
function moveDrag(e) {
  const d = orderDrag; if (!d || e.pointerId !== d.id) return;
  d.px = e.clientX; d.py = e.clientY;
  if (!d.ghost) {
    if (Math.hypot(d.px - d.x, d.py - d.y) < 8) return;
    const r = d.b.getBoundingClientRect();
    d.dx = d.x - r.left; d.dy = d.y - r.top;
    d.ghost = d.b.cloneNode(true); d.ghost.classList.add("ghost"); d.ghost.setAttribute("aria-hidden", "true"); d.ghost.style.width = r.width + "px";
    document.body.appendChild(d.ghost);
    d.b.classList.add("lifted"); $("sOrder").classList.add("dragging");
    edgeScroll();
  }
  e.preventDefault();
  placeGhost();
}
function placeGhost() {
  const d = orderDrag;
  d.ghost.style.transform = "translate(" + (d.px - d.dx) + "px," + (d.py - d.dy) + "px)";
  const hit = document.elementFromPoint(d.px, d.py), over = hit && hit.closest("#orderSlots .o-slot[data-slot], #orderTray");
  if (over !== d.over) { if (d.over) d.over.classList.remove("over"); if (over) over.classList.add("over"); d.over = over; }
}
/* 화면 위아래 끝에 대고 있으면 천천히 굴린다: 폰에서 자리가 화면 밖에 있을 때 */
function edgeScroll() {
  const d = orderDrag; if (!d || !d.ghost) return;
  const h = window.innerHeight, v = d.py < 56 ? -6 : d.py > h - 56 ? 6 : 0;
  if (v) { window.scrollBy(0, v); placeGhost(); }
  requestAnimationFrame(edgeScroll);
}
function endDrag(e, cancel) {
  const d = orderDrag; if (!d || e.pointerId !== d.id) return;
  orderDrag = null;
  if (!d.ghost) return; // 짧게 누른 것은 click이 맡는다
  orderShut = Date.now() + 350;
  d.ghost.remove(); d.b.classList.remove("lifted"); $("sOrder").classList.remove("dragging");
  if (d.over) d.over.classList.remove("over");
  if (cancel || !d.over || !O || (d.over.id !== "orderTray" && !d.over.dataset.slot)) return; // 맞힌 자리에는 못 놓는다
  dropOrder(d.eid, d.over.id === "orderTray" ? -1 : Number(d.over.dataset.slot));
}
function curFlow() { return Logic.savedFlow(st, curEra(), EVENTS, S.mode); }
/* 시대 진행표의 지금 칸으로 간다 */
function runStep() {
  const flow = curFlow();
  if (G.stepIdx >= flow.length) { nextEra(); return; }
  const step = flow[G.stepIdx];
  if (step.relic) { renderRelic(); show("s5"); return; }
  if (!G.node || (G.node !== "END" && !NODES[G.node])) { G.node = EVENTS[step].start; G.pendingDeath = null; save(); } // 재배포로 자리가 없어져도 막히지 않게
  if (!st.times[curEra().id]) { st.times[curEra().id] = { s: Date.now() }; save(); }
  if (!st.times["e" + step]) { st.times["e" + step] = { s: Date.now() }; save(); } // 사건마다도 잰다(e3B처럼). 시대 도중에 마무리해도 남는다
  beginEvent(step);
  goNode(G.node);
}
function nextEra() {
  if (G.eraIdx + 1 >= ERAS.length) { goEnding(); return; }
  st.eraIdx += 1; st.stepIdx = 0; st.node = null; st.lamps = Logic.LAMPS; save();
  enterEra();
}
/* 실제 피해를 다루는 사건(담담한 화면이 있는 사건)에서는 소리를 내지 않는다 */
function quietEvent() { const e = curEventId(); return Object.values(DEATHS).some(d => d.event === e && d.tone === "calm"); }
function curEventId() { return exploreEvent || curFlow()[G.stepIdx]; }

/* ── 이야기 진행 ── */
function beginEvent(eid) {
  const ev = EVENTS[eid];
  $("stage").style.setProperty("--era", eraOf(ev.era).color);
  $("sceneBg").src = "scenes/" + eid + ".webp";
  $("sceneWho").hidden = true; $("sceneWho").dataset.key = "";
  $("scYear").textContent = ev.year;
  $("scTitle").textContent = ev.title;
  $("scRole").textContent = "너는 " + ev.role + " " + (st.charName || "");
  $("exitExplore").hidden = !G.explore;
  $("log").innerHTML = "";
  clearPanel();
  show("sPlay");
}
function clearPanel() {
  $("panel").hidden = true;
  $("panelBody").innerHTML = ""; $("panelQ").textContent = ""; $("panelNote").textContent = "";
  $("panelNow").hidden = true;
  $("panelReply").hidden = true; $("panelNext").hidden = true; $("panelWords").hidden = true;
}
/* 지금 노드. 근거 내기는 이 학생이 받은 물음을 끼워서 준다 */
function nodeOf(id) { const n = NODES[id]; return n.trial ? Logic.askNode(n, id, ASKS, Logic.pickAsk(G, id, ASKS, seed())) : n; }
/* 지나온 이야기를 한 줄로 접는다: 읽을거리가 아래로만 쌓이지 않게(2026-12-23 효니 «밑으로 읽을 거리만 길어지는데») */
function foldLog() {
  const log = $("log"), rows = Array.from(log.children).filter(x => !x.classList.contains("past"));
  if (!rows.length) return;
  let past = log.querySelector(".past");
  if (!past) {
    past = el("details", "past");
    past.appendChild(el("summary", "", "앞 이야기 다시 보기"));
    past.addEventListener("click", e => e.stopPropagation()); // 펼칠 때 이야기가 넘어가지 않게
    log.prepend(past);
  }
  rows.forEach(r => past.appendChild(r));
  past.open = false;
}
function goNode(id, keepLog) {
  if (!G.explore && G.lamps <= 0) {
    const rl = Logic.relicLamp(G, curEra().id);
    if (!rl) { showRescue(id); return; }
    save(); clearPanel(); show("sPlay"); if (!quietEvent()) Sound.play("rescue"); pulseLamps();
    playLines([[null, "지난 생에 남긴 유품 «" + CARDS[rl.card].title + "»" + (hasBatchim(CARDS[rl.card].title) ? "이" : "가") + " 빛나더니, 꺼진 등불 하나가 다시 켜졌다.", _c]], () => goNode(id));
    return;
  }
  if (id === "END") { showReal(); return; }
  const n = nodeOf(id);
  G.node = id; save();
  clearPanel(); S.openSpot = "";
  const lines = (n.lines || []).filter(l => !l[3] || l[3](G));
  if (lines.length && !keepLog) foldLog();
  show("sPlay");
  playLines(lines, () => afterLines(id, n));
}
function afterLines(id, n) {
  if (n.look) { renderLook(id, n); return; }
  if (n.choices) { renderFork(id, n); return; }
  if (n.trial) { renderTrial(id, n); return; }
  goNode(n.next);
}
function playLines(lines, done) {
  S.queue = lines.slice(); S.onDone = done; S.playing = true;
  nextLine();
}
function nextLine() {
  if (S.typing) { finishTyping(); return; }
  if (!S.playing) return;
  if (!S.queue.length) { S.playing = false; $("nextBtn").hidden = true; const d = S.onDone; S.onDone = null; if (d) d(); return; }
  addLine(S.queue.shift());
  $("nextBtn").hidden = false;
}
function faceSrc(key) { return "scenes/p_" + key + ".webp"; }
function setSceneWho(key) {
  const fig = $("sceneWho");
  if (!key) { fig.classList.add("quiet"); return; }
  fig.classList.remove("quiet");
  if (fig.dataset.key === key && !fig.hidden) return;
  fig.dataset.key = key;
  fig.hidden = false;
  fig.classList.remove("in"); void fig.offsetWidth; fig.classList.add("in"); // 바뀔 때 한 번 떠오름
  $("sceneFace").onerror = () => { fig.hidden = true; }; // 그림이 안 오면 액자째 숨김
  $("sceneFace").src = faceSrc(key);
  $("sceneName").textContent = SPEAKERS[key].name;
}
function addLine(l) {
  const row = el("div", "line" + (l[0] ? " said" : ""));
  setSceneWho(l[0]);
  if (l[0]) {
    const sp = SPEAKERS[l[0]];
    const av = el("span", "avatar");
    const im = document.createElement("img");
    im.alt = ""; im.src = faceSrc(l[0]);
    im.onerror = () => { av.textContent = sp.ic; }; // 그림이 안 오면 예전 그림 글자
    av.appendChild(im);
    row.appendChild(av);
    const box = el("div", "said-box");
    box.appendChild(el("b", "who", sp.name));
    const p = el("p", "txt"); box.appendChild(p); row.appendChild(box);
    typeInto(p, l[1]);
  } else {
    const p = el("p", "txt"); row.appendChild(p);
    typeInto(p, l[1]);
  }
  $("log").appendChild(row);
  row.scrollIntoView({ behavior: "auto", block: "nearest" });
}
/* 한 글자씩 나타나는 동안에는 낱말 밑줄을 긋지 않고, 다 나온 뒤에 긋는다 */
function typeInto(p, text) {
  if (noMotion() || S.preview) { p.textContent = text; return; }
  p.setAttribute("data-no-gloss", "");
  let i = 0;
  const t = setInterval(() => {
    i += 1; p.textContent = text.slice(0, i);
    if (i >= text.length) finishTyping();
  }, CONFIG.TYPE_MS);
  S.typing = { p, text, t };
}
function finishTyping() {
  const ty = S.typing; if (!ty) return;
  clearInterval(ty.t); ty.p.textContent = ty.text; ty.p.removeAttribute("data-no-gloss");
  S.typing = null;
}

/* 누르는 칸 안에는 낱말 밑줄이 없으니, 칸 밖에 모아 보여 준다(webapp-rules 19) */
function renderWords(text) {
  const box = $("panelWords");
  const found = Object.keys(GLOSSARY).filter(k => text.includes(k));
  const words = found.filter(k => !found.some(o => o !== k && o.includes(k)));
  box.innerHTML = ""; box.hidden = !words.length;
  if (!words.length) return;
  box.appendChild(el("span", "words-label", "모르는 낱말:"));
  words.forEach(w => box.appendChild(el("span", "word", w)));
}
function panelButton(k, title, sub, onClick, cls) {
  const b = el("button", "choice " + (cls || "")); b.type = "button";
  b.appendChild(el("span", "k", String(k)));
  const body = el("span", "ch-body");
  body.appendChild(el("span", "ch-t", title));
  if (sub) body.appendChild(el("span", "ch-sub", sub));
  b.appendChild(body);
  b.addEventListener("click", onClick);
  return b;
}
function revealPanel() {
  $("panel").hidden = false;
  const cards = Array.from(document.querySelectorAll("#panelBody .choice"));
  cards.forEach((c, i) => setTimeout(() => c.classList.add("show"), noMotion() ? 0 : i * 60));
  if (window.innerWidth < 900) $("panel").scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "nearest" });
  renderTop();
}

/* ── 둘러보기: 들른 곳이 제자리에서 펼쳐진다. 한 번에 한 곳만 펼치고 나머지는 한 줄로 접어, 화면이 아래로 길어지지 않는다(2026-12-23) ── */
function renderLook(id, n, stay) {
  const limit = Logic.lookLimit(G, id, n), v = G.visited[id] || [];
  const left = limit - v.length;
  $("panelQ").textContent = "어디를 들러 볼까?";
  $("panelNote").textContent = left > 0 ? left + "곳만 들르면 돼. 궁금한 곳부터 가 봐." + (v.length + left < n.look.spots.length ? " 나중에 물음에 맞는 답이 없으면 한 곳 더 볼 수 있어." : "") : "다 둘러봤어. 들른 곳을 누르면 다시 읽을 수 있어.";
  const body = $("panelBody"); body.innerHTML = "";
  let opened = null;
  Logic.shuffled(n.look.spots, S.sid + id).forEach((s, i) => {
    const seen = v.includes(s.id), open = seen && S.openSpot === s.id, c = CARDS[s.card];
    const box = el("div", "spot" + (open ? " open" : ""));
    const sub = open ? "" : seen ? "📜 " + c.title + " · 눌러서 다시 읽기" : left <= 0 ? "이번에는 들르지 못했어" : "";
    const b = panelButton(i + 1, s.name, sub, () => { if (seen) toggleSpot(id, n, s.id); else visitSpot(id, n, s); }, seen ? "seen" : "");
    b.disabled = !seen && left <= 0;
    b.dataset.spot = s.id;
    if (seen) b.setAttribute("aria-expanded", open ? "true" : "false");
    box.appendChild(b);
    if (open) {
      const d = el("div", "spot-in");
      d.appendChild(el("p", "spot-line", s.line));
      const got = el("div", "line got"); fillCard(got, c); d.appendChild(got);
      box.appendChild(d); opened = box;
    }
    body.appendChild(box);
  });
  $("panelNext").hidden = !(left <= 0 || skip());
  $("panelNext").textContent = "다음으로 →";
  $("panelNext").onclick = () => goNode(n.next);
  $("panelWords").hidden = true;
  if (!stay) { revealPanel(); return; }
  document.querySelectorAll("#panelBody .choice").forEach(c => c.classList.add("show")); // 펼치고 접을 때는 목록이 다시 떠오르지 않는다
  renderTop();
  const b = body.querySelector('[data-spot="' + stay + '"]');
  if (b) b.focus({ preventScroll: true });
  if (opened) opened.scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "nearest" });
}
function visitSpot(id, n, spot) {
  if (!Logic.visit(G, id, n, spot.id)) return;
  save();
  S.openSpot = spot.id;
  if (!matchMedia("(min-width:900px) and (orientation:landscape)").matches) foldLog(); // 한 줄 화면(폰·태블릿 세로)에서는 앞 대사를 접어 고르는 칸을 한눈에
  renderLook(id, n, spot.id);
}
function toggleSpot(id, n, spotId) { S.openSpot = S.openSpot === spotId ? "" : spotId; renderLook(id, n, spotId); }
function fillCard(row, c) {
  row.appendChild(el("b", "got-t", "📜 " + c.title));
  row.appendChild(el("p", "txt", c.text));
  row.appendChild(el("span", "got-p", "교과서 " + c.p + "쪽"));
}
function showCard(cid) {
  const row = el("div", "line got");
  fillCard(row, CARDS[cid]);
  $("log").appendChild(row);
  renderTop();
}

/* ── 갈림길 ── */
function isSlip(c) { return !!c.death && DEATHS[c.death].kind === "slip"; }
/* 고르는 칸 맨 위에 «지금이 언제인지»와 규칙을 늘 띄운다. 어긋난 길이 없는 갈림길에는 규칙을 안 쓴다 */
function renderNow(n) {
  const slip = n.choices.some(isSlip);
  $("panelNow").hidden = false;
  $("nowYear").textContent = "📅 지금은 " + (n.now || EVENTS[curEventId()].year);
  $("nowRule").textContent = slip ? "이때 정말 할 수 있었던 일을 골라. " + (n.slipRule || "아직 없는 것, 이미 끝난 일, 사실과 다른 일") + "을 고르면 " + (G.explore ? "어긋난 길이야." : "등불이 꺼져.") : "";
  $("nowLast").hidden = G.explore || G.lamps !== 1 || !slip;
}
/* 살아남은 순간: 1.8초 뒤나 누르면 이야기로 이어진다 */
let surviveDone = null, surviveTimer = 0;
function showSurvive(done) {
  const eid = curEventId();
  $("svBg").src = "scenes/" + eid + ".webp";
  $("svYear").textContent = EVENTS[eid].year.split(" · ")[0];
  $("svLamps").innerHTML = lampText(G.lamps);
  surviveDone = done;
  $("survive").hidden = false;
  if (!quietEvent()) Sound.play("survive");
  surviveTimer = setTimeout(closeSurvive, 1800);
}
function closeSurvive() {
  if (!surviveDone) return;
  clearTimeout(surviveTimer);
  $("survive").hidden = true;
  const d = surviveDone; surviveDone = null; d();
}
function renderFork(id, n, relicSaid) {
  renderNow(n);
  $("panelQ").textContent = n.q;
  $("panelNote").textContent = Logic.showWhisper(G, id, n, DEATHS) ? "💭 누군가의 귓속말: " + n.whisper : "";
  const body = $("panelBody"); body.innerHTML = "";
  const dead = G.dead[id] || [];
  const all = Logic.shuffled(n.choices, S.sid + id);
  const order = all.filter(c => !Logic.isLocked(G, c));
  order.forEach((c, i) => {
    const gone = dead.includes(c.id);
    const b = panelButton(i + 1, c.t, "", () => pickChoice(id, n, c.id), gone ? "dead" : ""); // 🔑 길은 늘 사는 길이라, 고르기 전에는 표시하지 않는다(2026-12-23 효니 «너무 힌트가 되지 않아?»)
    b.disabled = gone;
    body.appendChild(b);
  });
  all.filter(c => Logic.isLocked(G, c)).forEach(() => {
    const b = panelButton("🔒", "이번에 모은 사료로는 열리지 않는 길이야", "", () => {}, "locked-way");
    b.disabled = true; body.appendChild(b);
  });
  const rl = Logic.relicFor(G, curEra().id);
  if (rl && n.choices.some(c => c.death && DEATHS[c.death].kind === "slip" && !dead.includes(c.id))) {
    body.appendChild(hintButton("틀린 길 하나를 지워 줘", () => useRelic(id, n)));
  }
  $("panelReply").hidden = !relicSaid;
  if (relicSaid) $("panelReply").textContent = relicSaid;
  renderWords(order.map(c => c.t).join(" "));
  revealPanel();
}
/* 힌트 단추: 갈림길과 근거 내기에서 같은 모양, 같은 자리(고르는 칸 맨 아래) */
function hintButton(what, onClick) {
  const b = el("button", "relic-btn"); b.type = "button";
  b.appendChild(el("b", "", "🎁 힌트 쓰기"));
  b.appendChild(el("span", "", what + " · 이번 시대에 한 번"));
  b.addEventListener("click", onClick);
  return b;
}
function useRelic(id, n) {
  const rl = Logic.relicFor(G, curEra().id);
  const gone = Logic.relicPath(G, curEra().id, id, n, DEATHS);
  if (!gone) return;
  const why = DEATHS[n.choices.find(c => c.id === gone).death].why.split(". ")[0].replace(/[.]$/, "") + "."; // 왜 어긋난 길인지 첫 문장
  save();
  if (!quietEvent()) Sound.play("pass");
  renderFork(id, n, "🎁 «" + CARDS[rl.card].title + "» 힌트로 틀린 길 하나를 지웠어. " + why);
}
function pickChoice(id, n, cid) {
  const r = Logic.choose(G, id, n, cid, DEATHS, curEventId());
  save(); // 화면을 바꾸기 전에 저장한다
  if (r.type === "blocked") return;
  if (r.type === "slip") { showDeathScreen(r.death); return; }
  if (r.type === "memory") { showMemoryScreen(r.death); return; }
  clearPanel();
  show("sPlay");
  const ch = n.choices.find(c => c.id === cid);
  const opened = ch.need ? [[null, "🔑 «" + CARDS[ch.need].title + "» 사료를 모은 덕분에 열린 길이었다.", _c]] : [];
  const go = () => playLines(opened.concat(r.then), () => goNode(r.next));
  if (r.next === "END" && n.choices.some(isSlip) && !G.explore && !quietEvent()) showSurvive(go); else go(); // 사건마다 한 번, 담담한 사건은 빼고
}

/* ── 어긋난 죽음 ── */
function showDeathScreen(did) {
  const d = DEATHS[did];
  if (d.kind === "memory") { showMemoryScreen(did); return; }
  const calm = d.tone === "calm";
  $("deathCard").classList.toggle("calm", calm);
  $("deathIcon").textContent = calm ? "📝" : "💀";
  $("deathEyebrow").textContent = "지금은 " + ((nodeOf(G.node) || {}).now || EVENTS[d.event].year).split(" · ")[0] + ", 어긋난 길이었어";
  $("deathTitle").textContent = d.title;
  $("deathWhy").textContent = d.why;
  $("deathPage").textContent = "📖 교과서 " + d.p + "쪽";
  $("deathLamps").innerHTML = G.explore ? "" : lampText(G.lamps);
  $("deathNext").textContent = !G.explore && G.lamps <= 0 ? "등불이 없어… 다음으로" : "그 갈림길로 돌아가기";
  show("sDeath");
  if (!calm) Sound.play("slip");
}
function leaveDeath() {
  G.pendingDeath = null; save();
  beginEvent(curEventId());
  goNode(G.node);
}
/* ── 역사 속 죽음 ── */
function showMemoryScreen(did) {
  const d = DEATHS[did];
  $("memTitle").textContent = d.title;
  $("memWhy").textContent = d.why;
  $("memPage").textContent = "📖 교과서 " + d.p + "쪽";
  show("sMemory");
  if (!quietEvent()) Sound.play("memory");
}
function leaveMemory() { G.pendingDeath = null; save(); goNode(G.node); }

/* ── 심판 ── */
function renderTrial(id, n, hintSaid) {
  $("panelQ").textContent = "❓ " + n.lines[n.lines.length - 1][1]; // 물음을 고르는 칸 바로 위에(앞 글 속에 묻히지 않게, 2026-12-24)
  $("panelNote").textContent = "답이 되는 사료를 하나 골라 줘." + (G.explore ? " 틀려도 괜찮아." : " 틀리면 등불이 하나 꺼져.");
  const body = $("panelBody"); body.innerHTML = "";
  const look = NODES[n.rewind].look.spots.map(s => s.card);
  const mine = Logic.shuffled(look.filter(c => G.cards.includes(c)), S.sid + id);
  const wrong = G.dead[id] || [];
  mine.forEach((c, i) => {
    const b = panelButton(i + 1, "📜 " + CARDS[c].title, CARDS[c].text, () => trialPick(id, n, c), wrong.includes(c) ? "dead" : "");
    b.disabled = wrong.includes(c);
    body.appendChild(b);
  });
  /* 덜 둘러본 곳이 있으면 늘 보인다. 맞는 사료가 없을 때만 보이면 단추가 답을 알려 준다(2026-12-23) */
  if ((G.visited[n.rewind] || []).length < NODES[n.rewind].look.spots.length) body.appendChild(panelButton("🔍", "여기엔 답이 없는 것 같아", "한 곳 더 둘러보기 · 등불은 안 꺼져", () => trialNone(n), "none"));
  if (Logic.relicFor(G, curEra().id)) body.appendChild(hintButton("답 찾는 걸 도와줘", () => useRelicTrial(id, n)));
  /* 미리보기에서 둘러보기를 건너뛰면 낼 사료가 없어 맴돈다. 여기서도 넘어갈 수 있게 한다 */
  $("panelNext").hidden = !skip(); $("panelNext").textContent = "다음으로 →"; $("panelNext").onclick = () => goNode(n.next);
  $("panelReply").hidden = !hintSaid;
  if (hintSaid) $("panelReply").textContent = hintSaid;
  renderWords(mine.map(c => CARDS[c].text).join(" "));
  revealPanel();
}
function useRelicTrial(id, n) {
  const r = Logic.relicTrial(G, curEra().id, id, n, NODES[n.rewind]);
  if (!r) return;
  save();
  if (!quietEvent()) Sound.play("pass");
  renderTop();
  if (r.type === "none") { clearPanel(); playLines([[null, "🎁 힌트: 모은 사료 중에는 답이 없어. 한 곳 더 둘러보자.", _c]], () => goNode(r.next)); return; }
  renderTrial(id, n, r.type === "sure" ? "🎁 힌트: 남은 사료가 맞아. 그걸 골라 봐." : "🎁 힌트: «" + CARDS[r.card].title + "»" + (hasBatchim(CARDS[r.card].title) ? "은" : "는") + " 답이 아니야. 하나를 지웠어.");
}
function trialPick(id, n, cid) {
  const r = Logic.trialCard(G, id, n, cid);
  if (r.type === "blocked") return;
  save();
  if (r.type === "ask") { clearPanel(); renderTop(); playLines([[null, r.reply, _c]].concat(G.explore ? [] : [[null, "등불이 하나 꺼졌다.", _c]]), () => goNode(id, true)); return; }
  clearPanel();
  if (!quietEvent()) Sound.play("pass");
  playLines(n.pass, () => goNode(r.next));
}
function trialNone(n) {
  const r = Logic.trialNoEvidence(G, n);
  save();
  clearPanel();
  const more = (G.visited[r.next] || []).length < NODES[r.next].look.spots.length;
  playLines([[null, n.fallback.line, _c], [null, more ? "다시 둘러보자. 이번에는 한 곳 더 들를 수 있어." : "모은 사료를 다시 읽어 보자.", _c]], () => goNode(r.next));
  renderTop();
}

/* ── 구출 ── */
/* 두 단계(2026-12-28, 효니 «그냥 대강 학번만 입력하고 넘어가»): ① 내가 까닭을 말로 설명 → ② 친구가 문제를 풀어 맞혀야 등불이 켜진다 */
function showRescue(id) {
  const ev = EVENTS[curEventId()], n = nodeOf(id), cause = Logic.rescueCause(G, id, n, DEATHS);
  S.rescue = { id, n, cause, quiz: null, pick: "", miss: 0 };
  $("rescueWhere").textContent = ev.year + " «" + ev.title + "»";
  $("rescueMiss").hidden = true;
  $("friendSid").value = "";
  const tell = (lead, t, mine, why, p) => { $("rescueLead").textContent = lead; $("rescueMineT").textContent = t; $("rescueMine").textContent = mine; $("rescueWhy").textContent = why; $("rescuePage").textContent = p ? "📖 교과서 " + p + "쪽" : ""; };
  if (cause && cause.type === "trial") {
    tell("옆 친구를 불러서 이 물음을 말로 설명해 줘. 친구가 맞는 사료를 찾아내면 등불이 하나 켜져.", "❓ " + n.lines[n.lines.length - 1][1], "네가 낸 사료: 📜 " + CARDS[cause.card].title, "돌아온 말: " + (n.replies[cause.card] || "그 사료로는 설명이 안 돼."), "");
  } else if (cause) {
    const d = DEATHS[cause.death], c = n.choices.find(x => x.death === cause.death);
    tell("옆 친구를 불러서 왜 어긋난 길이었는지 네 말로 설명해 줘. 친구가 문제를 맞히면 등불이 하나 켜져.", "네가 고른 길", c.t, d.why, d.p);
  } else tell("옆 친구를 불러서 이 갈림길을 말로 설명해 줘.", "지금 갈림길", n.q || "", "", "");
  rescueStep(false);
  show("sRescue");
}
function rescueStep(ask) { $("rescueTell").hidden = ask; $("rescueAsk").hidden = !ask; window.scrollTo(0, 0); }
function showRescueAsk() {
  const r = S.rescue, lk = findLook(curEventId());
  r.pick = "";
  r.quiz = Logic.rescueQuiz(r.cause, r.n, lk && lk.node, QUIZ, S.sid + r.id + "#" + r.miss + "#" + G.rescues.length);
  $("rescueErr").textContent = "";
  $("rescueQ").textContent = !r.quiz ? "" : r.cause.type === "trial"
    ? "❓ " + r.n.lines[r.n.lines.length - 1][1] + " — 답이 되는 사료는 어느 것일까?"
    : EVENTS[curEventId()].year.split(" · ")[0] + ", «" + r.n.choices.find(x => x.death === r.cause.death).t + "» — 왜 어긋난 길이었을까?";
  const box = $("rescueOpts"); box.innerHTML = "";
  (r.quiz ? r.quiz.opts : []).forEach((o, i) => {
    const b = panelButton(i + 1, o.card ? "📜 " + CARDS[o.card].title : o.t, o.card ? CARDS[o.card].text : "", () => {
      r.pick = o.id; $("rescueErr").textContent = "";
      box.querySelectorAll(".choice").forEach(x => { x.classList.toggle("picked", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
    }, "show");
    b.setAttribute("aria-pressed", "false");
    box.appendChild(b);
  });
  rescueStep(true);
}
function findLook(eid) {
  const prefix = EVENTS[eid].start.split("_")[0] + "_";
  const id = Object.keys(NODES).find(k => k.startsWith(prefix) && NODES[k].look);
  return id ? { id, node: NODES[id] } : null;
}
function doRescue() {
  const f = $("friendSid").value.trim(), r = S.rescue;
  if (r.quiz && !r.pick) { $("rescueErr").textContent = "답을 하나 골라 줘."; return; }
  const c = skip() ? { ok: true } : Logic.rescueCheck(S.sid, f);
  if (!c.ok) { $("rescueErr").textContent = c.msg; return; }
  if (r.quiz && r.pick !== r.quiz.ok) { // 어느 것이 맞는지는 말하지 않고, 설명부터 다시
    r.miss += 1;
    $("rescueMiss").hidden = false;
    $("rescueMiss").textContent = "친구가 고른 답은 맞는 답이 아니었어. 아래를 다시 읽고 " + (r.miss > 1 ? "교과서도 같이 펴 놓고 " : "") + "한 번 더 설명해 줘.";
    rescueStep(false);
    return;
  }
  const lk = findLook(curEventId());
  const card = Logic.rescue(G, f, lk && lk.id, lk && lk.node, r.quiz && r.cause.type === "trial" ? r.quiz.ok : "", r.miss);
  save();
  beginEvent(curEventId());
  if (card) showCard(card);
  goNode(G.node, true); // 구출로 받은 사료는 접지 않는다
  if (!quietEvent()) Sound.play("rescue");
  pulseLamps();
}
function doRestart() {
  const eid = curEventId();
  Logic.restartEvent(G, eid, EVENTS[eid], NODES);
  save();
  beginEvent(eid);
  goNode(G.node);
}

/* ── 실제 역사 ── */
function showReal() {
  const eid = curEventId(), ev = EVENTS[eid];
  $("realTitle").textContent = ev.year + " · " + ev.title;
  /* 내 선택 → 먼저 짐작 → 펼치기(벤치마크 2차 2026-11-09). 자유 탐험은 길을 기록하지 않아 «내가 고른 길»이 없다 */
  const mine = G.path.filter(p => p.event === eid);
  const ul = $("realMineList"); ul.innerHTML = "";
  mine.forEach(p => ul.appendChild(el("li", p.memory ? "mem" : "", p.t)));
  $("realMine").hidden = !mine.length;
  const b = $("realBody"); b.innerHTML = "";
  ev.real.lines.forEach(t => b.appendChild(el("p", "real-line", t)));
  $("realPage").textContent = "📖 교과서 " + ev.real.p + "쪽";
  $("realGuess").hidden = false;
  $("realShown").hidden = true;
  $("realFinish").hidden = G.explore || st.eraIdx < 2; // 2차시(세 번째 시대부터)에는 사건이 끝날 때마다 마무리로 갈 수 있다
  show("sReal");
  if (skip()) openReal(); // 미리보기는 바로 펼친다
}
/* 정답 공개 순간: 실제 역사 문장이 한 줄씩 떠오름(Scroll-triggered와 같은 0.3초·간격) */
function openReal() {
  $("realGuess").hidden = true;
  $("realShown").hidden = false;
  document.querySelectorAll("#realBody .real-line").forEach((p, i) => setTimeout(() => p.classList.add("show"), noMotion() ? 0 : 80 + i * 160));
  if (window.innerWidth < 900) $("realShown").scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "nearest" });
}
function leaveReal(finish) {
  const done = curEventId();
  if (!st.doneEvents.includes(done)) st.doneEvents.push(done);
  if (G.explore) { exitExploreRun(); return; }
  const tm = st.times["e" + done]; if (tm && !tm.e) tm.e = Date.now();
  st.stepIdx += 1; st.node = null; save();
  if (finish === true) { st.early = true; goEnding(); return; }
  runStep();
}

/* ── 유품: 시대 끝. 사료 1장 + 한 문장을 남기면 다음 시대에서 한 번 돕는다 ── */
function eraCards(eraId) { return st.cards.filter(c => lookEvents(c).some(e => EVENTS[e].era === eraId)); }
function lookEvents(card) {
  return Object.keys(EVENTS).filter(eid => { const lk = findLook(eid); return lk && lk.node.look.spots.some(x => x.card === card); });
}
function renderRelic() {
  const era = curEra(), last = era.id === ERAS.length;
  const mine = eraCards(era.id), kept = st.relics[era.id] || {};
  S.relicPick = mine.includes(kept.card) ? kept.card : "";
  $("rlEra").textContent = era.name + "을 건넜어".replace("을", hasBatchim(era.name) ? "을" : "를");
  $("rlGuide").textContent = last ? "정답은 없어. 제일 기억에 남는 걸로 골라." : "정답은 없어. 뭘 골라도 똑같은 힌트가 돼. 마음에 드는 걸로 골라.";
  $("rlHelp").hidden = last;
  $("rlLabel").textContent = "② " + era.relicQ;
  $("rlNote").textContent = last ? "교실의 너에게 남기는 쪽지야. 마지막 화면에 다시 나와." : "다음 생의 너에게 남기는 쪽지야. 쓴 문장은 다음 시대 첫 화면에 다시 나와.";
  const box = $("rlCards"); box.innerHTML = "";
  mine.forEach((c, i) => {
    const b = panelButton(i + 1, CARDS[c].title, CARDS[c].text, () => pickRelic(c), "show relic-card");
    b.dataset.card = c; b.setAttribute("aria-pressed", "false");
    box.appendChild(b);
  });
  if (S.relicPick) pickRelic(S.relicPick);
  $("rlText").value = kept.text || "";
  $("rlCount").textContent = countChars($("rlText").value);
  $("s5Err").textContent = "";
  $("s5Next").textContent = last ? "교실로 돌아가기" : "유품을 남기고 다음 생으로";
  /* 이 시대에서 본 죽음과 안 가 본 길 */
  const ds = Object.keys(DEATHS).filter(d => DEATHS[d].era === era.id && curFlow().includes(DEATHS[d].event));
  const seen = ds.filter(d => st.dex.includes(d)).length;
  const forks = st.path.filter(p => EVENTS[p.event].era === era.id);
  const other = forks.reduce((a, p) => a + NODES[p.node].choices.length - 1, 0);
  $("rlDex").textContent = "💀 도감(네가 겪은 죽음) " + seen + " / " + ds.length + " · 안 가 본 길 " + other + "개";
  const ul = $("esPath"); ul.innerHTML = "";
  forks.forEach(p => ul.appendChild(el("li", p.memory ? "mem" : "", (p.key ? "🔑 " : "") + p.t)));
  $("esPathCard").hidden = !forks.length;
}
/* 받침이 있으면 을, 없으면 를 */
function hasBatchim(w0) { const w = String(w0).replace(/[^가-힣]+$/, ""), c = w.charCodeAt(w.length - 1) - 44032; return c >= 0 && c < 11172 && c % 28 !== 0; }
function pickRelic(c) {
  S.relicPick = c;
  document.querySelectorAll("#rlCards .choice").forEach(b => { const on = b.dataset.card === c; b.classList.toggle("picked", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
  keepRelic();
}
function keepRelic() { Logic.leaveRelic(st, curEra().id, S.relicPick, $("rlText").value.trim()); save(); } // 쓰는 대로 저장(새로고침해도 남는다)
function relicInput() { $("rlCount").textContent = countChars($("rlText").value); keepRelic(); }
/* 띄어쓰기·문장 부호를 빼고 견준다: 질문을 그대로(또는 거의 다) 옮겨 쓴 것 */
function sameText(a, b) {
  const f = x => String(x).replace(/[^가-힣a-zA-Z0-9]/g, ""), x = f(a), y = f(b);
  return !!x && (y.includes(x) || (x.includes(y) && x.length - y.length < CONFIG.RELIC_MIN));
}
function leaveRelicScreen() {
  const txt = $("rlText").value.trim();
  if (!skip()) {
    if (!S.relicPick) { $("s5Err").textContent = "가져갈 사료를 하나 골라 줘."; return; }
    if (countChars(txt) < CONFIG.RELIC_MIN) { $("s5Err").textContent = CONFIG.RELIC_MIN + "자 넘게 한 문장을 남겨 줘."; return; }
    if (sameText(txt, curEra().relicQ)) { $("s5Err").textContent = "질문을 그대로 옮겼어. 네가 겪은 일로 답을 써 줘."; return; }
  }
  if (!S.relicPick) S.relicPick = eraCards(curEra().id)[0] || "";
  keepRelic();
  const t = st.times[curEra().id]; if (t && !t.e) t.e = Date.now();
  st.stepIdx += 1; st.node = null; save();
  runStep();
}

/* ── 엔딩 ── */
function crossedEras() { return ERAS.filter(e => st.path.some(p => EVENTS[p.event].era === e.id)); }
function renderEnding() {
  const sum = Logic.summary(st, ERAS, DEATHS), eras = crossedEras();
  $("endSummary").textContent = st.charName + " — 시대 " + eras.length + "개를 건너며 갈림길 " + sum.crossed + "곳을 지났고, 등불 " + sum.lampsLost + "개가 꺼졌어. 도감 " + sum.dex + " / " + sum.dexTotal + ".";
  const ti = $("endTitles"); ti.innerHTML = "";
  Logic.titles(st, DEATHS).forEach(t => ti.appendChild(el("li", "", "🏅 " + t)));
  const tl = $("timeline"); tl.innerHTML = "";
  eras.forEach(era => {
    const card = el("div", "tl"); card.style.setProperty("--era", era.color);
    card.appendChild(el("h3", "", era.id + ". " + era.name));
    const rl = st.relics[era.id];
    if (rl && rl.card) card.appendChild(el("p", "tl-relic", "🎁 " + CARDS[rl.card].title + (rl.text ? " — " + rl.text : "")));
    const ul = el("ul");
    const rows = st.path.filter(p => EVENTS[p.event].era === era.id);
    rows.forEach((p, i) => {
      ul.appendChild(el("li", "tl-pick" + (p.memory ? " mem" : ""), p.t));
      NODES[p.node].choices.filter(c => c.id !== p.pick).forEach(c => {
        const hidden = (c.death && !st.dex.includes(c.death)) || (c.need && !st.cards.includes(c.need));
        ul.appendChild(el("li", "tl-other", hidden ? (c.need ? "🔑 ???" : "???") + " (아직 안 가 본 길)" : c.t));
      });
      const nx = rows[i + 1];
      if (!nx || nx.event !== p.event) ul.appendChild(el("li", "tl-real", "📖 실제: " + EVENTS[p.event].real.lines[0]));
    });
    card.appendChild(ul);
    tl.appendChild(card);
  });
  renderReview();
  /* 마지막 글: 건넌 시대의 질문 가운데 하나만 골라 쓴다 */
  if (!eras.some(e => e.id === st.essayEra)) st.essayEra = 0;
  const pick = $("endEras"); pick.innerHTML = "";
  eras.forEach(e => {
    const b = el("button", "era-chip", e.name); b.type = "button"; b.dataset.era = e.id;
    b.addEventListener("click", () => pickEssay(e.id));
    pick.appendChild(b);
  });
  $("endWrite").hidden = st.submitted; $("toWrite").hidden = st.submitted;
  $("endText").value = st.essay || "";
  $("endCount").textContent = countChars($("endText").value);
  showEssayQ();
  $("keepGoing").hidden = !(st.early && !st.submitted);
  $("submitBtn").disabled = st.submitted;
  $("submitBtn").textContent = st.submitted ? "제출 완료" : "제출하고 복사하기";
  $("copyBtn").hidden = !st.submitted;
  $("exploreBtn").hidden = !st.submitted;
  updateRealCount();
  renderPadlet();
}
function pickEssay(id) { st.essayEra = id; save(); showEssayQ(); updateRealCount(); }
function showEssayQ() {
  const era = ERAS.find(e => e.id === st.essayEra);
  document.querySelectorAll("#endEras .era-chip").forEach(b => { const on = Number(b.dataset.era) === st.essayEra; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
  $("essayBox").hidden = !era;
  $("essayNote").textContent = S.write ? "건넌 시대 하나를 골라 질문에 답해 줘. 정답은 없어." : "쓰고 싶으면 건넌 시대 하나를 골라 질문에 답해 줘. 안 쓰고 제출해도 돼.";
  if (!era) return;
  $("esQ").textContent = era.essay.q;
  const o = $("esOpts"); o.innerHTML = "";
  era.essay.opts.forEach(op => { const d = el("div", "es-opt"); d.appendChild(el("b", "", op.t)); d.appendChild(el("span", "", op.d)); o.appendChild(d); });
  $("esHint").textContent = era.essay.hint + " (교과서 " + era.essay.pages + "쪽)"; $("esHint").hidden = true;
}
/* 끝나고 틀린 것만 복기(벤치마크 2차): 어긋난 죽음·심판에서 틀린 사료와 그 까닭·쪽수. 카드가 보이는 순간 한 장씩 떠오름 */
function renderReview() {
  const items = Logic.reviewList(st, DEATHS, CARDS, NODES, ASKS);
  const box = $("reviewList"); box.innerHTML = "";
  $("reviewNone").hidden = !!items.length;
  items.forEach(it => {
    const d = el("div", "review " + it.kind);
    d.appendChild(el("b", "", (it.kind === "slip" ? (it.calm ? "📝 " : "💀 ") : "📜 물음에 낸 사료: ") + it.title));
    d.appendChild(el("p", "", it.why));
    d.appendChild(el("span", "got-p", "교과서 " + it.p + "쪽"));
    box.appendChild(d);
  });
  const cards = Array.from(box.children);
  if (noMotion() || !("IntersectionObserver" in window)) { cards.forEach(c => c.classList.add("show")); return; }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const i = cards.indexOf(e.target);
    setTimeout(() => e.target.classList.add("show"), (i % 6) * 50);
    io.unobserve(e.target);
  }), { threshold: 0.15 });
  cards.forEach(c => io.observe(c));
}
function scrollTimeline(dir) { $("timeline").scrollBy({ left: dir * 240, behavior: noMotion() ? "auto" : "smooth" }); }
/* 복사 글: 학생 본문 중심. 유품 이름만 짧게 붙인다 */
function buildOutText() {
  const parts = [];
  ERAS.forEach(era => { const x = st.relics[era.id]; if (x && x.text) parts.push("[" + (x.card ? CARDS[x.card].title : era.name) + "] " + x.text); });
  const t = $("endText").value.trim();
  if (t) parts.push(t);
  return parts.join("\n") || S.outText;
}
function updateRealCount() {
  const body = Object.values(st.relics).map(x => x.text || "").concat([$("endText").value]).map(countChars).reduce((a, b) => a + b, 0);
  $("realCount").textContent = st.submitted ? "" : "실제 쓴 글자(양식 빼고): " + body + "자";
}
async function submitAll() {
  if (S.sending || st.submitted) return;
  st.essay = $("endText").value.trim();
  if (S.write && !skip()) {
    if (!st.essayEra) { $("s6Err").textContent = "글로 쓸 시대를 하나 골라 줘."; return; }
    if (countChars(st.essay) < CONFIG.ESSAY_MIN) { $("s6Err").textContent = "최소 " + CONFIG.ESSAY_MIN + "자는 써 줘. 고른 쪽과 그 까닭이면 돼."; return; }
  }
  $("s6Err").textContent = "";
  S.sending = true; $("submitBtn").disabled = true; $("submitBtn").textContent = "보내는 중…";
  const sum = Logic.summary(st, ERAS, DEATHS);
  const out = buildOutText();
  const copyP = Promise.race([copyText(out), new Promise(r => setTimeout(() => r(false), 3000))]); // 클릭 직후에 복사를 먼저 시작해야 브라우저가 허용한다
  const payload = {
    studentId: S.sid, studentName: S.name, gameName: CONFIG.GAME_NAME,
    choiceSummary: "갈림길 " + sum.crossed + "곳 / 등불 꺼짐 " + sum.lampsLost + "개 / 도감 " + sum.dex + "종 / 구출 " + sum.rescues + "번",
    diffSummary: "",
    reflection: out, // 시트 G열: 유품 한 문장들 + 마지막 글
    choicesJson: JSON.stringify({
      v: 3, sid: S.sid, name: S.name, ban: S.ban, charName: st.charName, mode: S.mode,
      path: st.path.map(p => ({ node: p.node, pick: p.pick })), deaths: st.deathLog.map(d => d.id), dex: st.dex,
      lampsLost: st.lampsLost, rescues: st.rescues, relics: st.relics, relicUsed: st.relicUsed, keys: st.keys, asks: st.asks, run: S.run, essayEra: st.essayEra, essay: st.essay, early: !!st.early, eras: crossedEras().map(e => e.id), orders: orderLog(), unfair: st.unfair, extras: st.doneEvents.filter(e => EVENTS[e] && EVENTS[e].extra), mins: eraMinutes(), ts: new Date().toISOString()
    })
  };
  Object.assign(payload, FocusGuard.payload());
  try { await postToSheet(payload); }
  catch (e) {
    $("s6Err").textContent = e.locked ? e.message : "저장이 안 됐어. 인터넷을 확인하고 다시 눌러 줘.";
    S.sending = false; $("submitBtn").disabled = false; $("submitBtn").textContent = "제출하고 복사하기";
    return;
  }
  const copied = await copyP;
  S.sending = false; S.outText = out; st.submitted = true;
  try { sessionStorage.setItem(storeKey() + ":out", out); } catch (e) { /* 막히면 메모리만 */ }
  st.essay = ""; Object.values(st.relics).forEach(x => { x.text = ""; }); // 제출한 글은 공용 태블릿에 남기지 않는다(복사는 이 화면에서만)
  save();
  $("s6Err").textContent = "";
  $("submitBtn").textContent = "제출 완료";
  $("copyBtn").hidden = false;
  $("exploreBtn").hidden = false;
  $("realCount").textContent = "";
  $("endWrite").hidden = true; $("toWrite").hidden = true; $("keepGoing").hidden = true;
  renderPadlet();
  $("outMsg").textContent = S.preview ? "미리보기라 저장하지 않았어." : (copied ? "제출했고 글도 복사했어!" : "제출했어! 복사가 안 됐으니 «다시 복사»를 눌러 줘.");
}
/* 시대마다, 사건마다(e로 시작하는 칸) 걸린 분(길이를 맞출 때 보려고 남긴다). 차시가 끼면 길게 잡히니 90분 넘는 값은 뺀다 */
function eraMinutes() {
  const out = {};
  Object.entries(st.times).forEach(([id, t]) => { if (t.s && t.e && t.e - t.s < 90 * 60000) out[id] = Math.round((t.e - t.s) / 6000) / 10; });
  return out;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = el("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
    ta.remove();
    return ok;
  }
}
async function copyOut() {
  const text = S.outText || buildOutText();
  if (!text) { $("outMsg").textContent = st.submitted ? "제출한 글은 이 태블릿에 남겨 두지 않아. 다시 복사할 수 없어." : "복사할 글이 아직 없어."; return; }
  const ok = await copyText(text);
  $("outMsg").textContent = !ok ? "복사가 안 됐어. 한 번 더 눌러 줘." : (st.submitted ? "복사했어. 필요한 곳에 붙여넣기 해." : "복사했어. 제출 버튼도 꼭 눌러 줘!");
}

/* ── 가장 억울한 죽음(1차시 끝, 반 전체가 까닭 맞히기): 고른 장면과 행동만 크게 보이고 까닭은 가린다 ── */
let unfairList = [], unfairAt = null;
function showUnfair() {
  unfairList = Logic.unfairList(st, DEATHS, NODES);
  unfairAt = null;
  renderUnfair(); show("sUnfair");
}
function unNow(x) { return NODES[x.node].now || EVENTS[DEATHS[x.death].event].year; }
function badChoice(x) { return NODES[x.node].choices.find(c => c.death === x.death); }
function renderUnfair() {
  const died = unfairList.length && unfairList[0].kind === "death";
  $("unPick").hidden = !!unfairAt; $("unShow").hidden = !unfairAt;
  if (!unfairAt) {
    $("unTitle").textContent = died || !unfairList.length ? "💀 가장 억울한 죽음" : "😮 가장 아슬아슬했던 갈림길";
    $("unNote").textContent = !unfairList.length ? "아직 고를 만한 갈림길이 없어." : died ? "네가 겪은 죽음에서 친구들에게 보여 줄 하나를 골라." : "한 번도 안 죽었네! 네가 고르지 않고 비켜 간 길 하나를 골라.";
    const box = $("unList"); box.innerHTML = "";
    unfairList.forEach((x, i) => box.appendChild(panelButton(i + 1, badChoice(x).t, unNow(x), () => { unfairAt = x; st.unfair = x; save(); renderUnfair(); window.scrollTo(0, 0); }, "show")));
    return;
  }
  const d = DEATHS[unfairAt.death];
  $("unImg").src = "scenes/" + d.event + ".webp";
  $("unNow").textContent = "📅 " + unNow(unfairAt);
  $("unRole").textContent = "나는 " + EVENTS[d.event].role + ".";
  $("unAct").textContent = "«" + badChoice(unfairAt).t + "»";
  $("unEnd").textContent = unfairAt.kind === "death" ? "이걸 골랐다가 죽었다. 왜일까?" : "이걸 골랐다면 죽었다. 왜일까?";
  $("unWhy").hidden = true; $("unOpen").hidden = false;
  $("unWhyT").textContent = d.why; $("unWhyP").textContent = "📖 교과서 " + d.p + "쪽";
}
function openUnfair() { $("unWhy").hidden = false; $("unOpen").hidden = true; $("unWhy").scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "nearest" }); }

/* ── 자유 탐험(제출 뒤, 미리보기): 임시 상태로 움직여 제출 기록은 그대로다. 도감만 공유한다 ── */
function renderExplore(from) {
  if (typeof from === "string") S.exploreFrom = from;
  const waiting = S.exploreFrom === "era"; // 다음 시대를 기다리는 동안에는 이미 건넌 사건만
  $("exploreTitle").textContent = waiting ? "🗝️ 덤 사건" : "🧭 덤 사건과 자유 탐험";
  $("exploreNote").textContent = waiting ? "본 이야기에는 없는 사건이야. 건넌 사건에서 안 골라 본 길을 골라 봐도 돼. 안 해도 괜찮고, 등불은 꺼지지 않아." : "등불 걱정 없이 어떤 사건이든 다시 해 봐. 제출한 기록은 그대로 있고, 새로 본 것만 도감에 더해져.";
  const box = $("exploreList"); box.innerHTML = "";
  if (S.preview && !waiting) {
    box.appendChild(el("h3", "", "연표 맞추기"));
    Object.keys(ORDERS).filter(n => ORDERS[n].length).forEach(n => {
      const b = el("button", "btn ghost", n === "1" ? "연표 ① 1차시 끝" : "연표 ② 마지막 글 앞"); b.type = "button";
      b.appendChild(el("span", "ex-sub", "사건 " + [].concat(...ORDERS[n]).length + "개")); b.addEventListener("click", () => showOrder(Number(n), true)); box.appendChild(b);
    });
  }
  const drawer = Object.keys(EVENTS).filter(e => EVENTS[e].extra && (!waiting || EVENTS[e].extra === 1)); // 1차시 끝에는 1차시 덤만
  const rows = [[EXTRA_ERA, drawer]].concat(ERAS.map(era => [era, era.flow.filter(f => typeof f === "string" && (!waiting || st.doneEvents.includes(f)))]));
  rows.forEach(([era, evs]) => {
    if (!evs.length) return;
    box.appendChild(el("h3", "", era.id ? era.name : "🗝️ " + era.name));
    evs.forEach(eid => {
      const ev = EVENTS[eid], ds = Object.keys(DEATHS).filter(d => DEATHS[d].event === eid);
      const b = el("button", "btn ghost", ev.title); b.type = "button";
      b.appendChild(el("span", "ex-sub", ev.year + (ev.extra && st.doneEvents.includes(eid) ? " · ✅ 해 봤어" : "") + " · 💀 겪은 죽음 " + ds.filter(d => st.dex.includes(d)).length + "/" + ds.length));
      b.addEventListener("click", () => startExploreRun(eid));
      box.appendChild(b);
    });
  });
  show("sExplore");
}
function leaveExplore() {
  G = st; exploreEvent = null; save();
  if (S.exploreFrom === "era") { enterEra(); return; }
  if (S.exploreFrom === "end") { renderEnding(); show("s6"); return; }
  show("s0");
}
function startExploreRun(eid) {
  G = Logic.newState(); G.explore = true; G.dex = st.dex; G.charName = st.charName;
  G.eraIdx = Math.max(0, EVENTS[eid].era - 1);
  exploreEvent = eid;
  nextExploreAsk(eid);
  G.node = EVENTS[eid].start;
  beginEvent(eid);
  goNode(G.node);
}
/* 자유 탐험에서는 들어갈 때마다 다음 물음이 나온다(본 게임에서 받은 물음 다음부터) */
function nextExploreAsk(eid) {
  const pre = EVENTS[eid].start.split("_")[0] + "_", tid = Object.keys(ASKS).find(k => k.startsWith(pre));
  if (!tid) return;
  const had = st.asks && st.asks[tid] >= 0 ? st.asks[tid] : -1;
  S.exploreN[eid] = (S.exploreN[eid] || 0) + 1;
  G.asks[tid] = (had + S.exploreN[eid]) % (1 + ASKS[tid].list.length);
}
function exitExploreRun() { save(); stopLines(); G = st; exploreEvent = null; renderExplore(); }
function stopLines() { finishTyping(); S.queue = []; S.playing = false; S.onDone = null; $("nextBtn").hidden = true; }

/* ── v10 (2026-11-26) 처음부터 다시 하기: 아무렇게나 찍고 제출한 학생이 이 기기에서 다시 할 길이 없었다(효니 쪽지).
 * 백엔드는 제출마다 새 행을 쓰고 최신 행을 기록으로 보므로, 끝까지 가서 다시 내면 앞 제출을 대신한다.
 * 저장된 진행(학번별)을 지우고 이름 짓기부터. 확인은 앱 안 시트로(브라우저 confirm 창 쓰지 않음). 효과음 켬·끔은 기기 설정이라 그대로. ── */
function askRedo() {
  openSheet("🔄 처음부터 다시 할까?", b => {
    b.appendChild(el("p", "", st.submitted
      ? "앞에서 낸 기록은 선생님께 그대로 있어. 다시 끝까지 가서 제출하면 새 제출이 앞의 것을 대신해."
      : "지금까지 건넌 길과 쓴 글이 모두 지워져."));
    b.appendChild(el("p", "note", "주인공 이름부터 다시 짓고 첫 시대부터 시작해. 모은 사료·도감·유품도 처음으로 돌아가고, 만나는 상황도 달라질 수 있어."));
    const row = el("div", "row");
    const yes = el("button", "btn", "처음부터 다시 하기"); yes.type = "button"; yes.id = "redoYes";
    yes.addEventListener("click", doRedo);
    const no = el("button", "btn ghost", "그대로 둘래"); no.type = "button";
    no.addEventListener("click", () => { $("sheet").hidden = true; });
    row.appendChild(yes); row.appendChild(no);
    b.appendChild(row);
  });
}
function doRedo() {
  if (S.sending) return; // 보내는 중에는 지우지 않는다
  $("sheet").hidden = true;
  stopLines(); exploreEvent = null;
  try { localStorage.removeItem(storeKey()); sessionStorage.removeItem(storeKey() + ":out"); } catch (e) { /* 막히면 메모리만 */ }
  st = Logic.newState(); G = st;
  nextRun(); S.exploreN = {};
  S.outText = "";
  S.mode = S.urlMode; // 앞 판의 모드 말고 이번 주소의 모드로
  ["s6Err", "outMsg", "realCount", "s1Err"].forEach(id => { if ($(id)) $(id).textContent = ""; });
  $("endText").value = "";
  $("charName").value = "";
  show("s1");
}

/* ── 모은 사료·도감 ── */
function openSheet(title, fill) {
  $("sheetTitle").textContent = title;
  const b = $("sheetBody"); b.innerHTML = "";
  fill(b);
  $("sheet").hidden = false;
}
function openCards() {
  openSheet("📜 모은 사료", b => {
    if (!G.cards.length) { b.appendChild(el("p", "note", "아직 모은 사료가 없어. 둘러보면 모여.")); return; }
    G.cards.forEach(id => {
      const c = CARDS[id], d = el("div", "src-card");
      d.appendChild(el("b", "", c.title));
      d.appendChild(el("p", "", c.text));
      d.appendChild(el("span", "got-p", "교과서 " + c.p + "쪽"));
      b.appendChild(d);
    });
  });
}
function openDex() {
  const all = Object.keys(DEATHS), sum = Logic.summary(st, ERAS, DEATHS);
  openSheet("💀 도감 " + sum.dex + " / " + sum.dexTotal, b => {
    b.appendChild(el("p", "note", "도감은 네가 겪은 죽음을 모은 곳이야. 지나간 사건의 칸에는 단서가 보여. 제출하면 자유 탐험에서 빈칸을 채울 수 있어."));
    ERAS.concat(EXTRA_ERA).forEach(era => {
      const mine = all.filter(k => DEATHS[k].era === era.id && (era.id || st.dex.includes(k) || st.doneEvents.includes(DEATHS[k].event))); // 덤은 해 본 것만
      if (!mine.length) return;
      b.appendChild(el("h3", "dex-era", era.name));
      mine.forEach(k => {
        const d = DEATHS[k], seen = st.dex.includes(k), passed = st.doneEvents.includes(d.event);
        const row = el("div", "dex " + d.kind + (seen ? " seen" : ""));
        row.appendChild(el("b", "", seen ? (d.kind === "memory" ? "🕯 " : d.tone === "calm" ? "📝 " : "💀 ") + d.title : "??? "));
        row.appendChild(el("p", "", seen ? d.why : (passed ? d.clue : "아직 지나가지 않은 사건이야.")));
        if (seen) row.appendChild(el("span", "got-p", "교과서 " + d.p + "쪽"));
        b.appendChild(row);
      });
    });
  });
}

/* ── 조작: 터치(이야기 칸 누르기)·스페이스·엔터·숫자키 ── */
function onKey(e) {
  if (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
  if (surviveDone) { if (e.key === " " || e.key === "Enter") { e.preventDefault(); closeSurvive(); } return; }
  if (!$("sheet").hidden) { if (e.key === "Escape") $("sheet").hidden = true; return; }
  if (!$("sPlay").hidden && (e.key === " " || e.key === "Enter") && (S.playing || S.typing)) { e.preventDefault(); nextLine(); return; }
  if (!$("sPlay").hidden && !$("panel").hidden && !S.playing && /^[1-6]$/.test(e.key)) {
    const b = document.querySelectorAll("#panelBody .choice")[Number(e.key) - 1];
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  }
}
function onStageTap(e) {
  if (e.target.closest && e.target.closest(".term")) return; // 낱말 풀이를 누른 것
  if (S.playing || S.typing) nextLine();
}

/* ── 부팅 (모든 함수 선언 뒤, 파일 맨 마지막) ── */
function init() {
  const q = new URLSearchParams(location.search);
  S.preview = q.get("preview") === "1";
  S.urlMode = S.mode = ["1", "3"].includes(q.get("mode")) ? Number(q.get("mode")) : 2;
  S.write = q.get("write") !== "0";
  S.upto = Logic.uptoOn(q.get("upto"), q.get("all"), new Date());
  let sid = (q.get("sid") || "").trim(), name = (q.get("name") || "").trim();
  if (S.preview) { $("previewBar").hidden = false; if (!sid) sid = "30500"; if (!name) name = "미리보기"; $("pvJump").hidden = false; }
  $("sid").value = sid; $("sname").value = name;
  if (!S.preview && parseSid(sid) && name) {
    $("idFields").hidden = true;
    $("knownWho").hidden = false;
    $("knownWho").textContent = name + " (" + sid + ")";
  }

  $("startBtn").addEventListener("click", startApp);
  $("s1Next").addEventListener("click", makeChar);
  $("eraGo").addEventListener("click", () => { runStep(); });
  $("eraWait").addEventListener("click", () => renderExplore("era"));
  $("eraUnfair").addEventListener("click", showUnfair);
  $("unOpen").addEventListener("click", openUnfair);
  $("unOther").addEventListener("click", () => { unfairAt = null; renderUnfair(); window.scrollTo(0, 0); });
  $("unBack").addEventListener("click", enterEra);
  $("unBack2").addEventListener("click", enterEra);
  $("eraFinish").addEventListener("click", () => askFinish());
  $("keepGoing").addEventListener("click", keepGoing);
  $("orderCheck").addEventListener("click", checkOrder);
  $("orderNext").addEventListener("click", nextOrder);
  $("orderSkip").addEventListener("click", skipOrder);
  document.addEventListener("pointermove", moveDrag, { passive: false });
  document.addEventListener("pointerup", e => endDrag(e, false));
  document.addEventListener("pointercancel", e => endDrag(e, true));
  $("toWrite").addEventListener("click", () => $("endWrite").scrollIntoView({ behavior: noMotion() ? "auto" : "smooth", block: "start" }));
  $("stage").addEventListener("click", onStageTap);
  $("deathNext").addEventListener("click", leaveDeath);
  $("memNext").addEventListener("click", leaveMemory);
  $("pracNext").addEventListener("click", leavePractice);
  $("survive").addEventListener("click", closeSurvive);
  $("rescueGo").addEventListener("click", showRescueAsk);
  $("rescueBack").addEventListener("click", () => rescueStep(false));
  $("rescueBtn").addEventListener("click", doRescue);
  $("restartBtn").addEventListener("click", doRestart);
  $("realNext").addEventListener("click", () => leaveReal());
  $("realFinish").addEventListener("click", () => askFinish(() => leaveReal(true)));
  $("realOpen").addEventListener("click", openReal);
  $("tbSound").addEventListener("click", () => { Sound.toggle(); renderSound(); });
  $("esHintBtn").addEventListener("click", () => { $("esHint").hidden = !$("esHint").hidden; });
  $("rlText").addEventListener("input", relicInput);
  $("s5Next").addEventListener("click", leaveRelicScreen);
  $("tlPrev").addEventListener("click", () => scrollTimeline(-1));
  $("tlNext").addEventListener("click", () => scrollTimeline(1));
  $("endText").addEventListener("input", () => { $("endCount").textContent = countChars($("endText").value); st.essay = $("endText").value; save(); updateRealCount(); });
  $("submitBtn").addEventListener("click", submitAll);
  $("copyBtn").addEventListener("click", copyOut);
  $("endDex").addEventListener("click", openDex);
  $("exploreBtn").addEventListener("click", () => renderExplore("end"));
  $("redoBtn").addEventListener("click", askRedo);
  $("exploreBack").addEventListener("click", leaveExplore);
  $("exitExplore").addEventListener("click", e => { e.stopPropagation(); exitExploreRun(); });
  $("tbCards").addEventListener("click", openCards);
  $("tbDex").addEventListener("click", openDex);
  $("sheetClose").addEventListener("click", () => { $("sheet").hidden = true; });
  $("pvJump").addEventListener("click", () => { S.sid = $("sid").value.trim() || "30500"; S.name = $("sname").value.trim() || "미리보기"; st.charName = "미리보기"; renderExplore("start"); });
  document.addEventListener("keydown", onKey);
  Glossary.start({ terms: GLOSSARY, skip: ["#topbar", ".word-skip", "#orderHelp"] }); // 어려운 낱말 풀이
}

init();
