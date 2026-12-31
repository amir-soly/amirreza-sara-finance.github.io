// Finance Sync v3.1 — master role keys, single-use invitation and durable device tokens.
// Existing deployments must be redeployed with this version. Never put a real token in GitHub.
const PROTOCOL = 3;
const SHEETS = {
  Accounts: ['id','name','type','owner','digits','openingBalance','actualBalance','lastReconciled','openingDate','archived'],
  Transactions: ['id','date','type','amount','currency','amountToman','category','accountId','toAccountId','description','user','status','createdAt','updatedAt','recordedBy','lastEditedBy','verifiedBy','externalRef'],
  AuditLog: ['id','timestamp','user','action','details'],
  Budgets: ['id','month','category','limit'],
  Goals: ['id','name','target','saved','dueDate'],
  Schedules: ['id','name','kind','dueAmount','nextDate','interval','accountId','toAccountId','category','active'],
  Holdings: ['id','name','quantity','unit','unitPrice','updatedAt'],
  Categories: ['id','name','type'],
  Receipts: ['id','txId','name','mime','size','sha256','createdAt']
};
const KEYS = {Accounts:'accounts',Transactions:'transactions',AuditLog:'auditLog',Budgets:'budgets',Goals:'goals',Schedules:'schedules',Holdings:'holdings',Categories:'categories',Receipts:'receipts'};
const NUMERIC = new Set(['openingBalance','actualBalance','amount','amountToman','limit','target','saved','quantity','unitPrice','dueAmount','size']);
function response(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function sameSecret(a,b){
  if(!a||a.length<24||typeof b!=='string'||a.length!==b.length)return false;
  let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
function authorizedActor(token) {
  const p=PropertiesService.getScriptProperties();
  const amir=p.getProperty('FINANCE_TOKEN_AMIR'),sara=p.getProperty('FINANCE_TOKEN_SARA');
  if(!amir||!sara||amir===sara||amir.length<24||sara.length<24)return '';
  if(sameSecret(amir,token))return 'امیررضا';
  if(sameSecret(sara,token))return 'سارا';
  if(typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)){
    const role=p.getProperty(deviceKey(token));
    if(role==='امیررضا'||role==='سارا')return role;
  }
  return '';
}
function deviceKey(token){return 'FINANCE_DEVICE_'+byteHash(token);}
function inviteKey(role){return role==='امیررضا'?'FINANCE_INVITE_AMIR':role==='سارا'?'FINANCE_INVITE_SARA':'';}
function randomSecret(){return (Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase();}
function newInvite(actor){
  const secret=randomSecret(),expiresAt=Date.now()+7*24*60*60*1000;
  PropertiesService.getScriptProperties().setProperty(inviteKey(actor),JSON.stringify({secret,expiresAt}));
  return {ok:true,protocol:PROTOCOL,actor,invite:secret,expiresAt};
}
function redeemInvite(body){
  const key=inviteKey(body.role),token=body.deviceToken,secret=body.invite;
  if(!key||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))throw Error('Invalid invitation');
  const p=PropertiesService.getScriptProperties(),device=deviceKey(token),existing=p.getProperty(device);
  // A retry after a lost network response is safe because the same device secret is reused.
  if(existing===body.role)return {ok:true,protocol:PROTOCOL,actor:existing,deviceLinked:true};
  if(existing)throw Error('Device belongs to another role');
  const stored=p.getProperty(key);let code,expiry;
  try{const invite=JSON.parse(stored||'{}');code=invite.secret;expiry=invite.expiresAt;}
  catch(e){code=stored;expiry=Infinity;}
  if(!sameSecret(code,secret)||!(expiry>Date.now()))throw Error('Invitation invalid, expired or already used');
  p.setProperty(device,body.role);p.deleteProperty(key);
  return {ok:true,protocol:PROTOCOL,actor:body.role,deviceLinked:true};
}
function connectWithCode(body){
  const role=body.role, token=body.deviceToken;
  const suffix=role==='امیررضا'?'AMIR':role==='سارا'?'SARA':'';
  if(!suffix||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw Error('درخواست اتصال نامعتبر است.');
  const p=PropertiesService.getScriptProperties(), device=deviceKey(token);
  const existing=p.getProperty(device);
  if(existing===role)return {ok:true,protocol:PROTOCOL,actor:role,deviceLinked:true};
  if(existing)throw Error('این دستگاه به نقش دیگری متصل است.');
  const expected=p.getProperty('FINANCE_CONNECT_CODE_'+suffix);
  if(!expected||expected.length<4||expected.length>80)throw Error('کد اتصال این حساب روی سرور تنظیم نشده.');
  const key='FINANCE_CONNECT_ATTEMPTS_'+suffix;
  const now=Date.now();
  let attempts=JSON.parse(p.getProperty(key)||'null');
  if(!attempts||now>=attempts.until)attempts={count:0,until:now+15*60*1000};
  if(attempts.count>=5)throw Error('تعداد تلاش‌ها زیاد بود. کمی بعد دوباره امتحان کنید.');
  const code=typeof body.code==='string'&&body.code.length<=80?body.code:'';
  let diff=code.length^expected.length;
  for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^(code.charCodeAt(i)||0);
  if(diff){
    attempts.count++;
    p.setProperty(key,JSON.stringify(attempts));
    throw Error('کد اتصال درست نیست.');
  }
  p.setProperty(device,role);
  p.deleteProperty(key);
  return {ok:true,protocol:PROTOCOL,actor:role,deviceLinked:true};
}
function assertPrivateSheet(ss) {
  const access=DriveApp.getFileById(ss.getId()).getSharingAccess();
  if(access!==DriveApp.Access.PRIVATE)throw Error('Set spreadsheet General access to Restricted before syncing financial records.');
}
function serverEvent(ss,actor,action,details){
  let sh=ss.getSheetByName('ServerEvents');
  if(!sh){sh=ss.insertSheet('ServerEvents');sh.appendRow(['timestamp','actor','action','details']);}
  sh.appendRow([new Date().toISOString(),safeCell(actor),safeCell(action),safeCell(details)]);
}
function stampTransactions(current,next,actor){
  const existing=new Map(current.transactions.map(x=>[x.id,x]));
  for(const t of next.transactions){
    const old=existing.get(t.id);
    const copy=x=>{const y={...x};delete y.recordedBy;delete y.lastEditedBy;delete y.verifiedBy;return JSON.stringify(y);};
    t.recordedBy=old?old.recordedBy:actor;
    t.lastEditedBy=!old||copy(t)!==copy(old)?actor:(old.lastEditedBy||'');
    t.verifiedBy=t.status==='verified'?(old&&old.status==='verified'?(old.verifiedBy||''):actor):'';
  }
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
  const txIds=new Set(out.transactions.map(t=>t.id));
  out.receipts.forEach(r=>{if(!txIds.has(r.txId)||!r.name||r.mime!=='image/jpeg'||!Number.isSafeInteger(r.size)||r.size<1||r.size>450000||!/^[a-f0-9]{64}$/.test(r.sha256)||!/^[-a-zA-Z0-9_:.]{1,150}$/.test(r.id))throw Error('Invalid receipt');});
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
function receiptFolder(){
  const p=PropertiesService.getScriptProperties(),id=p.getProperty('FINANCE_RECEIPTS_FOLDER_ID');
  let folder;
  if(id)folder=DriveApp.getFolderById(id);
  else {folder=DriveApp.createFolder('Amirreza-Sara Finance Receipts (Private)');p.setProperty('FINANCE_RECEIPTS_FOLDER_ID',folder.getId());}
  if(folder.getSharingAccess()!==DriveApp.Access.PRIVATE)throw Error('Receipt folder must be Restricted.');
  return folder;
}
function receiptFilename(id,sha){return 'receipt_'+id+'_'+sha+'.jpg';}
function byteHash(bytes){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(v=>(v&255).toString(16).padStart(2,'0')).join('');}
function receiptFile(folder,id,sha){const files=folder.getFilesByName(receiptFilename(id,sha));return files.hasNext()?files.next():null;}
function uploadReceipt(body,actor){
  const id=String(body.id||''),sha=String(body.sha256||''),raw=String(body.base64||'');
  if(!/^[-a-zA-Z0-9_:.]{1,150}$/.test(id)||!/^[a-f0-9]{64}$/.test(sha)||raw.length>605000)throw Error('Invalid receipt upload');
  const bytes=Utilities.base64Decode(raw);
  if(bytes.length<4||bytes.length>450000||(bytes[0]&255)!==255||(bytes[1]&255)!==216||(bytes[2]&255)!==255||byteHash(bytes)!==sha)throw Error('Invalid receipt image or checksum');
  const folder=receiptFolder();
  if(!receiptFile(folder,id,sha))folder.createFile(Utilities.newBlob(bytes,'image/jpeg',receiptFilename(id,sha)));
  return {ok:true,protocol:PROTOCOL,actor,id,sha256:sha,size:bytes.length};
}
function fetchReceipt(ss,id,actor){
  const item=readSheet(ss,'Receipts').find(r=>r.id===id);if(!item)throw Error('Receipt not found');
  const file=receiptFile(receiptFolder(),item.id,item.sha256);if(!file)throw Error('Receipt file not found');
  const bytes=file.getBlob().getBytes();
  if(byteHash(bytes)!==item.sha256||bytes.length!==item.size)throw Error('Receipt checksum mismatch');
  return {ok:true,protocol:PROTOCOL,actor,base64:Utilities.base64Encode(bytes),mime:'image/jpeg'};
}
function aiSummary(body,actor){
  const p=PropertiesService.getScriptProperties(),key=p.getProperty('FINANCE_AI_API_KEY'),model=p.getProperty('FINANCE_AI_MODEL');
  if(!key||!model)throw Error('Optional AI is not configured.');
  if(body.consent!==true)throw Error('Explicit consent is required.');
  const s=body.summary||{}, allowed=['income','expense','net','budgetLimit','budgetSpent','scheduled','goalTarget','goalSaved'];
  const clean={};for(const k of allowed){const n=Number(s[k]);if(!Number.isFinite(n)||Math.abs(n)>1e15)throw Error('Invalid aggregate');clean[k]=n;}
  const request={model,store:false,max_output_tokens:500,instructions:'Respond in Persian. Summarize these household budget aggregates in plain language. Identify uncertainties and practical bookkeeping improvements. Do not give investment advice, make guarantees, or infer missing facts. All amounts are Iranian toman.',input:JSON.stringify(clean)};
  const result=UrlFetchApp.fetch('https://api.openai.com/v1/responses',{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+key},payload:JSON.stringify(request),muteHttpExceptions:true});
  if(result.getResponseCode()<200||result.getResponseCode()>=300)throw Error('AI service returned '+result.getResponseCode());
  const json=JSON.parse(result.getContentText()),text=(json.output||[]).flatMap(o=>o.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('\n');
  return {ok:true,protocol:PROTOCOL,actor,text:text||'پاسخی دریافت نشد.'};
}
// Bank SMS intake. Only an authenticated user can configure a bank-specific,
// write-only connector; a connector cannot read, edit or delete shared records.
function smsNormalize(value){
  return String(value||'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/ي/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\r/g,'')
    .replace(/\u00a0/g,' ').trim();
}
function smsRial(value){
  if(!/^(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)$/.test(value))throw Error('Invalid SMS number format');
  const n=Number(value.replace(/[,٬]/g,''));
  if(!Number.isSafeInteger(n)||n<0||n>1e14)throw Error('Invalid SMS amount');
  return n;
}
// Gregorian date conversion for the modern Persian calendar (1390–1499).
function smsGregorian(y,m,d){
  if(y<1390||y>1499||m<1||m>12||d<1||d>(m<=6?31:30))throw Error('Invalid SMS date');
  function start(yr){
    yr-=979;
    return Date.UTC(1600,0,1)+(365*yr+Math.floor(yr/33)*8+Math.floor((yr%33+3)/4)+79)*86400000;
  }
  const time=start(y)+((m<=7?(m-1)*31:186+(m-7)*30)+d-1)*86400000;
  if(time>=start(y+1))throw Error('Invalid SMS date');
  return new Date(time).toISOString().slice(0,10);
}
function parseBankSms(bank,input){
  const text=smsNormalize(input);
  if(text.length>1800)throw Error('Unsupported bank SMS');
  // A transaction must have a bank header, amount, balance and exact date/time.
  // Never interpret OTPs or advertising as a transaction.
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  const number='([0-9][0-9,٬]*)';
  let type,amountRial,balanceRial,roundRial=0,account='',description;
  if(bank==='blu'&&lines[0]==='بلو'){
    if(/^برداشت\s+(?:پول|رند|رُند)$/.test(lines[1]||''))type='expense';
    else if(/^واریز\s+پول$/.test(lines[1]||''))type='income';
    else throw Error('Unsupported Blu SMS');
    const amountLine=lines.slice(2).find(l=>new RegExp(number+'\\s*ریال').test(l));
    const amount=amountLine&&amountLine.match(new RegExp(number+'\\s*ریال'));
    const balance=lines.find(l=>/^موجودی\s*:/.test(l));
    const balanceMatch=balance&&balance.match(new RegExp('^موجودی\\s*:\\s*'+number+'\\s*ریال$'));
    if(!amount||!balanceMatch||amountLine===balance||
      !(type==='expense'?/از حساب شما پرید/.test(lines.join(' ').replace(/\s+/g,' ')):/به حساب شما نشست/.test(lines.join(' ').replace(/\s+/g,' '))))throw Error('Unknown Blu transaction format');
    amountRial=smsRial(amount[1]);balanceRial=smsRial(balanceMatch[1]);
    if(/رند|رُند/.test(lines[1])){
      const round=text.match(new RegExp('(?:^|\\n)و\\s+'+number+'\\s*ریال\\s+هم\\s+ر[ُ]?ند\\s+شد\\.?','m'));
      if(!round)throw Error('Missing Blu rounding amount');
      roundRial=smsRial(round[1]);
    }
    description=type==='expense'?'برداشت بلو':'واریز بلو';
  }else if(bank==='saman'&&lines[0]==='بانک سامان'){
    const amount=(lines[1]||'').match(new RegExp('^(برداشت|واریز)\\s+مبلغ\\s+'+number+'(?:\\s*ریال)?$'));
    const balance=lines.map(l=>l.match(new RegExp('^مانده\\s*:?\\s*'+number+'(?:\\s*ریال)?$'))).find(Boolean);
    if(!amount||!balance)throw Error('Unknown Saman transaction format');
    type=amount[1]==='برداشت'?'expense':'income';
    const direction=type==='expense'?'از':'به';
    const accountLine=lines.map(l=>l.match(new RegExp('^'+direction+'\\s+([0-9]+(?:-[0-9]+){1,5})$'))).find(Boolean);
    if(!accountLine)throw Error('Missing Saman account');
    account=accountLine[1].replace(/-/g,'');
    amountRial=smsRial(amount[2]);balanceRial=smsRial(balance[1]);
    description=(type==='expense'?'برداشت':'واریز')+' بانک سامان';
    if(type==='expense'&&lines.some(l=>/^خرید\s*کالا$/.test(l)))description='خرید با کارت سامان';
  }else throw Error('Unsupported bank SMS');
  const date=lines.map(l=>l.match(/^(1[34]\d{2})[./-](\d{1,2})[./-](\d{1,2})$/)).find(Boolean);
  const time=lines.map(l=>l.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)).find(Boolean);
  if(!date||!time||+time[1]>23||+time[2]>59||+(time[3]||0)>59||!amountRial)throw Error('Missing SMS transaction timestamp or amount');
  const iso=smsGregorian(+date[1],+date[2],+date[3]);
  const timestamp=new Date(iso+'T'+time[1].padStart(2,'0')+':'+time[2]+':'+(time[3]||'00')+'+03:30').toISOString();
  if(Math.round(amountRial/10)<=0||(roundRial&&Math.round(roundRial/10)<=0))throw Error('Amount below ledger precision');
  return {bank,type,amountRial,roundRial,balanceRial,account,description,date:iso,timestamp};
}
function smsConfigKey(actor,bank){
  if(!['blu','saman'].includes(bank))throw Error('Unsupported bank');
  return 'FINANCE_SMS_'+(actor==='امیررضا'?'AMIR':'SARA')+'_'+bank;
}
function smsReadConfig(actor,bank){
  const raw=PropertiesService.getScriptProperties().getProperty(smsConfigKey(actor,bank));
  return raw?JSON.parse(raw):null;
}
function smsPublicConfig(c){
  if(!c)return null;
  return {bank:c.bank,accountId:c.accountId,roundAccountId:c.roundAccountId,startedAt:c.startedAt,last:c.last||null};
}
function smsAccount(data,id,actor){
  const a=data.accounts.find(row=>row.id===id);
  if(!a||a.archived||a.type==='liability'||![actor,'مشترک'].includes(a.owner))throw Error('Select an active account belonging to your role or shared account');
  return a;
}
function smsConfigure(actor,action,body,current){
  const p=PropertiesService.getScriptProperties();
  if(action==='smsConfig')return {ok:true,protocol:PROTOCOL,actor,banks:['blu','saman'].map(bank=>({bank,config:smsPublicConfig(smsReadConfig(actor,bank))}))};
  const key=smsConfigKey(actor,body.bank);
  if(action==='smsDisable'){p.deleteProperty(key);return {ok:true,protocol:PROTOCOL,actor};}
  if(action==='smsPreview'){
    const {account,...parsed}=parseBankSms(body.bank,body.sms);
    return {ok:true,protocol:PROTOCOL,actor,parsed};
  }
  const account=smsAccount(current,body.accountId,actor);
  const roundAccountId=String(body.roundAccountId||'');
  if(roundAccountId&&(body.bank!=='blu'||roundAccountId===account.id))throw Error('Invalid savings account');
  if(roundAccountId)smsAccount(current,roundAccountId,actor);
  const samanAccount=smsNormalize(body.samanAccount).replace(/[\s-]/g,'');
  if(body.bank==='saman'&&!/^[0-9]{8,30}$/.test(samanAccount))throw Error('Enter the complete Saman account number as shown in the bank SMS');
  const secret=randomSecret();
  const config={bank:body.bank,accountId:account.id,roundAccountId,accountHash:body.bank==='saman'?byteHash(samanAccount):'',tokenHash:byteHash(secret),startedAt:new Date().toISOString()};
  p.setProperty(key,JSON.stringify(config));
  return {ok:true,protocol:PROTOCOL,actor,token:secret,config:smsPublicConfig(config)};
}
function smsAuthorization(token){
  if(typeof token!=='string'||!/^([a-f0-9]{64})$/.test(token))return null;
  const hash=byteHash(token);
  for(const actor of ['امیررضا','سارا'])for(const bank of ['blu','saman']){
    const config=smsReadConfig(actor,bank);
    if(config&&sameSecret(config.tokenHash,hash))return {actor,config};
  }
  return null;
}
function smsIntake(ss,auth,body){
  const {actor,config}=auth,bank=config.bank,p=PropertiesService.getScriptProperties();
  const current=readData(ss),msg=parseBankSms(bank,body.sms);
  const source=smsAccount(current,config.accountId,actor);
  if(bank==='saman'&&!sameSecret(config.accountHash,byteHash(msg.account)))throw Error('SMS belongs to a different Saman account');
  const timestamp=Date.parse(msg.timestamp), now=Date.now();
  if(timestamp<Date.parse(config.startedAt)-120000||timestamp>now+5*60000||timestamp<now-7*86400000||
    (source.openingDate&&source.openingDate>msg.date))throw Error('SMS outside the active import period');
  const hash=byteHash([bank,source.id,msg.timestamp,msg.type,msg.amountRial,msg.roundRial,msg.balanceRial].join('|'));
  const ref='sms:'+hash,id='sms_'+hash, auditId='log_'+id;
  if(current.transactions.some(t=>t.id===id||t.externalRef===ref)||current.auditLog.some(r=>r.id===auditId))
    return {ok:true,protocol:PROTOCOL,result:'duplicate'};
  const main=Math.round(msg.amountRial/10),rounded=Math.round(msg.roundRial/10);
  const collision=current.transactions.some(t=>t.accountId===source.id&&t.date===msg.date&&
    t.type===msg.type&&!String(t.externalRef||'').startsWith('sms:')&&[main,main+rounded].includes(t.amountToman));
  const result={at:new Date(now).toISOString(),date:msg.date,timestamp:msg.timestamp,type:msg.type,amountRial:msg.amountRial,roundRial:msg.roundRial,balanceRial:msg.balanceRial,result:collision?'review_required':'imported'};
  function finish(){config.last=result;p.setProperty(smsConfigKey(actor,bank),JSON.stringify(config));return {ok:true,protocol:PROTOCOL,result:result.result};}
  if(collision)return finish();
  const amount=msg.amountRial,base={id,date:msg.date,type:msg.type,amount,currency:'IRR',amountToman:main,category:msg.type==='expense'?'سایر هزینه‌ها':'سایر درآمدها',
    accountId:source.id,toAccountId:'',description:msg.description,user:actor,status:'pending',createdAt:msg.timestamp,updatedAt:new Date(now).toISOString(),recordedBy:actor,lastEditedBy:actor,verifiedBy:'',externalRef:ref};
  const additions=[base];
  if(rounded){
    const target=config.roundAccountId?smsAccount(current,config.roundAccountId,actor):null;
    if(target&&target.openingDate&&target.openingDate>msg.date)throw Error('Savings account is not open on transaction date');
    // Without a mapped savings account this is an outgoing adjustment, not consumption.
    // The total debit still exactly follows the bank message at the ledger's toman precision.
    additions.push({...base,id:id+'_round',type:target?'transfer':'adjustment',amount:target?msg.roundRial:-msg.roundRial,
      amountToman:target?rounded:-rounded,toAccountId:target?target.id:'',category:'پس‌انداز رند بلو',
      description:target?'انتقال مبلغ رند به پس‌انداز بلو':'مبلغ رند بلو — پس‌انداز ثبت‌نشده',externalRef:ref+':round'});
  }
  const audit={id:auditId,timestamp:new Date(now).toISOString(),user:actor,action:'sms_import',details:'ثبت خودکار پیامک '+msg.description+'؛ مبلغ '+amount+' ریال؛ مبلغ رند '+msg.roundRial+' ریال؛ مانده اعلامی '+msg.balanceRial+' ریال'};
  const next=validate({...current,transactions:[...current.transactions,...additions],auditLog:[audit,...current.auditLog]},ss);
  backup(ss,current);
  try{writeSheet(ss,'Transactions',next.transactions);writeSheet(ss,'AuditLog',next.auditLog);SpreadsheetApp.flush();}
  catch(err){try{writeSheet(ss,'Transactions',current.transactions);writeSheet(ss,'AuditLog',current.auditLog);SpreadsheetApp.flush();}catch(e){throw Error('Write/rollback failed; recover FinanceBackup');}throw err;}
  return finish();
}

function doGet(){return response({ok:false,protocol:PROTOCOL,error:'Authenticated POST required.'});}
function doPost(e){
  let lock;
  try{
    const raw=e.postData.contents||'{}';
    if(raw.length>12000000)return response({ok:false,protocol:PROTOCOL,error:'Request too large'});
    const smsWire=raw.match(/^SMS1\r?\n([a-f0-9]{64})\r?\n([\s\S]+)$/);
    const body=smsWire?{action:'ingestSms',token:smsWire[1],sms:smsWire[2]}:JSON.parse(raw);
    if(body.action==='ingestSms'){
      lock=LockService.getScriptLock();if(!lock.tryLock(15000))return response({ok:false,protocol:PROTOCOL,error:'Busy, retry later'});
      const auth=smsAuthorization(body.token);
      if(!auth)return response({ok:false,protocol:PROTOCOL,error:'SMS connector not authorized'});
      const ss=spreadsheet();assertPrivateSheet(ss);
      return response(smsIntake(ss,auth,body));
    }
    if(body.action==='redeemInvite'||body.action==='connectWithCode'){
      const ss=spreadsheet();assertPrivateSheet(ss);
      lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Busy, retry later');
      return response(body.action==='connectWithCode'?connectWithCode(body):redeemInvite(body));
    }
    const actor=authorizedActor(body.token);
    if(!actor)return response({ok:false,protocol:PROTOCOL,error:'Unauthorized or individual tokens not configured'});
    if(!['login','read','commit','receiptUpload','receiptDownload','ai','selfTest','createInvite','revokeDevice','smsConfig','smsEnable','smsDisable','smsPreview'].includes(body.action))return response({ok:false,protocol:PROTOCOL,error:'Unsupported action; upgrade client'});
    const ss=spreadsheet();assertPrivateSheet(ss);
    if(body.action==='login')return response({ok:true,protocol:PROTOCOL,actor,aiEnabled:!!(PropertiesService.getScriptProperties().getProperty('FINANCE_AI_API_KEY')&&PropertiesService.getScriptProperties().getProperty('FINANCE_AI_MODEL'))});
    if(body.action==='ai')return response(aiSummary(body,actor));
    lock=LockService.getScriptLock();if(!lock.tryLock(15000))return response({ok:false,protocol:PROTOCOL,error:'Busy, retry later'});
    if(body.action==='createInvite')return response(newInvite(actor));
    if(body.action==='revokeDevice'){
      const p=PropertiesService.getScriptProperties();
      if(typeof body.token==='string'&&/^[a-f0-9]{64}$/.test(body.token))p.deleteProperty(deviceKey(body.token));
      return response({ok:true,protocol:PROTOCOL,actor});
    }
    if(body.action==='receiptUpload')return response(uploadReceipt(body,actor));
    if(body.action==='receiptDownload')return response(fetchReceipt(ss,String(body.id||''),actor));
    const current=readData(ss),rev=revision(current);
    if(['smsConfig','smsEnable','smsDisable','smsPreview'].includes(body.action))return response(smsConfigure(actor,body.action,body,current));
    if(body.action==='selfTest'){
      const sh=ss.getSheetByName('_FinanceSyncDiagnostics')||ss.insertSheet('_FinanceSyncDiagnostics');
      if(sh.getLastRow()===0)sh.appendRow(['timestamp','actor','nonce','result']);
      const nonce=Utilities.getUuid(), row=sh.getLastRow()+1;
      sh.getRange(row,1,1,4).setValues([[new Date().toISOString(),actor,nonce,'test']]);
      SpreadsheetApp.flush();
      const verified=sh.getRange(row,3).getValue()===nonce;
      sh.getRange(row,4).setValue(verified?'passed':'failed');
      SpreadsheetApp.flush();
      return response({ok:verified,protocol:PROTOCOL,actor,readVerified:true,writeVerified:verified,error:verified?'':'Diagnostic write failed'});
    }
    if(body.action==='read')return response({ok:true,protocol:PROTOCOL,actor,revision:rev,syncedAt:new Date().toISOString(),data:current});
    if(body.baseRevision!==rev)return response({ok:false,protocol:PROTOCOL,actor,conflict:true,error:'Revision changed; read and merge first'});
    const next=validate(body.data,ss);
    const oldReceipts=new Map(current.receipts.map(r=>[r.id,r.sha256]));
    for(const r of next.receipts)if(oldReceipts.get(r.id)!==r.sha256&&!receiptFile(receiptFolder(),r.id,r.sha256))throw Error('Upload receipt image before committing metadata');
    stampTransactions(current,next,actor);
    if(revision(next)!==rev){
      backup(ss,current);
      try{writeData(ss,next);serverEvent(ss,actor,'commit','Data committed; transactions '+next.transactions.length+', accounts '+next.accounts.length+', receipts '+next.receipts.length);SpreadsheetApp.flush();}
      catch(err){try{writeData(ss,current);}catch(rollbackError){return response({ok:false,protocol:PROTOCOL,error:'Write/rollback failed; recover FinanceBackup'});}throw err;}
    }
    const saved=readData(ss);
    return response({ok:true,protocol:PROTOCOL,actor,revision:revision(saved),syncedAt:new Date().toISOString(),data:saved});
  }catch(err){return response({ok:false,protocol:PROTOCOL,error:'Request failed: '+String(err.message||err).slice(0,300)});}
  finally{if(lock)try{lock.releaseLock();}catch(e){}}
}
