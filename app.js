'use strict';
const $ = id => document.getElementById(id);
const TYPES = ['Chi', 'Thu', 'Chuyển'];
const CK = 'Chứng khoán', CHOT = 'Chốt';
const START = '2027-01-01';   // chi tiêu trước ngày này nằm trong các trang cũ của Sheet

// Mọi trang *.github.io của cùng tài khoản dùng chung localStorage, nên khóa phải có tiền tố.
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('sct.' + k)) ?? d; } catch { return d; } };
const store = (k, v) => localStorage.setItem('sct.' + k, JSON.stringify(v));

// Ví này trước đây tên "Nạp ck": đổi cả dữ liệu đã lưu trên máy, để khoản đang chờ gửi không mang tên cũ lên Sheet.
for (const k of ['entries', 'ops', 'wallets', 'wallet']) {
  const v = localStorage.getItem('sct.' + k);
  if (v && v.includes('"Nạp ck"')) localStorage.setItem('sct.' + k, v.replaceAll('"Nạp ck"', JSON.stringify(CK)));
}

let entries = load('entries', []);   // những gì hiển thị: dữ liệu Sheet + thay đổi chưa gửi
let ops = load('ops', {});           // thay đổi chưa gửi, theo id
let items = load('items', { Chi: ['Ăn uống', 'Đi lại', 'Mua sắm', 'Hóa đơn', 'Khác'], Thu: ['Lương', 'Khác'] });
let wallets = load('wallets', ['Bank', 'Cash', CK].map(name => ({ name, open: 0 })));
let salaries = load('salaries', []);  // các mức lương [tháng bắt đầu, nghìn đồng], cũ trước mới sau
let conf = load('conf', { url: '', token: '' });
let skipped = load('skipped', 0);
let lastError = '';

const pad2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const money = n => n.toLocaleString('vi-VN');   // đơn vị: nghìn đồng
const newId = () => crypto.randomUUID ? crypto.randomUUID()
  : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2200);
}

/* ---------- Dữ liệu & đồng bộ ---------- */
function applyOp(list, op) {
  const rest = list.filter(e => e.id !== op.id);
  if (!op.deleted) { const { rev, ...e } = op; rest.push(e); }
  return rest;
}

function commit(op) {
  op.rev = newId();
  const nextOps = { ...ops, [op.id]: op }, nextEntries = applyOp(entries, op);
  store('ops', nextOps);          // ghi hàng đợi trước; lỗi thì báo và giữ nguyên màn hình
  store('entries', nextEntries);
  ops = nextOps; entries = nextEntries;
  render();
  sync();
}

async function call(ops) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    // text/plain để trình duyệt không gửi preflight, vì Apps Script không trả lời OPTIONS.
    const res = await fetch(conf.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: conf.token, ops }), signal: ctl.signal
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('Địa chỉ Web app trả về nội dung lạ. Kiểm tra lại bước Deploy.'); }
    if (!data.ok) throw new Error(data.error || 'Lỗi không rõ từ Sheet.');
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Google phản hồi quá lâu. App sẽ thử lại sau.');
    if (e instanceof TypeError) throw new Error(navigator.onLine
      ? 'Không kết nối được. Kiểm tra mạng, địa chỉ Web app và mục “Who has access: Anyone”.' : 'Đang không có mạng.');
    throw e;
  } finally { clearTimeout(timer); }
}

// Dòng dạng "Lương từ tháng/năm: số tiền" trong trang "Mục" là mức lương, không phải tên mục. Số tiền gõ theo nghìn hay theo đồng đều hiểu.
function readItems(all) {
  salaries = [];
  const keep = x => {
    const m = x.normalize('NFC').match(/^lương từ (?:tháng )?(\d{1,2})[/-](\d{4})\D+(\d[\d.,]*)/i);
    const n = m && Number(m[3].replace(/\D/g, ''));
    if (!n || m[1] < 1 || m[1] > 12) return true;
    salaries.push([`${m[2]}-${pad2(Number(m[1]))}`, n >= 1e6 ? n / 1000 : n]);
    return false;
  };
  items = { Chi: all.Chi.filter(keep), Thu: all.Thu.filter(keep) };
  salaries.sort((a, b) => a[0] < b[0] ? -1 : 1);
}

let running = false, again = false, waiting = '';   // waiting: câu báo khi xong, chỉ có khi người dùng tự bấm
async function sync() {
  if (!conf.url || !conf.token) return;
  if (running) { again = true; return; }
  running = true;
  renderHead();
  try {
    const sent = Object.values(ops);
    const data = await call(sent);
    // Khoản vừa sửa tiếp trong lúc đang gửi có rev khác, phải giữ lại để gửi lần sau.
    const left = { ...ops };
    for (const s of sent) if (left[s.id] && left[s.id].rev === s.rev) delete left[s.id];
    ops = left;
    entries = Object.values(ops).reduce(applyOp, data.entries);
    readItems(data.items); wallets = data.wallets;
    skipped = data.skipped;
    store('entries', entries); store('ops', ops); store('items', items); store('salaries', salaries); store('wallets', wallets); store('skipped', skipped);
    lastError = '';
  } catch (e) {
    lastError = e.message;
  }
  running = false;
  render();
  if (again) { again = false; return sync(); }
  if (waiting) { toast(lastError || waiting); waiting = ''; }
  if (!lastError) askYearly();   // chỉ hỏi khi đã chắc Sheet chưa có câu trả lời
}

/* ---------- Giao diện ---------- */
const today = () => { const d = iso(new Date()); return d < START ? START : d; };
let view = 'add', type = 'Chi', digits = '', neg = false, item = '', editing = null, dateTouched = false, delArmed = false;
let from = load('wallet', 'Bank'), to = 'Cash';
let month = today().slice(0, 7);
const openItems = new Set();

function show(v) {
  if (view === 'add' && v !== 'add' && editing) resetForm();
  view = v;
  for (const x of ['add', 'list', 'set']) $('v-' + x).hidden = x !== v;
  render();
  scrollTo(0, 0);
}

function resetForm() {
  digits = ''; neg = false; item = ''; editing = null; dateTouched = false; delArmed = false;
  type = 'Chi'; from = load('wallet', 'Bank');
  $('note').value = ''; $('date').value = today();
}

function startEdit(e) {
  editing = e.id; type = e.type; digits = String(Math.abs(e.amount)); neg = e.amount < 0; from = e.wallet; delArmed = false;
  if (type === 'Chuyển') to = e.item; else item = e.item;
  dateTouched = true;
  $('note').value = e.note; $('date').value = e.date;
  show('add');
}

function el(tag, props, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
const pressed = (b, on) => { b.setAttribute('aria-pressed', on); return b; };

// "Chốt" là số dư đầu ngày của một ví; chỉ các khoản từ ngày chốt gần nhất mới được cộng trừ tiếp.
function balance(w) {
  const chot = entries.filter(e => e.type === CHOT && e.wallet === w.name).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  const since = chot ? chot.date : START;
  return entries.reduce((s, e) => {
    if (e.type === CHOT || e.date < since) return s;
    if (e.type === 'Chuyển') return s + (e.item === w.name ? e.amount : 0) - (e.wallet === w.name ? e.amount : 0);
    return e.wallet === w.name ? s + (e.type === 'Thu' ? e.amount : -e.amount) : s;
  }, chot ? chot.amount : w.open);
}

// Lợi nhuận chứng khoán = số dư chốt - số dư lần chốt trước - tiền nạp ròng ở giữa. Khoản Thu/Chi ghi thẳng vào ví tính là lãi/lỗ.
function profit(chot) {
  const prev = entries.filter(e => e.type === CHOT && e.wallet === CK && e.date < chot.date).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  const since = prev ? prev.date : START, open = prev ? prev.amount : (wallets.find(w => w.name === CK) || { open: 0 }).open;
  const net = entries.filter(e => e.type === 'Chuyển' && e.date >= since && e.date < chot.date)
    .reduce((s, e) => s + (e.item === CK ? e.amount : 0) - (e.wallet === CK ? e.amount : 0), 0);
  const gain = chot.amount - open - net, base = open + net, y = Number(chot.date.slice(0, 4)) - 1;
  const [sy, sm, sd] = since.split('-').map(Number);
  return { open, net, gain, period: since === `${y}-01-01` && chot.date.endsWith('-01-01') ? `năm ${y}` : `từ ${sd}/${sm}/${sy}`,
    text: (gain > 0 ? '+' : '') + money(gain) + (base > 0 ? ` (${gain > 0 ? '+' : ''}${(gain / base * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%)` : '') };
}
function showProfit(chot) {
  const p = profit(chot);
  $('res-title').textContent = `Lợi nhuận chứng khoán ${p.period}`;
  $('res-profit').textContent = p.text;
  $('res-profit').className = 'total ' + (p.gain < 0 ? 'loss' : 'in');
  $('res-how').textContent = `Đơn vị: k (nghìn đồng)\nSố dư cuối kỳ ${money(chot.amount)}\nSố dư đầu kỳ ${money(p.open)}\n${p.net < 0 ? 'Rút ròng' : 'Nạp ròng'} ${money(Math.abs(p.net))}`;
  $('ask-form').hidden = true; $('ask-result').hidden = false;
  $('res-ok').focus();
}

/* Mỗi năm hỏi số dư chứng khoán một lần. Đã trả lời hay chưa thì xem trong Sheet, nên đổi máy cũng không hỏi lại.
   Năm đầu không hỏi: số dư đầu 2027 đã là 0. */
let asking = null;
function askYearly() {
  const year = new Date().getFullYear(), date = `${year}-01-01`;
  if (date <= START || $('ask').open || load('askLater', '') === iso(new Date())) return;
  if (entries.some(e => e.type === CHOT && e.wallet === CK && e.date.startsWith(year + '-'))) return;
  ask({ id: 'chot-' + year, date, type: CHOT, wallet: CK, item: 'Số dư đầu năm', note: '' });
}
function ask(e) {
  asking = e;
  const [y, m, d] = e.date.split('-').map(Number), w = wallets.find(x => x.name === e.wallet);
  $('ask-title').textContent = `Số dư ${e.wallet === CK ? 'chứng khoán' : e.wallet} đầu ngày ${d}/${m}/${y}?`;
  $('ask-hint').textContent = 'Tính trước các khoản nạp, rút trong ngày đó. Không còn tiền thì nhập 0.'
    + (e.amount === undefined && w ? ` App đang tính: ${money(balance(w))}k.` : '');
  $('ask-value').value = e.amount === undefined ? '' : money(e.amount);
  $('ask-value').oninput();
  $('ask-form').hidden = false; $('ask-result').hidden = true;
  $('ask').showModal();
}
$('ask-value').oninput = () => {
  const v = $('ask-value').value.replace(/\D/g, '').slice(0, 9);
  $('ask-value').value = v && money(Number(v));
  $('ask-full').textContent = v ? `= ${money(Number(v) * 1000)} đồng` : '';
};
$('ask-form').onsubmit = ev => {
  ev.preventDefault();
  const v = $('ask-value').value.replace(/\D/g, '');
  if (!v) return $('ask-value').focus();
  const e = { ...asking, amount: Number(v) };
  try { commit(e); } catch { return toast('Máy không lưu được, có thể đã hết bộ nhớ'); }
  e.wallet === CK ? showProfit(e) : $('ask').close();
};
$('res-ok').onclick = () => $('ask').close();
// Để sau (hoặc phím Back/Esc): hôm sau hỏi lại, không nhắc liên tục trong ngày.
const later = () => { if (!$('ask-form').hidden && asking.amount === undefined) store('askLater', iso(new Date())); };
$('ask-later').onclick = () => { later(); $('ask').close(); };
$('ask').oncancel = later;

function renderHead() {
  const n = Object.keys(ops).length, b = $('sync');
  b.classList.toggle('bad', !!lastError && !running);
  b.textContent = !conf.url ? 'Chưa kết nối'
    : running ? 'Đang đồng bộ…'
    : n ? `Chờ gửi: ${n}` : lastError ? 'Lỗi đồng bộ' : '';
  // Bình thường thì ẩn cho gọn, chỉ hiện khi cần để ý.
  b.hidden = !!conf.url && !lastError && (running || !n);
  $('wallets').hidden = view !== 'list';   // số dư chỉ xem trong Sổ
  $('wallets').replaceChildren(...wallets.map(w =>
    el('span', {}, el('small', { textContent: w.name }), conf.url ? money(balance(w)) : '–')));
}

// Chỉ dựng lại khi danh sách đổi, để đồng bộ xong không làm đóng danh sách đang sổ ra.
function options(sel, list, value) {
  const key = JSON.stringify(list);
  if (sel.dataset.key !== key) {
    sel.replaceChildren(...list.map(([v, t]) => el('option', { value: v, textContent: t })));
    sel.dataset.key = key;
  }
  sel.value = value;
}
const walletList = v => [...new Set([...wallets.map(w => w.name), v])].map(n => [n, n]);

function renderAdd() {
  $('types').replaceChildren(...TYPES.map(t => pressed(el('button', { type: 'button', textContent: t,
    onclick: () => { if (type !== t) item = ''; type = t; renderAdd(); } }), t === type)));
  const move = type === 'Chuyển', minus = neg && !move;
  const a = $('amount');
  a.replaceChildren((minus ? '−' : '') + money(Number(digits || 0)), el('small', { textContent: 'k' }));
  options($('from'), walletList(from), from); options($('to'), walletList(to), to);
  $('from-l').textContent = move ? 'Từ' : 'Ví';
  $('to-w').hidden = !move;
  $('item-w').hidden = move;
  $('item').textContent = item || 'Chọn mục';
  $('item').classList.toggle('empty', !item);
  $('save').textContent = editing ? 'Lưu thay đổi' : 'Lưu';
  $('edit-actions').hidden = !editing;
  $('del').textContent = delArmed ? 'Chạm lần nữa để xóa' : 'Xóa khoản này';
}

function renderList() {
  const [y, m] = month.split('-');
  $('month-name').textContent = `Chi tháng ${Number(m)}/${y}`;
  const list = entries.filter(e => e.date.startsWith(month));
  const sum = (l, t) => l.reduce((s, e) => s + (e.type === t ? e.amount : 0), 0);
  $('month-total').textContent = money(sum(list, 'Chi'));
  const spent = percent(sum(list, 'Chi'));
  $('month-in').textContent = `Thu ${money(sum(list, 'Thu'))}` + (spent && ` · Chi ${spent} lương`);
  $('skipped').hidden = !skipped;
  $('skipped').textContent = `${skipped} dòng trong Sheet thiếu ngày, loại, ví hoặc số tiền hợp lệ nên không hiện ở đây.`;
  $('list').replaceChildren(...(list.length ? [...byItem(list), ...byDay(list, sum)]
    : [el('p', { className: 'hint', textContent: 'Tháng này chưa có khoản nào.' })]));
}

const dayName = (d, weekday) => new Date(d + 'T12:00:00').toLocaleDateString('vi-VN', { weekday, day: 'numeric', month: 'numeric' });
const small = parts => el('small', { textContent: parts.filter(Boolean).join(' · ') });

function byDay(list, sum) {
  return [...new Set(list.map(e => e.date))].sort().reverse().flatMap(d => {
    const of = list.filter(e => e.date === d).reverse();
    return [
      el('div', { className: 'day' }, el('span', { textContent: dayName(d, 'long') }), el('span', { textContent: money(sum(of, 'Chi')) })),
      el('div', {}, ...of.map(e => {
        const move = e.type === 'Chuyển';
        return el('button', { className: 'item', type: 'button', onclick: () => e.type === CHOT ? ask(e) : startEdit(e) },
          el('span', {}, move ? `${e.wallet} → ${e.item}` : e.item,
            small([move ? 'Chuyển' : e.wallet, e.type === CHOT && e.wallet === CK && (p => `Lợi nhuận ${p.period}: ${p.text}`)(profit(e)), e.note])),
          el('b', { className: e.type === 'Thu' ? 'in' : '', textContent: (e.type === 'Thu' && e.amount > 0 ? '+' : '') + money(e.amount) }));
      }))
    ];
  });
}

// Tổng chi từng mục trong tháng, nhiều nhất lên đầu; chạm vào mục để xem các khoản bên trong.
// Chia cho mức lương áp dụng ở tháng đang xem; tháng trước mức đầu tiên thì dùng mức đầu tiên.
const percent = n => {
  const [, pay] = salaries.filter(s => s[0] <= month).at(-1) || salaries[0] || [];
  return n > 0 && pay ? (Math.round(n / pay * 100) || '<1') + '%' : '';
};

function byItem(list) {
  const groups = new Map();
  for (const e of list) if (e.type === 'Chi') groups.set(e.item, [...(groups.get(e.item) || []), e]);
  const rows = [...groups].map(([name, of]) => ({ name, of, total: of.reduce((s, e) => s + e.amount, 0) })).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...rows.map(r => r.total));
  if (!rows.length) return [];
  return [el('div', { className: 'groups' }, ...rows.map(r => {
    const bar = el('i', {});
    bar.style.width = Math.max(0, r.total / max * 100) + '%';
    const d = el('details', { open: openItems.has(r.name) },
      el('summary', {}, el('span', { textContent: r.name }), el('u', {}, bar),
        el('small', { textContent: percent(r.total) }),
        el('b', { textContent: money(r.total) })),
      ...r.of.sort((a, b) => a.date < b.date ? 1 : -1).map(e => el('button', { type: 'button', onclick: () => startEdit(e) },
        el('span', {}, dayName(e.date, 'short'), small([e.wallet, e.note])), el('b', { textContent: money(e.amount) }))));
    d.ontoggle = () => { d.open ? openItems.add(r.name) : openItems.delete(r.name); };
    return d;
  }))];
}

function render() {
  renderHead();
  if (view === 'add') renderAdd();
  if (view === 'list') renderList();
  document.querySelectorAll('nav button').forEach(b =>
    b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

/* ---------- Sự kiện ---------- */
for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '⌫']) {
  const b = el('button', { type: 'button', textContent: k, onclick: () => {
    if (k === '⌫') digits = digits.slice(0, -1);
    else if (k === '±') neg = !neg;
    else if (digits.length < 9) digits = (digits + k).replace(/^0+/, '');
    renderAdd();
  } });
  if (k === '⌫') b.setAttribute('aria-label', 'Xóa một số');
  if (k === '±') b.setAttribute('aria-label', 'Đổi dấu, dùng khi được hoàn tiền');
  $('pad').append(b);
}
// Danh sách lấy từ trang "Mục" của Sheet. Mục gõ ở ô "Mục khác" chỉ hiện khi đang chọn, không thành mục mới.
const choose = c => { item = c; $('choose').close(); renderAdd(); };
$('item').onclick = () => {
  $('choose-list').replaceChildren(...[...new Set([...items[type], item])].filter(Boolean).map(c =>
    pressed(el('button', { type: 'button', textContent: c, onclick: () => choose(c) }), c === item)));
  $('item-new').value = '';
  $('choose').showModal();
};
$('choose-form').onsubmit = e => {
  e.preventDefault();
  const v = $('item-new').value.trim();
  if (v) choose(items[type].find(x => x.toLowerCase() === v.toLowerCase()) || v);
};
$('choose').onclick = e => { if (e.target === $('choose')) $('choose').close(); };   // chạm ra ngoài thì đóng
$('from').onchange = () => { from = $('from').value; };
$('to').onchange = () => { to = $('to').value; };

$('save').onclick = () => {
  const move = type === 'Chuyển', date = $('date').value;
  if (!digits) return toast('Nhập số tiền trước đã');
  if (move && from === to) return toast('Chọn hai ví khác nhau');
  if (!move && !item) return toast('Chọn mục');
  if (!date) return toast('Chọn ngày');
  if (date < START) return toast('App ghi từ 1/1/2027; khoản trước đó ghi ở trang cũ');
  const op = { id: editing || newId(), date, type, wallet: from, item: move ? to : item, amount: Number(digits) * (neg && !move ? -1 : 1), note: $('note').value.trim() };
  const wasEdit = !!editing;
  try { commit(op); } catch { return toast('Máy không lưu được, có thể đã hết bộ nhớ'); }
  if (!wasEdit && !move) store('wallet', from);
  toast(`Đã lưu ${op.type.toLowerCase()} ${money(op.amount)}k`);
  resetForm();
  wasEdit ? show('list') : render();
};
$('cancel').onclick = () => show('list');
$('del').onclick = () => {
  if (!delArmed) { delArmed = true; return renderAdd(); }
  commit({ id: editing, deleted: true });
  show('list');
};
$('date').onchange = () => { dateTouched = true; };
$('note').onkeydown = e => { if (e.key === 'Enter') $('note').blur(); };

const shiftMonth = n => { const [y, m] = month.split('-').map(Number); month = iso(new Date(y, m - 1 + n, 1)).slice(0, 7); render(); };
$('prev').onclick = () => shiftMonth(-1);
$('next').onclick = () => shiftMonth(1);
document.querySelectorAll('nav button').forEach(b => { b.onclick = () => show(b.dataset.view); });

$('sync').onclick = () => {
  if (!conf.url) return show('set');
  if (lastError) toast(lastError);
  sync();
};
// Link trong ô đang là link đã kết nối thì nút là "Đồng bộ", còn lại là "Kết nối".
const sameLink = () => !!conf.url && $('link').value.trim() === `${conf.url}?token=${conf.token}`;
const nameConnect = () => { $('connect').textContent = sameLink() ? 'Đồng bộ' : 'Kết nối'; };
$('link').oninput = nameConnect;
$('connect').onclick = () => {
  const m = $('link').value.trim().match(/^(https:\/\/script\.google\.com\/[^?#]+\/exec)\?token=([\w-]+)$/);
  if (!m) return toast('Link phải có dạng https://script.google.com/…/exec?token=…');
  const done = $('connect').textContent;
  conf = { url: m[1], token: m[2] };
  store('conf', conf);
  lastError = '';
  toast(`Đang ${done.toLowerCase()}…`);
  waiting = `Đã ${done.toLowerCase()}`;
  nameConnect();
  sync();
};

function wake() {
  if (document.visibilityState !== 'visible') return;
  // App có thể nằm nền qua nửa đêm: cập nhật ngày mặc định nếu người dùng chưa tự chọn.
  if (!dateTouched) $('date').value = today();
  sync();
}
document.addEventListener('visibilitychange', wake);
addEventListener('online', sync);

if (conf.url) $('link').value = conf.url + '?token=' + conf.token;
nameConnect();
resetForm();
render();
sync();
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
