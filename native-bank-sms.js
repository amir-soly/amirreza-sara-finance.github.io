(function(){
'use strict';
const wrapped=/AmirSaraNative\//.test(navigator.userAgent);
const channel=window.NativeBankSms;
const available=wrapped&&channel&&typeof channel.postMessage==='function';
const pending=new Map();
let seq=0;
if(available)channel.onmessage=event=>{
  let r;try{r=JSON.parse(event.data);}catch(e){return;}
  const entry=pending.get(r.id);if(!entry)return;
  pending.delete(r.id);clearTimeout(entry.timer);
  if(r.ok)entry.resolve(r);else entry.reject(Error(r.error||'عملیات اندروید انجام نشد.'));
};
function call(action,data={}){
  if(!available)return Promise.reject(Error('سیستم WebView اندروید را به‌روز کنید.'));
  return new Promise((resolve,reject)=>{
    const id=String(Date.now())+'-'+(++seq);
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('زمان پاسخ اندروید تمام شد.'));},180000);
    pending.set(id,{resolve,reject,timer});
    try{channel.postMessage(JSON.stringify({id,action,...data}));}
    catch(e){clearTimeout(timer);pending.delete(id);reject(e);}
  });
}
window.NativeBank={wrapped:!!wrapped,available:!!available,call};
})();
