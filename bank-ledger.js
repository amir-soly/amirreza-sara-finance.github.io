/* Keep the same identity as Code.gs smsIntake, including the bank timestamp, rounding and balance. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./finance-core.js'));
  else root.BankLedger=factory(root.FinanceCore);
})(globalThis,function(C){
'use strict';
const title={blu:'بلو',saman:'بانک سامان'};
const eligible=(a,user)=>a&&!a.archived&&a.type!=='liability'&&[user,'مشترک'].includes(a.owner);
const group=m=>[m.bank,m.sender,m.account].join('|');
async function prepare(rows,mapping,user,from){
  const list=new Map();
  for(const m of rows){
    const selected=mapping.get(group(m));if(!selected)continue;
    const date=C.parseJalaliInput(m.date);
    if(!date||date<from||date>C.today()||!title[m.bank]||!['expense','income'].includes(m.type)||
      ![m.rial,m.balance,m.round].every(x=>Number.isSafeInteger(x)&&x>=0)||m.rial<5||(m.round&&m.round<5)||
      !/^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(m.time))continue;
    const time=m.time.split(':');time[0]=time[0].padStart(2,'0');if(time.length===2)time.push('00');
    const createdAt=new Date(date+'T'+time.join(':')+'+03:30').toISOString();
    if(Date.parse(createdAt)>Date.now()+300000)continue;
    const raw=[m.bank,selected.id,createdAt,m.type,m.rial,m.round,m.balance].join('|');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
    const income=m.type==='income';
    const tx={id:'sms_'+hash,externalRef:'sms:'+hash,date,createdAt,user,accountId:selected.id,toAccountId:'',type:m.type,
      category:income?'سایر درآمدها':'سایر هزینه‌ها',currency:'IRR',amount:m.rial,amountToman:Math.round(m.rial/10),
      description:m.purchase?'خرید با کارت سامان':(income?'واریز ':'برداشت ')+title[m.bank],status:'pending'};
    list.set(tx.id,{tx,bank:m.bank,round:m.round,savings:selected.savings||'',purchase:m.purchase,time:m.time});
  }
  return [...list.values()];
}
function pairs(items){
  const edges=new Map(),index=new Map();
  for(const a of items){
    if(a.purchase||a.round)continue;
    const key=[a.tx.user,a.tx.date,a.tx.amount].join('|'),bucket=index.get(key)||[];
    for(const b of bucket){
      if(a.bank===b.bank||a.tx.type===b.tx.type||a.tx.accountId===b.tx.accountId||
        !(Math.abs(Date.parse(a.tx.createdAt)-Date.parse(b.tx.createdAt))<=90000))continue;
      for(const [x,y] of [[a,b],[b,a]]){if(!edges.has(x))edges.set(x,[]);edges.get(x).push(y);}
    }
    bucket.push(a);index.set(key,bucket);
  }
  const match=new Map();
  for(const [a,b] of edges)if(b.length===1&&edges.get(b[0]).length===1)match.set(a,b[0]);
  return match;
}
function combine(a,b){
  return {...a.tx,type:'transfer',toAccountId:b.tx.accountId,description:'انتقال '+title[a.bank]+' به '+title[b.bank],
    category:'انتقال بین حساب‌ها',externalRef:a.tx.externalRef+'|'+b.tx.externalRef};
}
function plan(items,state){
  const seen=new Set(state.auditLog.map(a=>a.id));
  const signature=t=>[t.createdAt,t.type,t.amount,t.user].join('|');
  const known=new Map();
  const refs=new Set(),similar=new Set(),accounts=new Map(state.accounts.map(a=>[a.id,a]));
  for(const t of state.transactions){
    if(/^sms:/.test(t.externalRef)&&t.createdAt)known.set(signature(t),t.accountId);
    seen.add('log_'+t.id);for(const ref of String(t.externalRef||'').split('|'))refs.add(ref);
    if(t.type==='transfer'||!String(t.externalRef||'').startsWith('sms:')){
      const put=(account,type)=>similar.add([account,t.date,type,t.amountToman].join('|'));
      if(t.type==='transfer'){put(t.accountId,'expense');put(t.toAccountId,'income');}
      else put(t.accountId,t.type);
    }
  }
  const blocked=new Set(),match=pairs(items),result=[],done=new Set();
  for(const a of items){
    const t=a.tx,acc=accounts.get(t.accountId),target=accounts.get(a.savings);
    if((known.has(signature(t))&&known.get(signature(t))!==t.accountId)||!eligible(acc,t.user)||acc.openingDate>t.date||seen.has('log_'+t.id)||refs.has(t.externalRef)||
      (a.round&&a.savings&&(!eligible(target,t.user)||target.openingDate>t.date||target.id===acc.id))||
      [t.amountToman,t.amountToman+Math.round(a.round/10)].some(v=>similar.has([t.accountId,t.date,t.type,v].join('|'))))blocked.add(a);
  }
  for(const item of items){
    if(done.has(item))continue;
    const other=match.get(item),a=other&&item.tx.type==='income'?other:item,b=other?match.get(a):null;
    if(blocked.has(a)||blocked.has(b))continue;
    const parts=b?[a,b]:[a],t=a.tx,txs=[b?combine(a,b):t];
    parts.forEach(p=>done.add(p));
    if(a.round){
      const sign=a.savings?1:-1;
      txs.push({...t,id:t.id+'_round',externalRef:t.externalRef+':round',type:a.savings?'transfer':'adjustment',
        amount:sign*a.round,amountToman:sign*Math.round(a.round/10),toAccountId:a.savings,
        category:'پس‌انداز رند بلو',description:'مبلغ رند بلو'});
    }
    result.push({key:parts.map(p=>p.tx.id).join('|'),parts,txs});
  }
  return result;
}
function append(state,choices,now){
  for(const choice of choices){
    if(choice.parts.length===2)state.auditLog.unshift({id:'pair_'+choice.parts[0].tx.id,timestamp:now,user:choice.parts[0].tx.user,action:'sms_pair',details:JSON.stringify(choice.parts.map(p=>p.tx))});
    for(const t of choice.txs)state.transactions.push({...t,updatedAt:now});
    for(const {tx} of choice.parts)state.auditLog.unshift({id:'log_'+tx.id,timestamp:now,user:tx.user,action:'sms_history',details:'تأیید پیامک • '+tx.description});
  }
  return C.validate(state);
}
// Only untouched, newly ingested live SMS for this role may be folded. The two original audit IDs remain.
function reconcile(state,user,since){
  if(!since)return 0;
  const logs=new Map(state.auditLog.map(a=>[a.id,a])),locked=new Set(state.receipts.map(r=>r.txId));
  const ids=new Set(state.transactions.map(t=>t.id)),items=[];
  for(const t of state.transactions){
    const log=logs.get('log_'+t.id);
    if(!log||log.action!=='sms_import'||!(Date.parse(log.timestamp)>=since)||t.user!==user||t.currency!=='IRR'||
       t.status!=='pending'||locked.has(t.id)||ids.has(t.id+'_round')||t.updatedAt!==log.timestamp||
       !/^sms:[a-f0-9]{64}$/.test(t.externalRef)||!['expense','income'].includes(t.type))continue;
    const prefix=t.type==='expense'?'برداشت ':'واریز ';
    const bank=Object.keys(title).find(k=>prefix+title[k]===t.description);
    if(bank)items.push({tx:t,bank});
  }
  let n=0;
  for(const [a,b] of pairs(items)){
    if(a.tx.type!=='expense')continue;
    const stamp=new Date().toISOString();
    state.auditLog.unshift({id:'pair_'+a.tx.id,timestamp:stamp,user,action:'sms_pair',details:JSON.stringify([a.tx,b.tx])});
    state.transactions=state.transactions.filter(t=>t!==b.tx).map(t=>t===a.tx?{...combine(a,b),updatedAt:stamp}:t);n++;
  }
  return n;
}
function originals(state,t){
  if(t?.type!=='transfer'||!t.externalRef?.includes('|'))return null;
  const log=state.auditLog.find(a=>a.action==='sms_pair'&&a.id==='pair_'+t.id);
  if(!log||log.timestamp!==t.updatedAt)return null;
  try{
    const rows=JSON.parse(log.details),[a,b]=rows;
    if(rows.length!==2||a.id!==t.id||b.id===a.id||a.type!=='expense'||b.type!=='income'||a.accountId!==t.accountId||b.accountId!==t.toAccountId||
      a.amountToman!==t.amountToman||b.amountToman!==t.amountToman||a.externalRef+'|'+b.externalRef!==t.externalRef||state.transactions.some(x=>x.id===b.id))return null;
    C.validate({...state,transactions:rows,receipts:[]});return rows;
  }catch{return null;}
}
return {prepare,group,plan,append,reconcile,title,eligible,originals};
});
