/**
 * Sổ chi tiêu: nhận dữ liệu từ app và ghi vào file Google Sheet này.
 * Chỉ xin quyền trên đúng file đang mở:
 * @OnlyCurrentDoc
 */
const GD = 'Giao dịch', TH = 'Tổng hợp', MUC = 'Mục';
const HEAD = ['Ngày', 'Loại', 'Ví', 'Mục / Ví đến', 'Số tiền (nghìn)', 'Ghi chú', 'ID'];
const CHOT = 'Chốt'; // số dư của một ví đầu ngày ghi trên dòng; số dư hiện có tính lại từ mốc này
const LOAI = ['Chi', 'Thu', 'Chuyển', CHOT];
const NAM_DAU = 2027;
const NAM_CU = '1-26'; // trang cũ để lấy số dư đầu kỳ
const CK = 'Nạp ck';
const VI = [['Bank', 'I5'], ['Cash', 'T5'], [CK, ''], ['Tiết kiệm', '']]; // tên ví, ô số dư cuối ở trang cũ (trống = bắt đầu từ 0)

/** Chạy một lần. Chỉ thêm trang mới, không sửa trang cũ. Chạy lại không mất dữ liệu. */
function khoiTao() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cu = ss.getSheetByName(NAM_CU);
  if (!ss.getSheetByName(GD)) {
    const sh = ss.insertSheet(GD, ss.getNumSheets());
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A2:A').setNumberFormat('dd/mm/yyyy');
    sh.getRange('E2:E').setNumberFormat('#,##0');
    sh.hideColumns(7);
  }
  if (!ss.getSheetByName(MUC)) {
    const sh = ss.insertSheet(MUC, ss.getNumSheets());
    const chi = cu ? mucCu_(cu, ['F10:F', 'Q10:Q']) : [], thu = cu ? mucCu_(cu, ['B10:B', 'M10:M']) : [];
    if (!chi.length) chi.push('Ăn uống', 'Đi lại', 'Mua sắm', 'Hóa đơn', 'Khác');
    if (!thu.length) thu.push('Lương', 'Khác');
    const rows = [['Chi', 'Thu']];
    for (let i = 0; i < Math.max(chi.length, thu.length); i++) rows.push([chi[i] || '', thu[i] || '']);
    sh.getRange(1, 1, rows.length, 2).setValues(rows);
    sh.getRange(1, 1, 1, 2).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  if (!ss.getSheetByName(TH)) {
    const sh = ss.insertSheet(TH, ss.getNumSheets());
    if (sh.getMaxColumns() < 36) sh.insertColumnsAfter(sh.getMaxColumns(), 36 - sh.getMaxColumns()); // trang mới chỉ có 26 cột
    const c = x => "'" + GD + "'!" + x + ':' + x;
    const tong = (loai, dk) => 'SUMIFS(' + c('E') + ';' + c('B') + ';"' + loai + '";' + dk + ')';
    sh.getRange('A1:B1').setValues([['Năm', NAM_DAU]]);
    sh.getRange('A3:D3').setValues([['Ví', 'Đầu kỳ', 'Hiện có', 'Tính từ']]);
    VI.forEach((v, i) => {
      const r = 4 + i;
      sh.getRange(r, 1).setValue(v[0]);
      // Nối sống với trang cũ: sửa nốt tháng 12/2026 thì số dư đầu kỳ tự đổi theo.
      if (cu && v[1]) sh.getRange(r, 2).setFormula("='" + NAM_CU + "'!" + v[1]); else sh.getRange(r, 2).setValue(0);
      const chot = c('B') + ';"' + CHOT + '";' + c('C') + ';A' + r, tu = ';' + c('A') + ';">="&D' + r;
      sh.getRange(r, 4).setFormula('=MAX(DATE(' + NAM_DAU + ';1;1);MAXIFS(' + c('A') + ';' + chot + '))');
      sh.getRange(r, 3).setFormula('=IF(COUNTIFS(' + chot + ')=0;B' + r + ';SUMIFS(' + c('E') + ';' + chot + ';' + c('A') + ';D' + r + '))'
        + '+' + tong('Thu', c('C') + ';A' + r + tu) + '-' + tong('Chi', c('C') + ';A' + r + tu)
        + '-' + tong('Chuyển', c('C') + ';A' + r + tu) + '+' + tong('Chuyển', c('D') + ';A' + r + tu));
    });
    const cuoi = 3 + VI.length, tg = cuoi + 1;
    sh.getRange(tg, 1).setValue('Tổng');
    sh.getRange(tg, 2, 1, 2).setFormulas([['=SUM(B4:B' + cuoi + ')', '=SUM(C4:C' + cuoi + ')']]);
    sh.getRange('A10:D10').setValues([['Tháng', 'Thu', 'Chi', 'Còn lại']]);
    const thang = [];
    for (let m = 1; m <= 12; m++) {
      const dk = c('A') + ';">="&DATE($B$1;' + m + ';1);' + c('A') + ';"<"&DATE($B$1;' + (m + 1) + ';1)', r = 10 + m;
      thang.push(['=' + tong('Thu', dk), '=' + tong('Chi', dk), '=B' + r + '-C' + r]);
      sh.getRange(r, 1).setValue(m);
    }
    sh.getRange('B11:D22').setFormulas(thang);
    sh.getRange('A23').setValue('Cả năm');
    sh.getRange('B23:D23').setFormulas([['=SUM(B11:B22)', '=SUM(C11:C22)', '=SUM(D11:D22)']]);
    const pivot = loai => '=IFERROR(QUERY(\'' + GD + '\'!A2:F;"select D, sum(E) where B = \'' + loai + '\' and year(A) = "&$B$1&" group by D pivot month(A)+1 label D \'' + loai + ' theo mục\'";0);"Chưa có dữ liệu ' + loai + '")';
    sh.getRange('H3').setFormula(pivot('Chi'));
    sh.getRange('V3').setFormula(pivot('Thu'));

    // Lợi nhuận chứng khoán = số dư đầu năm sau - số dư đầu năm - tiền nạp ròng trong năm
    sh.getRange('A25').setValue('Lợi nhuận chứng khoán');
    sh.getRange('A26:F26').setValues([['Năm', 'Đầu năm', 'Nạp ròng', 'Cuối năm', 'Lợi nhuận', '%']]);
    const o = 4 + VI.map(v => v[0]).indexOf(CK), ln = [];
    for (let i = 0; i < 10; i++) {
      const r = 27 + i;
      const moc = nam => c('B') + ';"' + CHOT + '";' + c('C') + ';$A$' + o + ';' + c('A') + ';DATE(' + nam + ';1;1)';
      const soDu = (nam, trong) => '=IF(COUNTIFS(' + moc(nam) + ')=0;' + trong + ';SUMIFS(' + c('E') + ';' + moc(nam) + '))';
      const trongNam = ';' + c('A') + ';">="&DATE(A' + r + ';1;1);' + c('A') + ';"<"&DATE(A' + r + '+1;1;1)';
      sh.getRange(r, 1).setValue(NAM_DAU + i);
      ln.push([soDu('A' + r, i ? '""' : 'B' + o),
        '=' + tong('Chuyển', c('D') + ';$A$' + o + trongNam) + '-' + tong('Chuyển', c('C') + ';$A$' + o + trongNam),
        soDu('A' + r + '+1', '""'),
        '=IF(OR(B' + r + '="";D' + r + '="");"";D' + r + '-B' + r + '-C' + r + ')',
        '=IF(E' + r + '="";"";IF(B' + r + '+C' + r + '>0;E' + r + '/(B' + r + '+C' + r + ');""))']);
    }
    sh.getRange('B27:F36').setFormulas(ln);
    sh.getRange('F27:F36').setNumberFormat('0.0%');
    ['A1', 'A3:D3', 'A' + tg + ':C' + tg, 'A10:D10', 'A23:D23', 'A25:F26', 'H3:AH3'].forEach(a => sh.getRange(a).setFontWeight('bold'));
    sh.getRange('D4:D' + cuoi).setNumberFormat('dd/mm/yyyy');
    ['B4:C' + tg, 'B11:D23', 'B27:E36', 'I4:T', 'W4:AH'].forEach(a => sh.getRange(a).setNumberFormat('#,##0'));
  }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TOKEN')) doiMaBiMat();
  else console.log('Token: ' + props.getProperty('TOKEN'));
}

/** Chạy khi nghi link bị lộ. Link cũ hết hiệu lực ngay. */
function doiMaBiMat() {
  const token = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', token);
  console.log('Token: ' + token);
}

/** Các mục hay dùng trong trang cũ: xuất hiện từ 2 lần, xếp theo số lần. Bỏ nạp chứng khoán và đổi tiền vì app ghi bằng "Chuyển". */
function mucCu_(sh, ranges) {
  const dem = {};
  ranges.forEach(a => sh.getRange(a).getValues().forEach(r => {
    const s = String(r[0]).trim().replace(/\s+/g, ' ');
    if (!s || /^(nạ[po] ck|đổi tiền)/i.test(s)) return;
    const k = s.charAt(0).toUpperCase() + s.slice(1);
    dem[k] = (dem[k] || 0) + 1;
  }));
  return Object.keys(dem).filter(k => dem[k] > 1).sort((a, b) => dem[b] - dem[a]).slice(0, 15);
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token) throw new Error('Chưa chạy hàm khoiTao trong Apps Script.');
    if (req.token !== token) throw new Error('Link kết nối sai hoặc đã đổi mã.');
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      out = dongBo_(req.ops || []);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    out = { ok: false, error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function dongBo_(ops) {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), tz = ss.getSpreadsheetTimeZone();
  const sh = ss.getSheetByName(GD), th = ss.getSheetByName(TH), mc = ss.getSheetByName(MUC);
  if (!sh || !th || !mc) throw new Error('Thiếu trang "' + GD + '", "' + TH + '" hoặc "' + MUC + '". Chạy lại hàm khoiTao.');
  if (sh.getRange(1, 1, 1, HEAD.length).getValues()[0].join('|') !== HEAD.join('|')) {
    throw new Error('Các cột trong trang "' + GD + '" đã bị đổi. Thứ tự đúng: ' + HEAD.join(', '));
  }

  if (ops.length) {
    const rowOf = {};
    doc_(sh, HEAD.length).forEach((r, i) => { if (r[6]) rowOf[r[6]] = i + 2; });
    const added = [], gone = [];
    ops.forEach(op => {
      const row = rowOf[op.id];
      if (op.deleted) {
        if (row) gone.push(row);
        return;
      }
      if (!op.id || !/^\d{4}-\d{2}-\d{2}$/.test(op.date) || LOAI.indexOf(op.type) < 0 || !op.wallet || !op.item
        || !isFinite(op.amount) || (!Number(op.amount) && op.type !== CHOT)) {
        throw new Error('Khoản gửi lên không hợp lệ.');
      }
      const v = [Utilities.parseDate(op.date, tz, 'yyyy-MM-dd'), op.type, chu_(op.wallet), chu_(op.item), Number(op.amount), chu_(op.note), chu_(op.id)];
      if (row) sh.getRange(row, 1, 1, HEAD.length).setValues([v]);
      else added.push(v);
    });
    if (added.length) {
      const start = sh.getLastRow() + 1, missing = start + added.length - 1 - sh.getMaxRows();
      if (missing > 0) sh.insertRowsAfter(sh.getMaxRows(), missing);
      sh.getRange(start, 1, added.length, HEAD.length).setValues(added);
    }
    gone.sort((a, b) => b - a).forEach(row => sh.deleteRow(row));
  }

  let skipped = 0;
  const entries = [];
  doc_(sh, HEAD.length).forEach((r, i) => {
    if (r.slice(0, 6).every(x => x === '')) return;
    if (!(r[0] instanceof Date) || LOAI.indexOf(r[1]) < 0 || !r[2] || typeof r[4] !== 'number' || (!r[4] && r[1] !== CHOT)) { skipped++; return; }
    let id = String(r[6]);
    if (!id) { // dòng gõ tay trong Sheet
      id = Utilities.getUuid();
      sh.getRange(i + 2, 7).setValue(chu_(id));
    }
    entries.push({ id: id, date: Utilities.formatDate(r[0], tz, 'yyyy-MM-dd'), type: r[1], wallet: String(r[2]), item: String(r[3]), amount: r[4], note: String(r[5]) });
  });

  themMuc_(mc, entries);
  const muc = doc_(mc, 2), cot = i => muc.map(r => String(r[i]).trim()).filter(String);
  return {
    ok: true, entries: entries, skipped: skipped,
    items: { Chi: cot(0), Thu: cot(1) },
    wallets: th.getRange(4, 1, VI.length, 2).getValues().map(r => ({ name: String(r[0]), open: Number(r[1]) || 0 }))
  };
}

/** Mục mới gõ trong app (từ 1/1/2027) tự được ghi thêm vào trang "Mục": cột A cho Chi, cột B cho Thu. */
function themMuc_(mc, entries) {
  const cot = { Chi: 1, Thu: 2 }, bat = NAM_DAU + '-01-01';
  Object.keys(cot).forEach(loai => {
    const c = cot[loai], max = mc.getMaxRows();
    const vals = max > 1 ? mc.getRange(2, c, max - 1, 1).getValues().map(r => String(r[0]).trim()) : [];
    const co = {};
    let cuoi = 0;
    vals.forEach((t, i) => { if (t) { co[t.toLowerCase()] = true; cuoi = i + 1; } });
    const moi = [];
    entries.forEach(e => {
      const t = e.item.trim();
      if (e.type === loai && e.date >= bat && t && !co[t.toLowerCase()]) { co[t.toLowerCase()] = true; moi.push([chu_(t)]); }
    });
    if (!moi.length) return;
    const dong = cuoi + 2, thieu = dong + moi.length - 1 - max;
    if (thieu > 0) mc.insertRowsAfter(max, thieu);
    mc.getRange(dong, c, moi.length, 1).setValues(moi);
  });
}

function doc_(sh, cols) {
  const n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, cols).getValues() : [];
}

/** Dấu ' ở đầu buộc Sheet giữ nguyên dạng chữ, không biến "=..." hay "1/2" thành công thức, ngày tháng. */
function chu_(s) {
  return s ? "'" + s : '';
}
