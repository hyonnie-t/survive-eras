/* 시대를 건너 살아남기 — 판정 로직(logic.js). 화면을 건드리지 않는다. 같은 입력이면 늘 같은 결과(상황 뽑기도 «학번 + 몇 번째 판»으로 정한다). */
const Logic = (() => {
  const LAMPS = 3;

  /* 학번·노드로 만든 씨앗으로 섞는다: 같은 학생은 늘 같은 순서, 다른 학생은 다른 순서 */
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function shuffled(arr, seedText) {
    const a = arr.slice();
    let s = hash(seedText);
    for (let i = a.length - 1; i > 0; i--) {
      s = Math.imul(s ^ (s >>> 15), 2654435761) >>> 0;
      const j = s % (i + 1);
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function newState() {
    return {
      charName: "", eraIdx: 0, orders: {}, unfair: null, stepIdx: 0, flow: null, node: null, lamps: LAMPS,
      flags: {}, cards: [], visited: {}, extraLook: {}, dead: {}, eventDeaths: {},
      path: [], deathLog: [], dex: [], rescues: [],
      pendingDeath: null, pendingReal: null, atEnding: false, submitted: false, explore: false,
      lampsLost: 0, doneEvents: [], trialMiss: [],
      relics: {}, relicUsed: {}, relicAt: {}, asks: {}, keys: [], times: {}, practice: "", early: false, essayEra: 0, essay: ""
    };
  }

  /* ── 연표 맞추기: 겪은 사건만 세 장 이상씩 묶어서. 세 장이 안 되면 건너뛴다(done). slots는 지금까지 놓은 자리 전부, fixed는 앞에서 맞혔거나 놓아 준 자리 ── */
  function newOrder(did, stages) {
    const all = [].concat(...stages).filter(e => did.includes(e)), out = [];
    if (all.length < 3) return { sets: [], i: 0, slots: [], fixed: [], miss: [], done: true };
    /* 세 장 이상씩 고르게 나눈다(8장이면 4+4, 7장이면 3+4). 남는 장은 뒤 묶음부터 */
    const n = Math.max(1, Math.floor(all.length / 3)), base = Math.floor(all.length / n), extra = all.length % n;
    for (let k = 0, at = 0; k < n; k++) { const len = base + (k >= n - extra ? 1 : 0); out.push(all.slice(at, at + len)); at += len; }
    return { sets: out, i: 0, slots: out[0].map(() => null), fixed: [], miss: out.map(() => 0), done: false };
  }
  function orderAnswer(o) { return [].concat(...o.sets); }
  /* 카드를 자리에 놓는다. 있던 카드는 내 카드가 있던 자리로(카드 칸에서 왔으면 카드 칸으로) 간다. to가 -1이면 카드 칸으로. 맞힌 자리는 못 바꾼다 */
  function orderPlace(o, eid, to) {
    const from = o.slots.indexOf(eid);
    if (!o.sets[o.i].includes(eid) || o.fixed.includes(from) || o.fixed.includes(to) || to >= o.slots.length) return false;
    if (to < 0) { if (from >= 0) o.slots[from] = null; return true; }
    const was = o.slots[to];
    if (from >= 0) o.slots[from] = was;
    o.slots[to] = eid;
    return true;
  }
  /* 틀리면 이웃한 두 자리 가운데 뒤집힌 첫 짝을 [먼저인 것, 나중인 것]으로 준다. 두 번째 틀릴 때부터는 한 장을 제자리에 놓아 준다(help) */
  function orderCheck(o) {
    if (o.slots.some(x => !x)) return { type: "empty" };
    const ans = orderAnswer(o), at = e => ans.indexOf(e);
    const k = o.slots.findIndex((e, i) => i + 1 < o.slots.length && at(e) > at(o.slots[i + 1]));
    if (k < 0) { o.fixed = o.slots.map((e, i) => i); return { type: "right" }; }
    const r = { type: "wrong", pair: [o.slots[k + 1], o.slots[k]], help: "" };
    o.miss[o.i] += 1;
    if (o.miss[o.i] >= 2) {
      const w = o.slots.findIndex((e, i) => e !== ans[i]);
      r.help = ans[w];
      orderPlace(o, ans[w], w);
      o.fixed.push(w);
    }
    return r;
  }
  function orderNext(o) {
    if (o.i + 1 >= o.sets.length) { o.done = true; return; }
    o.i += 1;
    o.slots = o.slots.concat(o.sets[o.i].map(() => null));
  }

  /* 씨앗으로 0 ~ n-1 가운데 하나. 같은 씨앗이면 늘 같은 값 */
  function pickOf(n, seedText) {
    let h = hash(seedText);
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); // 이웃한 학번끼리도 고르게 흩어지게
    return ((h ^ (h >>> 16)) >>> 0) % n;
  }
  /* 모드에 따른 시대 진행표: 1 = 공통 2개 / 2 = 공통 2개 + 나머지에서 하나 뽑기(학생마다 다름) / 3 = 모두 */
  function flowOf(era, events, mode, seed) {
    const rest = era.flow.filter(f => !f.relic && events[f].tier !== "공통");
    const one = rest[pickOf(rest.length, seed + ":flow:" + era.id)];
    return era.flow.filter(f => f.relic || events[f].tier === "공통" || mode >= 3 || (mode === 2 && f === one));
  }
  /* 시대를 시작할 때 사건 순서를 저장해 둔다. stepIdx는 «몇 번째 칸»이라, 사건을 더해 다시 배포해도 하던 시대의 자리가 밀리지 않는다 */
  function fixFlow(st, era, events, mode, seed) {
    st.flow = { era: era.id, ids: flowOf(era, events, mode, seed).filter(f => typeof f === "string") };
  }
  /* 저장된 순서대로. flow가 없는 저장본은 2026-12-23 전에 시작한 시대라 그때 순서(기본 사건 없음)를 쓴다 */
  function savedFlow(st, era, events, mode) {
    if (st.flow && st.flow.era === era.id && st.flow.ids.every(id => events[id])) return st.flow.ids.concat({ relic: true });
    return era.flow.filter(f => f.relic || events[f].tier === "공통" || (mode >= 3 && events[f].tier === "유연"));
  }

  /* ── 바뀌는 상황: 근거 내기의 물음을 학생마다 다르게. 한번 정해진 물음은 저장해서 새로고침해도 그대로다 ── */
  function pickAsk(st, nodeId, asks, seed) {
    const n = 1 + (asks[nodeId] ? asks[nodeId].list.length : 0);
    st.asks = st.asks || {};
    if (!(st.asks[nodeId] >= 0 && st.asks[nodeId] < n)) st.asks[nodeId] = (st.dead[nodeId] || []).length ? 0 : pickOf(n, seed + ":ask:" + nodeId); // 이미 사료를 낸 옛 저장본은 그때 물음(0번)
    return st.asks[nodeId];
  }
  /* 원래 심판 노드에 i번 물음을 끼운 노드. 0번은 원래 물음 */
  function askNode(node, nodeId, asks, i) {
    const a = i > 0 && asks[nodeId] && asks[nodeId].list[i - 1];
    if (!a) return Object.assign({}, node, { ask: 0 });
    return Object.assign({}, node, { ask: i, lines: [a.q], ok: a.ok, pass: a.pass, replies: a.replies, fallback: { t: "딱 맞는 건 못 찾았다고 솔직하게 말한다", line: asks[nodeId].none } });
  }

  /* 🔑 길: 그 사료를 모았을 때만 고를 수 있다 */
  function isLocked(st, ch) { return !!ch.need && !st.cards.includes(ch.need); }

  /* ── 유품: 시대 끝에 사료 1장과 한 문장을 남기면, 바로 다음 시대에서 한 번 돕는다 ── */
  function leaveRelic(st, eraId, card, text) { st.relics[eraId] = { card, text }; }
  /* 지금 시대에서 쓸 수 있는 유품(앞 시대에서 남긴 것, 아직 안 쓴 것). 없으면 null */
  function relicFor(st, eraId) {
    if (st.explore || st.relicUsed[eraId]) return null;
    const r = st.relics[eraId - 1];
    return r && r.card ? r : null;
  }
  /* 유품 꺼내기: 이 갈림길의 어긋난 길 하나를 지운다. 등불은 꺼지지 않고 도감에도 안 들어간다 */
  function relicPath(st, eraId, nodeId, node, deaths) {
    if (!relicFor(st, eraId)) return null;
    const dead = st.dead[nodeId] || [];
    const bad = node.choices.find(c => c.death && deaths[c.death].kind === "slip" && !dead.includes(c.id));
    if (!bad) return null;
    st.dead[nodeId] = dead.concat(bad.id);
    st.relicUsed[eraId] = "path"; st.relicAt = Object.assign({}, st.relicAt, { [eraId]: nodeId });
    return bad.id;
  }
  /* 열어 둘 마지막 시대. all(YYYY-MM-DD)이 오늘이거나 지났으면 모두 연다: 포털 주소 하나로 1·2차시를 같이 쓴다. 날짜는 기기 시각 */
  function uptoOn(upto, all, now) {
    const p = x => String(x).padStart(2, "0"), today = now.getFullYear() + "-" + p(now.getMonth() + 1) + "-" + p(now.getDate());
    if (/^\d{4}-\d{2}-\d{2}$/.test(all || "") && today >= all) return 4;
    return Math.min(4, Math.max(1, Number(upto) || 4));
  }
  /* 근거 내기에서 힌트(유품) 쓰기(2026-12-24). 맞는 사료를 모았으면 틀린 사료 하나를 지우고(strike), 지울 게 없으면 남은 것이 맞다고 알려 준다(sure).
     맞는 사료를 못 모았으면 그 사실을 알려 주고 한 곳 더 보러 간다(none). 단추는 어느 경우에나 보인다: 보이고 안 보이는 것이 답을 알려 주지 않게 */
  function relicTrial(st, eraId, nodeId, node, lookNode) {
    if (!relicFor(st, eraId)) return null;
    const dead = st.dead[nodeId] || [];
    const mine = lookNode.look.spots.map(s => s.card).filter(c => st.cards.includes(c));
    let r;
    if (!mine.some(c => node.ok.includes(c))) { trialNoEvidence(st, node); r = { type: "none", next: node.rewind }; }
    else {
      const bad = mine.find(c => !node.ok.includes(c) && !dead.includes(c));
      if (bad) { st.dead[nodeId] = dead.concat(bad); r = { type: "strike", card: bad }; }
      else r = { type: "sure" };
    }
    st.relicUsed[eraId] = "trial"; st.relicAt = Object.assign({}, st.relicAt, { [eraId]: nodeId });
    return r;
  }
  /* 등불이 다 꺼졌는데 유품이 남아 있으면, 유품이 등불 하나를 켠다 */
  function relicLamp(st, eraId) {
    const r = relicFor(st, eraId);
    if (!r || st.lamps > 0) return null;
    st.lamps = 1;
    st.relicUsed[eraId] = "lamp"; st.relicAt = Object.assign({}, st.relicAt, { [eraId]: st.node });
    return r;
  }

  /* 귓속말: 어긋난 길이 남은 갈림길에서, 여기서 이미 한 번 죽었거나 등불이 하나 남았을 때 들린다.
     어긋난 길이 하나뿐인 갈림길(5곳)은 «죽은 뒤»만으로는 한 번도 안 나와서 «등불 하나»를 더했다(2026-12-22) */
  function showWhisper(st, nodeId, node, deaths) {
    const dead = st.dead[nodeId] || [];
    if (!node.whisper || !(dead.length || (!st.explore && st.lamps === 1))) return false;
    return node.choices.some(c => c.death && deaths[c.death].kind === "slip" && !dead.includes(c.id));
  }

  function addDex(st, id) { if (!st.dex.includes(id)) st.dex.push(id); }

  /* 갈림길 선택. 결과 종류: slip(등불 꺼짐, 같은 갈림길로) / memory(도감에 넣고 다음으로) / go(다음으로) */
  function choose(st, nodeId, node, choiceId, deaths, event) {
    const ch = node.choices.find(c => c.id === choiceId);
    if (!ch) throw new Error("없는 선택지: " + choiceId);
    const dead = st.dead[nodeId] || [];
    if (dead.includes(choiceId) || isLocked(st, ch)) return { type: "blocked" };
    if (ch.death && deaths[ch.death].kind === "slip") {
      st.dead[nodeId] = dead.concat(choiceId);
      addDex(st, ch.death);
      st.deathLog.push({ id: ch.death, node: nodeId });
      st.eventDeaths[event] = (st.eventDeaths[event] || 0) + 1;
      if (!st.explore) { st.lamps = Math.max(0, st.lamps - 1); st.lampsLost += 1; }
      st.pendingDeath = ch.death;
      return { type: "slip", death: ch.death };
    }
    node.choices.forEach(c => (c.flags || []).forEach(f => { delete st.flags[f]; }));
    (ch.flags || []).forEach(f => { st.flags[f] = true; });
    recordPath(st, nodeId, node, ch, event);
    if (ch.need && !st.keys.includes(nodeId)) st.keys.push(nodeId);
    if (ch.death) { // 역사 속 죽음
      addDex(st, ch.death);
      st.deathLog.push({ id: ch.death, node: nodeId });
      st.pendingDeath = ch.death;
      st.node = ch.next;
      return { type: "memory", death: ch.death, next: ch.next };
    }
    st.node = ch.next;
    return { type: "go", next: ch.next, then: ch.then || [] };
  }

  /* 같은 갈림길은 한 줄만 남긴다: 새로고침·되감기로 다시 지나가도 기록이 불어나지 않는다 */
  function recordPath(st, nodeId, node, ch, event) {
    if (st.explore) return;
    const row = { node: nodeId, event, q: node.q, pick: ch.id, t: ch.t, memory: !!ch.death, key: !!ch.need };
    const i = st.path.findIndex(p => p.node === nodeId);
    if (i >= 0) st.path[i] = row; else st.path.push(row);
  }

  /* 둘러보기: 곳당 카드 한 장, 정해진 수까지만 */
  function lookLimit(st, nodeId, node) { return Math.min(node.look.spots.length, node.look.pick + (st.extraLook[nodeId] || 0)); }
  function canVisit(st, nodeId, node, spotId) {
    const v = st.visited[nodeId] || [];
    return !v.includes(spotId) && v.length < lookLimit(st, nodeId, node);
  }
  function visit(st, nodeId, node, spotId) {
    if (!canVisit(st, nodeId, node, spotId)) return false;
    st.visited[nodeId] = (st.visited[nodeId] || []).concat(spotId);
    const spot = node.look.spots.find(s => s.id === spotId);
    if (!st.cards.includes(spot.card)) st.cards.push(spot.card);
    return true;
  }

  /* 심판: 맞는 카드면 통과, 틀린 카드는 등불이 꺼지고 그 카드는 다시 못 낸다.
     근거 없음은 둘러보기로 되돌아가 한 곳 더 본다. 어느 곳을 고를지는 운이라 등불을 끄지 않는다. */
  function trialCard(st, nodeId, node, cardId) {
    if (!st.cards.includes(cardId) || (st.dead[nodeId] || []).includes(cardId)) return { type: "blocked" };
    if (node.ok.includes(cardId)) { st.node = node.next; return { type: "pass", next: node.next }; }
    st.dead[nodeId] = (st.dead[nodeId] || []).concat(cardId);
    if (!st.explore) { st.lamps = Math.max(0, st.lamps - 1); st.lampsLost += 1; st.trialMiss = (st.trialMiss || []).concat({ node: nodeId, card: cardId, ask: node.ask || 0 }); }
    return { type: "ask", reply: node.replies[cardId] || "그 사료로는 설명이 안 돼." };
  }
  function trialNoEvidence(st, node) {
    const look = node.rewind;
    st.extraLook[look] = (st.extraLook[look] || 0) + 1;
    st.node = look;
    return { type: "rewind", next: look };
  }

  /* 구출: 같은 반 다른 학생의 학번이어야 한다 */
  function rescueCheck(mySid, friendSid) {
    if (!/^\d{5}$/.test(friendSid)) return { ok: false, msg: "친구 학번 5자리를 넣어 줘." };
    if (friendSid === mySid) return { ok: false, msg: "구출은 다른 친구가 해 줘야 해." };
    if (friendSid.slice(0, 3) !== String(mySid).slice(0, 3)) return { ok: false, msg: "같은 반 친구의 학번을 넣어 줘." };
    return { ok: true };
  }
  /* 마지막 등불이 왜 꺼졌나: 갈림길이면 어긋난 죽음, 근거 내기면 틀린 사료. 기록이 없는 옛 저장본은 null */
  function rescueCause(st, nodeId, node, deaths) {
    const last = a => a.length ? a[a.length - 1] : null;
    if (node.trial) { const m = last((st.trialMiss || []).filter(x => x.node === nodeId)); return m ? { type: "trial", card: m.card } : null; }
    const d = last(st.deathLog.filter(x => x.node === nodeId && deaths[x.id] && deaths[x.id].kind === "slip"));
    return d ? { type: "slip", death: d.id } : null;
  }
  /* 친구가 풀 문제. opts는 { id, t } 또는 { id, card }, 씨앗이 바뀌면 순서가 바뀐다 */
  function rescueQuiz(cause, node, lookNode, quiz, seedText) {
    if (!cause) return null;
    if (cause.type === "trial") return { ok: node.ok[0], opts: shuffled(lookNode.look.spots.map(s => ({ id: s.card, card: s.card })), seedText) };
    const q = quiz[cause.death];
    return q ? { ok: "0", opts: shuffled(q.map((t, i) => ({ id: String(i), t })), seedText) } : null;
  }
  /* 등불 1개를 켜고, 지금 사건에서 못 본 사료 카드 1장을 연다(want가 있고 아직 못 봤으면 그것, 아니면 곳 순서대로) */
  function rescue(st, friendSid, lookNodeId, lookNode, want, miss) {
    st.lamps = Math.max(st.lamps, 1);
    st.rescues.push({ by: friendSid, node: st.node, miss: miss || 0 });
    let card = null;
    if (lookNode) {
      const left = lookNode.look.spots.filter(s => !st.cards.includes(s.card));
      const spot = left.find(s => s.card === want) || left[0];
      if (spot) {
        st.visited[lookNodeId] = (st.visited[lookNodeId] || []).concat(spot.id);
        st.cards.push(spot.card);
        card = spot.card;
      }
    }
    return card;
  }
  /* 사건 처음부터: 친구를 못 부를 때 쓰는 길. 어떤 경우에도 막히지 않게 등불을 다시 채운다 */
  function restartEvent(st, eventId, ev, nodes) {
    st.lamps = LAMPS;
    st.node = ev.start;
    st.pendingDeath = null;
    Object.keys(nodes).forEach(id => {
      if (!id.startsWith(ev.start.split("_")[0] + "_")) return;
      delete st.dead[id]; delete st.visited[id]; delete st.extraLook[id];
      const n = nodes[id];
      (n.choices || []).forEach(c => (c.flags || []).forEach(f => { delete st.flags[f]; }));
      if (n.look) n.look.spots.forEach(s => { st.cards = st.cards.filter(c => c !== s.card); });
    });
    st.eventDeaths[eventId] = 0;
    /* 이 사건에서 쓴 유품은 돌려주고, 지나온 길과 🔑 기록도 이 사건 것만 지운다 */
    const mine = id => String(id).startsWith(ev.start.split("_")[0] + "_");
    Object.keys(st.relicAt || {}).forEach(e => { if (mine(st.relicAt[e])) { delete st.relicUsed[e]; delete st.relicAt[e]; } });
    st.keys = st.keys.filter(k => !mine(k));
    st.path = st.path.filter(p => !mine(p.node));
  }

  /* 제출 요약 */
  function summary(st, eras, deaths) {
    const main = Object.keys(deaths).filter(k => deaths[k].era), total = main.length; // 덤 사건(era 0)은 세지 않는다
    return { crossed: st.path.length, lampsLost: st.lampsLost, dex: st.dex.filter(k => main.includes(k)).length, dexTotal: total, rescues: st.rescues.length };
  }

  /* «가장 억울한 죽음» 후보: 이번 판에서 겪은 어긋난 죽음. 실제 피해를 다루는 담담한 죽음은 놀이로 삼지 않게 뺀다.
     하나도 없으면 어긋난 길을 비켜 간 갈림길 */
  function unfairList(st, deaths, nodes) {
    const seen = {}, ds = st.deathLog.filter(d => { const x = deaths[d.id]; if (!x || x.kind !== "slip" || x.tone === "calm" || seen[d.id] || !nodes[d.node]) return false; seen[d.id] = true; return true; })
      .map(d => ({ kind: "death", node: d.node, death: d.id }));
    if (ds.length) return ds;
    return st.path.filter(p => nodes[p.node]).map(p => ({ p, bad: nodes[p.node].choices.find(c => c.death && deaths[c.death].kind === "slip" && deaths[c.death].tone !== "calm") }))
      .filter(x => x.bad).map(x => ({ kind: "close", node: x.p.node, death: x.bad.death }));
  }

  /* 칭호: 수치 대신 보여 주는 성취 */
  function titles(st, deaths) {
    const out = [];
    const slips = Object.keys(deaths).filter(k => deaths[k].kind === "slip" && deaths[k].era);
    if (st.lampsLost === 0) out.push("등불을 하나도 끄지 않고 건넌 사람");
    if (st.rescues.length) out.push("친구 덕에 다시 일어선 사람");
    if (Object.keys(st.relicUsed).length) out.push("지난 생의 유품으로 길을 찾은 사람");
    if (st.keys.length) out.push("사료로 새 길을 연 사람");
    if (slips.length && slips.every(k => st.dex.includes(k))) out.push("어긋난 죽음을 모두 본 사람");
    const os = Object.values(st.orders || {}).filter(o => o.done && !o.skipped && o.sets.length);
    if (os.length && os.every(o => o.miss.every(m => !m))) out.push("연표를 한 번에 맞춘 사람");
    return out;
  }

  /* 다시 볼 것(엔딩 복기): 어긋난 죽음과 심판에서 틀린 사료만, 처음 겪은 순서대로 한 번씩.
     역사 속 죽음은 실수가 아니라 넣지 않는다. 자유 탐험은 임시 상태라 여기 안 잡힌다. */
  function reviewList(st, deaths, cards, nodes, asks) {
    const out = [], seen = {};
    st.deathLog.forEach(d => {
      const x = deaths[d.id];
      if (!x || x.kind !== "slip" || seen["d:" + d.id]) return;
      seen["d:" + d.id] = true;
      out.push({ kind: "slip", era: x.era, title: x.title, why: x.why, p: x.p, calm: x.tone === "calm" });
    });
    (st.trialMiss || []).forEach(m => {
      const c = cards[m.card], n = nodes[m.node] && askNode(nodes[m.node], m.node, asks || {}, m.ask || 0); // 그때 받은 물음의 대꾸
      if (!c || !n || seen["t:" + m.node + m.card]) return;
      seen["t:" + m.node + m.card] = true;
      out.push({ kind: "trial", era: Number(String(m.node)[0]) || 0, title: c.title, why: (n.replies && n.replies[m.card]) || "그 사료로는 설명이 안 돼.", p: c.p });
    });
    return out.map((x, i) => [x, i]).sort((a, b) => (a[0].era - b[0].era) || (a[1] - b[1])).map(a => a[0]); // 시대 순서대로
  }

  return { unfairList, newOrder, orderAnswer, orderPlace, orderCheck, orderNext, LAMPS, hash, shuffled, newState, pickOf, flowOf, fixFlow, savedFlow, pickAsk, askNode, isLocked, leaveRelic, relicFor, relicPath, uptoOn, relicTrial, relicLamp, addDex, showWhisper, choose, recordPath, lookLimit, canVisit, visit, trialCard, trialNoEvidence, rescueCheck, rescueCause, rescueQuiz, rescue, restartEvent, summary, titles, reviewList };
})();
