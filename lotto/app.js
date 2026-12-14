(function () {
  'use strict';

  // ---------- 데이터 ----------
  const REMOTE_URL = 'https://raw.githubusercontent.com/Testrapod/lottoworld/HEAD/data/lotto_data_list.json';
  let DATA = (window.LOTTO_DATA || []).map(([r, d, n, b, w, a]) => ({ r, d, n, b, w, a }));
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const fmt = (x) => x.toLocaleString('ko-KR');

  function mergeExtra(list) {
    let added = 0;
    for (const x of list) {
      if (x.r === DATA.length + 1) { DATA.push(x); added++; }
    }
    return added;
  }
  try {
    const extra = JSON.parse(localStorage.getItem('lotto_extra') || '[]');
    mergeExtra(extra);
  } catch (e) { /* ignore */ }

  const last = () => DATA[DATA.length - 1];
  const nextRound = () => last().r + 1;
  function addDays(iso, days) {
    const t = new Date(iso + 'T00:00:00');
    t.setDate(t.getDate() + days);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }
  const nextDate = () => addDays(last().d, 7);

  async function updateFromRemote() {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(REMOTE_URL, { signal: ctrl.signal, cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      const raw = await res.json();
      const list = raw
        .filter(x => x && x.drwNo && x.drwtNo1)
        .map(x => ({
          r: x.drwNo, d: x.drwNoDate,
          n: [x.drwtNo1, x.drwtNo2, x.drwtNo3, x.drwtNo4, x.drwtNo5, x.drwtNo6].sort((a, b) => a - b),
          b: x.bnusNo, w: x.firstPrzwnerCo || 0, a: x.firstWinamnt || 0,
        }))
        .filter(x => x.n.every(v => v >= 1 && v <= 45) && new Set([...x.n, x.b]).size === 7)
        .sort((a, b) => a.r - b.r);
      const base = (window.LOTTO_DATA || []).length;
      const added = mergeExtra(list.filter(x => x.r > last().r));
      localStorage.setItem('lotto_extra', JSON.stringify(DATA.slice(base)));
      return added;
    } finally { clearTimeout(to); }
  }

  // ---------- 공통 ----------
  function ballHTML(n, cls = '') {
    const c = n <= 10 ? 'y' : n <= 20 ? 'b' : n <= 30 ? 'r' : n <= 40 ? 'g' : 'gr';
    return `<span class="ball ${c} ${cls}">${n}</span>`;
  }
  function rankOf(pick, draw) {
    const set = new Set(draw.n);
    const m = pick.filter(x => set.has(x)).length;
    const bonus = pick.includes(draw.b);
    if (m === 6) return { rank: 1, m, bonus };
    if (m === 5 && bonus) return { rank: 2, m, bonus };
    if (m === 5) return { rank: 3, m, bonus };
    if (m === 4) return { rank: 4, m, bonus };
    if (m === 3) return { rank: 5, m, bonus };
    return { rank: 0, m, bonus };
  }
  function historyCheck(pick) {
    const cnt = [0, 0, 0, 0, 0, 0];
    const hits = [];
    let best = 0;
    for (const d of DATA) {
      const r = rankOf(pick, d);
      if (r.m > best) best = r.m;
      if (r.rank) { cnt[r.rank]++; hits.push({ d, ...r }); }
    }
    hits.sort((a, b) => a.rank - b.rank || b.d.r - a.d.r);
    return { cnt, hits, best };
  }
  function rankLabel(rank) { return rank ? `${rank}등` : '낙첨'; }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // 저장 번호
  const store = {
    all() { try { return JSON.parse(localStorage.getItem('lotto_saved') || '[]'); } catch (e) { return []; } },
    set(v) { localStorage.setItem('lotto_saved', JSON.stringify(v)); },
    add(round, nums, src) {
      const v = this.all();
      const key = nums.join(',');
      if (v.some(x => x.round === round && x.nums.join(',') === key)) { toast('이미 저장된 번호예요'); return; }
      v.push({ round, nums: [...nums].sort((a, b) => a - b), src, at: Date.now() });
      this.set(v);
      toast(`${round}회 번호로 저장했어요`);
    },
    remove(at) { this.set(this.all().filter(x => x.at !== at)); },
  };

  // ---------- 탭 ----------
  function showTab(name) {
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
    if (name === 'recommend') renderRecommend();
    if (name === 'history') renderHistoryList(true);
    if (name === 'stats') renderStats();
    window.scrollTo(0, 0);
  }
  $$('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));

  function renderHeader() {
    const l = last();
    $('#data-status').innerHTML =
      `최신 <b>${l.r}회</b> (${l.d}) · 다음 <b>${nextRound()}회</b> ${nextDate()} 추첨`;
    $('#draw-round').textContent = `${nextRound()}회 (${nextDate()}) 예상번호 추첨`;
  }

  // ---------- 1. 추첨기 ----------
  const tray = $('#tray');
  let games = [];
  function resetTray() {
    tray.innerHTML = '';
    for (let i = 0; i < 6; i++) tray.insertAdjacentHTML('beforeend', '<span class="slot"></span>');
    tray.insertAdjacentHTML('beforeend', '<span class="plus">+</span><span class="slot bonus-slot"></span>');
  }
  resetTray();
  let trayIdx = 0;
  const machine = window.lottoMachine = new LottoMachine($('#machine'), {
    onBallOut(n) {
      const s = $('.slot', tray); // 비어 있는 첫 칸
      trayIdx++;
      if (s) s.outerHTML = ballHTML(n, 'pop' + (trayIdx === 7 ? ' bonus' : ''));
    },
  });

  function setDrawing(on) {
    $$('#page-draw button.act').forEach(b => (b.disabled = on));
  }

  async function runDraw() {
    resetTray();
    trayIdx = 0;
    const out = await machine.draw(7);
    if (!out) return null;
    const main = out.slice(0, 6).sort((a, b) => a - b);
    // 정렬해서 트레이 다시 표시
    tray.innerHTML = main.map(n => ballHTML(n)).join('') + '<span class="plus">+</span>' + ballHTML(out[6], 'bonus');
    return { main, bonus: out[6], order: out };
  }

  async function drawGames(count, fast) {
    setDrawing(true);
    machine.timeScale = fast ? 3.5 : 1;
    try {
      for (let i = 0; i < count; i++) {
        $('#draw-msg').textContent = count > 1 ? `${i + 1} / ${count} 게임 추첨 중…` : '추첨 중… 공이 섞이고 있어요';
        const res = await runDraw();
        if (!res) break;
        games.unshift({ ...res, round: nextRound(), id: Date.now() + i });
        renderGames();
      }
      $('#draw-msg').textContent = '추첨 완료! 아래에서 역대 당첨번호와 비교해 보세요.';
    } finally {
      machine.timeScale = 1;
      setDrawing(false);
    }
  }
  $('#btn-draw1').addEventListener('click', () => drawGames(1, false));
  $('#btn-draw5').addEventListener('click', () => drawGames(5, true));
  $('#btn-clear').addEventListener('click', () => { games = []; renderGames(); });

  function renderGames() {
    const box = $('#games');
    if (!games.length) { box.innerHTML = '<p class="muted">아직 추첨한 게임이 없어요.</p>'; return; }
    box.innerHTML = games.map((g, i) => {
      const h = historyCheck(g.main);
      const ranks = [1, 2, 3, 4, 5].filter(r => h.cnt[r]).map(r => `${r}등 ${h.cnt[r]}회`).join(' · ') || '역대 5등 이상 없음';
      return `<div class="game">
        <div class="game-top"><span class="tag">${String.fromCharCode(65 + (games.length - 1 - i) % 26)}</span>
          <div class="balls">${g.main.map(n => ballHTML(n)).join('')}</div>
          <button class="mini" data-save="${g.id}">저장</button></div>
        <div class="game-sub">뽑힌 순서 ${g.order.slice(0, 6).join('→')} · 보너스 ${g.bonus}</div>
        <div class="game-sub">역대 ${DATA.length}회와 비교: 최대 <b>${h.best}개</b> 일치 · ${ranks}</div>
      </div>`;
    }).join('');
    $$('[data-save]', box).forEach(b => b.addEventListener('click', () => {
      const g = games.find(x => String(x.id) === b.dataset.save);
      if (g) store.add(g.round, g.main, '추첨기');
    }));
  }
  renderGames();

  // ---------- 2. 회차별 추천 ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function weightedPick(rng, weights, k, exclude = new Set()) {
    const w = weights.slice();
    exclude.forEach(n => (w[n] = 0));
    const out = [];
    for (let i = 0; i < k; i++) {
      let total = 0;
      for (let n = 1; n <= 45; n++) total += w[n];
      let x = rng() * total;
      let pick = 45;
      for (let n = 1; n <= 45; n++) { x -= w[n]; if (x <= 0 && w[n] > 0) { pick = n; break; } }
      out.push(pick);
      w[pick] = 0;
    }
    return out;
  }
  const uniformW = () => { const w = [0]; for (let n = 1; n <= 45; n++) w.push(1); return w; };
  function isBalanced(nums) {
    const s = [...nums].sort((a, b) => a - b);
    const sum = s.reduce((a, b) => a + b, 0);
    const odd = s.filter(x => x % 2).length;
    const low = s.filter(x => x <= 22).length;
    let run = 1, maxRun = 1;
    for (let i = 1; i < 6; i++) { run = s[i] === s[i - 1] + 1 ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
    const decades = new Set(s.map(x => Math.floor((x - 1) / 10))).size;
    return sum >= 100 && sum <= 175 && odd >= 2 && odd <= 4 && low >= 2 && low <= 4 && maxRun <= 2 && decades >= 3;
  }
  // hist = 해당 회차 이전까지의 당첨 기록 (DATA 의 앞부분 길이)
  function statsBefore(len, window = 50) {
    const freq = new Array(46).fill(0);
    for (let i = Math.max(0, len - window); i < len; i++) DATA[i].n.forEach(n => freq[n]++);
    const since = new Array(46).fill(len + 1);
    let found = 0;
    for (let i = len - 1; i >= 0 && found < 45; i--) {
      for (const n of DATA[i].n) if (since[n] === len + 1) { since[n] = len - 1 - i; found++; }
    }
    return { freq, since, prev: len ? DATA[len - 1].n : [] };
  }
  const STRATEGIES = [
    {
      id: 'machine', name: '완전 랜덤', desc: '추첨기처럼 45개 중 무작위 6개. 수학적으로 모든 조합의 확률은 같습니다.',
      gen: (rng) => weightedPick(rng, uniformW(), 6),
    },
    {
      id: 'balanced', name: '균형형', desc: '합계 100~175, 홀짝·고저 2:4~4:2, 3연속 번호 제외 등 흔한 당첨 패턴 필터.',
      gen: (rng) => { let p; for (let i = 0; i < 2000; i++) { p = weightedPick(rng, uniformW(), 6); if (isBalanced(p)) break; } return p; },
    },
    {
      id: 'hot', name: '핫넘버형', desc: '최근 50회에 자주 나온 번호일수록 더 잘 뽑히도록 가중.',
      gen: (rng, st) => weightedPick(rng, st.freq.map((f, n) => (n ? (f + 1) ** 2 : 0)), 6),
    },
    {
      id: 'cold', name: '콜드넘버형', desc: '오래 안 나온 번호일수록 더 잘 뽑히도록 가중 (미출현 기간 기준).',
      gen: (rng, st) => weightedPick(rng, st.since.map((s, n) => (n ? (Math.min(s, 60) + 1) : 0)), 6),
    },
    {
      id: 'carry', name: '이월수 포함형', desc: '직전 회차 당첨번호 중 1개를 포함하고 나머지는 균형형으로.',
      gen: (rng, st) => {
        if (!st.prev.length) return weightedPick(rng, uniformW(), 6);
        const keep = st.prev[Math.floor(rng() * 6)];
        const ex = new Set(st.prev);
        let p;
        for (let i = 0; i < 2000; i++) { p = [keep, ...weightedPick(rng, uniformW(), 5, ex)]; if (isBalanced(p)) break; }
        return p;
      },
    },
  ];
  function recommendFor(round) {
    const len = Math.min(round - 1, DATA.length);
    const st = statsBefore(len);
    return STRATEGIES.map((s, i) => {
      const rng = mulberry32(round * 7919 + i * 104729 + 20021207);
      return { s, nums: s.gen(rng, st).sort((a, b) => a - b) };
    });
  }

  let recRound = null;
  function renderRecommend() {
    if (recRound == null) recRound = nextRound();
    recRound = Math.max(1, Math.min(nextRound(), recRound));
    $('#rec-round').value = recRound;
    const draw = DATA[recRound - 1];
    const head = $('#rec-head');
    if (draw) {
      head.innerHTML = `<div class="label">${draw.r}회 실제 당첨번호 <span class="muted">${draw.d}</span></div>
        <div class="balls">${draw.n.map(n => ballHTML(n)).join('')}<span class="plus">+</span>${ballHTML(draw.b, 'bonus')}</div>
        <div class="muted small">1등 ${fmt(draw.w)}명 · 1인당 ${fmt(draw.a)}원</div>`;
    } else {
      head.innerHTML = `<div class="label">${recRound}회 추천번호</div>
        <div class="muted small">${nextDate()} 추첨 예정 · ${last().r}회까지의 기록으로 계산했어요</div>`;
    }
    const recs = recommendFor(recRound);
    $('#rec-list').innerHTML = recs.map(({ s, nums }) => {
      let badge = '', balls;
      if (draw) {
        const r = rankOf(nums, draw);
        badge = `<span class="rank r${r.rank}">${rankLabel(r.rank)} · ${r.m}개${r.bonus && r.m === 5 ? '+보너스' : ''}</span>`;
        const set = new Set(draw.n);
        balls = nums.map(n => ballHTML(n, set.has(n) ? 'hit' : (n === draw.b ? 'hitb' : 'dim'))).join('');
      } else {
        balls = nums.map(n => ballHTML(n)).join('');
      }
      return `<div class="card rec">
        <div class="rec-top"><b>${s.name}</b>${badge}</div>
        <div class="balls">${balls}</div>
        <div class="muted small">${s.desc}</div>
        ${draw ? '' : `<button class="mini" data-rsave="${nums.join(',')}" data-src="${s.name}">저장</button>`}
      </div>`;
    }).join('');
    $$('[data-rsave]').forEach(b => b.addEventListener('click', () =>
      store.add(recRound, b.dataset.rsave.split(',').map(Number), b.dataset.src)));
    renderSaved();
  }
  function renderSaved() {
    const v = store.all().filter(x => x.round === recRound).sort((a, b) => a.at - b.at);
    const draw = DATA[recRound - 1];
    const box = $('#saved-list');
    if (!v.length) { box.innerHTML = `<p class="muted small">${recRound}회로 저장한 번호가 없어요. 추첨기나 추천 카드에서 [저장]을 누르세요.</p>`; return; }
    box.innerHTML = v.map(x => {
      let balls = x.nums.map(n => ballHTML(n)).join(''), badge = '<span class="rank pending">추첨 전</span>';
      if (draw) {
        const r = rankOf(x.nums, draw);
        const set = new Set(draw.n);
        balls = x.nums.map(n => ballHTML(n, set.has(n) ? 'hit' : (n === draw.b ? 'hitb' : 'dim'))).join('');
        badge = `<span class="rank r${r.rank}">${rankLabel(r.rank)} · ${r.m}개</span>`;
      }
      return `<div class="saved"><div class="balls">${balls}</div><div class="saved-meta">${badge}<span class="muted small">${x.src}</span>
        <button class="mini ghost" data-del="${x.at}">삭제</button></div></div>`;
    }).join('');
    $$('[data-del]', box).forEach(b => b.addEventListener('click', () => { store.remove(Number(b.dataset.del)); renderSaved(); }));
  }
  $('#rec-prev').addEventListener('click', () => { recRound--; renderRecommend(); });
  $('#rec-next').addEventListener('click', () => { recRound++; renderRecommend(); });
  $('#rec-latest').addEventListener('click', () => { recRound = nextRound(); renderRecommend(); });
  $('#rec-round').addEventListener('change', (e) => { recRound = parseInt(e.target.value, 10) || nextRound(); renderRecommend(); });

  // 전 회차 백테스트
  $('#btn-backtest').addEventListener('click', () => {
    const box = $('#backtest');
    box.innerHTML = '<p class="muted">계산 중…</p>';
    setTimeout(() => {
      const res = STRATEGIES.map(() => ({ m: 0, cnt: [0, 0, 0, 0, 0, 0] }));
      for (let r = 2; r <= DATA.length; r++) {
        const recs = recommendFor(r);
        recs.forEach((x, i) => {
          const k = rankOf(x.nums, DATA[r - 1]);
          res[i].m += k.m; res[i].cnt[k.rank]++;
        });
      }
      const N = DATA.length - 1;
      box.innerHTML = `<table class="tbl"><thead><tr><th>전략</th><th>평균 일치</th><th>1등</th><th>2등</th><th>3등</th><th>4등</th><th>5등</th></tr></thead><tbody>
        ${res.map((x, i) => `<tr><td>${STRATEGIES[i].name}</td><td>${(x.m / N).toFixed(3)}개</td>${[1, 2, 3, 4, 5].map(k => `<td>${x.cnt[k]}</td>`).join('')}</tr>`).join('')}
        </tbody></table>
        <p class="muted small">2회~${DATA.length}회 (${fmt(N)}회) 각 회차마다 그 이전 기록만 사용해 추천했을 때의 결과입니다.
        무작위로 6개를 고를 때 기대 일치 개수는 <b>0.800개</b>(6×6/45)이고, 5등 이상 확률은 약 1/42입니다.
        어떤 전략도 이 기댓값을 의미 있게 넘지 못한다는 점, 즉 로또는 과거 기록으로 예측할 수 없다는 점을 보여줍니다.</p>`;
    }, 30);
  });

  // ---------- 3. 당첨번호 조회 + 내 번호 확인 ----------
  const picked = new Set();
  const grid = $('#picker');
  for (let n = 1; n <= 45; n++) grid.insertAdjacentHTML('beforeend', `<button class="pick" data-n="${n}">${n}</button>`);
  function renderPicker() {
    $$('.pick', grid).forEach(b => {
      const n = +b.dataset.n;
      b.className = 'pick' + (picked.has(n) ? ' on ' + (n <= 10 ? 'y' : n <= 20 ? 'b' : n <= 30 ? 'r' : n <= 40 ? 'g' : 'gr') : '');
    });
    $('#pick-count').textContent = `${picked.size}/6`;
    $('#btn-check').disabled = picked.size !== 6;
  }
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.pick');
    if (!b) return;
    const n = +b.dataset.n;
    if (picked.has(n)) picked.delete(n);
    else if (picked.size < 6) picked.add(n);
    else toast('6개까지 선택할 수 있어요');
    renderPicker();
  });
  $('#btn-pick-clear').addEventListener('click', () => { picked.clear(); renderPicker(); $('#check-result').innerHTML = ''; });
  $('#btn-pick-auto').addEventListener('click', () => {
    while (picked.size < 6) picked.add(1 + Math.floor(secureRandom() * 45));
    renderPicker();
  });
  $('#btn-check').addEventListener('click', () => {
    const nums = [...picked].sort((a, b) => a - b);
    const h = historyCheck(nums);
    const box = $('#check-result');
    const list = h.hits.filter(x => x.rank <= 4).slice(0, 30);
    box.innerHTML = `<div class="card">
      <div class="balls">${nums.map(n => ballHTML(n)).join('')}</div>
      <div class="rank-grid">${[1, 2, 3, 4, 5].map(r => `<div><b>${h.cnt[r]}</b><span>${r}등</span></div>`).join('')}</div>
      <p class="small">역대 ${fmt(DATA.length)}회 중 최대 <b>${h.best}개</b> 일치.
      ${h.cnt[1] ? '이 조합은 <b>1등 당첨 이력</b>이 있어요!' : '1등과 완전히 같은 조합은 없었어요.'}</p>
      ${list.length ? `<div class="hit-list">${list.map(x => `<div class="hit-row"><span class="rank r${x.rank}">${x.rank}등</span>
        <span class="muted small">${x.d.r}회 ${x.d.d}</span>
        <div class="balls sm">${x.d.n.map(n => ballHTML(n, nums.includes(n) ? 'hit' : 'dim')).join('')}</div></div>`).join('')}</div>` : ''}
      <button class="mini" id="btn-check-save">${nextRound()}회 번호로 저장</button>
    </div>`;
    $('#btn-check-save').addEventListener('click', () => store.add(nextRound(), nums, '직접 선택'));
  });
  renderPicker();

  let histShown = 0;
  function rowHTML(d) {
    return `<div class="hrow"><div class="hrow-top"><b>${d.r}회</b><span class="muted small">${d.d}</span>
      <span class="muted small right">1등 ${fmt(d.w)}명${d.w ? ' · ' + (d.a / 1e8).toFixed(1) + '억' : ''}</span></div>
      <div class="balls">${d.n.map(n => ballHTML(n)).join('')}<span class="plus">+</span>${ballHTML(d.b, 'bonus')}</div></div>`;
  }
  function renderHistoryList(reset) {
    const box = $('#hist-list');
    const q = $('#hist-q').value.trim();
    if (reset) { box.innerHTML = ''; histShown = 0; }
    let src = DATA.slice().reverse();
    if (q) {
      const nums = q.split(/[\s,]+/).map(Number).filter(x => x >= 1);
      if (nums.length === 1 && nums[0] > 45) src = src.filter(d => d.r === nums[0]);
      else if (nums.length === 1 && /회$/.test(q)) src = src.filter(d => d.r === nums[0]);
      else if (nums.length) src = src.filter(d => nums.every(n => d.n.includes(n)));
      $('#hist-info').textContent = `${fmt(src.length)}개 회차`;
    } else $('#hist-info').textContent = `전체 ${fmt(DATA.length)}회`;
    const chunk = src.slice(histShown, histShown + 40);
    box.insertAdjacentHTML('beforeend', chunk.map(rowHTML).join(''));
    histShown += chunk.length;
    $('#hist-more').style.display = histShown < src.length ? '' : 'none';
  }
  $('#hist-q').addEventListener('input', () => renderHistoryList(true));
  $('#hist-more').addEventListener('click', () => renderHistoryList(false));

  // ---------- 4. 통계 ----------
  let statRange = 0;
  $$('.chip[data-range]').forEach(c => c.addEventListener('click', () => {
    statRange = +c.dataset.range;
    $$('.chip[data-range]').forEach(x => x.classList.toggle('on', x === c));
    renderStats();
  }));
  function renderStats() {
    const src = statRange ? DATA.slice(-statRange) : DATA;
    const freq = new Array(46).fill(0);
    src.forEach(d => d.n.forEach(n => freq[n]++));
    const max = Math.max(...freq.slice(1));
    const W = 360, H = 160, pad = 22, bw = (W - pad) / 45;
    const ticks = [0, Math.round(max / 2), max];
    let svg = `<svg viewBox="0 0 ${W} ${H + 26}" class="chart" role="img" aria-label="번호별 출현 횟수">`;
    ticks.forEach(t => {
      const y = H - (t / max) * (H - 10);
      svg += `<line x1="${pad}" x2="${W}" y1="${y}" y2="${y}" class="grid"/><text x="${pad - 4}" y="${y + 3}" class="axis" text-anchor="end">${t}</text>`;
    });
    const avg = src.length * 6 / 45;
    for (let n = 1; n <= 45; n++) {
      const h = (freq[n] / max) * (H - 10);
      const x = pad + (n - 1) * bw + 1;
      svg += `<g class="bar" data-n="${n}" data-f="${freq[n]}"><rect x="${x - 1}" y="0" width="${bw}" height="${H + 20}" fill="transparent"/>
        <rect x="${x}" y="${H - h}" width="${bw - 2}" height="${h}" rx="1.5" class="${freq[n] >= avg ? 'hi' : 'lo'}"/>
        ${n % 5 === 0 || n === 1 ? `<text x="${x + (bw - 2) / 2}" y="${H + 13}" class="axis" text-anchor="middle">${n}</text>` : ''}</g>`;
    }
    const ay = H - (avg / max) * (H - 10);
    svg += `<line x1="${pad}" x2="${W}" y1="${ay}" y2="${ay}" class="avg"/><text x="${W - 2}" y="${ay - 4}" class="axis" text-anchor="end">평균 ${avg.toFixed(1)}</text></svg>`;
    $('#freq-chart').innerHTML = svg;
    const tip = $('#tip');
    $$('.bar', $('#freq-chart')).forEach(g => {
      g.addEventListener('pointerenter', (e) => {
        const n = +g.dataset.n;
        tip.innerHTML = `${ballHTML(n, 'xs')} <b>${g.dataset.f}회</b> <span class="muted">(${(g.dataset.f / src.length * 100).toFixed(1)}%)</span>`;
        tip.style.display = 'block';
      });
      g.addEventListener('pointermove', (e) => {
        const w = tip.offsetWidth;
        tip.style.left = (e.clientX + 12 + w > innerWidth ? e.clientX - 12 - w : e.clientX + 12) + 'px';
        tip.style.top = e.clientY - 40 + 'px';
      });
      g.addEventListener('pointerleave', () => (tip.style.display = 'none'));
    });
    $('#freq-caption').textContent = `${statRange ? '최근 ' + statRange + '회' : '전체 ' + fmt(DATA.length) + '회'} 기준 · 보너스 번호 제외 · 평균선보다 높은 막대는 진하게`;

    const order = [...Array(45)].map((_, i) => i + 1);
    const hot = order.slice().sort((a, b) => freq[b] - freq[a]).slice(0, 6);
    const cold = order.slice().sort((a, b) => freq[a] - freq[b]).slice(0, 6);
    const st = statsBefore(DATA.length, 0);
    const overdue = order.slice().sort((a, b) => st.since[b] - st.since[a]).slice(0, 6);
    $('#hot').innerHTML = hot.map(n => `<div class="stat-ball">${ballHTML(n)}<span>${freq[n]}회</span></div>`).join('');
    $('#cold').innerHTML = cold.map(n => `<div class="stat-ball">${ballHTML(n)}<span>${freq[n]}회</span></div>`).join('');
    $('#overdue').innerHTML = overdue.map(n => `<div class="stat-ball">${ballHTML(n)}<span>${st.since[n]}회째</span></div>`).join('');

    // 홀짝 분포
    const oe = new Array(7).fill(0);
    src.forEach(d => oe[d.n.filter(x => x % 2).length]++);
    const om = Math.max(...oe);
    $('#oddeven').innerHTML = oe.map((c, k) => `<div class="hbar"><span class="hl">홀${k}:짝${6 - k}</span>
      <span class="htrack"><span class="hfill" style="width:${(c / om) * 100}%"></span></span>
      <span class="hv">${(c / src.length * 100).toFixed(1)}%</span></div>`).join('');
  }

  // ---------- 시작 ----------
  renderHeader();
  updateFromRemote().then(added => {
    if (added) {
      renderHeader();
      toast(`새 회차 ${added}개를 불러왔어요`);
      if ($('#page-recommend').classList.contains('active')) { recRound = nextRound(); renderRecommend(); }
    }
  }).catch(() => { /* 오프라인 등: 내장 데이터 사용 */ });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
