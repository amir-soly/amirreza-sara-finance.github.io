(function(){
'use strict';
const B=BankLedger,C=FinanceCore,call=NativeBank.call;
let launch=()=>{},resume=()=>{};
function bind({state,api,stateSave,sync,busy}){
  if(!NativeBank.wrapped)return;
  const el=id=>document.getElementById(id),entry=el('bank-start');
  entry.hidden=false;
  const badge=()=>{entry.title=entry.textContent;entry.setAttribute?.('aria-label',entry.textContent);entry.classList?.toggle('attention',/بررسی|صف|تأیید|پاسخ/.test(entry.textContent));};if(typeof MutationObserver!=='undefined'){badge();new MutationObserver(badge).observe(entry,{childList:true});}
  if(!NativeBank.available){entry.style.fontSize="12px";entry.style.width="auto";entry.textContent='برای پیامک، Android System WebView را به‌روز کن';return;}
  const box=document.createElement('dialog');box.id='bank-guide';box.dir='rtl';
  box.innerHTML=`<header><strong>پیامک و یادآوری</strong><button class="btn btn-sm" id="bg-close">بستن</button></header>
    <section><div id="bg-health"></div>
    <p id="bg-intro">برای ثبت خودکار پیامک‌های جدید بلو و سامان، یک بار دسترسی بده و فرستنده و حساب پیشنهادی را تأیید کن. تا قبل از تأیید، اطلاعات تراکنش روی گوشی می‌ماند. با فعال‌سازی، یادآوری روزانه و تشخیص انتقال هم روشن می‌شوند.</p>
    <button class="btn btn-primary" id="bg-start">فعال‌سازی پیامک و اعلان</button>
    <button class="btn btn-sm" id="bg-fix" hidden>مجوزهای اندروید</button>
    <button class="btn btn-sm" id="bg-retry" hidden>ارسال دوباره</button>
    <button class="btn btn-sm" id="bg-test">تست اعلان</button>
    <label><input type="checkbox" id="bg-daily"> یادآوری خرج‌ها حوالی ۱۰، ۱۶ و ۲۱</label>
    <label><input type="checkbox" id="bg-pair"> تشخیص خودکار انتقال بین دو بانک برای پیامک‌های جدید</label>
    <small>مبلغ برابر و تنها یک تطبیق تا ۹۰ ثانیه. ممکن است دو تراکنش مستقل باشند. از جزئیات انتقال می‌توانی جداشان کنی.</small>
    <div id="bg-candidates"></div>
    </section>
    <section><strong>پیدا کردن تراکنش‌های جاافتاده</strong>
    <label>از تاریخ شمسی<input id="bg-date" class="input" dir="ltr" placeholder="۱۴۰۵/۱۰/۰۱"></label>
    <button id="bg-scan" class="btn">بررسی با اجازه من</button>
    <div id="bg-map"></div><div id="bg-preview"></div></section>
    <footer><p id="bg-out" role="status"></p><button class="btn btn-primary" id="bg-commit" hidden>تأیید و ثبت انتخاب‌ها</button></footer>`;
  document.body.append(box);
  const $=s=>el('bg-'+s),msg=s=>$('out').textContent=s;
  const actor=()=>state().settings.activeUser, key=()=> 'bank-guide-v13-'+actor();
  let lastRepair=0,running=false,info={},configs={},items=[],picks=[],owner='',generation=0;
  const button=(label,fn)=>{const b=document.createElement('button');b.className='btn btn-sm';b.textContent=label;b.onclick=()=>run(fn);return b};
  const para=(node,text)=>{const p=document.createElement('p');p.textContent=text;node.append(p)};
  function reset(){
    generation++;picks=[];items=[];$('preview').replaceChildren();$('commit').hidden=true;
  }
  function clear(){reset();$('map').replaceChildren();}
  async function run(fn){
    if(running)return;
    running=true;box.setAttribute('aria-busy','true');
    for(const s of box.querySelectorAll('button,input,select'))s.inert=true;
    try{await fn();}
    catch(e){msg(/fetch|network|abort/i.test(e.message)?'اتصال به شیت برقرار نشد. بعد از اتصال دوباره امتحان کن.':String(e.message));}
    finally{running=false;box.removeAttribute('aria-busy');for(const s of box.querySelectorAll('button,input,select'))s.inert=false;}
  }
  function linked(){
    if(!FinanceSync.device()||actor()!==owner)throw Error('برای مقایسه با شیت، اول همین نقش را به شیت وصل کن.');
    if(!navigator.onLine)throw Error('برای جلوگیری از تکرار، مقایسه و ثبت پس از اتصال اینترنت انجام می‌شود.');
  }
  async function health(){
    info=await call('status');
    const note=info.notifications&&info.dailyAllowed;
    const hints=[];
    if(info.permission&&!Object.values(info.banks).some(c=>c.active))hints.push('هنوز بانکی متصل نیست');
    if(!FinanceSync.device())hints.push('دستگاه به شیت وصل نیست');
    if(!info.permission)hints.push('مجوز دریافت پیامک خاموش است');
    if(!note)hints.push('اعلان برنامه یا یکی از کانال‌ها بسته است');
    if(info.backgroundRestricted)hints.push('اندروید اجرای پس‌زمینه را محدود کرده است');
    if(!navigator.onLine)hints.push('آفلاین • ارسال بعد از اتصال');
    $('fix').hidden=!!info.permission&&note&&!info.backgroundRestricted&&!!info.history;
    $('daily').checked=!!info.daily;
    $('pair').checked=!!state().settings.bankPairSince?.[actor()];
    const holder=$('candidates');holder.replaceChildren();let pending=0;
    for(const [bank,c] of Object.entries(info.banks)){
      pending+=c.pending||0;
      const err={auth:'اتصال منقضی شده، فرستنده و حساب را دوباره تأیید کن',sender_changed:'فرستنده متفاوت است، شماره را بررسی کن',retry:'تلاش مجدد در صف',format:'قالب پیامک ناشناخته است',queue_full:'صف پر است',expired:'برای این تراکنش از مرور سوابق استفاده کن',rejected:'رد شد، حساب و تاریخ را بررسی کن'};
      if(c.active)para(holder,B.title[bank]+' • '+(err[c.last]||(c.sender?'فرستنده تأیید شده':'منتظر فرستنده'))+' • '+(c.pending||0).toLocaleString('fa-IR')+' در صف');
      if(c.candidate)holder.append(button('تأیید '+B.title[bank]+' '+c.candidate,async()=>{await call('approve',{bank,sender:c.candidate});await health();msg('فرستنده تأیید شد.');}));
    }
    $('retry').hidden=!pending;
    $('health').textContent=hints.join(' • ')||'مجوز دریافت و اعلان فعال است';
    entry.textContent='پیامک و یادآوری'+(pending?' · '+pending.toLocaleString('fa-IR')+' در صف':hints.length?' · بررسی':'');
    $('start').textContent=info.permission&&note?'بررسی اتصال و دریافت خودکار':'فعال‌سازی پیامک و اعلان';
  }
  async function notify(){
    if(!info.dailyAllowed||!info.notifications)await call('notifications');
    await health();
    const n=await call('testNotice');
    msg(n.sent?'اعلان آزمایشی ارسال شد.':'نمایش اعلان بسته است. مجوزها را بررسی کن.');
    return n.sent;
  }
  async function fetchConfig(){
    linked();const r=await api('smsConfig');
    configs=Object.fromEntries(r.banks.map(x=>[x.bank,x.config]));
  }
  function showRows(rows,from,unsupported=0){
    clear();const map=$('map'),groups=new Map(),selected=new Map();
    for(const m of rows)groups.set(B.group(m),m);
    if(!groups.size){msg(unsupported?'پیام تراکنش یافت شد ولی قالب آن پشتیبانی نمی‌شود.':'در این بازه پیامک بانکی قابل تشخیص پیدا نشد.');return;}
    para(map,'شماره فرستنده را با پیامک رسمی بانک تطبیق بده. فقط حساب‌های انتخابی بررسی می‌شوند.');
    const accounts=state().accounts.filter(a=>B.eligible(a,owner));
    for(const [k,m] of groups){
      const label=document.createElement('label'),select=document.createElement('select');
      label.textContent=B.title[m.bank]+' · '+m.sender+(m.account?' · حساب …'+m.account.slice(-4):'');
      select.className='select';select.add(new Option('انتخاب حساب یا صرف‌نظر',''));
      for(const a of accounts)select.add(new Option(a.name+' • '+a.owner,a.id));
      const possible=accounts.filter(a=>(m.bank==='blu'?/بلو|blu/i:/سامان|saman/i).test(a.name));
      const unique=[...groups.values()].filter(x=>x.bank===m.bank).length===1;
      const guessed=configs[m.bank]?.accountId||(possible.length===1?possible[0].id:'');
      if(unique&&accounts.some(a=>a.id===guessed))select.value=guessed;
      label.append(select);map.append(label);selected.set(k,select);
      select.onchange=()=>{reset();msg('برای حساب جدید دوباره مقایسه کن.');};
    }
    function mapping(){
      const choices=new Map(),used=new Set();
      for(const [k,s] of selected)if(s.value){
        const b=groups.get(k).bank;
        if(used.has(b)||used.has(s.value))throw Error('برای هر بانک یک فرستنده و یک حساب مجزا انتخاب کن.');
        used.add(b);used.add(s.value);choices.set(k,{id:s.value,savings:configs[b]?.roundAccountId||''});
      }
      if(!choices.size)throw Error('حساب مربوط به بانک را انتخاب کن.');
      return choices;
    }
    const compare=async()=>{
      reset();linked();mapping();const rev=generation;
      msg('در حال تطبیق با شیت و ثبت‌های دستی…');
      await fetchConfig();
      const data=(await api('read')).data;
      items=await B.prepare(rows,mapping(),owner,from);
      if(rev!==generation||!box.open)return;
      const proposals=options(data);picks=[];
      for(const c of proposals){
        const t=c.txs[0],label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';label.append(check);
        const name=id=>state().accounts.find(a=>a.id===id)?.name||'';
        const total=c.txs.reduce((n,x)=>n+Math.abs(x.amountToman),0);
        const tail=c.txs.length===2?' • شامل رند '+Math.abs(c.txs[1].amountToman).toLocaleString('fa-IR'):'';
        label.append(document.createTextNode(t.description+' · '+name(t.accountId)+(t.toAccountId?' ← '+name(t.toAccountId):'')+' · '+total.toLocaleString('fa-IR')+' تومان'+tail+' · '+C.jalaliInput(t.date)+' '+c.parts[0].time));
        $('preview').append(label);picks.push({key:c.key,check});
      }
      if(picks.length){
        $('preview').prepend(button('انتخاب یا لغو همه',()=>{const next=picks.some(p=>!p.check.checked);picks.forEach(p=>p.check.checked=next);}));
        $('commit').hidden=false;
      }
      const excluded=items.length-proposals.reduce((v,p)=>v+p.parts.length,0);
      msg(picks.length.toLocaleString('fa-IR')+' پیشنهاد • '+excluded.toLocaleString('fa-IR')+' تکراری، مشابه یا خارج از تاریخ افتتاح'+(unsupported?' • '+unsupported+' قالب ناشناخته':''));
    };
    map.append(button('مقایسه با تراکنش‌ها',compare));
    map.append(button('تأیید فرستنده و اتصال برای پیامک‌های بعدی',async()=>{
      linked();const picked=mapping();
      if(!info.permission&&!(await call('permission')).granted)throw Error('مجوز دریافت پیامک فعال نشد.');
      await health();await fetchConfig();
      const tasks=[];
      for(const [k,v] of picked){
        const m=groups.get(k),b=m.bank,c=info.banks[b];
        if(c.pending||c.candidateCount)throw Error('ابتدا پیام‌های در صف یا فرستنده منتظر تأیید را بررسی کن.');
        if(m.bank==='saman'&&!/^\d{8,30}$/.test(m.account))throw Error('شماره حساب معتبر نیست.');
        tasks.push({m,v});
      }
      const names=tasks.map(({m,v})=>B.title[m.bank]+' '+m.sender+' ← '+state().accounts.find(a=>a.id===v.id)?.name);
      if(!confirm(names.join('\n')+'\nفقط فرستنده رسمی بانک را تأیید کن. اتصال قبلی همین بانک و نقش جایگزین می‌شود. پیامک‌های گذشته جداگانه به تأیید نیاز دارند. ادامه؟'))return;
      for(const {m,v} of tasks){
        const r=await api('smsEnable',{bank:m.bank,accountId:v.id,samanAccount:m.account,roundAccountId:v.savings});
        await call('configure',{bank:m.bank,url:state().settings.syncUrl,token:r.token,sender:m.sender,samanAccount:m.account});
        configs[m.bank]=r.config;
      }
      await health();await compare();msg('اتصال فعال شد. '+$('out').textContent);
    }));
    msg('حساب و شماره فرستنده را بررسی کن. هنوز چیزی ثبت نشده است.');
  }
  function options(remote){
    const local=new Set(B.plan(items,state()).map(p=>p.key));
    return B.plan(items,remote).filter(p=>local.has(p.key));
  }
  $('commit').onclick=()=>run(async()=>{
    linked();const selected=picks.filter(p=>p.check.checked);
    if(!selected.length)throw Error('موارد دلخواهت را انتخاب کن.');
    if(!confirm('ثبت '+selected.length.toLocaleString('fa-IR')+' مورد انتخاب‌شده در شیت مشترک؟'))return;
    msg('بررسی نهایی و ثبت…');
    const r=await api('read'),valid=new Map(options(r.data).map(p=>[p.key,p]));
    const chosen=selected.map(p=>valid.get(p.key));
    if(chosen.some(p=>!p)){reset();throw Error('تراکنش‌ها تغییر کرده‌اند. دوباره مقایسه کن.');}
    linked();
    const data=B.append(r.data,chosen,new Date().toISOString());
    try{await api('commit',{baseRevision:r.revision,data});}
    catch(e){reset();sync(100);throw Error('تأیید ثبت از شیت نرسید. برای جلوگیری از تکرار دوباره مقایسه کن.');}
    clear();msg('ثبت شد. در حال به‌روزرسانی فهرست…');sync(50);
  });
  $('date').oninput=clear;
  $('scan').onclick=()=>run(async()=>{
    const value=$('date').value.replace(/^([۰-۹0-9]{4})([۰-۹0-9]{2})([۰-۹0-9]{2})$/,'$1/$2/$3');
    const date=C.parseJalaliInput(value);
    if(!date||date>C.today())throw Error('یک تاریخ شمسی معتبر تا امروز وارد کن.');
    clear();msg('در حال مرور روی گوشی…');
    const r=await call('history',{date,label:C.jalaliInput(date)});
    if(box.open)showRows(r.rows,date,r.unsupported);
  });
  function pair(on){const s=state().settings;s.bankPairSince||={};s.bankPairSince[actor()]=on?Date.now():0;
    if(!stateSave())throw Error('تنظیم انتقال ذخیره نشد.');}
  $('pair').onchange=()=>run(()=>pair($('pair').checked));
  $('daily').onchange=()=>run(async()=>{const active=$('daily').checked;if(active&&!await notify())return;
    await call('daily',{active});localStorage.setItem('bank-daily',String(active));await health();});
  $('test').onclick=()=>run(notify);
  $('fix').onclick=()=>run(()=>call('settings'));
  $('retry').onclick=()=>run(async()=>{await call('retry');msg('ارسال مجدد در صف قرار گرفت.');});
  $('start').onclick=()=>run(async()=>{
    msg('در حال بررسی مجوزها…');
    const first=!localStorage.getItem('bank-accepted-'+owner);
    if(await notify()&&first&&localStorage.getItem('bank-daily')===null)await call('daily',{active:true});
    if(!info.permission&&!(await call('permission')).granted){await health();msg('اندروید اجازه دریافت نداد. مجوز پیامک یا محدودیت نصب را بررسی کن.');return;}
    await call('discover',{active:true});
    if(first){if(state().settings.bankPairSince?.[actor()]===undefined)pair(true);localStorage.setItem('bank-accepted-'+owner,'1');}
    await health();if(Object.values(info.banks).some(c=>c.pending))await call('retry');
    msg('آماده دریافت. برای شناسایی فوری بانک‌ها از تاریخ دلخواه بررسی کن یا منتظر اولین پیامک بمان.');
    if(FinanceSync.device()&&navigator.onLine){
      await fetchConfig();
      for(const b of Object.keys(info.banks))if(info.banks[b].active&&!configs[b])msg('اتصال '+B.title[b]+' در شیت فعال نیست. از روی پیامک دوباره تأییدش کن.');
    }
  });
  $('close').onclick=()=>box.close();
  box.oncancel=e=>{if(running)e.preventDefault()};
  box.onclose=()=>{clear();$('candidates').replaceChildren();configs={};info={};msg('');};
  launch=()=>{
    if(box.open||busy())return;
    owner=actor();box.showModal();localStorage.setItem(key(),'seen');
    run(async()=>{
      await health();const r=await call('suggestions');
      if(r.rows?.length)showRows(r.rows,'');
      if(r.active){
        $('candidates').append(button('توقف شناسایی بانک‌های جدید',async()=>{await call('discover',{active:false});clear();await health();msg('شناسایی بانک جدید متوقف شد. اتصال بانک‌های تأییدشده تغییری نکرد.');}));
      }
    });
  };
  entry.onclick=launch;
  resume=()=>{
    if(box.open){if(!running)run(health);return;}
    if(!state().settings.onboarded||busy()||document.hidden)return;
    call('status').then(s=>{
      if(!s.banks)return;
      if(s.permission&&Object.values(s.banks).some(c=>c.pending)&&navigator.onLine&&Date.now()-lastRepair>60000){
        lastRepair=Date.now();call('retry').catch(()=>{entry.textContent='ارسال پیامک معطل است • بررسی';});
      }
      if(!s.permission||!s.notifications||s.backgroundRestricted||Object.values(s.banks).some(c=>c.candidate||['auth','retry','sender_changed'].includes(c.last)))entry.textContent='پیامک و یادآوری · بررسی';
      if(!localStorage.getItem(key())&&s.dailyAllowed!==undefined)launch();
      else if(s.suggested)entry.textContent='تأیید فرستنده جدید بانک';
    }).catch(()=>entry.textContent='اتصال اندروید پاسخ نداد • تلاش مجدد');
  };
  window.addEventListener('online',()=>{if(el('launch-cover').hidden)resume();});
  window.addEventListener('nativebankresume',()=>{if(el('launch-cover').hidden)resume();});
}
window.BankAssistant={bind,open:()=>launch(),resume:()=>resume()};
})();
