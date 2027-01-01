(function(){
'use strict';
const KEY='finance-sync-token',DEVICE='finance-linked-device-v1',PENDING='finance-pending-invite-v1';
const DEFAULT_URL='https://script.google.com/macros/s/AKfycbw_d6iCwn8b5ryd19DL0CRrrHDRdPfcx2gY6ubHO6zg6VzGNX2MBiqVJRnqE8EeWmxv/exec';
let actor='',aiEnabled=false;
const validRole=r=>r==='امیررضا'||r==='سارا';
function device(){try{const d=JSON.parse(localStorage.getItem(DEVICE)||'null');return d&&validRole(d.role)&&validURL(d.url)&&typeof d.token==='string'&&d.token.length>=24?d:null;}catch(e){return null;}}
function token(url){const d=device();if(d&&(!url||d.url===url))return d.token;try{return sessionStorage.getItem(KEY)||'';}catch(e){return '';}}
function setToken(v){if(v!==token()){actor='';aiEnabled=false;}try{if(v)sessionStorage.setItem(KEY,v);else sessionStorage.removeItem(KEY);}catch(e){}}
function rememberDevice(url,secret,role){if(!validURL(url)||!validRole(role)||typeof secret!=='string'||secret.length<24)throw Error('تنظیمات اتصال نامعتبر است.');localStorage.setItem(DEVICE,JSON.stringify({url,token:secret,role}));try{sessionStorage.removeItem(KEY);}catch(e){}actor='';aiEnabled=false;}
function forgetDevice(){try{localStorage.removeItem(DEVICE);localStorage.removeItem(PENDING);sessionStorage.removeItem(KEY);}catch(e){}actor='';aiEnabled=false;}
function randomSecret(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');}
function parseInvite(input){
  try{const u=new URL(input,location.href),p=new URLSearchParams(u.hash.slice(1)),secret=p.get('join'),role=p.get('role'),url=p.get('server')||DEFAULT_URL;
    return u.origin===location.origin&&validRole(role)&&url===DEFAULT_URL&&/^[a-f0-9]{64}$/.test(secret||'')?{secret,role,url}:null;
  }catch(e){return null;}
}
function captureInvite(){
  const invite=parseInvite(location.href);
  if(invite){try{const old=pendingInvite();localStorage.setItem(PENDING,JSON.stringify({...invite,deviceToken:old&&old.secret===invite.secret?old.deviceToken:randomSecret()}));history.replaceState(null,'',location.pathname+location.search);}catch(e){}}
  return pendingInvite();
}
function pendingInvite(){try{const p=JSON.parse(localStorage.getItem(PENDING)||'null');return p&&validRole(p.role)&&validURL(p.url)&&/^[a-f0-9]{64}$/.test(p.secret||'')&&/^[a-f0-9]{64}$/.test(p.deviceToken||'')?p:null;}catch(e){return null;}}
function acceptInvite(input){const i=parseInvite(input);if(!i)throw Error('لینک خصوصی معتبر نیست.');const old=pendingInvite();localStorage.setItem(PENDING,JSON.stringify({...i,deviceToken:old&&old.secret===i.secret?old.deviceToken:randomSecret()}));return pendingInvite();}
function inviteLink(invite,role,url){const u=new URL(location.pathname,location.origin);u.search='';u.hash=new URLSearchParams({join:invite,role,server:url}).toString();return u.href;}
function currentActor(){return actor;}
function aiAvailable(){return aiEnabled;}
function validURL(v){try{const u=new URL(v);return u.protocol==='https:'&&u.hostname==='script.google.com'&&/^\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(u.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password;}catch(e){return false;}}
function create(opts){
  let busy=false;
  const C=FinanceCore;
  async function api(url, secret, action, extra={}, expectedRole){
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),20000);
    try{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,token:secret,...extra}),signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'follow'});
      const result=await res.json();
      if(result.protocol!==3)throw Error('نسخه قدیمی سرور؛ Code.gs جدید را دوباره Deploy کنید.');
      if(!result.ok){if(result.conflict){const e=Error('نسخه داده روی سرور تغییر کرده؛ دوباره تلاش کنید.');e.conflict=true;throw e;}throw Error(result.error||'پاسخ نامعتبر');}
      if(result.actor){const d=device(), expected=expectedRole||d?.role||(opts.getState().settings.onboarded?opts.getState().settings.activeUser:'');if(expected&&result.actor!==expected)throw Error('لینک اتصال برای نقش دیگری است.');actor=result.actor;opts.actor?.(actor);if('aiEnabled' in result)aiEnabled=!!result.aiEnabled;}
      return result;
    }finally{clearTimeout(timer);}
  }
  const install=(s,data,revision,syncedAt)=>{
    for(const k of C.KEYS)s[k]=data[k]||[];
    s.syncMeta={revision,base:C.snapshot(data)};
    s.isSampleData=false;s.settings.lastSyncedAt=syncedAt||new Date().toISOString();
    opts.save();opts.render();
  };
  async function call(action,extra={}){
    const url=opts.getState().settings.syncUrl||'',secret=token(url);
    if(!validURL(url)||secret.length<24)throw Error('ابتدا با رمز اختصاصی وارد شوید.');
    return api(url,secret,action,extra);
  }
  async function pair(role){
    const p=pendingInvite();if(!p||p.role!==role)throw Error('لینک راه‌اندازی با نقش انتخابی مطابقت ندارد.');
    // The incoming invitation is sent only to the verified Apps Script HTTPS endpoint.
    const result=await api(p.url,'','redeemInvite',{invite:p.secret,role,deviceToken:p.deviceToken});
    if(!result.deviceLinked||result.actor!==role)throw Error('اتصال دستگاه تأیید نشد.');
    rememberDevice(p.url,p.deviceToken,role);actor=role;
    try{localStorage.removeItem(PENDING);}catch(e){}
    return result;
  }
  async function connect(role, url, code, deviceToken){
    if(device())throw Error('این دستگاه قبلاً متصل شده.');
    if(!validRole(role)||!validURL(url))throw Error('نقش یا آدرس سرور درست نیست.');
    const result=await api(url,'','connectWithCode',{role,code,deviceToken},role);
    if(!result.deviceLinked||result.actor!==role)throw Error('اتصال دستگاه تأیید نشد.');
    rememberDevice(url,deviceToken,role);
    localStorage.removeItem(PENDING);
  }
  async function login(){
    try{await call('login');opts.status('idle');opts.toast('ورود امن به حساب '+actor+' انجام شد.','success');opts.render();return true;}
    catch(e){actor='';opts.actor?.('');opts.status('error');opts.toast('ورود انجام نشد: '+e.message,'error');return false;}
  }
  function logout(){forgetDevice();opts.actor?.('');opts.status('idle');opts.render();}
  async function sync(testOnly=false,automatic=false){
    if(busy)return;
    const s=opts.getState(),url=s.settings.syncUrl||'',secret=token(url);
    if(!validURL(url)||secret.length<24){const msg='ابتدا دستگاه را با کد اتصال فعال کنید.';opts.status('error',msg);if(!automatic)opts.toast(msg,'error');return;}
    busy=true;opts.status('busy');
    const buttonState=disabled=>{for(const id of ['quick-sync-btn','push-sync-btn','pull-sync-btn','test-sync-btn']){const el=document.getElementById(id);if(el)el.disabled=disabled;}};
    buttonState(true);
    const notice=(status,msg)=>{if(status==='error'&&/Unauthorized/i.test(msg))msg='اتصال دستگاه معتبر نیست. اطلاعات را پاک نکنید؛ دستگاه را دوباره با کد اتصال فعال کنید.';else if(status==='error'&&/fetch|network|abort|load failed/i.test(msg))msg='دسترسی به گوگل برقرار نشد. اتصال اینترنت را بررسی کنید؛ ثبت‌ها همچنان روی دستگاه محفوظ‌اند.';opts.status(status,msg);if(!automatic)opts.toast(msg,status==='ok'?'success':'error');};
    try{
      if(testOnly){await api(url,secret,'login');notice('ok','ورود امن به حساب '+actor+' موفق بود؛ داده‌ای ارسال نشده است.');opts.render();return;}
      const remote=await api(url,secret,'read'), data=C.validate(remote.data);

      if(opts.getState()!==s||s.settings.syncUrl!==url||token(url)!==secret){notice('error','تنظیمات تغییر کرده‌اند. دوباره تلاش کنید.');return;}
      const local=C.validate(C.snapshot(s)), empty=C.KEYS.every(k=>data[k].length===0);
      if(s.isSampleData){
        if(automatic&&s.settings.replaceSampleOnConnect===true){s.settings.replaceSampleOnConnect=false;install(s,C.withoutSampleData(data),remote.revision,remote.syncedAt);notice('ok','اطلاعات مشترک دریافت شد.');return;}
        if(empty){notice('error','برای شروع همگام‌سازی، ابتدا داده‌های نمونه را پاک کنید و اطلاعات واقعی وارد کنید.');return;}
        if(automatic){notice('error','داده‌های نمونه هنوز فعال هستند. برای دریافت اطلاعات واقعی یک بار همگام‌سازی دستی را انتخاب کنید.');return;}
        opts.status('idle');
        opts.confirm('دریافت داده مشترک','داده‌های نمونه محلی با اطلاعات مشترک جایگزین می‌شوند؛ هیچ داده‌ای به سرور ارسال نخواهد شد.',()=>{
          if(opts.getState()===s&&s.settings.syncUrl===url&&token(url)===secret){install(s,C.withoutSampleData(data),remote.revision,remote.syncedAt);notice('ok','اطلاعات مشترک دریافت شد.');}
        });return;
      }
      const base=s.syncMeta?.base||C.snapshot({}), normalizedBase=C.normalize(base);
      const clean = snapshot => C.withoutSampleData(snapshot, [local, data, normalizedBase]);
      const merged=C.merge(clean(normalizedBase),clean(local),clean(data));
      if(merged.conflicts.length){
        const count=merged.conflicts.length;
        const el=document.getElementById('sync-conflicts');
        if(el)el.textContent=count.toLocaleString('fa-IR')+' تغییر هم‌زمان روی ردیف‌های مشترک وجود دارد. برای جلوگیری از از دست رفتن اطلاعات، ارسال متوقف شد. از هر دستگاه JSON بگیرید و تغییرات متداخل را بررسی کنید.';
        notice('conflict','تعارض در '+count.toLocaleString('fa-IR')+' ردیف؛ هیچ داده‌ای بازنویسی نشد.');return;
      }
      const apply=async()=>{
        try{
          if(opts.getState()!==s||s.settings.syncUrl!==url||token(url)!==secret||!C.eq(local,C.normalize(C.snapshot(s))))throw Error('داده‌های محلی در حال تغییر است؛ دوباره همگام‌سازی کنید.');
          opts.prepare?.(merged.data);
          const next=C.validate(merged.data);
          if(next.receipts.length&&window.FinanceReceipts){
            const before=new Map(data.receipts.map(r=>[r.id,r.sha256]));
            for(const r of next.receipts)if(before.get(r.id)!==r.sha256){
              const blob=await FinanceReceipts.getBlob(r.id);
              if(!blob)throw Error('فایل رسید '+r.name+' روی این دستگاه موجود نیست.');
              const base64=await FinanceReceipts.toBase64(blob);
              await api(url,secret,'receiptUpload',{id:r.id,sha256:r.sha256,base64});
            }
          }
          if(token(url)!==secret)throw Error('اتصال دستگاه تغییر کرده است.');
          const saved=C.eq(next,data)?remote:await api(url,secret,'commit',{baseRevision:remote.revision,data:next});
          const confirmed=C.validate(saved.data);
          if(opts.getState()!==s||s.settings.syncUrl!==url||token(url)!==secret){notice('error','داده روی سرور ذخیره شد؛ تنظیمات دستگاه تغییر کرده است. دوباره دریافت کنید.');return;}
          const current=C.validate(C.snapshot(s)), late=C.merge(clean(local),clean(current),confirmed);
          if(late.conflicts.length){s.syncMeta={revision:saved.revision,base:C.snapshot(confirmed)};opts.save();notice('conflict','سرور ذخیره شد اما تغییر جدید دستگاه نیاز به بررسی دارد.');return;}
          install(s,late.data,saved.revision,saved.syncedAt);
          // Base is the acknowledged server snapshot, not unsent edits during network I/O.
          s.syncMeta.base=C.snapshot(confirmed);opts.save();
          const el=document.getElementById('sync-conflicts');if(el)el.textContent='';
          notice('ok','اطلاعات بدون بازنویسی ناسازگار همگام شد.');
        }catch(e){notice(e.conflict?'conflict':'error',e.message);}
      };
      if(!s.syncMeta&&!empty&&!C.KEYS.every(k=>local[k].length===0)){
        if(automatic){await apply();return;}
        opts.status('idle');opts.confirm('اتصال اولیه دو پایگاه','داده‌های محلی و مشترک با شناسه یکتا ادغام می‌شوند. نسخه پشتیبان محلی بگیرید؛ در صورت اختلاف، ارسال متوقف می‌شود.',()=>{if(!busy){busy=true;buttonState(true);opts.status('busy');apply().finally(()=>{busy=false;buttonState(false);});}});
      }else await apply();
    }catch(e){notice(e.conflict?'conflict':'error','همگام‌سازی انجام نشد: '+e.message);}
    finally{busy=false;buttonState(false);}
  }
  return {sync,call,login,logout,pair,connect,isBusy:()=>busy};
}
window.FinanceSync={create,token,setToken,validURL,currentActor,aiAvailable,device,rememberDevice,forgetDevice,randomSecret,parseInvite,captureInvite,pendingInvite,acceptInvite,inviteLink,DEFAULT_URL};
})();
