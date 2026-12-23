const $ = (id) => document.getElementById(id);
const src = (id) => `/api/admin/toys/${id}.png`;

let pending = [];          // [{id, createdAt}] в порядке прихода
let approved = [];         // [{id, onTree}] новые сверху
const deciding = new Set();
let currentId = null;
let seat = 0;
let imageReady = false;
let tab = 'queue';
let removing = null;
let ws = null;
let retry = 0;

// ---------- вход ----------
async function start() {
  let res;
  try { res = await fetch('/api/admin/session'); } catch { setTimeout(start, 2000); return; }
  if (res.ok) { show(true); connect(); } else show(false);
}
function show(inside) {
  $('login').hidden = inside;
  $('app').hidden = !inside;
  if (!inside) $('password').focus();
}
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('loginErr').textContent = '';
  try {
    const res = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('password').value }) });
    if (!res.ok) { $('loginErr').textContent = res.status === 429 ? 'Слишком много попыток. Подожди минуту.' : 'Неверный пароль'; return; }
    $('password').value = '';
    start();
  } catch { $('loginErr').textContent = 'Нет связи с сервером'; }
};
$('logout').onclick = async () => {
  try { await fetch('/api/admin/logout', { method: 'POST' }); location.reload(); } catch { toast('Нет связи, выйти не получилось'); }
};

// ---------- синхронизация ----------
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/admin`);
  ws.onopen = () => { retry = 0; $('offline').hidden = true; };
  ws.onmessage = (e) => { handle(JSON.parse(e.data)); render(); };
  ws.onclose = (e) => {
    $('offline').hidden = false;
    if (e.code === 4401) return start();
    // Сессия могла истечь, поэтому сначала спрашиваем сервер.
    setTimeout(start, Math.min(8000, 500 * 2 ** retry++) + Math.random() * 400);
  };
}
function handle(m) {
  if (m.type === 'snapshot') { pending = m.pending; approved = m.approved; }
  else if (m.type === 'seat') seat = m.seat;
  else if (m.type === 'pending') { if (!pending.some((t) => t.id === m.toy.id)) pending.push(m.toy); }
  else if (m.type === 'decided') {
    if (m.id === currentId && !deciding.has(m.id)) toast('Этот рисунок уже проверил другой админ');
    pending = pending.filter((t) => t.id !== m.id);
    if (m.accepted && !approved.some((t) => t.id === m.id)) approved.unshift({ id: m.id, onTree: false });
  } else if (m.type === 'hang') {
    for (const t of approved) if (t.id === m.id) t.onTree = true; else if (t.id === m.out) t.onTree = false;
  } else if (m.type === 'removed') {
    approved = approved.filter((t) => t.id !== m.id);
    if (removing === m.id) $('confirm').close();
  }
}

// ---------- очередь ----------
const open = () => pending.filter((t) => !deciding.has(t.id));

function select(id) {
  currentId = id;
  imageReady = false;
  $('big').classList.add('loading');
  if (id !== null) $('big').src = src(id);
}
$('big').onload = () => {
  if (!$('big').src.endsWith(src(currentId))) return;
  $('big').classList.remove('loading');
  // Кнопки оживают только когда рисунок виден, иначе двойной тап решит за следующий.
  const id = currentId;
  setTimeout(() => { if (id === currentId) { imageReady = true; buttons(); } }, 220);
};
$('big').onerror = () => { const id = currentId; setTimeout(() => { if (id === currentId && id !== null) $('big').src = `${src(id)}`; }, 1500); };

function buttons() { $('accept').disabled = $('reject').disabled = !imageReady || currentId === null; }

function render() {
  const list = open();
  if (!list.some((t) => t.id === currentId)) select(list.length ? list[seat % list.length].id : null);
  $('nQueue').textContent = pending.length;
  $('nTree').textContent = approved.filter((t) => t.onTree).length;
  document.title = `${pending.length ? `(${pending.length}) ` : ''}Модерация · Живая ёлка`;
  $('empty').hidden = currentId !== null;
  $('big').hidden = currentId === null;
  buttons();
  renderAge();
  sync($('strip'), list.slice(0, 30), (t) => {
    const b = document.createElement('button');
    b.ariaLabel = `Открыть рисунок ${t.id}`;
    b.innerHTML = `<img src="${src(t.id)}" alt="" loading="lazy">`;
    b.onclick = () => { select(t.id); render(); };
    return b;
  }, (el, t) => el.setAttribute('aria-pressed', t.id === currentId));
  if (tab === 'tree') renderTree();
}
function renderAge() {
  const t = pending.find((x) => x.id === currentId);
  const min = t ? Math.max(0, Math.floor((Date.now() - t.createdAt) / 60000)) : 0;
  $('age').textContent = t ? (min ? `Ждёт ${min} мин` : 'Только что') : '';
}
setInterval(renderAge, 15000);

// Обновляет список, не пересоздавая уже загруженные картинки.
function sync(box, items, make, update) {
  const old = new Map([...box.children].map((el) => [el.dataset.id, el]));
  items.forEach((t, i) => {
    let el = old.get(String(t.id));
    if (el) old.delete(String(t.id));
    else { el = make(t); el.dataset.id = t.id; }
    update(el, t);
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null);
  });
  for (const el of old.values()) el.remove();
}

async function decide(what) {
  const id = currentId;
  if (id === null || !imageReady) return;
  deciding.add(id);
  render();
  try {
    const res = await fetch(`/api/admin/toys/${id}/${what}`, { method: 'POST' });
    if (res.status === 401) return start();
    if (res.status === 409) toast('Этот рисунок уже проверил другой админ');
    else if (!res.ok) throw new Error();
    pending = pending.filter((t) => t.id !== id);
  } catch {
    toast('Не сохранилось, рисунок вернулся в очередь');
  } finally {
    deciding.delete(id);
    render();
  }
}
$('accept').onclick = () => decide('accept');
$('reject').onclick = () => decide('reject');
addEventListener('keydown', (e) => {
  if (tab !== 'queue' || $('app').hidden || e.repeat) return;
  if (e.key === 'ArrowRight') decide('accept');
  if (e.key === 'ArrowLeft') decide('reject');
});

// ---------- на ёлке ----------
function renderTree() {
  const waiting = approved.filter((t) => !t.onTree).length;
  $('treeNote').textContent = !approved.length ? 'Пока ни одной одобренной игрушки.' : waiting ? `Ещё ${waiting} ждут своей очереди и сменят висящие по кругу.` : 'Все одобренные игрушки сейчас на ёлке.';
  sync($('grid'), approved, (t) => {
    const d = document.createElement('div');
    d.innerHTML = `<img src="${src(t.id)}" alt="Игрушка ${t.id}" loading="lazy"><small></small><button>Снять</button>`;
    d.querySelector('button').onclick = () => { removing = t.id; $('confirmImg').src = src(t.id); $('confirm').showModal(); };
    return d;
  }, (el, t) => {
    el.classList.toggle('waiting', !t.onTree);
    el.querySelector('small').textContent = t.onTree ? 'на ёлке' : 'ждёт круга';
  });
}
$('keep').onclick = () => $('confirm').close();
$('confirm').onclose = () => { removing = null; };
$('take').onclick = async () => {
  const id = removing;
  $('take').disabled = true;
  try {
    const res = await fetch(`/api/admin/toys/${id}/remove`, { method: 'POST' });
    if (res.status === 401) start();
    else if (!res.ok && res.status !== 409) throw new Error();
    $('confirm').close();
  } catch { toast('Не получилось снять, попробуй ещё раз'); } finally { $('take').disabled = false; }
};

for (const [btn, name] of [['tabQueue', 'queue'], ['tabTree', 'tree']]) {
  $(btn).onclick = () => {
    tab = name;
    $('tabQueue').setAttribute('aria-pressed', name === 'queue');
    $('tabTree').setAttribute('aria-pressed', name === 'tree');
    $('queue').hidden = name !== 'queue';
    $('tree').hidden = name !== 'tree';
    render();
  };
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600);
}
start();
