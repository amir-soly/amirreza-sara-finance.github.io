(function(){
'use strict';
function bind({getState,call}){
  if(window.NativeBank?.wrapped||!(/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)))return;
  const host=document.getElementById('apple-connector');
  host.hidden=false;host.className='card';
  host.innerHTML=`<details class="sync-details"><summary>ثبت بانکی با میان‌بر آیفون</summary>
    <p>هر بانک یک اتصال برای هر نقش دارد. فعال‌سازی، اتصال قبلی همان بانک و نقش را جایگزین می‌کند. اتصال همسرت تغییر نمی‌کند.</p>
    <label>بانک<select class="select" id="ios-bank"><option value="blu">بلو</option><option value="saman">سامان</option></select></label>
    <label>حساب<select id="ios-account" class="select"></select></label>
    <label id="ios-saman" hidden>شماره حساب روی پیامک سامان<input class="input" dir="ltr" inputmode="numeric" autocomplete="off"></label>
    <label id="ios-round">مقصد پس‌انداز رند بلو (اختیاری)<select class="select"></select></label>
    <p class="form-hint">متن پیامک‌های مطابق فیلتر از میان‌بر به اسکریپت گوگل خودتان ارسال می‌شود. فقط فرستنده رسمی بانک را انتخاب کن. رمز، پیام ورود و پیام شخصی را ارسال نکن.</p>
    <button class="btn btn-primary" id="ios-create">ساخت اتصال</button> <button class="btn" id="ios-stop">قطع اتصال</button>
    <p role="status" id="ios-result"></p>
    <div hidden id="ios-data"><p>کلید را فقط همین بار می‌بینی. آن را در میان‌بر شخصی خودت نگه دار و میان‌بر را به اشتراک نگذار.</p>
    <button class="btn" id="ios-url">کپی آدرس</button> <button class="btn" id="ios-token">کپی کلید</button> <button class="btn" id="ios-done">تمام شد</button></div>
    <ol><li>در Shortcuts وارد Automation ← Message شو و فرستنده بانک را انتخاب کن. در Message Contains عبارت «<b id="ios-match">موجودی:</b>» را بنویس و Run Immediately را انتخاب کن.</li>
    <li>با If فقط پیام‌های واریز یا برداشت بدون رمز یا کد ورود را عبور بده. در Get Contents of URL آدرس را بچسبان، روش POST و بدنه JSON را انتخاب کن.</li>
    <li>سه فیلد Text بساز. <bdi>action = ingestSms</bdi>، <bdi>token</bdi> برابر کلید کپی‌شده و <bdi>sms</bdi> برابر متغیر Content پیام دریافتی باشد.</li>
    <li>از پاسخ، مقدار result را با Get Dictionary Value بخوان. فقط اگر imported بود اعلان موفقیت نشان بده. اگر اینترنت قطع بود نتیجه را بعداً بررسی کن.</li></ol>
    </details>`;
  const el=id=>host.querySelector('#ios-'+id),result=t=>el('result').textContent=t;
  let token='',url='';
  function clear(){token=url='';el('data').hidden=true;}
  function refresh(){
    const s=getState(),blu=el('bank').value==='blu';
    el('match').textContent=blu?'موجودی:':'مانده';el('saman').hidden=blu;el('round').hidden=!blu;
    const list=s.accounts.filter(a=>!a.archived&&a.type!=='liability'&&[s.settings.activeUser,'مشترک'].includes(a.owner));
    for(const box of [el('account'),el('round').querySelector('select')]){
      const old=box.value;box.replaceChildren(new Option(box===el('account')?'انتخاب حساب':'بدون مقصد',''));
      list.forEach(a=>box.add(new Option(a.name+' · '+a.owner,a.id)));
      if(list.some(a=>a.id===old))box.value=old;
    }
  }
  host.querySelector('details').ontoggle=refresh;
  el('bank').onchange=()=>{clear();refresh();result('');};
  el('done').onclick=clear;
  window.addEventListener('pagehide',clear);
  for(const key of ['url','token'])el(key).onclick=async()=>{try{await navigator.clipboard.writeText(key==='url'?url:token);result('کپی شد.');}catch{result('دسترسی به کپی را در مرورگر بررسی کن.');}};
  for(const key of ['create','stop'])el(key).onclick=async()=>{
    const bank=el('bank').value,accountId=el('account').value;
    if(!FinanceSync.device()){result('اول دستگاه را به شیت مشترک وصل کن.');return;}
    if(key==='create'&&!accountId){result('حساب را انتخاب کن.');return;}
    if(!confirm(key==='create'?'اتصال قبلی همین بانک برای نقش شما متوقف می‌شود. ادامه می‌دهی؟':'ثبت خودکار این بانک برای نقش شما متوقف شود؟'))return;
    clear();result('در حال اتصال…');
    const controls=[...host.querySelectorAll('select,button,input')];controls.forEach(b=>b.disabled=true);
    try{
      const r=await call(key==='create'?'smsEnable':'smsDisable',{bank,accountId,roundAccountId:bank==='blu'?el('round').querySelector('select').value:'',samanAccount:bank==='saman'?el('saman').querySelector('input').value:''});
      if(key==='create'){token=r.token;url=getState().settings.syncUrl;el('data').hidden=false;result('آدرس و کلید را در میان‌بر وارد کن.');}
      else result('اتصال متوقف شد.');
    }catch(e){result(e.message);}finally{controls.forEach(b=>b.disabled=false);}
  };
}
window.AppleBank={bind};
})();
