// Code.gs — پایگاه داده مشترک گوگل شیت برای اپلیکیشن امیررضا و سارا
const SECRET_TOKEN = ''; // اختیاری: اگر در تنظیمات اپ رمز گذاشتید اینجا هم همان را وارد کنید

const SHEETS = {
  Transactions: ['id','date','type','amount','currency','amountToman','category','accountId','toAccountId','description','user','status','createdAt','updatedAt'],
  Accounts: ['id','name','type','owner','digits','openingBalance','actualBalance','lastReconciled'],
  AuditLog: ['id','timestamp','user','action','details']
};

function ensureSheet(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(SHEETS[name]);
  }
  return sh;
}

function readSheet(ss, name) {
  const sh = ensureSheet(ss, name);
  const values = sh.getDataRange().getValues();
  if (values.length <= 1) return [];
  const headers = values[0];
  return values.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });
}

function writeSheet(ss, name, rows) {
  const sh = ensureSheet(ss, name);
  const headers = SHEETS[name];
  sh.clearContents();
  sh.appendRow(headers);
  if (rows && rows.length) {
    const matrix = rows.map(r => headers.map(h => r[h] !== undefined ? r[h] : ''));
    sh.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  if (SECRET_TOKEN && (!e.parameter || e.parameter.token !== SECRET_TOKEN)) {
    return jsonResponse({ ok: false, error: 'Unauthorized' });
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return jsonResponse({
    ok: true,
    syncedAt: new Date().toISOString(),
    data: {
      transactions: readSheet(ss, 'Transactions'),
      accounts: readSheet(ss, 'Accounts'),
      auditLog: readSheet(ss, 'AuditLog')
    }
  });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    if (SECRET_TOKEN && body.token !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Unauthorized' });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (Array.isArray(body.transactions)) writeSheet(ss, 'Transactions', body.transactions);
    if (Array.isArray(body.accounts)) writeSheet(ss, 'Accounts', body.accounts);
    if (Array.isArray(body.auditLog)) writeSheet(ss, 'AuditLog', body.auditLog);
    return jsonResponse({ ok: true, syncedAt: new Date().toISOString() });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}
