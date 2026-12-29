/* Pure finance calculations and data validation. No network or DOM dependencies. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FinanceCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const KEYS = ['accounts','transactions','auditLog','budgets','goals','schedules','holdings','categories','receipts'];
  const PERSIAN = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
  const MONTH_NAMES = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
  const num = value => typeof value === 'number' ? value : Number(String(value ?? '').replace(/[۰-۹]/g, x=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(x)).replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/[,٬\s]/g,''));
  const finite = value => Number.isFinite(num(value)) ? num(value) : 0;
  function today() {
    const p = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const v = k=>p.find(x=>x.type===k).value;
    return v('year')+'-'+v('month')+'-'+v('day');
  }
  function validDate(x) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x))) return false;
    const d = new Date(x+'T12:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0,10)===x;
  }
  function jalaliParts(date) {
    if (!validDate(date)) return null;
    const p = PERSIAN.formatToParts(new Date(date+'T12:00:00Z'));
    const v = k=>Number(p.find(x=>x.type===k).value);
    return {year:v('year'),month:v('month'),day:v('day')};
  }
  function monthKey(date) {
    const p = jalaliParts(date);
    return p ? p.year+'-'+String(p.month).padStart(2,'0') : '';
  }
  function monthLabel(key) {
    const [y,m] = String(key).split('-').map(Number);
    return m>=1 && m<=12 ? y+' '+MONTH_NAMES[m-1] : '';
  }
  const monthEndCache=new Map();
  function monthEnds(key) {
    if(monthEndCache.has(key))return monthEndCache.get(key);
    const [y,m] = String(key).split('-').map(Number);
    if (!y || m<1 || m>12) return '';
    const start = new Date(Date.UTC(y+621,2,1,12));
    let end = '';
    for(let i=0;i<400;i++){
      const date = new Date(+start+i*86400000).toISOString().slice(0,10);
      const k=monthKey(date);
      if(k===key) end=date;
      else if(end) break;
    }
    if(end)monthEndCache.set(key,end);
    return end;
  }
  function fromJalali(y,m,d){
    if(!Number.isInteger(y)||!Number.isInteger(m)||!Number.isInteger(d)||m<1||m>12||d<1||d>31)return '';
    const end=monthEnds(y+'-'+String(m).padStart(2,'0'));const p=jalaliParts(end);if(!p||d>p.day)return '';
    return new Date(Date.parse(end+'T12:00:00Z')-(p.day-d)*86400000).toISOString().slice(0,10);
  }
  function jalaliInput(date){
    const p=jalaliParts(date);
    return p?p.year+'/'+String(p.month).padStart(2,'0')+'/'+String(p.day).padStart(2,'0'):'';
  }
  function parseJalaliInput(value){
    const text=String(value||'').trim()
      .replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    if(!/^1[34]\d{2}[/.-]\d{1,2}[/.-]\d{1,2}$/.test(text))return '';
    return fromJalali(...text.split(/[/.-]/).map(Number));
  }
  function previousMonth(key) {
    const [y,m] = key.split('-').map(Number);
    return (m===1?y-1:y)+'-'+String(m===1?12:m-1).padStart(2,'0');
  }
  function balance(account, transactions, asOf='9999-12-31', verifiedOnly=false) {
    if(!account || (account.openingDate && account.openingDate>asOf)) return 0;
    let b=finite(account.openingBalance);
    const sign=account.type==='liability'?-1:1;
    for(const t of transactions) {
      if(!validDate(t.date)||t.date>asOf||(verifiedOnly&&t.status!=='verified')||(account.openingDate&&t.date<account.openingDate))continue;
      const amt=finite(t.amountToman);
      if(t.type==='adjustment') { if(t.accountId===account.id)b+=amt; continue; }
      if(t.type==='income'&&t.accountId===account.id)b+=sign*amt;
      if(t.type==='expense'&&t.accountId===account.id)b-=sign*amt;
      if(t.type==='transfer'){
        if(t.accountId===account.id)b-=sign*amt;
        if(t.toAccountId===account.id)b+=sign*amt;
      }
    }
    return b;
  }
  function netWorth(accounts, transactions, asOf, verifiedOnly=false) {
    let assets=0, liabilities=0;
    for(const a of accounts){
      const b=balance(a,transactions,asOf,verifiedOnly);
      const effective=a.type==='liability'?-b:b;
      if(effective>=0)assets+=effective; else liabilities-=effective;
    }
    return {assets,liabilities,netWorth:assets-liabilities};
  }
  function totals(txs) {
    let income=0,expense=0;
    for(const t of txs){if(t.type==='income')income+=finite(t.amountToman);if(t.type==='expense')expense+=finite(t.amountToman);}
    return {income,expense,net:income-expense,rate:income>0?Math.round((income-expense)/income*100):0};
  }
  function snapshot(state) {const out={};for(const k of KEYS)out[k]=Array.isArray(state[k])?JSON.parse(JSON.stringify(state[k])):[];return out;}
  function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>[k,canonical(x[k])]));return x;}
  function eq(a,b){return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));}
  // Reserved IDs from the original sample generator. Real entries use generated IDs.
  function withoutSampleData(data, related = []) {
    const snapshots = [data, ...related];
    const receiptTransactions = new Set(snapshots.flatMap(s => s.receipts.map(r => r.txId)));
    const realTransaction = t => !/^tx_(?:[1-9]|1[0-9]|20)$/.test(t.id) || receiptTransactions.has(t.id);
    const usedAccounts = new Set(snapshots.flatMap(s =>
      [...s.transactions.filter(realTransaction), ...s.schedules].flatMap(row => [row.accountId, row.toAccountId])));
    const sampleAccounts = new Set(['acc_mellat', 'acc_saman', 'acc_blu', 'acc_gold', 'acc_loan']);
    return {
      ...data,
      accounts: data.accounts.filter(a => !sampleAccounts.has(a.id) || usedAccounts.has(a.id)),
      transactions: data.transactions.filter(realTransaction),
      auditLog: data.auditLog.filter(r => !/^log_[1-4]$/.test(r.id))
    };
  }
  function normalize(data) {
    const s=snapshot(data);
    for(const k of KEYS) s[k]=s[k].map(r=>{
      if(!r||typeof r!=='object'||Array.isArray(r))return r;
      const o={...r};
      for(const f of ['amount','amountToman','openingBalance','actualBalance','limit','target','saved','quantity','unitPrice','dueAmount','remaining','day','principal','interest','size']){
        if(f in o)o[f]=f==='actualBalance'&&(o[f]===''||o[f]==null)?null:finite(o[f]);
      }
      if(k==='transactions'){o.toAccountId=String(o.toAccountId||'');o.date=String(o.date||'').slice(0,10);for(const f of ['recordedBy','lastEditedBy','verifiedBy','externalRef'])o[f]=String(o[f]||'');}
      if(k==='accounts'){o.digits=String(o.digits||'');o.lastReconciled=String(o.lastReconciled||'');o.openingDate=String(o.openingDate||'');o.archived=o.archived===true||o.archived==='true';}
      if(k==='schedules')o.active=!(o.active===false||o.active==='false');
      return o;
    });
    return s;
  }
  function validate(data) {
    if(!data||!Array.isArray(data.transactions)||!Array.isArray(data.accounts))throw Error('ساختار داده معتبر نیست.');
    for(const k of KEYS)for(const r of Array.isArray(data[k])?data[k]:[]){if(!r||typeof r!=='object')throw Error('ردیف نامعتبر');for(const f of ['amount','amountToman','openingBalance','actualBalance','limit','target','saved','quantity','unitPrice','dueAmount','size'])if(f in r&&!(f==='actualBalance'&&(r[f]==null||r[f]===''))&&!Number.isFinite(num(r[f])))throw Error('مقدار عددی نامعتبر');}
    const s=normalize(data);
    for(const k of KEYS){
      const ids=new Set();
      for(const r of s[k]){
        if(!r||typeof r.id!=='string'||!/^[-a-zA-Z0-9_:.]{1,150}$/.test(r.id)||ids.has(r.id)) throw Error('شناسه نامعتبر یا تکراری در '+k);
        ids.add(r.id);
      }
    }
    const ids=new Set(s.accounts.map(a=>a.id));
    for(const a of s.accounts)if(!['bank','cash','investment','liability'].includes(a.type)||!String(a.name||'').trim()||!Number.isSafeInteger(a.openingBalance)||(a.actualBalance!=null&&!Number.isSafeInteger(a.actualBalance))||(a.openingDate&&!validDate(a.openingDate)))throw Error('حساب نامعتبر: '+a.name);
    for(const t of s.transactions){
      if(!validDate(t.date)||!['income','expense','transfer','adjustment'].includes(t.type)||!Number.isSafeInteger(t.amountToman)||(t.type!=='adjustment'&&t.amountToman<=0)||!ids.has(t.accountId)||(t.type==='transfer'&&(!ids.has(t.toAccountId)||t.toAccountId===t.accountId)))throw Error('تراکنش نامعتبر یا بدون حساب: '+(t.description||t.id));
    }
    for(const b of s.budgets)if(!(b.limit>0)||!b.category||!/^\d{4}-\d{2}$/.test(b.month))throw Error('بودجه نامعتبر');
    for(const g of s.goals)if(!(g.target>0)||g.saved<0||!g.name)throw Error('هدف نامعتبر');
    for(const r of s.schedules)if(!(r.dueAmount>0)||!validDate(r.nextDate)||!ids.has(r.accountId)||!['expense','income','transfer'].includes(r.kind)||(r.kind==='transfer'&&(!ids.has(r.toAccountId)||r.toAccountId===r.accountId)))throw Error('برنامه پرداخت نامعتبر');
    for(const h of s.holdings)if(!(h.quantity>0)||h.unitPrice<0||!h.name)throw Error('دارایی نامعتبر');
    for(const c of s.categories)if(!['income','expense','transfer'].includes(c.type)||!String(c.name||'').trim())throw Error('دسته نامعتبر');
    const txIds=new Set(s.transactions.map(t=>t.id));
    for(const r of s.receipts)if(!txIds.has(r.txId)||!String(r.name||'').trim()||r.mime!=='image/jpeg'||!Number.isSafeInteger(r.size)||r.size<1||r.size>450000||!/^[a-f0-9]{64}$/.test(r.sha256))throw Error('رسید نامعتبر یا بدون تراکنش');
    return s;
  }
  function merge(base,local,remote) {
    const result={},conflicts=[];
    for(const k of KEYS){
      const bm=new Map((base[k]||[]).map(x=>[x.id,x])),lm=new Map((local[k]||[]).map(x=>[x.id,x])),rm=new Map((remote[k]||[]).map(x=>[x.id,x]));
      const values=[];
      for(const id of new Set([...bm.keys(),...lm.keys(),...rm.keys()])){
        const b=bm.get(id),l=lm.get(id),r=rm.get(id);
        const comparable=x=>{if(k!=='transactions'||!x)return x;const o={...x};delete o.recordedBy;delete o.lastEditedBy;delete o.verifiedBy;return o;};
        const same=(a,b)=>eq(comparable(a),comparable(b));
        let choice;
        if(same(l,r))choice=r??l;
        else if(same(l,b))choice=r;
        else if(same(r,b))choice=l;
        else {conflicts.push({collection:k,id,local:l,remote:r});choice=l;}
        if(choice!==undefined)values.push(choice);
      }
      result[k]=values;
    }
    return {data:result,conflicts};
  }
  function parseCSV(text, delimiter=','){
    const rows=[];let row=[],field='',quoted=false;
    const s=String(text).replace(/^\uFEFF/,'');
    for(let i=0;i<s.length;i++){
      const c=s[i];
      if(c==='"'){
        if(quoted&&s[i+1]==='"'){field+='"';i++;}
        else quoted=!quoted;
      }else if(c===delimiter&&!quoted){row.push(field);field='';}
      else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&s[i+1]==='\n')i++;row.push(field);if(row.some(Boolean))rows.push(row);row=[];field='';}
      else field+=c;
    }
    if(quoted)throw Error('CSV ناقص');
    if(row.length||field){row.push(field);rows.push(row);}
    return rows;
  }
  function csvCell(v){let s=String(v??'');if(/^[\s]*[=+@-]/.test(s)&&!/^[-+]?\d+(\.\d+)?$/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  function advance(date, interval){
    if(!validDate(date))return '';
    const d=new Date(date+'T12:00:00Z');
    if(interval==='weekly')d.setUTCDate(d.getUTCDate()+7);
    else if(interval==='monthly'){
      const p=jalaliParts(date);const y=p.month===12?p.year+1:p.year,m=p.month===12?1:p.month+1;
      const end=monthEnds(y+'-'+String(m).padStart(2,'0')),ep=jalaliParts(end);
      return new Date(Date.parse(end+'T12:00:00Z')-(ep.day-Math.min(ep.day,p.day))*86400000).toISOString().slice(0,10);
    }else return '';
    return d.toISOString().slice(0,10);
  }
  function paymentForecast(accounts, transactions, schedules, date=today()) {
    const month=monthKey(date), end=monthEnds(month);
    const byId=new Map(accounts.map(account=>[account.id,account]));
    const posted=new Set(transactions.map(tx=>tx.id));
    const projected=[];
    let due=0, overdue=0;
    for(const schedule of schedules){
      if(schedule.active===false || !validDate(schedule.nextDate))continue;
      for(let day=schedule.nextDate;day&&day<=end;day=advance(day,schedule.interval)){
        if(posted.has('schedule_'+schedule.id+'_'+day))continue;
        const amount=finite(schedule.dueAmount);
        const isPayment=schedule.kind==='expense'||(schedule.kind==='transfer'&&byId.get(schedule.toAccountId)?.type==='liability');
        if(isPayment){
          if(monthKey(day)===month)due+=amount;
          else overdue+=amount;
        }
        projected.push({date:day<date?date:day,type:schedule.kind,amountToman:amount,accountId:schedule.accountId,toAccountId:schedule.toAccountId});
      }
    }
    const rows=accounts.filter(account=>account.type!=='liability'&&(!account.archived||projected.some(tx=>tx.accountId===account.id||tx.toAccountId===account.id)))
      .map(account=>({
        account,
        current:balance(account,transactions,date),
        expected:balance(account,[...transactions,...projected],end)
      }));
    return {
      due,overdue,rows,
      current:rows.reduce((sum,row)=>sum+row.current,0),
      expected:rows.reduce((sum,row)=>sum+row.expected,0)
    };
  }
  return {KEYS,num,finite,today,validDate,jalaliParts,jalaliInput,parseJalaliInput,monthKey,monthLabel,monthEnds,fromJalali,previousMonth,balance,netWorth,totals,snapshot,withoutSampleData,normalize,validate,merge,eq,parseCSV,csvCell,advance,paymentForecast};
});
