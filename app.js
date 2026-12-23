const $ = id => document.getElementById(id);
const KEY = 'shuffle-steps-v1', PREF = 'shuffle-pref-v1';
const SPEEDS = [[1, '보통'], [0.75, '느리게'], [0.5, '더 느리게']];

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const round = t => Math.round(t * 10) / 10;
const el = (tag, text, props) => Object.assign(document.createElement(tag), { textContent: text }, props);

// ── 저장된 구간 ────────────────────────────────
// 고친 영상만 { 영상ID: [[이름, 시작, 끝], …] } 로 저장하고, 나머지는 steps.js의 기본 구간을 쓴다.
function clean(data) {
  const out = {};
  for (const v of VIDEOS) {
    const list = data?.[v.id];
    if (!Array.isArray(list)) continue;
    out[v.id] = list.slice(0, 80).filter(s => Array.isArray(s) && typeof s[0] === 'string' &&
      Number.isFinite(s[1]) && Number.isFinite(s[2]) && s[1] >= 0 && s[2] - s[1] >= 1)
      .map(s => [s[0].slice(0, 30), round(s[1]), round(s[2])]);
  }
  return out;
}
let mine = clean(load(KEY, {}));
const pref = Object.assign({ video: 0, speed: 0, rest: true, last: null }, load(PREF, {}));
if (!VIDEOS[pref.video]) pref.video = 0;
if (!SPEEDS[pref.speed]) pref.speed = 0;
const video = () => VIDEOS[pref.video];
const steps = () => mine[video().id] || video().steps;
const savePref = () => store(PREF, pref);
function saveSteps(list) {
  if (list) mine[video().id] = list; else delete mine[video().id];
  return store(KEY, mine);
}

// ── 물어보기 창 ────────────────────────────────
function ask(text, yes = '확인', no = '취소') {
  $('askText').textContent = text; $('askYes').textContent = yes;
  $('askNo').textContent = no; $('askNo').hidden = !no;
  const d = $('ask');
  if (d.open) d.close();
  d.returnValue = ''; d.showModal();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'yes'), { once: true }));
}
$('askYes').onclick = () => $('ask').close('yes');
$('askNo').onclick = () => $('ask').close('');

// ── 첫 화면 ───────────────────────────────────
function drawHome() {
  $('tabs').replaceChildren(...VIDEOS.map((v, i) => {
    const b = el('button', v.title, { onclick: () => { pref.video = i; savePref(); drawHome(); } });
    b.setAttribute('aria-pressed', i === pref.video);
    return b;
  }));
  $('steps').replaceChildren(...steps().map((s, i) => {
    const b = el('button', s[0], { onclick: () => openStage('play', i) });
    b.append(el('span', `${Math.round(s[2] - s[1])}초`));
    return b;
  }));
  const last = pref.last?.[0] === video().id ? steps().findIndex(s => s[0] === pref.last[1]) : -1;
  if (last >= 0) {
    const b = el('button', '', { id: 'last', onclick: () => openStage('play', last) });
    b.append(el('span', '지난번 연습한 동작'), el('strong', steps()[last][0]));
    $('steps').prepend(b);
  }
  if (!steps().length) $('steps').append(el('p', '구간이 없습니다. 「구간 만들기·고치기」에서 만들거나 처음 구간으로 되돌리세요.'));
  $('ready').textContent = `시작 전 3·2·1 세기: ${pref.rest ? '켜짐' : '꺼짐'}`;
}
$('ready').onclick = () => { pref.rest = !pref.rest; savePref(); drawHome(); };

// ── 유튜브 플레이어 ─────────────────────────────
let player, looper, ready, mode = 'home', idx = 0, joined = false, blocked = false, problem = '';

const OFFLINE = '인터넷 연결을 확인해 주세요';
function getPlayer() {
  return ready ||= new Promise((resolve, reject) => {
    const f = document.createElement('iframe');
    f.id = 'yt'; f.title = '유튜브 영상';
    f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    const q = new URLSearchParams({ enablejsapi: 1, playsinline: 1, rel: 0, fs: 0, origin: location.origin });
    f.src = `https://www.youtube.com/embed/${video().id}?${q}`;
    $('frame').replaceChildren(f);
    window.onYouTubeIframeAPIReady = () => {
      player = new YT.Player(f, { events: {
        onReady: () => {
          clearTimeout(slow); problem = '';
          looper = new Looper(player, drawState);
          resolve();
        },
        onStateChange: onState, onError,
        onAutoplayBlocked: () => { blocked = true; drawState(); },
      } });
    };
    const slow = setTimeout(() => { problem = OFFLINE; drawState(); }, 10000);
    if (window.YT?.Player) return window.onYouTubeIframeAPIReady();
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(slow); ready = null; s.remove(); reject(new Error('api')); };
    document.head.append(s);
  });
}

function onState({ data }) {
  if (data === 1) {
    blocked = false; problem = '';
    if (player.getPlaybackRate() !== looper.rate) looper.setRate(looper.rate);
    keepAwake();
  }
  drawState();
}
function onError({ data }) {
  problem = [100, 101, 150].includes(data) ? '이 영상은 여기서 볼 수 없게 바뀌었습니다'
    : data === 153 ? '크롬에서 열어 주세요' : '영상을 불러오지 못했습니다';
  drawState();
}

// ── 연습 화면 ──────────────────────────────────
function openStage(next, i = 0) {
  if (mode === 'home') history.pushState({ stage: 1 }, '');
  mode = next; idx = i; joined = false; problem = '';
  $('home').hidden = true; $('stage').hidden = false;
  $('stage').className = video().shape;
  $('play').hidden = next !== 'play'; $('edit').hidden = next !== 'edit';
  if (next === 'edit') { $('stage').classList.add('editing'); newDraft(); }
  begin();
}
async function begin() {
  drawPlay();
  try { await getPlayer(); } catch { problem = OFFLINE; drawState(); return; }
  if (mode === 'home') return;
  looper.ready = pref.rest;
  looper.rate = mode === 'play' ? SPEEDS[pref.speed][0] : 1;
  if (mode === 'play') {
    pref.last = [video().id, steps()[idx][0]]; savePref();
    looper.start(video().id, joined ? [...steps()[idx].slice(0, 2), steps()[idx + 1][2]] : steps()[idx]);
  } else looper.cue(video().id);
}
function goHome() { if (mode !== 'home') history.back(); }
addEventListener('popstate', () => {
  if (mode === 'home') return;
  mode = 'home'; looper?.stop(); wake?.release().catch(() => {}); wake = null;
  $('stage').hidden = true; $('home').hidden = false; drawHome();
});

// 다음 구간이 바로 뒤에 이어질 때만 묶을 수 있다
const canJoin = () => !!steps()[idx + 1] && steps()[idx + 1][1] >= steps()[idx][2] - 1;
const label = (id, small, big) => $(id).replaceChildren(el('small', small), el('strong', big));

function drawPlay() {
  if (mode !== 'play') return;
  const s = steps();
  $('name').textContent = joined ? `${s[idx][0]} + ${s[idx + 1][0]}` : s[idx][0];
  $('prev').disabled = idx === 0; $('next').disabled = idx === s.length - 1;
  label('speed', '속도 바꾸기', SPEEDS[pref.speed][1]);
  label('join', joined ? '이어서 연습 중' : '다음 동작까지', joined ? '한 동작만' : '이어서');
  $('join').disabled = !joined && !canJoin();
  drawState();
}
function drawState() {
  const s = $('state'), st = player?.getPlayerState?.(), show = looper?.show;
  const notice = problem || (blocked ? '영상을 한 번 눌러 주세요' : '');
  if (mode === 'edit') { if (notice) $('warn').textContent = notice; return; }
  const running = looper?.counting || st === 1 || st === 3;
  $('toggle').textContent = running ? '멈춤' : '다시 시작';
  s.classList.toggle('big', !notice && show > 0);
  s.textContent = notice || (show > 0 ? show : show === 'ready' ? '준비' : show === 'go' ? '지금!'
    : !looper || st === -1 || st === undefined ? '불러오는 중'
    : st === 2 ? '멈췄습니다'
    : looper.count ? `${looper.count}번 반복했어요` : '반복 연습 중');
}
$('prev').onclick = () => { if (idx > 0) { idx--; joined = false; begin(); } };
$('next').onclick = () => { if (idx < steps().length - 1) { idx++; joined = false; begin(); } };
$('join').onclick = () => { joined = !joined && canJoin(); begin(); };
$('back').onclick = $('editBack').onclick = goHome;
$('toggle').onclick = () => {
  if (!looper) return;
  if (looper.counting || [1, 3].includes(player.getPlayerState())) looper.pause(); else looper.resume();
};
$('speed').onclick = () => {
  const ok = player?.getAvailablePlaybackRates?.() || [];
  do pref.speed = (pref.speed + 1) % SPEEDS.length;
  while (pref.speed && ok.length && !ok.includes(SPEEDS[pref.speed][0]));
  savePref(); looper?.setRate(SPEEDS[pref.speed][0]); drawPlay();
};

// ── 화면 꺼짐 방지 ──────────────────────────────
let wake = null;
async function keepAwake() {
  if (wake && !wake.released || !navigator.wakeLock) return;
  try { wake = await navigator.wakeLock.request('screen'); } catch { wake = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && mode !== 'home') keepAwake(); });

// ── 구간 만들기·고치기 ───────────────────────────
let draft, editing;
function newDraft(i = -1) {
  editing = i;
  draft = i < 0 ? ['', null, null] : [...steps()[i]];
  $('segName').value = draft[0]; $('warn').textContent = '';
  $('save').textContent = i < 0 ? '저장' : '고친 대로 저장';
  drawEdit();
}
function drawEdit() {
  $('a').textContent = draft[1] === null ? '--' : fmt(draft[1]);
  $('b').textContent = draft[2] === null ? '--' : fmt(draft[2]);
  $('list').replaceChildren(...steps().map((s, i) => {
    const li = el('li', ''), t = el('div', s[0]);
    t.append(el('small', `${fmt(s[1])} ~ ${fmt(s[2])}`));
    li.append(t, el('button', '고치기', { onclick: () => { newDraft(i); $('edit').scrollTop = 0; } }),
      el('button', '삭제', { onclick: async () => {
        if (!await ask(`「${s[0]}」 구간을 지울까요?`, '지우기')) return;
        saveSteps(steps().filter((_, k) => k !== i)); newDraft();
      } }));
    return li;
  }));
}
function mark(k) {
  if (!player?.getCurrentTime) return;
  draft[k] = round(player.getCurrentTime());
  looper?.release();
  if (k === 2) player.pauseVideo();
  $('warn').textContent = ''; drawEdit();
}
$('setA').onclick = () => mark(1);
$('setB').onclick = () => mark(2);
document.querySelectorAll('.nudge').forEach(b => b.onclick = () => {
  const k = +b.dataset.k;
  if (draft[k] === null) return;
  const max = player?.getDuration?.() || Infinity;
  draft[k] = round(Math.min(max, Math.max(0, draft[k] + +b.dataset.d))); drawEdit();
});
function draftOk() {
  const bad = draft[1] === null || draft[2] === null ? '「여기부터」와 「여기까지」를 먼저 눌러 주세요'
    : draft[2] - draft[1] < 1 ? '끝이 시작보다 1초 이상 뒤여야 합니다' : '';
  $('warn').textContent = bad; return !bad;
}
$('test').onclick = () => { if (draftOk() && looper) { looper.start(video().id, [...draft]); } };
$('save').onclick = () => {
  if (!draftOk()) return;
  const list = steps().map(s => [...s]);
  draft[0] = $('segName').value.trim() || `내 구간 ${list.length + 1}`;
  if (editing < 0) list.push(draft); else list[editing] = draft;
  looper?.stop();
  const ok = saveSteps(list); newDraft();
  $('warn').textContent = ok ? '저장했습니다' : '이 휴대폰에 저장하지 못했습니다';
};
$('reset').onclick = async () => {
  if (await ask('이 영상에서 만들거나 고친 구간이 모두 사라집니다. 처음 구간으로 되돌릴까요?', '되돌리기')) { saveSteps(null); newDraft(); }
};
$('toEdit').onclick = () => openStage('edit');

// ── 링크로 주고받기 ─────────────────────────────
const pack = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unpack = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));

$('share').onclick = async () => {
  const base = location.href.split('#')[0], url = Object.keys(mine).length ? `${base}#s=${pack(mine)}` : base;
  if (navigator.share) { try { await navigator.share({ title: '셔플댄스 연습장', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); ask('링크를 복사했습니다. 카톡에 붙여 넣어 보내세요.', '확인', ''); }
  catch { ask(url, '확인', ''); }
};
async function receive() {
  const m = location.hash.match(/^#s=([\w-]+)$/);
  if (!m) return;
  let got = {};
  try { got = clean(unpack(m[1])); } catch { /* 아래에서 안내 */ }
  const vids = VIDEOS.filter(v => got[v.id]);
  const done = () => history.replaceState(null, '', location.pathname + location.search);
  if (!vids.length) { done(); return ask('링크가 잘려서 구간을 읽지 못했습니다. 링크를 다시 받아 주세요.', '확인', ''); }
  const text = `받은 구간을 저장할까요?\n${vids.map(v => `· ${v.title}: ${got[v.id].length}개`).join('\n')}\n이 영상들의 지금 구간은 받은 구간으로 바뀝니다.`;
  if (await ask(text, '저장')) {
    mine = { ...mine, ...got }; pref.video = VIDEOS.indexOf(vids[0]); savePref();
    if (!store(KEY, mine)) ask('이 휴대폰에 저장하지 못했습니다.', '확인', '');
    drawHome();
  }
  done();
}

// 카톡 안에서 열면 저장이 따로 되므로 휴대폰 기본 브라우저로 넘긴다
async function start() {
  drawHome();
  if (/KAKAOTALK/i.test(navigator.userAgent)) {
    const out = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`;
    location.href = out;
    if (await ask('카톡 밖의 브라우저에서 열어야 구간이 저장됩니다.', '브라우저로 열기', '')) location.href = out;
    return;
  }
  receive();
}
addEventListener('hashchange', receive);
start();
