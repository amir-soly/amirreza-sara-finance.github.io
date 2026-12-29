(function(){
'use strict';
let ctx, tab='budget', selectedMonth='', editing=null;
const tabs=[['budget','بودجه ماهانه'],['goals','اهداف مالی'],['calendar','تقویم و اقساط'],['assets','دارایی‌ها'],['categories','دسته‌بندی‌ها']];
const keys={budget:'budgets',goals:'goals',calendar:'schedules',assets:'holdings',categories:'categories'};
function status(){return ctx.getState();}
function render(){
  if(!ctx)return;
  const s=status(), {Core,escapeHtml:e,formatMoney:m,toFa:f,formatJalali:date,formatJalaliMonth:ml}=ctx;
  const root=document.getElementById('planning-root');
  if(!selectedMonth)selectedMonth=Core.monthKey(Core.today());
  const months=[...new Set([selectedMonth,Core.monthKey(Core.today()),...s.transactions.map(t=>Core.monthKey(t.date)),...s.budgets.map(b=>b.month)])].filter(Boolean).sort().reverse();
  const txs=s.transactions.filter(t=>Core.monthKey(t.date)===selectedMonth&&t.type==='expense');
  const categories=[...new Set(['خوراک و سوپرمارکت','مسکن و اجاره','قبوض و اینترنت','حمل‌ونقل و خودرو','سلامت و درمان','پوشاک و شخصی','تفریح، رستوران و سفر','آموزش و کتاب','اقساط و بازپرداخت وام','سایر هزینه‌ها',...s.categories.filter(c=>c.type==='expense').map(c=>c.name),...txs.map(t=>t.category)])];
  const accountOptions=s.accounts.filter(a=>!a.archived).map(a=>'<option value="'+e(a.id)+'">'+e(a.name)+'</option>').join('');
  const field=(label,id,type='text',value='',extra='')=>'<label class="form-label">'+label+'<input class="input" name="'+id+'" type="'+type+'" value="'+e(value)+'" '+extra+' required></label>';
  const amountField=(label,id,value='')=>field(label,id,'text',value,'inputmode="decimal"');
  const select=(label,id,options)=>'<label class="form-label">'+label+'<select class="select" name="'+id+'">'+options+'</select></label>';
  const opt=(val,label)=>'<option value="'+e(val)+'">'+e(label)+'</option>';
  const button=(label,act,id)=>'<button type="button" class="btn btn-sm" data-plan-action="'+act+'" data-plan-id="'+e(id)+'">'+label+'</button>';
  const erase=id=>button('حذف','delete',id);
  const bar=(v,max)=>'<div class="progress-track"><div class="progress-fill" style="width:'+Math.max(0,Math.min(100,v/max*100))+'%;background:'+(v>=max?'var(--expense)':'var(--income)')+'"></div></div>';
  const header='<div class="section-toolbar"><div><strong>برنامه‌ریزی مالی مشترک</strong><div class="card-sub">بودجه، هدف‌ها، تعهدات و ارزش دارایی‌ها در یک نگاه</div></div></div><div class="planning-tabs">'+tabs.map(([id,label])=>'<button class="btn '+(tab===id?'btn-primary':'')+'" data-plan-tab="'+id+'">'+label+'</button>').join('')+'</div>';
  const x=editing&&s[keys[tab]].find(r=>r.id===editing)||{};
  let title='',hint='',form='',list='',summary='';
  if(tab==='budget'){
    title='بودجه ماهانه';hint='بودجه و هزینه واقعی همان ماه شمسی، شامل تراکنش‌های در انتظار بررسی.';
    form=select('دوره','month',months.map(mo=>opt(mo,ml(mo))).join(''))+select('دسته هزینه','category',categories.map(c=>opt(c,c)).join(''))+amountField('سقف بودجه (تومان)','limit',x.limit||'');
    list=s.budgets.filter(b=>b.month===selectedMonth).map(b=>{const spent=txs.filter(t=>t.category===b.category).reduce((a,t)=>a+Number(t.amountToman||0),0);return '<article class="planning-item"><h3>'+e(b.category)+'</h3><div class="card-sub">مصرف‌شده: '+m(spent)+' از '+m(b.limit)+'</div>'+bar(spent,b.limit)+'<strong class="'+(spent>b.limit?'text-expense':'text-income')+'">'+m(Math.abs(b.limit-spent))+(spent>b.limit?' کسری':' باقی‌مانده')+'</strong><div class="actions">'+button('ویرایش','edit',b.id)+erase(b.id)+'</div></article>';}).join('');
  }else if(tab==='goals'){
    title='اهداف پس‌انداز';hint='هدف و پیشرفت دستی؛ مبلغ پس‌انداز در این بخش به‌تنهایی مانده حساب‌ها را تغییر نمی‌دهد.';
    form=field('نام هدف','name','text',x.name||'')+amountField('مبلغ هدف (تومان)','target',x.target||'')+amountField('مبلغ پس‌اندازشده (تومان)','saved',x.saved||0)+field('تاریخ شمسی هدف','dueDate','text',f(Core.jalaliInput(x.dueDate||Core.today())),'dir="ltr" placeholder="۱۴۰۵/۱۰/۰۱"');
    list=s.goals.map(g=>'<article class="planning-item"><h3>'+e(g.name)+'</h3><div class="card-sub">'+m(g.saved)+' از '+m(g.target)+'</div>'+bar(g.saved,g.target)+'<strong>'+f(Math.min(100,Math.round(g.saved/g.target*100)))+'٪ پیشرفت</strong><div class="card-sub">تاریخ هدف: '+date(g.dueDate)+'</div><div class="actions">'+button('به‌روزرسانی','edit',g.id)+erase(g.id)+'</div></article>').join('');
  }else if(tab==='calendar'){
    summary=paymentSummary(s,ctx,true);
    title='تقویم مالی، اقساط و تراکنش‌های تکرارشونده';hint='با ثبت وقوع، فقط یک تراکنش دفتری ساخته می‌شود؛ این برنامه پول واقعی جابه‌جا نمی‌کند. اصل وام را به‌صورت انتقال به حساب بدهی، سود یا کارمزد را به‌صورت هزینه جدا ثبت کنید.';
    form=field('نام تعهد یا تراکنش','name','text',x.name||'')+amountField('مبلغ (تومان)','dueAmount',x.dueAmount||'')+field('سررسید شمسی بعدی','nextDate','text',f(Core.jalaliInput(x.nextDate||Core.today())),'dir="ltr" placeholder="۱۴۰۵/۱۰/۰۱"')+select('تکرار','interval',opt('once','یک‌بار')+opt('weekly','هفتگی')+opt('monthly','ماهانه شمسی'))+select('نوع','kind',opt('expense','هزینه')+opt('income','درآمد')+opt('transfer','انتقال / اصل بدهی'))+select('حساب','accountId',opt('','انتخاب حساب')+accountOptions)+select('حساب مقصد (انتقال)','toAccountId',opt('','ندارد')+accountOptions)+select('دسته هزینه/درآمد','category',opt('سایر هزینه‌ها','سایر هزینه‌ها')+categories.map(c=>opt(c,c)).join('')+['حقوق و دستمزد','درآمد جانبی / فریلنس','انتقال داخلی بین حساب‌ها'].map(c=>opt(c,c)).join(''));
    list=[...s.schedules].sort((a,b)=>a.nextDate.localeCompare(b.nextDate)).map(r=>'<article class="planning-item"><h3>'+e(r.name)+'</h3><div class="card-sub">سررسید: '+date(r.nextDate)+(r.active!==false&&r.nextDate<=Core.today()?' · <span class="text-expense">موعد رسیده</span>':'')+'</div><strong>'+m(r.dueAmount)+'</strong><div class="card-sub">'+(r.interval==='monthly'?'ماهانه':r.interval==='weekly'?'هفتگی':'یک‌بار')+' · '+(r.active===false?'پایان‌یافته':'فعال')+'</div><div class="actions">'+(r.active!==false?button('ثبت وقوع','post',r.id):'')+button('ویرایش','edit',r.id)+erase(r.id)+'</div></article>').join('');
  }else if(tab==='assets'){
    title='سبد دارایی';hint='ارزش‌ها دستی هستند و به‌دلیل جلوگیری از دوباره‌شماری، مستقلاً از ترازنامه نمایش داده می‌شوند. برای انعکاس ارزش در ترازنامه مانده حساب سرمایه‌گذاری را مغایرت‌گیری کنید.';
    form=field('نام دارایی','name','text',x.name||'')+amountField('تعداد / مقدار','quantity',x.quantity||'')+select('واحد','unit',opt('گرم','گرم')+opt('عدد','عدد')+opt('دلار','دلار')+opt('یورو','یورو')+opt('سهم','سهم'))+amountField('ارزش هر واحد (تومان)','unitPrice',x.unitPrice||'');
    list='<article class="planning-item"><h3>ارزش برآوردی سبد</h3><strong>'+m(s.holdings.reduce((a,h)=>a+h.quantity*h.unitPrice,0))+'</strong></article>'+s.holdings.map(h=>'<article class="planning-item"><h3>'+e(h.name)+'</h3><div class="card-sub">'+f(h.quantity)+' '+e(h.unit)+' × '+m(h.unitPrice)+'</div><strong>'+m(h.quantity*h.unitPrice)+'</strong><div class="card-sub">آخرین بروزرسانی: '+date(h.updatedAt.slice(0,10))+'</div><div class="actions">'+button('به‌روزرسانی','edit',h.id)+erase(h.id)+'</div></article>').join('');
  }else{
    title='دسته‌بندی اختصاصی';hint='دسته‌های تازه در فرم ثبت تراکنش قابل انتخاب‌اند؛ حذف یک دسته، تراکنش‌های قبلی را تغییر نمی‌دهد.';
    form=field('نام دسته','name','text',x.name||'')+select('نوع','type',opt('expense','هزینه')+opt('income','درآمد')+opt('transfer','انتقال'));
    list=s.categories.map(c=>'<article class="planning-item"><h3>'+e(c.name)+'</h3><div class="card-sub">'+({income:'درآمد',expense:'هزینه',transfer:'انتقال'}[c.type])+'</div><div class="actions">'+button('ویرایش','edit',c.id)+erase(c.id)+'</div></article>').join('');
  }
  root.innerHTML=header+summary+'<div class="card"><div class="card-header"><div><h2 class="card-title">'+title+'</h2><p class="card-sub">'+hint+'</p></div></div><form id="planning-form" class="planning-form">'+form+'<div><button class="btn btn-primary" type="submit">'+(editing?'ذخیره تغییرات':'افزودن')+'</button> '+(editing?'<button type="button" class="btn" data-plan-action="cancel">انصراف</button>':'')+'</div></form></div><div class="planning-list">'+(list||'<div class="empty-state">هنوز موردی ثبت نشده است.</div>')+'</div>';
  const fm=root.querySelector('form');
  for(const [key,value] of Object.entries(x))if(fm.elements[key]&&fm.elements[key].tagName==='SELECT')fm.elements[key].value=value;
  if(tab==='budget')fm.elements.month.value=x.month||selectedMonth;
}
function bind(o){
  ctx=o;const root=document.getElementById('planning-root');
  root.addEventListener('click',ev=>{
    const btn=ev.target.closest('[data-plan-tab],[data-plan-action]');if(!btn)return;
    if(btn.dataset.planTab){tab=btn.dataset.planTab;editing=null;render();return;}
    const a=btn.dataset.planAction,id=btn.dataset.planId,s=status(),rows=s[keys[tab]];
    if(a==='cancel'){editing=null;render();return;}
    const r=rows.find(x=>x.id===id);if(!r)return;
    if(a==='edit'){editing=id;render();root.querySelector('form input,form select')?.focus();}
    if(a==='delete')ctx.confirm('حذف مورد','این مورد از برنامه‌ریزی حذف می‌شود؛ تراکنش‌های مالی تغییری نمی‌کنند.',()=>{s[keys[tab]]=rows.filter(x=>x.id!==id);editing=null;ctx.audit('delete','حذف مورد برنامه‌ریزی');ctx.save();ctx.render();});
    if(a==='post'){
      if(r.active===false)return;
      const date=ctx.Core.today(), due=r.nextDate, txid='schedule_'+r.id+'_'+due;
      if(s.transactions.some(t=>t.id===txid)){ctx.toast('این سررسید قبلاً ثبت شده است.','error');return;}
      if(!s.accounts.some(a=>a.id===r.accountId&&!a.archived)||(r.kind==='transfer'&&!s.accounts.some(a=>a.id===r.toAccountId&&!a.archived))){ctx.toast('حساب مربوطه فعال نیست؛ برنامه را ویرایش کنید.','error');return;}
      ctx.confirm('ثبت وقوع مالی','آیا '+r.name+' واقعاً انجام شده است؟ یک تراکنش در انتظار بررسی ثبت می‌شود.',()=>{
        s.transactions.push({id:txid,date,type:r.kind,amount:r.dueAmount,currency:'IRT',amountToman:r.dueAmount,category:r.category,accountId:r.accountId,toAccountId:r.kind==='transfer'?r.toAccountId:'',description:r.name,user:s.settings.activeUser,status:'pending',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
        const next=ctx.Core.advance(due,r.interval);if(next)r.nextDate=next;else r.active=false;
        ctx.audit('create','ثبت سررسید '+r.name);ctx.save();ctx.render();ctx.toast('تراکنش ثبت شد.','success');
      });
    }
  });
  root.addEventListener('input',ev=>{
    const form=ev.target.closest('#planning-form');
    if(form)form.dataset.dirty='true';
  });
  root.addEventListener('change',ev=>{if(tab==='budget'&&ev.target.name==='month'){selectedMonth=ev.target.value;editing=null;render();}});
  root.addEventListener('submit',ev=>{
    if(ev.target.id!=='planning-form')return;ev.preventDefault();
    const s=status(),{Core}=ctx, data=Object.fromEntries(new FormData(ev.target)), k=keys[tab];
    let row={id:editing||ctx.uid('plan')};
    for(const [key,value] of Object.entries(data))row[key]=['limit','target','saved','dueAmount','quantity','unitPrice'].includes(key)?Core.num(value):String(value).trim();
    if(tab==='budget'){selectedMonth=row.month;const old=s.budgets.find(b=>b.month===row.month&&b.category===row.category&&b.id!==editing);if(old)row.id=old.id;}
    if(tab==='calendar'){row.active=true;if(row.kind!=='transfer')row.toAccountId='';if(row.kind==='transfer')row.category='انتقال داخلی بین حساب‌ها';}
    const dateKey=tab==='calendar'?'nextDate':tab==='goals'?'dueDate':null;
    if(dateKey){
      row[dateKey]=Core.parseJalaliInput(row[dateKey]);
      if(!row[dateKey]){ctx.toast('تاریخ شمسی را به شکل ۱۴۰۵/۱۰/۰۱ وارد کنید.','error');return;}
    }
    if(tab==='assets')row.updatedAt=new Date().toISOString();
    if(tab==='categories'&&s.categories.some(c=>c.id!==row.id&&c.name===row.name&&c.type===row.type)){ctx.toast('دسته تکراری است.','error');return;}
    try{
      const candidate={...Core.snapshot(s),[k]:[...s[k].filter(r=>r.id!==row.id),row]};Core.validate(candidate);
      s[k]=candidate[k];ctx.audit(editing?'edit':'create','به‌روزرسانی '+tabs.find(x=>x[0]===tab)[1]);editing=null;ctx.save();ctx.render();ctx.toast('اطلاعات برنامه‌ریزی ثبت شد.','success');
    }catch(err){ctx.toast(err.message,'error');}
  });
}
function paymentSummary(s,{Core,escapeHtml:e,formatMoney:m},detailed=false){
  const p=Core.paymentForecast(s.accounts,s.transactions,s.schedules);
  const row=(label,value)=>'<div class="stmt-row"><span>'+label+'</span><strong>'+value+'</strong></div>';
  const totals=row('موجودی فعلی',m(p.current))+row('پرداخت‌های باقی‌مانده این ماه',m(p.due))+
    (p.overdue?row('بدهی سررسیدشده از ماه‌های قبل',m(p.overdue)):'')+
    row('موجودی برآوردی پایان ماه',m(p.expected));
  const accounts=detailed?p.rows.map(({account,current,expected})=>row(e(account.name),m(current)+' ← '+m(expected))).join(''):'';
  return '<div class="card payment-summary"><h3 class="card-title">برآورد مالی تا پایان ماه</h3>'+totals+
    '<p class="card-sub">بر اساس ثبت‌های فعلی و برنامه‌های درآمد و پرداخت، با احتساب معوقه‌ها.</p>'+
    (accounts?'<details><summary>مانده فعلی و برآورد هر حساب</summary>'+accounts+'</details>':'')+'</div>';
}
function dashboard(s,h){
  const {Core,escapeHtml:e,formatMoney:m,toFa:f}=h,month=Core.monthKey(Core.today());
  const txs=s.transactions.filter(t=>Core.monthKey(t.date)===month&&t.date<=Core.today()), totals=Core.totals(txs);
  const budgets=s.budgets.filter(b=>b.month===month);
  const budgetTotal=budgets.reduce((a,b)=>a+b.limit,0);
  const spent=txs.filter(t=>t.type==='expense'&&budgets.some(b=>b.category===t.category)).reduce((a,t)=>a+t.amountToman,0);
  const upcoming=s.schedules.filter(x=>x.active!==false&&x.nextDate<=Core.monthEnds(month));
  const due=upcoming.filter(x=>x.kind!=='income').reduce((a,x)=>a+x.dueAmount,0);
  const goals=s.goals, target=goals.reduce((a,g)=>a+g.target,0), saved=goals.reduce((a,g)=>a+g.saved,0);
  const card=(title,value,detail)=>'<div class="insight-card"><span class="card-sub">'+title+'</span><strong>'+value+'</strong><div class="card-sub">'+detail+'</div></div>';
  const day=Core.jalaliParts(Core.today()).day, days=Core.jalaliParts(Core.monthEnds(month)).day;
  const projection=totals.expense/day*days;
  return card('بودجه ماه جاری',budgetTotal?m(budgetTotal-spent):'تعریف نشده',budgetTotal?'مانده دسته‌های بودجه‌بندی‌شده':'در برنامه‌ریزی بودجه تعیین کنید.')+
    card('تعهدات تا پایان ماه',m(due),f(upcoming.length)+' سررسید فعال (تنها نوبت بعدی)')+
    card('پیش‌بینی هزینه ماه',m(projection),'بر اساس میانگین روزانه؛ نه مقدار قطعی')+
    (target?card('پیشرفت اهداف',f(Math.round(saved/target*100))+'٪',m(saved)+' از '+m(target)):'');
}
window.Planning={bind,render,dashboard,paymentSummary,selectTab(next){if(keys[next]){tab=next;editing=null;}}};
})();
