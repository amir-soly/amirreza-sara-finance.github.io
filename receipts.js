(function(){
'use strict';
const DB='amir-sara-receipts-v1',MAX=450000;
let dbPromise,ctx,txId='',previewUrl='';
function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('images'))req.result.createObjectStore('images')};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('ذخیره رسید در دستگاه ممکن نیست.'));
  });return dbPromise;
}
async function op(mode,fn){const d=await db();return new Promise((ok,no)=>{const t=d.transaction('images',mode),r=fn(t.objectStore('images'));t.oncomplete=()=>ok(r.result);t.onerror=()=>no(t.error);t.onabort=()=>no(t.error||Error('عملیات رسید لغو شد'));});}
const getBlob=id=>op('readonly',s=>s.get(id));
const putBlob=(id,blob)=>op('readwrite',s=>s.put(blob,id));
const removeBlob=id=>op('readwrite',s=>s.delete(id));
async function hash(blob){const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');}
function toBase64(blob){return new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(String(reader.result).split(',')[1]);reader.onerror=()=>no(reader.error);reader.readAsDataURL(blob);});}
function fromBase64(raw){if(typeof raw!=='string'||raw.length>605000)throw Error('فایل رسید معتبر نیست');const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));return new Blob([bytes],{type:'image/jpeg'});}
async function compress(file){
  if(!file||file.size>15000000||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('تصویر JPG، PNG یا WebP با حجم حداکثر ۱۵ مگابایت انتخاب کنید.');
  const url=URL.createObjectURL(file),img=new Image();
  try{
    img.src=url;await img.decode();
    if(!img.width||!img.height||img.width*img.height>75000000)throw Error('ابعاد تصویر خیلی بزرگ است.');
    const canvas=document.createElement('canvas'),c=canvas.getContext('2d');
    for(let max of [1600,1280,1000,800]){
      const scale=Math.min(1,max/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
      c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);c.drawImage(img,0,0,canvas.width,canvas.height);
      for(const quality of [.86,.72,.6]){const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',quality));if(blob&&blob.size<=MAX)return blob;}
    }throw Error('تصویر قابل فشرده‌سازی نیست.');
  }finally{URL.revokeObjectURL(url);}
}
function revoke(){if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl='';}}
function list(){
  if(!ctx)return;const s=ctx.getState(),el=document.getElementById('receipt-list');
  const rows=s.receipts.filter(r=>r.txId===txId);
  el.innerHTML=rows.map(r=>'<article class="planning-item"><div><strong>'+ctx.escapeHtml(r.name)+'</strong><div class="card-sub">'+ctx.toFa(Math.ceil(r.size/1024))+' کیلوبایت · '+ctx.formatJalali(r.createdAt.slice(0,10))+'</div></div><div class="actions"><button class="btn btn-sm" data-receipt-view="'+ctx.escapeHtml(r.id)+'">نمایش / دانلود</button><button class="btn btn-sm btn-danger" data-receipt-delete="'+ctx.escapeHtml(r.id)+'">برداشتن پیوست</button></div></article>').join('')||'<p class="card-sub">رسیدی برای این تراکنش ثبت نشده است.</p>';
}
function open(id){const tx=ctx.getState().transactions.find(t=>t.id===id);if(!tx)return;txId=id;revoke();document.getElementById('receipt-preview').replaceChildren();document.getElementById('receipt-tx-label').textContent=tx.description;list();ctx.openModal('receipt-modal');}
async function attach(file){
  const s=ctx.getState(),selected=txId;if(!s.transactions.some(t=>t.id===selected))throw Error('تراکنش یافت نشد');
  const blob=await compress(file),sha256=await hash(blob);
  if(s.receipts.some(r=>r.txId===selected&&r.sha256===sha256))throw Error('این تصویر قبلاً پیوست شده است.');
  const id=ctx.uid('receipt');
  await putBlob(id,blob);
  if(ctx.getState()!==s||!s.transactions.some(t=>t.id===selected)){await removeBlob(id);throw Error('تراکنش تغییر کرده است؛ دوباره تلاش کنید.');}
  const receipt={id,txId:selected,name:String(file.name||'رسید').replace(/\.[^.]+$/,'').slice(0,100)+'.jpg',mime:'image/jpeg',size:blob.size,sha256,createdAt:new Date().toISOString()};
  s.receipts.push(receipt);ctx.audit('create','پیوست رسید تراکنش');ctx.save();if(txId===selected)list();ctx.toast('رسید به‌صورت محلی و آماده همگام‌سازی ذخیره شد.','success');
}
async function load(receipt){
  let blob=await getBlob(receipt.id);
  if(!blob){
    if(!ctx.call)throw Error('فایل محلی موجود نیست؛ ابتدا وارد حساب مشترک شوید.');
    const result=await ctx.call('receiptDownload',{id:receipt.id});
    blob=fromBase64(result.base64);
    if(blob.size!==receipt.size||await hash(blob)!==receipt.sha256)throw Error('اعتبار فایل رسید تأیید نشد.');
    await putBlob(receipt.id,blob);
  }
  if(blob.size!==receipt.size||await hash(blob)!==receipt.sha256)throw Error('فایل رسید با اطلاعات ثبت‌شده مطابقت ندارد.');
  return blob;
}
async function show(id){
  const receipt=ctx.getState().receipts.find(r=>r.id===id);if(!receipt)return;
  const blob=await load(receipt);revoke();previewUrl=URL.createObjectURL(blob);
  const panel=document.getElementById('receipt-preview');panel.replaceChildren();const img=new Image();img.src=previewUrl;img.alt='تصویر رسید';img.className='receipt-image';const a=document.createElement('a');a.href=previewUrl;a.download=receipt.name;a.className='btn btn-primary btn-sm';a.textContent='دانلود رسید';panel.append(img,a);
}
function bind(options){
  ctx=options;
  document.getElementById('receipt-file').addEventListener('change',async ev=>{
    const file=ev.target.files[0];ev.target.value='';if(!file)return;
    try{await attach(file);}catch(err){ctx.toast(err.message,'error');}
  });
  document.getElementById('receipt-list').addEventListener('click',ev=>{
    const v=ev.target.closest('[data-receipt-view]'),d=ev.target.closest('[data-receipt-delete]');
    if(v)show(v.dataset.receiptView).catch(e=>ctx.toast(e.message,'error'));
    if(d){const id=d.dataset.receiptDelete;ctx.confirm('برداشتن پیوست رسید','پیوست تراکنش حذف می‌شود؛ نسخه پشتیبان خصوصی سرور ممکن است برای بازیابی باقی بماند.',()=>{
      const s=ctx.getState();s.receipts=s.receipts.filter(r=>r.id!==id);ctx.audit('delete','برداشتن پیوست رسید');ctx.save();removeBlob(id).catch(()=>{});revoke();document.getElementById('receipt-preview').replaceChildren();list();ctx.render();
    });}
  });
}
async function exportFiles(receipts){
  const result={};for(const r of receipts){const blob=await getBlob(r.id);if(blob&&blob.size===r.size&&await hash(blob)===r.sha256)result[r.id]=await toBase64(blob);}
  return result;
}
async function restoreFiles(receipts,files){
  if(!files||typeof files!=='object')return;
  for(const r of receipts){if(!Object.prototype.hasOwnProperty.call(files,r.id))continue;const blob=fromBase64(files[r.id]);if(blob.size!==r.size||await hash(blob)!==r.sha256)throw Error('پیوست پشتیبان با شناسه ثبت‌شده مطابقت ندارد.');await putBlob(r.id,blob);}
}
window.FinanceReceipts={bind,open,getBlob,toBase64,exportFiles,restoreFiles};
})();
