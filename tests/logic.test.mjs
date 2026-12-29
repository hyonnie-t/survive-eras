// 판정 로직 테스트. 사용: node tests/logic.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'data.js'), 'utf8') + '\n' + fs.readFileSync(path.join(dir, 'logic.js'), 'utf8') + '\n;globalThis.X={Logic,NODES,DEATHS,EVENTS,ERAS,ASKS,QUIZ,CHRON,ORDERS,WHY};', ctx);
const { Logic, NODES, DEATHS, EVENTS, ERAS, ASKS, QUIZ, CHRON, ORDERS, WHY } = ctx.X;
const fresh = () => JSON.parse(JSON.stringify(Logic.newState())); // 저장·불러오기를 흉내 낸다
const reload = st => JSON.parse(JSON.stringify(st));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const alive = c => !(c.death && DEATHS[c.death].kind === 'slip');
const forks = Object.entries(NODES).filter(([, x]) => x.choices);

t('같은 학번·같은 노드면 순서가 늘 같다', () => {
  const a = Logic.shuffled(NODES['1a_fork'].choices, '30512' + '1a_fork').map(c => c.id);
  const b = Logic.shuffled(NODES['1a_fork'].choices, '30512' + '1a_fork').map(c => c.id);
  assert.deepStrictEqual([...a], [...b]);
});
t('섞기는 원본을 바꾸지 않고 항목을 잃지 않는다', () => {
  const orig = NODES['1a_fork'].choices.map(c => c.id).join();
  const s = Logic.shuffled(NODES['1a_fork'].choices, 'x');
  assert.strictEqual(NODES['1a_fork'].choices.map(c => c.id).join(), orig);
  assert.strictEqual(s.map(c => c.id).sort().join(), orig.split(',').sort().join());
});
t('1번만 눌러서는 못 건넌다: 학생 100명 평균, 1번이 사는 길인 비율이 전체 사는 길 비율 근처', () => {
  let hit = 0, tot = 0, base = 0;
  for (let s = 0; s < 100; s++) {
    const sid = '305' + String(s).padStart(2, '0');
    forks.forEach(([id, f]) => {
      const first = Logic.shuffled(f.choices, sid + id)[0];
      tot++; if (alive(first)) hit++;
      base += f.choices.filter(alive).length / f.choices.length;
    });
  }
  const rate = hit / tot, expect = base / tot;
  assert.ok(Math.abs(rate - expect) < 0.1, `1번 생존 ${rate.toFixed(2)} / 기대 ${expect.toFixed(2)}`);
  assert.ok(rate < 0.85, '1번이 거의 늘 사는 길이면 안 된다');
});
t('짝과 번호를 그대로 베낄 수 없다: 학생마다 순서가 다르다', () => {
  const order = sid => forks.map(([id, f]) => Logic.shuffled(f.choices, sid + id).map(c => c.id).join()).join('|');
  assert.notStrictEqual(order('30512'), order('30513'));
});
t('모든 갈림길: 사는 길이 항상 있다', () => {
  forks.forEach(([id, f]) => assert.ok(f.choices.some(alive), id));
});
t('어긋난 죽음: 등불이 꺼지고 같은 갈림길에 남는다, 도감에 들어간다', () => {
  const st = fresh(); st.node = '1a_fork';
  const r = Logic.choose(st, '1a_fork', NODES['1a_fork'], 'iron', DEATHS, '1A');
  assert.strictEqual(r.type, 'slip'); assert.strictEqual(st.lamps, 2); assert.strictEqual(st.node, '1a_fork');
  assert.ok(st.dex.includes('d_iron')); assert.strictEqual(st.pendingDeath, 'd_iron'); assert.strictEqual(st.path.length, 0);
});
t('같은 죽음은 다시 고를 수 없고 등불도 다시 안 꺼진다', () => {
  const st = fresh(); st.node = '1a_fork';
  Logic.choose(st, '1a_fork', NODES['1a_fork'], 'iron', DEATHS, '1A');
  const r = Logic.choose(st, '1a_fork', NODES['1a_fork'], 'iron', DEATHS, '1A');
  assert.strictEqual(r.type, 'blocked'); assert.strictEqual(st.lamps, 2);
});
t('[재현 버그] 죽은 뒤 새로고침해도 죽음·등불이 그대로다', () => {
  let st = fresh(); st.node = '1a_fork';
  Logic.choose(st, '1a_fork', NODES['1a_fork'], 'iron', DEATHS, '1A');
  st = reload(st);
  assert.strictEqual(st.pendingDeath, 'd_iron'); assert.strictEqual(st.lamps, 2);
  assert.ok(st.dead['1a_fork'].includes('iron'));
});
t('[재현 버그] 같은 갈림길을 다시 지나도 지나온 길이 불어나지 않는다', () => {
  let st = fresh(); st.node = '1a_fork';
  Logic.choose(st, '1a_fork', NODES['1a_fork'], 'farm', DEATHS, '1A');
  st = reload(st); st.node = '1a_fork';
  Logic.choose(st, '1a_fork', NODES['1a_fork'], 'hunt', DEATHS, '1A');
  assert.strictEqual(st.path.length, 1); assert.strictEqual(st.path[0].pick, 'hunt');
});
t('역사 속 죽음: 등불은 그대로, 도감에 들어가고 다음으로 건너간다', () => {
  const st = fresh(); st.node = '3b_fork2';
  const r = Logic.choose(st, '3b_fork2', NODES['3b_fork2'], 'rise', DEATHS, '3B');
  assert.strictEqual(r.type, 'memory'); assert.strictEqual(st.lamps, 3); assert.ok(st.dex.includes('m_ugeumchi'));
  assert.strictEqual(st.node, 'END'); assert.strictEqual(st.path.length, 1);
});
t('둘러보기: 2곳까지만, 다시 못 간다', () => {
  const st = fresh(), n = NODES['1b_look'];
  assert.ok(Logic.visit(st, '1b_look', n, 'scout')); assert.ok(!Logic.visit(st, '1b_look', n, 'scout'));
  assert.ok(Logic.visit(st, '1b_look', n, 'wall')); assert.ok(!Logic.visit(st, '1b_look', n, 'tent'));
  assert.deepStrictEqual([...st.cards].sort(), ['c_liaodong', 'c_tired'].sort());
});
t('심판: 맞는 카드 통과, 틀린 카드는 등불 꺼짐·다시 못 냄, 안 가진 카드는 막힘', () => {
  const st = fresh(), n = NODES['1b_trial']; st.cards = ['c_poem', 'c_tired'];
  assert.strictEqual(Logic.trialCard(st, '1b_trial', n, 'c_liaodong').type, 'blocked');
  const a = Logic.trialCard(st, '1b_trial', n, 'c_poem'); assert.strictEqual(a.type, 'ask'); assert.strictEqual(st.lamps, 2);
  assert.strictEqual(Logic.trialCard(st, '1b_trial', n, 'c_poem').type, 'blocked'); assert.strictEqual(st.lamps, 2);
  assert.strictEqual(Logic.trialCard(st, '1b_trial', n, 'c_tired').type, 'pass'); assert.strictEqual(st.node, '1b_fork2');
});
t('심판 근거 없음: 등불은 그대로, 둘러보기로 되감아 한 곳 더 열림', () => {
  const st = fresh(), n = NODES['1b_trial'], lk = NODES['1b_look'];
  Logic.visit(st, '1b_look', lk, 'wall'); Logic.visit(st, '1b_look', lk, 'tent');
  Logic.trialNoEvidence(st, n);
  assert.strictEqual(st.lamps, 3); assert.strictEqual(st.node, '1b_look');
  assert.ok(Logic.visit(st, '1b_look', lk, 'scout')); assert.ok(st.cards.includes('c_tired'));
});
t('모든 심판: 2곳만 골라 맞는 카드를 못 얻어도 근거 없음 → 되감기로 반드시 얻을 수 있다', () => {
  Object.entries(NODES).filter(([, x]) => x.trial).forEach(([id, n]) => {
    const look = NODES[n.rewind], spots = look.look.spots;
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const st = fresh();
      Logic.visit(st, n.rewind, look, spots[i].id); Logic.visit(st, n.rewind, look, spots[j].id);
      if (!n.ok.some(c => st.cards.includes(c))) {
        Logic.trialNoEvidence(st, n);
        const rest = spots.find(s => !(st.visited[n.rewind] || []).includes(s.id));
        assert.ok(Logic.visit(st, n.rewind, look, rest.id), id);
      }
      assert.ok(n.ok.some(c => st.cards.includes(c)), id + ' 맞는 카드를 못 얻음');
    }
  });
});
t('차시 주소: all 날짜 전에는 upto까지, 그날 0시부터는 모두 열린다', () => {
  const d = (...a) => new Date(...a), a = '2026-12-29';
  assert.strictEqual(Logic.uptoOn('2', a, d(2026, 11, 28, 23, 59)), 2); assert.strictEqual(Logic.uptoOn('2', a, d(2026, 11, 29, 0, 0)), 4);
  assert.strictEqual(Logic.uptoOn('2', a, d(2027, 0, 4)), 4);
  [null, '', '1-5', 'abc'].forEach(x => assert.strictEqual(Logic.uptoOn('2', x, d(2027, 5, 1)), 2));
  assert.strictEqual(Logic.uptoOn(null, null, d()), 4); assert.strictEqual(Logic.uptoOn('9', null, d()), 4); assert.strictEqual(Logic.uptoOn('-1', null, d()), 1);
});
t('구출: 같은 반 다른 학생만, 등불 1개와 못 본 카드 1장', () => {
  assert.ok(!Logic.rescueCheck('30512', '30512').ok);
  assert.ok(!Logic.rescueCheck('30512', '30612').ok);
  assert.ok(!Logic.rescueCheck('30512', '123').ok);
  assert.ok(Logic.rescueCheck('30512', '30513').ok);
  const st = fresh(), lk = NODES['1b_look']; st.lamps = 0; st.cards = ['c_liaodong'];
  const c = Logic.rescue(st, '30513', '1b_look', lk);
  assert.strictEqual(st.lamps, 1); assert.ok(c && st.cards.includes(c) && c !== 'c_liaodong'); assert.strictEqual(st.rescues.length, 1);
});
t('구출 문제: 모든 어긋난 길·틀린 사료에서 까닭을 찾고 문제가 나온다', () => {
  forks.filter(([k]) => !/^x/.test(k)).forEach(([id, n]) => n.choices.filter(c => !alive(c)).forEach(c => { // 덤 사건에는 구출이 없다
    const st = fresh(); st.lamps = 1; st.node = id;
    Logic.choose(st, id, n, c.id, DEATHS, DEATHS[c.death].event);
    const cause = Logic.rescueCause(reload(st), id, n, DEATHS);
    assert.strictEqual(st.lamps, 0); assert.strictEqual(cause.death, c.death);
    const q = Logic.rescueQuiz(cause, n, null, QUIZ, 'x');
    assert.strictEqual(q.opts.length, 3); assert.strictEqual(q.opts.find(o => o.id === q.ok).t, QUIZ[c.death][0]);
  }));
  Object.entries(NODES).filter(([, x]) => x.trial).forEach(([id, n0]) => [0, 1, 2].forEach(i => {
    const n = Logic.askNode(n0, id, ASKS, i), look = NODES[n.rewind];
    look.look.spots.map(s => s.card).filter(c => !n.ok.includes(c)).forEach(c => {
      const st = fresh(); st.lamps = 1; st.node = id; st.cards = [c];
      Logic.trialCard(st, id, n, c);
      const cause = Logic.rescueCause(reload(st), id, n, DEATHS), q = Logic.rescueQuiz(cause, n, look, QUIZ, 'x');
      assert.strictEqual(cause.card, c); assert.ok(q.opts.some(o => o.id === n.ok[0])); assert.strictEqual(q.ok, n.ok[0]);
      assert.strictEqual(Logic.rescue(st, '30513', n.rewind, look, q.ok, 1), q.ok); // 친구가 찾은 사료를 바로 받는다
      assert.ok(st.cards.includes(n.ok[0])); assert.strictEqual(st.lamps, 1);
    });
  }));
  assert.strictEqual(Logic.rescueCause(fresh(), '1a_fork', NODES['1a_fork'], DEATHS), null);
});
t('사건 처음부터: 등불이 3개로 차고, 그 사건 기록만 지워진다', () => {
  const st = fresh(); st.node = '1a_fork'; st.lamps = 0; st.cards = ['c_river', 'c_tired'];
  st.dead['1a_fork'] = ['iron']; st.visited['1a_look'] = ['river']; st.dead['1b_fork1'] = ['tang'];
  Logic.restartEvent(st, '1A', EVENTS['1A'], NODES);
  assert.strictEqual(st.lamps, 3); assert.strictEqual(st.node, '1a_open');
  assert.ok(!st.dead['1a_fork']); assert.ok(st.dead['1b_fork1']); assert.ok(st.cards.includes('c_tired')); assert.ok(!st.cards.includes('c_river'));
});
t('귓속말: 이 갈림길에서 죽은 뒤, 죽는 길이 남았을 때만', () => {
  const st = fresh(), n = NODES['1a_fork']; st.node = '1a_fork';
  assert.strictEqual(Logic.showWhisper(st, '1a_fork', n, DEATHS), false);
  Logic.choose(st, '1a_fork', n, 'iron', DEATHS, '1A');
  assert.strictEqual(Logic.showWhisper(st, '1a_fork', n, DEATHS), true);
  Logic.choose(st, '1a_fork', n, 'king', DEATHS, '1A'); Logic.choose(st, '1a_fork', n, 'dolmen', DEATHS, '1A');
  assert.strictEqual(Logic.showWhisper(st, '1a_fork', n, DEATHS), false);
});
t('[검토 재현] 근거 없음을 몇 번 눌러도 둘러보기가 막히지 않는다', () => {
  Object.entries(NODES).filter(([, x]) => x.trial).forEach(([id, n]) => {
    const st = fresh(), lk = NODES[n.rewind];
    for (let k = 0; k < 5; k++) {
      Logic.trialNoEvidence(st, n);
      lk.look.spots.forEach(s => Logic.visit(st, n.rewind, lk, s.id));
      const v = st.visited[n.rewind] || [];
      assert.ok(Logic.lookLimit(st, n.rewind, lk) - v.length <= 0, id + ' 다음 버튼이 숨는다');
    }
  });
});
t('[검토 재현] 같은 갈림길을 다시 고르면 앞 선택 표시가 지워진다', () => {
  const st = fresh(), n = NODES['3b_fork1']; st.node = '3b_fork1';
  Logic.choose(st, '3b_fork1', n, 'jip', DEATHS, '3B');
  st.node = '3b_fork1';
  Logic.choose(st, '3b_fork1', n, 'home', DEATHS, '3B');
  assert.ok(st.flags.home && !st.flags.jip);
});
t('자유 탐험: 등불이 줄지 않고 지나온 길도 안 바뀐다', () => {
  const st = fresh(); st.explore = true; st.node = '1a_fork';
  Logic.choose(st, '1a_fork', NODES['1a_fork'], 'iron', DEATHS, '1A');
  Logic.choose(st, '1a_fork', NODES['1a_fork'], 'farm', DEATHS, '1A');
  assert.strictEqual(st.lamps, 3); assert.strictEqual(st.path.length, 0);
});
t('모드: 1은 시대당 사건 2개, 2는 3개, 3은 4개', () => {
  ERAS.forEach(e => {
    [1, 2, 3].forEach(m => assert.strictEqual(Logic.flowOf(e, EVENTS, m).filter(f => typeof f === 'string').length, m + 1, e.name));
  });
});
t('하던 시대의 사건 순서: 옛 저장본은 옛 순서, 새로 시작한 시대는 저장한 순서 그대로', () => {
  const ids = f => f.map(x => x.relic ? 'R' : x).join();
  const old = fresh(); old.stepIdx = 1; delete old.flow;
  assert.strictEqual(ids(Logic.savedFlow(old, ERAS[0], EVENTS, 2)), '1A,1B,R');
  assert.strictEqual(ids(Logic.savedFlow(old, ERAS[0], EVENTS, 3)), '1A,1B,1C,R');
  const st = fresh(); Logic.fixFlow(st, ERAS[1], EVENTS, 2);
  assert.strictEqual(ids(Logic.savedFlow(reload(st), ERAS[1], EVENTS, 3)), ids(st.flow.ids.concat({ relic: true })));
  assert.ok(['2A,2D,2B', '2A,2C,2B'].includes(st.flow.ids.join()), st.flow.ids.join());
});
const sids = []; for (let b = 1; b <= 8; b++) for (let i = 1; i <= 28; i++) sids.push('3' + String(b).padStart(2, '0') + String(i).padStart(2, '0'));
t('사건 뽑기: 공통 2개는 모두 같고, 셋째 사건은 반마다 고르게 갈린다', () => {
  ERAS.forEach(e => {
    for (let b = 1; b <= 8; b++) {
      const cnt = {};
      sids.filter(s => s.slice(1, 3) === String(b).padStart(2, '0')).forEach(s => {
        const f = Logic.flowOf(e, EVENTS, 2, s + '#0').filter(x => typeof x === 'string');
        assert.strictEqual(f.length, 3); assert.strictEqual(f.filter(x => EVENTS[x].tier === '공통').length, 2);
        const x = f.find(y => EVENTS[y].tier !== '공통'); cnt[x] = (cnt[x] || 0) + 1;
      });
      assert.ok(Object.keys(cnt).length === 2 && Math.min(...Object.values(cnt)) >= 5, e.name + ' ' + b + '반 ' + JSON.stringify(cnt));
    }
  });
});
t('바뀌는 상황: 같은 판이면 늘 같은 물음, 다음 판이면 달라지고, 세 물음이 고르게 나온다', () => {
  let changed = 0, all = 0;
  Object.keys(ASKS).forEach(id => {
    const cnt = [0, 0, 0];
    sids.forEach(s => {
      const st = fresh(), i = Logic.pickAsk(st, id, ASKS, s + '#0'); cnt[i]++;
      assert.strictEqual(Logic.pickAsk(reload(st), id, ASKS, 'zz'), i); // 저장된 물음이 우선
      assert.strictEqual(Logic.pickAsk(fresh(), id, ASKS, s + '#0'), i);
      all++; if (Logic.pickAsk(fresh(), id, ASKS, s + '#1') !== i) changed++;
    });
    assert.ok(Math.min(...cnt) > sids.length * 0.2, id + ' ' + cnt);
  });
  assert.ok(changed / all > 0.55, String(changed / all));
});
t('바뀌는 상황: 물음마다 맞는 사료만 통과하고, 사료를 낸 옛 저장본은 원래 물음을 지킨다', () => {
  Object.keys(ASKS).forEach(id => [0, 1, 2].forEach(i => {
    const n = Logic.askNode(NODES[id], id, ASKS, i), cards = NODES[n.rewind].look.spots.map(s => s.card);
    cards.forEach(c => {
      const st = fresh(); st.cards = cards.slice();
      assert.strictEqual(Logic.trialCard(st, id, n, c).type, n.ok.includes(c) ? 'pass' : 'ask', id + i + c);
    });
  }));
  const old = fresh(); delete old.asks; old.dead['1a_trial'] = ['c_hut'];
  assert.strictEqual(Logic.pickAsk(old, '1a_trial', ASKS, '30512#0'), 0);
});
/* ── 연표 맞추기(2026-12-29, 세계사판에서 옮김) ── */
const plain = x => JSON.parse(JSON.stringify(x));
t('연표: 묶음 순서가 실제 일어난 순서이고, 같은 묶음·같은 시대의 모든 짝에 까닭이 있다', () => {
  Object.values(ORDERS).forEach(sets => {
    const all = [].concat(...sets);
    assert.strictEqual(new Set(all).size, all.length);
    all.forEach((e, i) => { assert.ok(EVENTS[e] && CHRON[e], e); if (i) assert.ok(CHRON[all[i - 1]].at[1] < CHRON[e].at[0], all[i - 1] + ' ' + e); });
    sets.forEach(x => x.forEach((a, i) => x.slice(i + 1).forEach(b => assert.ok(WHY[a + '>' + b], a + '>' + b))));
    // 사건을 적게 하거나 일찍 마무리하면 다른 묶음끼리 섞인다. 같은 시대 짝은 «겪은 차례» 안내가 도움이 안 되니 까닭이 꼭 있어야 한다
    all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (EVENTS[a].era === EVENTS[b].era) assert.ok(WHY[a + '>' + b], '같은 시대 ' + a + '>' + b); }));
  });
  const used = [].concat(...Object.values(ORDERS).flat());
  assert.deepStrictEqual(Object.keys(CHRON).sort(), used.slice().sort());
  Object.keys(WHY).forEach(k => { const [a, b] = k.split('>'); assert.ok(used.indexOf(a) >= 0 && used.indexOf(a) < used.indexOf(b), '거꾸로이거나 안 쓰는 까닭 ' + k); });
  Object.entries(CHRON).forEach(([e, c]) => assert.ok(!/\d{3,}|세기/.test(c.t + c.d), e + ' 카드에 때가 보임'));
});
t('연표: 겪은 사건만 고르게 나눠 내고, 세 장이 안 되면 건너뛴다', () => {
  const mk = (did, n) => plain(Logic.newOrder(did, ORDERS[n])).sets;
  const all = Object.keys(EVENTS);
  assert.deepStrictEqual(mk(all, 1), plain(ORDERS[1])); assert.deepStrictEqual(mk(all, 2), plain(ORDERS[2])); // 긴 판: 4+4, 3+4
  assert.deepStrictEqual(mk(['1B', '1A', '1C', '2B', '2A', '2D'], 1), [['1A', '1B', '1C'], ['2A', '2D', '2B']]); // 기본판
  assert.deepStrictEqual(mk(['3A', '3B', '4A', '4B'], 2), [['3B', '4A', '4B']]); // 짧은 판
  assert.strictEqual(Logic.newOrder(['3A', '3C'], ORDERS[2]).done, true);
});
t('연표: 모든 모드·학생에게 나오는 묶음이 3~5장이고, 나온 카드가 빠지거나 겹치지 않는다', () => {
  for (let i = 0; i < 200; i++) [1, 2, 3].forEach(mode => {
    const did = ERAS.flatMap(e => Logic.flowOf(e, EVENTS, mode, '30' + i + '#0')).filter(x => typeof x === 'string');
    assert.ok(did.length >= 8);
    [1, 2].forEach(n => {
      const o = plain(Logic.newOrder(did, ORDERS[n])), want = [].concat(...ORDERS[n]).filter(e => did.includes(e));
      assert.deepStrictEqual([].concat(...o.sets), want); assert.ok(o.sets.length >= 1);
      o.sets.forEach(x => assert.ok(x.length >= 3 && x.length <= 5, x.join()));
    });
  });
});
t('연표: 두 번 틀리면 한 장을 제자리에 놓아 주고, 맞힌 카드는 안 움직이며, 어떻게 놓아도 끝난다', () => {
  const o = plain(Logic.newOrder(['1A', '1B', '1D'], ORDERS[1]));
  assert.strictEqual(Logic.orderCheck(o).type, 'empty');
  ['1B', '1A', '1D'].forEach((e, i) => Logic.orderPlace(o, e, i));
  let r = plain(Logic.orderCheck(o)); assert.deepStrictEqual(r.pair, ['1A', '1B']); assert.strictEqual(r.help, '');
  r = Logic.orderCheck(o); assert.strictEqual(r.help, '1A'); assert.strictEqual(o.slots[0], '1A');
  assert.strictEqual(Logic.orderPlace(o, '1A', 2), false); assert.strictEqual(Logic.orderPlace(o, '1B', 0), false);
  const perms = a => a.length < 2 ? [a] : a.flatMap((x, i) => perms(a.filter((_, j) => j !== i)).map(p => [x, ...p]));
  perms(['2A', '2C', '2D', '2B']).forEach(p => {
    const q = plain(Logic.newOrder(['2A', '2C', '2D', '2B'], ORDERS[1])); p.forEach((e, i) => Logic.orderPlace(q, e, i));
    let k = 0; while (true) { const c = Logic.orderCheck(q); if (c.type === 'right') break; assert.ok(WHY[c.pair.join('>')], c.pair.join('>')); assert.ok(++k < 7, p.join()); }
    assert.deepStrictEqual(plain(q.slots), ['2A', '2C', '2D', '2B']);
    Logic.orderNext(q); assert.strictEqual(q.done, true);
  });
});
t('연표: 처음에 다 맞춘 학생만 칭호를 받고, 건너뛴 것은 안 준다', () => {
  const st = fresh(), o = plain(Logic.newOrder(['2A', '2C', '2D'], ORDERS[1])), T = '연표를 한 번에 맞춘 사람';
  st.orders[1] = o; assert.ok(!Logic.titles(st, DEATHS).includes(T));
  o.done = true; assert.ok(Logic.titles(st, DEATHS).includes(T));
  o.miss[0] = 1; assert.ok(!Logic.titles(st, DEATHS).includes(T)); o.miss[0] = 0; o.skipped = true; assert.ok(!Logic.titles(st, DEATHS).includes(T));
});
t('억울한 죽음: 겪은 것만 한 번씩, 담담한 죽음은 빼고, 안 죽었으면 비켜 간 길을 준다', () => {
  const slipOf = tone => { for (const [id, x] of Object.entries(NODES)) for (const c of x.choices || []) { const d = DEATHS[c.death]; if (d && d.kind === 'slip' && (d.tone === 'calm') === tone) return { id, did: c.death }; } };
  const a = slipOf(false), calm = slipOf(true), st = fresh();
  assert.deepStrictEqual(plain(Logic.unfairList(st, DEATHS, NODES)), []);
  st.path = [{ node: a.id }, { node: calm.id }]; let u = plain(Logic.unfairList(st, DEATHS, NODES)); assert.strictEqual(u.length, 1); assert.strictEqual(u[0].kind, 'close');
  st.deathLog = [{ id: calm.did, node: calm.id }, { id: a.did, node: a.id }, { id: a.did, node: a.id }];
  u = plain(Logic.unfairList(st, DEATHS, NODES)); assert.deepStrictEqual(u, [{ kind: 'death', node: a.id, death: a.did }]);
});
t('덤 사건: 도감 숫자·칭호에 안 들고, 연표에도 안 나온다', () => {
  const xs = Object.keys(EVENTS).filter(e => EVENTS[e].extra); assert.deepStrictEqual(plain(xs), ['X1', 'X2', 'X3', 'X4']);
  const st = fresh(), x = Object.keys(DEATHS).filter(k => !DEATHS[k].era); assert.strictEqual(x.length, 16);
  st.dex = x.slice(); const s = Logic.summary(st, ERAS, DEATHS); assert.strictEqual(s.dex, 0); assert.strictEqual(s.dexTotal, Object.keys(DEATHS).length - x.length);
  assert.ok(!Logic.titles(st, DEATHS).includes('어긋난 죽음을 모두 본 사람'));
  st.dex = Object.keys(DEATHS).filter(k => DEATHS[k].kind === 'slip' && DEATHS[k].era); assert.ok(Logic.titles(st, DEATHS).includes('어긋난 죽음을 모두 본 사람'));
  [1, 2].forEach(n => assert.ok(!Logic.newOrder(xs, ORDERS[n]).sets.length));
});
t('담담한 사건이 섞인 연표에서는 소리를 내지 않는다', () => {
  assert.ok(fs.readFileSync(path.join(dir, 'app.js'), 'utf8').includes('if (!quietOrder()) Sound.play('));
});
console.log('통과 ' + n + '건');
