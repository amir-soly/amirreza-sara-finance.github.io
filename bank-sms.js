(function(){
'use strict';
let options,loaded=false,busy=false;
const banks={blu:'بلو',saman:'بانک سامان'};
const el=id=>document.getElementById(id);
function bank(){return el('sms-bank').value;}
function status(text){el('sms-status').textContent=text;}
function money(value){return new Intl.NumberFormat('fa-IR').format(value)+' ریال';}
let configs={};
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
function showBank(){
  const b=bank(),c=configs[b];
  el('sms-saman-field').hidden=b!=='saman';
  el('sms-round-field').hidden=b!=='blu';
  el('sms-saman-number').value='';
  el('sms-account').value=c?.accountId||'';
  el('sms-round-account').value=c?.roundAccountId||'';
  el('sms-key-panel').hidden=true;
  el('sms-key').value='';
  el('sms-disable').disabled=!c;
  el('sms-enable').textContent=c?'ایجاد کلید جدید و جایگزینی اتصال':'فعال‌سازی اتصال پیامک';
  el('sms-active-status').textContent=c?'فعال — '+(options.getState().accounts.find(a=>a.id===c.accountId)?.name||'حساب قبلی'):'هنوز فعال نشده';
  const last=c?.last;
  el('sms-last').textContent=last?(last.result==='review_required'?'نیاز به بررسی احتمال ثبت تکراری: ':'آخرین پیامک ثبت‌شده: ')+money(last.amountRial)+(last.roundRial?' + رند '+money(last.roundRial):'')+' | مانده بانک: '+money(last.balanceRial)+' | '+new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(last.timestamp)):'';
  const account=options.getState().accounts.find(a=>a.id===c?.accountId);
  const diff=last&&account?FinanceCore.balance(account,options.getState().transactions)*10-last.balanceRial:0;
  el('sms-balance-diff').textContent=last&&account?'اختلاف موجودی فعلی دفتر با آخرین مانده بانک: '+money(diff)+(diff?' (ممکن است ثبت‌های بعدی یا گرد کردن ریال مؤثر باشد)':''):'';
  el('sms-preview-result').textContent='';
}
async function request(action,data){
  if(busy)return null;
  busy=true;
  const buttons=['sms-refresh','sms-enable','sms-disable','sms-preview'].map(el);
  buttons.forEach(b=>b.disabled=true);
  try{return await options.call(action,data);}
  catch(error){
    const message=String(error.message||error);
    status(/Unsupported action|نسخه قدیمی/.test(message)?'سرور هنوز قابلیت پیامک بانکی را ندارد. Code.gs جدید باید روی همان Web App منتشر شود.':message);
    return null;
  }finally{busy=false;buttons.forEach(b=>b.disabled=false);el('sms-disable').disabled=!configs[bank()];}
}
async function refresh(){
  updateAccounts();
  const linked=!!FinanceSync.device();
  el('sms-controls').hidden=!linked;
  if(!linked){status('ابتدا اتصال معمول این دستگاه را فعال کنید.');return;}
  status('در حال بررسی اتصال پیامک…');
  const r=await request('smsConfig');
  if(!r)return;
  loaded=true;
  configs=Object.fromEntries(r.banks.map(b=>[b.bank,b.config]));
  showBank();
  status('هر بانک را فقط یک بار به حساب مربوط وصل کنید.');
}
function bind(ctx){
  options=ctx;
  el('sms-bank').addEventListener('change',showBank);
  el('sms-refresh').addEventListener('click',refresh);
  el('sms-open').addEventListener('toggle',()=>{if(el('sms-open').open&&!loaded)refresh();else if(el('sms-open').open)updateAccounts();});
  el('sms-enable').addEventListener('click',async()=>{
    const b=bank(),accountId=el('sms-account').value;
    if(!accountId){status('حساب مقصد را انتخاب کنید.');return;}
    if(configs[b]&&!confirm('کلید قبلی این بانک غیرفعال می‌شود. کلید تازه ایجاد شود؟'))return;
    status('در حال ایجاد کلید اختصاصی ثبت پیامک…');
    const r=await request('smsEnable',{bank:b,accountId,roundAccountId:b==='blu'?el('sms-round-account').value:'',samanAccount:b==='saman'?el('sms-saman-number').value:''});
    if(!r)return;
    configs[b]=r.config;showBank();
    el('sms-endpoint').value=options.getState().settings.syncUrl;
    el('sms-key').value=r.token;
    el('sms-key-panel').hidden=false;
    status('اتصال آماده است. کلید را فقط در اتوماسیون گوشی خود وارد کنید.');
  });
  el('sms-disable').addEventListener('click',async()=>{
    if(!confirm('ثبت خودکار پیامک‌های این بانک متوقف شود؟ تراکنش‌های قبلی حفظ می‌شوند.'))return;
    const b=bank(),r=await request('smsDisable',{bank:b});
    if(r){configs[b]=null;showBank();status('اتصال غیرفعال شد.');}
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
  for(const [button,field] of [['sms-copy-url','sms-endpoint'],['sms-copy-key','sms-key']]){
    el(button).addEventListener('click',async()=>{try{await navigator.clipboard.writeText(el(field).value);status('کپی شد.');}catch(e){el(field).select();status('متن انتخاب شد؛ آن را کپی کنید.');}});
  }
}
window.BankSms={bind};
})();
