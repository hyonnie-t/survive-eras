// 유품·🔑 길·귓속말·담담한 화면(2026-12-22, 세계사판에서 옮김) 테스트. 사용: node tests/relic.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'data.js'), 'utf8') + '\n' + fs.readFileSync(path.join(dir, 'logic.js'), 'utf8') + '\n;globalThis.X={Logic,NODES,DEATHS,EVENTS,ERAS,CARDS,ASKS};', ctx);
const { Logic, NODES, DEATHS, EVENTS, ERAS, CARDS, ASKS } = ctx.X;
const reload = st => JSON.parse(JSON.stringify(st));
const fresh = () => reload(Logic.newState());
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const forks = Object.entries(NODES).filter(([, x]) => x.choices);
const isSlip = c => c.death && DEATHS[c.death].kind === 'slip';
const eventOf = id => Object.keys(EVENTS).find(e => EVENTS[e].start.split('_')[0] === id.split('_')[0]);

t('🔑 길: 사건마다 하나, 사료가 없으면 막히고 있으면 건너가며 기록이 남는다', () => {
  const keyed = forks.filter(([, f]) => f.choices.some(c => c.need));
  assert.deepStrictEqual(keyed.map(([id]) => eventOf(id)).sort(), Object.keys(EVENTS).sort());
  keyed.forEach(([id, f]) => {
    const c = f.choices.find(x => x.need), st = fresh(); st.node = id;
    assert.strictEqual(Logic.choose(st, id, f, c.id, DEATHS, eventOf(id)).type, 'blocked');
    assert.strictEqual(st.lamps, 3); assert.strictEqual(st.path.length, 0);
    st.cards.push(c.need);
    assert.strictEqual(Logic.choose(st, id, f, c.id, DEATHS, eventOf(id)).type, 'go');
    assert.strictEqual(st.path.length, 1); assert.strictEqual(st.path[0].key, true); assert.deepStrictEqual([...st.keys], [id]);
  });
});
t('유품: 바로 다음 시대에서만, 한 번만 쓴다. 등불과 도감은 그대로다', () => {
  const st = fresh(); Logic.leaveRelic(st, 1, 'c_hut', '시험 문장');
  assert.strictEqual(Logic.relicFor(st, 1), null); assert.ok(Logic.relicFor(st, 2)); assert.strictEqual(Logic.relicFor(st, 3), null);
  const f = NODES['2a_fork'], gone = Logic.relicPath(st, 2, '2a_fork', f, DEATHS);
  assert.ok(isSlip(f.choices.find(c => c.id === gone))); assert.strictEqual(st.lamps, 3); assert.strictEqual(st.dex.length, 0);
  assert.strictEqual(Logic.choose(st, '2a_fork', f, gone, DEATHS, '2A').type, 'blocked');
  assert.strictEqual(Logic.relicFor(st, 2), null); assert.strictEqual(Logic.relicPath(st, 2, '2b_fork2', NODES['2b_fork2'], DEATHS), null);
  st.lamps = 0; assert.strictEqual(Logic.relicLamp(st, 2), null); assert.strictEqual(st.lamps, 0);
});
t('힌트: 근거 내기 물음 60개 모두에서 맞는 사료는 안 지우고, 한 번만 쓴다', () => {
  let count = 0;
  Object.entries(NODES).filter(([, x]) => x.ok).forEach(([id, base]) => [0, 1, 2].forEach(i => {
    count++;
    const q = Logic.askNode(base, id, ASKS, i), look = NODES[q.rewind], all = look.look.spots.map(s => s.card), era = EVENTS[eventOf(id)].era;
    const ready = cards => { const st = fresh(); st.cards = cards.slice(); st.relics[era - 1] = { card: 'c_hut', text: '' }; return st; };
    const bad = all.filter(c => !q.ok.includes(c)), good = all.find(c => q.ok.includes(c));
    let st = ready([good, bad[0]]), r = Logic.relicTrial(st, era, id, q, look);
    assert.strictEqual(r.type, 'strike'); assert.strictEqual(r.card, bad[0]); assert.strictEqual(st.lamps, 3); assert.strictEqual(st.trialMiss.length, 0);
    assert.strictEqual(Logic.trialCard(st, id, q, bad[0]).type, 'blocked');
    assert.strictEqual(Logic.relicTrial(st, era, id, q, look), null); assert.strictEqual(Logic.trialCard(st, id, q, good).type, 'pass');
    st = ready(bad); st.visited[q.rewind] = look.look.spots.filter(s => bad.includes(s.card)).map(s => s.id);
    r = Logic.relicTrial(st, era, id, q, look);
    assert.strictEqual(r.type, 'none'); assert.strictEqual(st.node, q.rewind); assert.strictEqual(st.lamps, 3);
    assert.ok(Logic.canVisit(st, q.rewind, look, look.look.spots.find(s => s.card === good).id));
    st = ready([good, bad[0]]); st.dead[id] = [bad[0]];
    assert.strictEqual(Logic.relicTrial(st, era, id, q, look).type, 'sure');
  }));
  assert.strictEqual(count, 60); // 사건 20개(덤 4개 포함) × 3
});
t('힌트: 근거 내기에서 쓴 것도 사건 처음부터 하면 돌려받고, 새로고침해도 한 번뿐이다', () => {
  let st = fresh(); Logic.leaveRelic(st, 1, 'c_hut', '');
  const q = NODES['2a_trial'], look = NODES[q.rewind]; st.cards = look.look.spots.map(s => s.card);
  assert.ok(Logic.relicTrial(st, 2, '2a_trial', q, look)); st = reload(st);
  assert.strictEqual(Logic.relicFor(st, 2), null);
  Logic.restartEvent(st, '2A', EVENTS['2A'], NODES); assert.ok(Logic.relicFor(st, 2)); assert.ok(!st.dead['2a_trial']);
});
t('유품: 안 꺼낸 채 등불이 다 꺼지면 하나를 켠다(새로고침해도 두 번은 안 된다)', () => {
  let st = fresh(); Logic.leaveRelic(st, 1, 'c_hut', '');
  assert.strictEqual(Logic.relicLamp(st, 2), null);
  st.lamps = 0; assert.ok(Logic.relicLamp(st, 2)); assert.strictEqual(st.lamps, 1);
  st = reload(st); st.lamps = 0; assert.strictEqual(Logic.relicLamp(st, 2), null);
});
t('사건 처음부터: 그 사건에서 쓴 유품만 돌려받고 🔑·지나온 길도 지운다', () => {
  const st = fresh(), f = NODES['2a_fork'];
  Logic.leaveRelic(st, 1, 'c_hut', '문장'); st.path = [{ node: '1a_fork' }];
  Logic.relicPath(st, 2, '2a_fork', f, DEATHS);
  const k = f.choices.find(c => c.need); st.cards.push(k.need); Logic.choose(st, '2a_fork', f, k.id, DEATHS, '2A');
  const other = reload(st); Logic.restartEvent(other, '2B', EVENTS['2B'], NODES); assert.strictEqual(other.relicUsed[2], 'path');
  Logic.restartEvent(st, '2A', EVENTS['2A'], NODES);
  assert.ok(Logic.relicFor(st, 2)); assert.strictEqual(st.keys.length, 0); assert.deepStrictEqual(st.path.map(p => p.node), ['1a_fork']);
});
t('귓속말: 등불이 하나 남으면 어긋난 길이 있는 모든 갈림길에서 들린다', () => {
  forks.filter(([, f]) => f.choices.some(isSlip)).forEach(([id, f]) => {
    const st = fresh(); assert.strictEqual(Logic.showWhisper(st, id, f, DEATHS), false, id);
    st.lamps = 1; assert.strictEqual(Logic.showWhisper(st, id, f, DEATHS), true, id);
  });
});
t('담담한 화면: 실제 피해를 다룬 다섯 사건과 덤 X4(5·10 총선거)의 어긋난 길에만', () => {
  Object.entries(DEATHS).forEach(([k, d]) => assert.strictEqual(d.tone === 'calm', d.kind === 'slip' && ['3B', '4A', '4B', '4C', '4D', 'X4'].includes(d.event), k));
});
t('담담한 사건에서는 어떤 효과음도 나지 않는다(화면 코드의 모든 재생이 검사를 거친다)', () => {
  const plays = fs.readFileSync(path.join(dir, 'app.js'), 'utf8').split('\n').filter(l => l.includes('Sound.play('));
  assert.ok(plays.length >= 6);
  plays.forEach(l => assert.ok(/if \(!(quietEvent\(\)|quietOrder\(\)|calm)\) Sound\.play\(/.test(l), l.trim()));
});
t('시대 끝은 늘 유품이다(세 모드)', () => ERAS.forEach(e => [1, 2, 3].forEach(m => { const f = Logic.flowOf(e, EVENTS, m); assert.ok(f[f.length - 1].relic); })));
t('무작위 학생 400명: 세 모드 모두 끝까지 건너고, 시대마다 유품으로 남길 사료가 있다', () => {
  let r = 7; const rnd = k => { r = (r * 48271) % 2147483647; return Math.floor(r / 1000) % k; };
  for (let s = 0; s < 400; s++) {
    let st = fresh();
    ERAS.forEach(e => {
      st.lamps = 3;
      Logic.flowOf(e, EVENTS, 1 + s % 3, 's' + s).filter(x => typeof x === 'string').forEach(eid => {
        st.node = EVENTS[eid].start; let guard = 0;
        while (st.node !== 'END') {
          assert.ok(++guard < 90, eid + ' 끝나지 않음');
          st = reload(st);
          const id = st.node, x = NODES[id].trial ? Logic.askNode(NODES[id], id, ASKS, Logic.pickAsk(st, id, ASKS, "s" + s)) : NODES[id];
          if (st.lamps <= 0 && !Logic.relicLamp(st, e.id)) { if (rnd(2)) Logic.rescue(st, '30501', null, null); else { Logic.restartEvent(st, eid, EVENTS[eid], NODES); continue; } }
          if (x.look) { Logic.shuffled(x.look.spots, String(s + guard)).forEach(p => Logic.visit(st, id, x, p.id)); st.node = x.next; }
          else if (x.choices) { if (rnd(4) === 0) Logic.relicPath(st, e.id, id, x, DEATHS); Logic.choose(st, id, x, x.choices[rnd(x.choices.length)].id, DEATHS, eid); }
          else if (x.trial) {
            const mine = NODES[x.rewind].look.spots.map(p => p.card).filter(c => st.cards.includes(c));
            if (!mine.some(c => x.ok.includes(c)) && rnd(2)) Logic.trialNoEvidence(st, x); else Logic.trialCard(st, id, x, mine[rnd(mine.length)]);
          } else st.node = x.next;
        }
      });
      const pool = st.cards.filter(c => CARDS[c]); assert.ok(pool.length >= 2);
      Logic.leaveRelic(st, e.id, pool[pool.length - 1], '문장');
    });
    assert.strictEqual(Object.keys(st.relics).length, 4);
  }
});
console.log('통과 ' + n + '건');
