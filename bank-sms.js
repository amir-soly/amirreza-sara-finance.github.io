(function(){
'use strict';
let options,loaded=false,busy=false;
const banks={blu:'بلو',saman:'بانک سامان'};
const el=id=>document.getElementById(id);
function bank(){return el('sms-bank').value;}
function status(text){el('sms-status').textContent=text;}
function money(value){return new Intl.NumberFormat('fa-IR').format(value)+' ریال';}
let configs={},localInfo={},nativeBusy=false,lastNativeImport='',lastCandidate='';
const native=()=>window.NativeBank?.available===true;
const normalizeDigits=s=>String(s||'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function showNative(){
  if(!native())return;
  const c=localInfo.banks?.[bank()]||{},active=c.active===true;
  el('sms-native-panel').hidden=false;
  el('sms-native-status').textContent=!native()?'WebView اندروید نیاز به بروزرسانی دارد':!localInfo.permission?'مجوز دریافت پیامک هنوز فعال نیست':!active?'دریافت خودکار این بانک خاموش است':c.sender?'دریافت خودکار فعال — '+c.sender:'منتظر تأیید فرستنده بانک';
  const labels={queued:'آماده ارسال',imported:'ثبت خودکار موفق',duplicate:'قبلاً ثبت شده',review_required:'احتمال ثبت دستی تکراری',rejected:'پیامک ثبت نشد؛ بررسی دستی لازم است',retry:'در انتظار اینترنت یا سرور',queue_full:'صف پر است؛ وضعیت اتصال را بررسی کن',sender_rejected:'فرستنده رد شد'};
  Object.assign(labels,{sender_changed:'شماره فرستنده متفاوت است، بررسی کن',auth:'نیاز به اتصال مجدد',expired:'خارج از بازه ثبت',format:'قالب ناشناخته؛ ثبت نشد'});
  el('sms-alerts').hidden=!!localInfo.notifications;
  const events=Object.entries(localInfo.banks||{}).flatMap(([b,x])=>(x.events||[]).map(e=>({...e,bank:b}))).sort((x,y)=>y.at-x.at);
  const pending=Object.values(localInfo.banks||{}).reduce((n,x)=>n+(x.pending||0),0);
  el('delivery-title').textContent='وضعیت این گوشی · '+pending.toLocaleString('fa-IR')+' در صف';
  const report=el('delivery-events');
  if(report.replaceChildren)report.replaceChildren(...(events.length?events:[{}]).map(e=>{
    const row=document.createElement('p');
    row.textContent=e.bank?[banks[e.bank],new Date(e.at).toLocaleString('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}),e.rial?(e.income?'واریز ':'برداشت ')+money(Number(e.rial)):'',labels[e.result]||'بررسی شود'].filter(Boolean).join(' · '):'هنوز پیامی روی این گوشی پردازش نشده است.';
    return row;
  }));
  el('sms-native-last').textContent=[c.pending?'در صف ارسال: '+c.pending:'',c.candidateCount?'در انتظار تأیید: '+c.candidateCount:'',labels[c.last]||'',c.review?'نیاز به بررسی: '+c.review:'',c.rejected?'ثبت‌نشده: '+c.rejected:''].filter(Boolean).join(' | ');
  el('sms-native-candidate').hidden=!c.candidate;
  el('sms-native-candidate-number').textContent=c.candidate||'';
  el('sms-native-retry').hidden=!c.pending;
  el('sms-native-sender-field').hidden=active&&!!c.sender;
  if(active&&c.sender)el('sms-native-sender').value=c.sender;
  if(active&&c.sender&&configs[bank()])el('sms-enable').textContent='راه‌اندازی مجدد دریافت پیامک';
  el('sms-disable').disabled=!configs[bank()]&&!active;
  if(!native())el('sms-enable').disabled=true;
}
async function refreshNative(){
  if(!native()||nativeBusy)return;
  try{
    const r=await NativeBank.call('status');localInfo=r;showNative();
    // Refresh ledger after a native worker has emptied its queue; normal sync protects drafts.
    const candidates=['blu','saman'].filter(b=>r.banks[b]?.candidate).map(b=>b+':'+r.banks[b].candidate).join('|');
    if(candidates&&lastCandidate!==candidates&&!el('sms-open').open)options.onNativeCandidate?.();
    lastCandidate=candidates;
    const signature=JSON.stringify(['blu','saman'].map(b=>[r.banks[b]?.last,r.banks[b]?.pending,r.banks[b]?.events?.[0]?.at]));
    if(signature!==lastNativeImport){if(['blu','saman'].some(b=>['imported','duplicate'].includes(r.banks[b]?.last)))options.onNativeImported?.();lastNativeImport=signature;}
  }catch(e){el('sms-native-status').textContent=e.message;}
}
async function nativeAction(action,extra={}){
  if(nativeBusy)return null;
  nativeBusy=true;el('sms-bank').disabled=true;
  try{const r=await NativeBank.call(action,extra);if(r.banks)localInfo={...localInfo,...r};showNative();return r;}
  catch(e){status(e.message);return null;}
  finally{nativeBusy=false;el('sms-bank').disabled=false;}
}

function updateAccounts(){
  const s=options.getState(),actor=s.settings.activeUser;
  const accounts=s.accounts.filter(a=>!a.archived&&a.type!=='liability'&&[actor,'مشترک'].includes(a.owner));
  for(const [id,empty] of [['sms-account','انتخاب حساب'],['sms-round-account','بدون حساب پس‌انداز']]){
    const select=el(id),old=select.value;
    select.replaceChildren(new Option(empty,''));
    accounts.forEach(a=>select.add(new Option(a.name+' — '+a.owner,a.id)));
    select.value=accounts.some(a=>a.id===old)?old:'';
  }
}
let editing=false;
function showBank(){
  const b=bank(),c=configs[b];
  el('sms-saman-field').hidden=b!=='saman';
  el('sms-round-field').hidden=b!=='blu';
  if(!editing)el('sms-saman-number').value='';
  const eligible=options.getState().accounts.filter(a=>!a.archived&&a.type!=='liability'&&[options.getState().settings.activeUser,'مشترک'].includes(a.owner));
  const suggested=eligible.filter(a=>(b==='blu'?/بلو|blu/i:/سامان|saman/i).test(a.name||''));
  if(!editing)el('sms-account').value=c?.accountId||(suggested.length===1?suggested[0].id:'');
  if(!editing)el('sms-round-account').value=c?.roundAccountId||'';
  el('sms-disable').disabled=!c;
  el('sms-enable').textContent=c?'راه‌اندازی مجدد دریافت پیامک':'فعال‌سازی اتصال پیامک';
  el('sms-active-status').textContent=c?'فعال — '+(options.getState().accounts.find(a=>a.id===c.accountId)?.name||'حساب قبلی'):'هنوز فعال نشده';
  const last=c?.last;
  el('sms-last').textContent=last?(last.result==='review_required'?'نیاز به بررسی احتمال ثبت تکراری: ':'آخرین پیامک ثبت‌شده: ')+money(last.amountRial)+(last.roundRial?' + رند '+money(last.roundRial):'')+' | مانده بانک: '+money(last.balanceRial)+' | '+new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(last.timestamp)):'';
  const account=options.getState().accounts.find(a=>a.id===c?.accountId);
  const diff=last&&account?FinanceCore.balance(account,options.getState().transactions)*10-last.balanceRial:0;
  el('sms-balance-diff').textContent=last&&account?'اختلاف موجودی فعلی دفتر با آخرین مانده بانک: '+money(diff)+(diff?' (ممکن است ثبت‌های بعدی یا گرد کردن ریال مؤثر باشد)':''):'';
  el('sms-preview-result').textContent='';
  showNative();
}
async function request(action,data){
  if(busy)return null;
  busy=true;
  const buttons=['sms-refresh','sms-enable','sms-disable','sms-preview','sms-bank'].map(el);
  buttons.forEach(b=>b.disabled=true);
  try{return await options.call(action,data);}
  catch(error){
    const message=String(error.message||error);
    status(/Unsupported action|نسخه قدیمی/.test(message)?'سرور هنوز قابلیت پیامک بانکی را ندارد. Code.gs جدید باید روی همان Web App منتشر شود.':message);
    return null;
  }finally{busy=false;buttons.forEach(b=>b.disabled=false);el('sms-disable').disabled=!configs[bank()]&&!localInfo.banks?.[bank()]?.active;}
}
async function refresh(){
  updateAccounts();
  const linked=!!FinanceSync.device();
  el('sms-controls').hidden=!linked;
  if(!linked){status('ابتدا اتصال معمول این دستگاه را فعال کنید.');return;}
  await refreshNative();
  showBank();
  if(!navigator.onLine){status('آفلاین هستی؛ تأیید فرستنده و صف ذخیره‌شده روی گوشی در دسترس‌اند.');el('sms-enable').disabled=true;return;}
  status('در حال بررسی اتصال پیامک…');
  const r=await request('smsConfig');
  if(!r)return;
  loaded=true;
  configs=Object.fromEntries(r.banks.map(b=>[b.bank,b.config]));
  showBank();
  status('هر بانک را یک‌بار به حساب مربوط وصل کن؛ کلید اتصال خودکار تنظیم می‌شود.');
}
function bind(ctx){
  // Never mount or bind bank SMS controls in an ordinary browser or installed PWA.
  if(!native()||options)return;
  const template=el('bank-sms-template');if(!template)return;
  template.replaceWith(template.content.cloneNode(true));
  options=ctx;
  {
    el('sms-native-panel').hidden=false;
    el('sms-alerts').addEventListener('click',()=>nativeAction('notifications'));
    el('sms-native-approve').addEventListener('click',async()=>{const b=bank(),sender=localInfo.banks?.[b]?.candidate;if(sender){const r=await nativeAction('approve',{bank:b,sender});if(r)status('فرستنده تأیید شد؛ پیامک‌ها خودکار ارسال می‌شوند.');}});
    el('sms-native-reject').addEventListener('click',async()=>{const b=bank(),sender=localInfo.banks?.[b]?.candidate;if(sender){const r=await nativeAction('reject',{bank:b,sender});if(r)status('فرستنده رد شد.');}});
    el('sms-native-retry').addEventListener('click',async()=>{if(await nativeAction('retry'))status('تلاش ارسال صف آغاز شد.');});
    window.addEventListener('online',()=>{if(el('sms-open').open&&!loaded)refresh();});
    window.addEventListener('nativebankresume',refreshNative);
    window.addEventListener('focus',refreshNative);
    setInterval(()=>{if(!document.hidden&&(el('sms-open').open||!el('delivery-report').hidden||Object.values(localInfo.banks||{}).some(b=>b.pending||b.candidate)))refreshNative();},5000);
    refreshNative();
  }
  for(const id of ['sms-account','sms-round-account','sms-saman-number'])el(id).addEventListener('input',()=>editing=true);
  el('sms-bank').addEventListener('change',()=>{editing=false;el('sms-native-sender').value='';showBank();});
  el('sms-refresh').addEventListener('click',refresh);
  el('sms-open').addEventListener('toggle',()=>{if(el('sms-open').open&&!loaded)refresh();else if(el('sms-open').open){updateAccounts();refreshNative();}});
  el('sms-enable').addEventListener('click',async()=>{
    if(busy||nativeBusy)return;
    const b=bank(),accountId=el('sms-account').value,samanAccount=el('sms-saman-number').value,sender=el('sms-native-sender').value.trim(),roundAccountId=b==='blu'?el('sms-round-account').value:'';
    if(!accountId){status('حساب مقصد را انتخاب کنید.');return;}
    if(!native()){status('برای این قابلیت نسخه نصبی اندروید لازم است.');return;}
    if(b==='saman'&&!/^[0-9]{8,30}$/.test(normalizeDigits(samanAccount).replace(/[\s-]/g,''))){status('شماره کامل حساب سامان روی پیامک را وارد کن.');return;}
    if(roundAccountId===accountId){status('حساب پس‌انداز باید با حساب مبدأ متفاوت باشد.');return;}
    if(sender&&!/^[+0-9A-Za-z]{2,30}$/.test(normalizeDigits(sender).replace(/[\s()-]/g,''))){status('فرستنده پیامک معتبر نیست.');return;}
    if(localInfo.banks?.[b]?.pending||localInfo.banks?.[b]?.candidateCount){status('ابتدا پیامک‌های در صف یا فرستنده منتظر تأیید را بررسی کن.');return;}
    if(configs[b]&&!confirm('اتصال قبلی این بانک با راه‌اندازی مجدد غیرفعال می‌شود. ادامه می‌دهی؟'))return;
    const p=await nativeAction('permission');
    if(!p?.granted){status('مجوز دریافت پیامک فعال نشد؛ دریافت نیتیو انجام نمی‌شود.');return;}
    status('در حال فعال‌سازی اتصال پیامک…');
    const r=await request('smsEnable',{bank:b,accountId,roundAccountId,samanAccount:b==='saman'?samanAccount:''});
    if(!r)return;
    editing=false;configs[b]=r.config;showBank();
    const result=await nativeAction('configure',{bank:b,token:r.token,url:options.getState().settings.syncUrl,sender,samanAccount:b==='saman'?samanAccount:''});
    if(!result){status('اتصال سرور ساخته شد اما ذخیره در اندروید کامل نشد. دوباره راه‌اندازی کن.');return;}
    if(!localInfo.notifications)await nativeAction('notifications');
    status(sender?'دریافت پیامک خودکار فعال شد.':'آماده دریافت؛ پس از اولین پیامک بانکی، فرستنده را فقط یک بار تأیید کن.');
  });
  el('sms-disable').addEventListener('click',async()=>{
    if(busy||nativeBusy)return;
    if(!confirm('ثبت خودکار این بانک متوقف می‌شود. پیامک‌های ارسال‌نشده از صف این گوشی حذف می‌شوند؛ تراکنش‌های قبلی حفظ می‌شوند.'))return;
    const b=bank(),r=await request('smsDisable',{bank:b});
    if(r){configs[b]=null;await nativeAction('disable',{bank:b});showBank();status('اتصال غیرفعال شد.');}
  });
  el('sms-preview').addEventListener('click',async()=>{
    const text=el('sms-text').value;
    if(!text.trim()){status('متن پیامک تراکنش را وارد کنید.');return;}
    if(!/^(?:بلو|بانک سامان)\s*\r?\n/.test(text.trim())||!/(?:موجودی\s*:|مانده\s*:?)[\s۰-۹٠-٩0-9]/.test(text)||!/برداشت|واریز/.test(text)){status('فقط متن کامل پیامک تراکنش با مبلغ و مانده مجاز است.');return;}
    el('sms-preview-result').textContent='';
    const r=await request('smsPreview',{bank:bank(),sms:text});
    if(!r)return;
    const t=r.parsed;
    el('sms-preview-result').textContent=(t.type==='expense'?'برداشت ':'واریز ')+money(t.amountRial)+(t.roundRial?'، پس‌انداز رند '+money(t.roundRial):'')+'، مانده '+money(t.balanceRial)+'، '+new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(t.timestamp));
    status('الگوی پیامک شناخته شد. هیچ تراکنشی ثبت نشد.');
  });

}
window.BankSms={bind};
})();
