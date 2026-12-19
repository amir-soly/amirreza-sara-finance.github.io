// Finance Sync v2 — set FINANCE_TOKEN in Project Settings > Script properties.
// Existing deployments must be redeployed with this version. Never put a real token in GitHub.
const PROTOCOL = 2;
const SHEETS = {
  Accounts: ['id','name','type','owner','digits','openingBalance','actualBalance','lastReconciled','openingDate','archived'],
  Transactions: ['id','date','type','amount','currency','amountToman','category','accountId','toAccountId','description','user','status','createdAt','updatedAt'],
  AuditLog: ['id','timestamp','user','action','details'],
  Budgets: ['id','month','category','limit'],
  Goals: ['id','name','target','saved','dueDate'],
  Schedules: ['id','name','kind','dueAmount','nextDate','interval','accountId','toAccountId','category','active'],
  Holdings: ['id','name','quantity','unit','unitPrice','updatedAt'],
  Categories: ['id','name','type']
};
const KEYS = {Accounts:'accounts',Transactions:'transactions',AuditLog:'auditLog',Budgets:'budgets',Goals:'goals',Schedules:'schedules',Holdings:'holdings',Categories:'categories'};
const NUMERIC = new Set(['openingBalance','actualBalance','amount','amountToman','limit','target','saved','quantity','unitPrice','dueAmount']);
function response(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function authorized(token) {
  const secret = PropertiesService.getScriptProperties().getProperty('FINANCE_TOKEN');
  if (!secret || secret.length < 24 || typeof token !== 'string' || token.length !== secret.length) return false;
  let diff = 0; for (let i=0;i<secret.length;i++) diff |= secret.charCodeAt(i)^token.charCodeAt(i);
  return diff === 0;
}
function spreadsheet() {
  const id = PropertiesService.getScriptProperties().getProperty('FINANCE_SHEET_ID');
  const ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw Error('Spreadsheet unavailable. Set FINANCE_SHEET_ID.');
  return ss;
}
function convert(v, field, tz) {
  if (v instanceof Date) return ['date','openingDate','dueDate','nextDate'].includes(field) ? Utilities.formatDate(v,tz,'yyyy-MM-dd') : v.toISOString();
  if (NUMERIC.has(field)) return field==='actualBalance' && (v===''||v==null) ? null : Number(v)||0;
  if (field==='archived') return v===true||v==='true';
  if (field==='active') return !(v===false||v==='false');
  return String(v==null?'':v);
}
function readSheet(ss,name) {
  const sh=ss.getSheetByName(name); if(!sh||sh.getLastRow()<2)return [];
  const values=sh.getDataRange().getValues(), headers=values[0], tz=ss.getSpreadsheetTimeZone();
  return values.slice(1).filter(r=>r.some(v=>v!==''&&v!==null)).map(row=>{
    const o={}; for(const h of SHEETS[name])o[h]=convert(row[headers.indexOf(h)],h,tz); return o;
  });
}
function readData(ss) {
  const data={}; Object.keys(SHEETS).forEach(name=>data[KEYS[name]]=readSheet(ss,name));return data;
}
function revision(data) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(data)));
}
function validate(data,ss) {
  if (!data || typeof data !== 'object') throw Error('Invalid data');
  const out={}, tz=ss.getSpreadsheetTimeZone();
  for(const name of Object.keys(SHEETS)){
    const key=KEYS[name], rows=data[key];
    if(!Array.isArray(rows)||rows.length>30000)throw Error('Invalid collection: '+key);
    const ids=new Set();
    out[key]=rows.map(row=>{
      if(!row||typeof row.id!=='string'||!/^[-a-zA-Z0-9_:.]{1,150}$/.test(row.id)||ids.has(row.id))throw Error('Invalid or duplicate id: '+key);
      ids.add(row.id);const r={};for(const h of SHEETS[name]){
        if(typeof row[h]==='string'&&row[h].length>40000)throw Error('Field too long');
        if(NUMERIC.has(h)&&row[h]!=null&&row[h]!==''&&!Number.isFinite(Number(row[h])))throw Error('Invalid amount');
        r[h]=convert(row[h],h,tz);
      }return r;
    });
  }
  const acc=new Set(out.accounts.map(a=>a.id));
  out.accounts.forEach(a=>{if(!a.name||!['bank','cash','investment','liability'].includes(a.type)||!Number.isSafeInteger(a.openingBalance))throw Error('Invalid account');});
  out.transactions.forEach(t=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||!['income','expense','transfer','adjustment'].includes(t.type)||!Number.isSafeInteger(t.amountToman)||(t.type!=='adjustment'&&t.amountToman<=0)||!acc.has(t.accountId)||(t.type==='transfer'&&(!acc.has(t.toAccountId)||t.toAccountId===t.accountId)))throw Error('Invalid transaction');});
  out.budgets.forEach(b=>{if(!b.category||!/^\d{4}-\d{2}$/.test(b.month)||!(b.limit>0))throw Error('Invalid budget');});
  out.goals.forEach(g=>{if(!g.name||!(g.target>0)||g.saved<0)throw Error('Invalid goal');});
  out.schedules.forEach(s=>{if(!s.name||!(s.dueAmount>0)||!acc.has(s.accountId)||!['income','expense','transfer'].includes(s.kind)||!/^\d{4}-\d{2}-\d{2}$/.test(s.nextDate)||(s.kind==='transfer'&&(!acc.has(s.toAccountId)||s.toAccountId===s.accountId)))throw Error('Invalid schedule');});
  out.holdings.forEach(h=>{if(!h.name||!(h.quantity>0)||h.unitPrice<0)throw Error('Invalid holding');});
  out.categories.forEach(c=>{if(!c.name||!['income','expense','transfer'].includes(c.type))throw Error('Invalid category');});
  return out;
}
function safeCell(v) {
  // Keep all user-provided strings as literal text, not spreadsheet formulas.
  return typeof v==='string' && v!=='' ? "'"+v : v===null||v===undefined ? '' : v;
}
function writeSheet(ss,name,rows) {
  let sh=ss.getSheetByName(name);if(!sh)sh=ss.insertSheet(name);
  const headers=SHEETS[name], matrix=[headers,...rows.map(row=>headers.map(h=>safeCell(row[h])))];
  if(sh.getMaxRows()<matrix.length)sh.insertRowsAfter(sh.getMaxRows(),matrix.length-sh.getMaxRows());
  if(sh.getMaxColumns()<headers.length)sh.insertColumnsAfter(sh.getMaxColumns(),headers.length-sh.getMaxColumns());
  const last=sh.getLastRow();
  sh.getRange(1,1,matrix.length,headers.length).setValues(matrix);
  if(last>matrix.length)sh.getRange(matrix.length+1,1,last-matrix.length,headers.length).clearContent();
}
function writeData(ss,data){Object.keys(SHEETS).forEach(name=>writeSheet(ss,name,data[KEYS[name]]));SpreadsheetApp.flush();}
function backup(ss,data) {
  // A bounded server-side recovery journal; each snapshot is split into cells below Sheets' limit.
  let sh=ss.getSheetByName('FinanceBackup');if(!sh){sh=ss.insertSheet('FinanceBackup');sh.appendRow(['revision','timestamp','sequence','jsonChunk']);sh.hideSheet();}
  const json=JSON.stringify(data), chunks=json.match(/[\s\S]{1,40000}/g)||['{}'], rev=revision(data), now=new Date().toISOString();
  const start=sh.getLastRow()+1;
  if(sh.getMaxRows()<start+chunks.length-1)sh.insertRowsAfter(sh.getMaxRows(),start+chunks.length-1-sh.getMaxRows());
  sh.getRange(start,1,chunks.length,4).setValues(chunks.map((v,i)=>[rev,now,i,safeCell(v)]));
  const all=sh.getRange(2,1,sh.getLastRow()-1,2).getValues();
  const versions=[...new Set(all.map(r=>r[0]+'|'+r[1]))];
  if(versions.length>5){const keep=new Set(versions.slice(-5));let count=0;while(count<all.length&&!keep.has(all[count][0]+'|'+all[count][1]))count++;if(count)sh.deleteRows(2,count);}
}
function doGet() {return response({ok:false,protocol:PROTOCOL,error:'Use authenticated POST.'});}
function doPost(e) {
  let lock;
  try {
    const body=JSON.parse(e.postData.contents||'{}');
    if(!authorized(body.token))return response({ok:false,protocol:PROTOCOL,error:'Unauthorized or FINANCE_TOKEN not configured'});
    if(!['read','commit'].includes(body.action))return response({ok:false,protocol:PROTOCOL,error:'Unsupported action; upgrade client'});
    lock=LockService.getScriptLock();if(!lock.tryLock(15000))return response({ok:false,protocol:PROTOCOL,error:'Busy, retry later'});
    const ss=spreadsheet(), current=readData(ss), rev=revision(current);
    if(body.action==='read')return response({ok:true,protocol:PROTOCOL,revision:rev,syncedAt:new Date().toISOString(),data:current});
    if(body.baseRevision!==rev)return response({ok:false,protocol:PROTOCOL,conflict:true,error:'Revision changed; read and merge first'});
    const next=validate(body.data,ss);
    if(revision(next)!==rev){
      backup(ss,current);
      try{writeData(ss,next);}
      catch(err){try{writeData(ss,current);}catch(rollbackError){return response({ok:false,protocol:PROTOCOL,error:'Write/rollback failed; recover FinanceBackup'});}throw err;}
    }
    const saved=readData(ss);
    return response({ok:true,protocol:PROTOCOL,revision:revision(saved),syncedAt:new Date().toISOString(),data:saved});
  } catch(err) {return response({ok:false,protocol:PROTOCOL,error:'Request failed: '+String(err.message||err)});}
  finally {if(lock)try{lock.releaseLock();}catch(e){}}
}
