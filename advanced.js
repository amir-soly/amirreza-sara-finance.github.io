(function(){
'use strict';
const C=FinanceCore;
let ctx,rows=[],candidate=[];
const normalize=v=>String(v??'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
function parseDate(v){
  const s=normalize(v).split(/[T ]/)[0],p=s.split(/[\/.-]/).map(Number);
  if(p.length!==3||p.some(n=>!Number.isInteger(n)))return '';
  if(p[0]>=1300&&p[0]<1600)return C.fromJalali(...p);
  const date=p[0]+'-'+String(p[1]).padStart(2,'0')+'-'+String(p[2]).padStart(2,'0');
  return p[0]>=1900&&C.validDate(date)?date:'';
}
function parseNumber(v){let s=normalize(v).replace(/[٬,\s]/g,'').replace(/−/g,'-');if(/^\(.+\)$/.test(s))s='-'+s.slice(1,-1);return s===''?0:Number(s);}
function parseStatement(text){
  if(text.length>3000000)throw Error('فایل صورت‌حساب خیلی بزرگ است؛ به بخش‌های کوچک تقسیم کنید.');
  const options=[',',';','\t'].map(delim=>({delim,rows:C.parseCSV(text,delim)})).filter(o=>o.rows.length>1&&o.rows[0].length>=2);
  if(!options.length)throw Error('فایل CSV یا TSV با ردیف عنوان لازم است.');
  options.sort((a,b)=>b.rows[0].length-a.rows[0].length);const parsed=options[0].rows;
  if(parsed.length>5001)throw Error('در هر مرحله حداکثر ۵۰۰۰ تراکنش قابل بررسی است.');
  return parsed;
}
function hashKey(str){let h=14695981039346656037n;for(const b of new TextEncoder().encode(str)){h^=BigInt(b);h=BigInt.asUintN(64,h*1099511628211n);}return h.toString(16).padStart(16,'0');}
function buildImport(rows,config,existing){
  const output=[],errors=[],seen=new Map(),known=new Set(existing.map(t=>t.externalRef).filter(Boolean));
  const account=config.accountId, mult=config.currency==='IRR'?10:1;
  let duplicates=0;
  for(let i=1;i<rows.length;i++){
    const r=rows[i], val=k=>config[k]===''||config[k]==null?'':String(r[Number(config[k])]??'');
    try{
      const date=parseDate(val('date'));if(!date)throw Error('تاریخ نامعتبر');
      let signed;if(config.mode==='split'){const credit=parseNumber(val('credit')),debit=parseNumber(val('debit'));if(credit<0||debit<0||!Number.isFinite(credit)||!Number.isFinite(debit)||(credit>0&&debit>0))throw Error('واریز و برداشت نامعتبر');signed=credit-debit;}else signed=parseNumber(val('amount'))*(config.direction==='negative-income'?-1:1);
      if(!Number.isSafeInteger(signed)||signed===0)throw Error('مبلغ نامعتبر');
      const amount=Math.abs(signed),amountToman=Math.round(amount/mult);if(amountToman<1)throw Error('مبلغ کمتر از یک تومان است');
      const description=val('description').trim().slice(0,500)||'صورت‌حساب بانکی',ref=val('reference').trim();
      const fingerprint=hashKey([account,date,signed,description,ref].join('|')), count=(seen.get(fingerprint)||0)+1;seen.set(fingerprint,count);
      const externalRef='bank_'+fingerprint+'_'+count;if(known.has(externalRef)){duplicates++;continue;}known.add(externalRef);
      output.push({id:externalRef,date,type:signed>0?'income':'expense',amount,currency:config.currency,amountToman,category:signed>0?'هدیه و سایر درآمدها':'سایر هزینه‌ها',description,accountId:account,toAccountId:'',user:config.user,status:'pending',externalRef,recordedBy:'',lastEditedBy:'',verifiedBy:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
    }catch(err){errors.push({line:i+1,message:err.message});}
  }
  return {output,errors,duplicates};
}
function initColumns(){
  const e=ctx.escapeHtml, header=rows[0]||[];
  const selects=['date','description','amount','debit','credit','reference'];
  for(const key of selects){
    const el=document.getElementById('bank-'+key);el.innerHTML='<option value="">انتخاب ستون</option>'+header.map((h,i)=>'<option value="'+i+'">'+e(String(h||'ستون '+(i+1)))+'</option>').join('');
    const patterns={date:/تاریخ|date/i,description:/شرح|توضیح|description|memo/i,amount:/مبلغ|amount/i,debit:/برداشت|بدهکار|debit/i,credit:/واریز|بستانکار|credit/i,reference:/پیگیری|مرجع|reference|ref/i};
    const match=header.findIndex(x=>patterns[key].test(x));if(match>=0)el.value=String(match);
  }
  if(document.getElementById('bank-debit').value!==''&&document.getElementById('bank-credit').value!=='')document.getElementById('bank-mode').value='split';
  document.getElementById('bank-column-fields').hidden=false;toggleMode();
  document.getElementById('bank-preview-status').textContent=ctx.toFa(rows.length-1)+' سطر دریافت شد؛ ستون‌ها را بررسی کنید.';
}
function toggleMode(){const split=document.getElementById('bank-mode').value==='split';document.querySelectorAll('[data-bank-signed]').forEach(el=>el.hidden=split);document.querySelectorAll('[data-bank-split]').forEach(el=>el.hidden=!split);}
function discardPreview(){candidate=[];document.getElementById('bank-commit').disabled=true;document.getElementById('bank-preview-list').replaceChildren();}
function loadText(text){discardPreview();rows=parseStatement(text);initColumns();}
function bankPreview(){
  discardPreview();const s=ctx.getState(),v=k=>document.getElementById('bank-'+k).value;
  if(rows.length<2||!v('account')||v('date')===''||(v('mode')==='signed'&&v('amount')==='')||(v('mode')==='split'&&(v('credit')===''||v('debit')==='')))throw Error('حساب و ستون‌های ضروری را کامل انتخاب کنید.');
  const conf={accountId:v('account'),date:v('date'),description:v('description'),amount:v('amount'),debit:v('debit'),credit:v('credit'),reference:v('reference'),mode:v('mode'),direction:v('direction'),currency:v('currency'),user:s.settings.activeUser};
  const result=buildImport(rows,conf,s.transactions);
  candidate=result.output;const e=ctx.escapeHtml,m=ctx.formatMoney,f=ctx.toFa;
  document.getElementById('bank-preview-status').textContent=f(candidate.length)+' قابل ورود · '+f(result.duplicates)+' تکراری · '+f(result.errors.length)+' خطا';
  document.getElementById('bank-preview-list').innerHTML='<div class="table-wrap"><table><thead><tr><th>تاریخ</th><th>شرح</th><th>نوع</th><th>مبلغ</th></tr></thead><tbody>'+candidate.slice(0,8).map(t=>'<tr><td>'+ctx.formatJalali(t.date)+'</td><td>'+e(t.description)+'</td><td>'+(t.type==='income'?'واریز':'برداشت')+'</td><td>'+m(t.amountToman)+'</td></tr>').join('')+'</tbody></table></div>'+result.errors.slice(0,10).map(x=>'<p class="card-sub text-expense">سطر '+f(x.line)+': '+e(x.message)+'</p>').join('')+(candidate.length>8?'<p class="card-sub">فقط ۸ مورد اول در پیش‌نمایش نمایش داده شده است.</p>':'');
  document.getElementById('bank-commit').disabled=!candidate.length||result.errors.length>0;
}
function financialSummary(state,month){
  const txs=state.transactions.filter(t=>C.monthKey(t.date)===month&&t.date<=C.today()), t=C.totals(txs),prev=C.totals(state.transactions.filter(x=>C.monthKey(x.date)===C.previousMonth(month)));
  const budget=state.budgets.filter(b=>b.month===month),budgetLimit=budget.reduce((a,b)=>a+b.limit,0),budgetSpent=txs.filter(x=>x.type==='expense'&&budget.some(b=>b.category===x.category)).reduce((a,x)=>a+x.amountToman,0);
  const scheduled=state.schedules.filter(x=>x.active!==false&&x.kind!=='income'&&x.nextDate<=C.monthEnds(month)).reduce((a,x)=>a+x.dueAmount,0);
  const goalTarget=state.goals.reduce((a,g)=>a+g.target,0),goalSaved=state.goals.reduce((a,g)=>a+g.saved,0);
  const byCat=new Map();
  for(const x of txs.filter(t=>t.type==='expense'))byCat.set(x.category,(byCat.get(x.category)||0)+x.amountToman);
  return {...t,previousExpense:prev.expense,budgetLimit,budgetSpent,scheduled,goalTarget,goalSaved,top:[...byCat.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3),pending:txs.filter(x=>x.status==='pending').length};
}
function renderAnalysis(){
  const s=ctx.getState(),month=document.getElementById('assistant-month').value||C.monthKey(C.today()),a=financialSummary(s,month),e=ctx.escapeHtml,m=ctx.formatMoney,f=ctx.toFa;
  const points=[
    a.income===0&&a.expense===0?'در این دوره تراکنشی ثبت نشده؛ بعد از ثبت داده، تحلیل معنی‌دار خواهد بود.':a.net>=0?'مازاد ثبت‌شده دوره '+m(a.net)+' است.':'هزینه‌های ثبت‌شده '+m(-a.net)+' بیش از درآمد دوره هستند.',
    a.previousExpense>0?'هزینه دوره نسبت به دوره قبل '+f(Math.round((a.expense-a.previousExpense)/a.previousExpense*100))+'٪ تغییر کرده است.':'داده کافی از دوره قبل برای مقایسه وجود ندارد.',
    a.budgetLimit>0?'مانده سقف دسته‌های بودجه‌بندی‌شده: '+m(a.budgetLimit-a.budgetSpent)+'.':'برای کنترل هزینه‌ها، سقف بودجه دسته‌های مهم را تعریف کنید.',
    a.scheduled>0?'تعهدات ثبت‌شده تا پایان دوره: '+m(a.scheduled)+'.':'تعهد فعالی تا پایان دوره ثبت نشده است.',
    a.pending>0?f(a.pending)+' تراکنش هنوز در انتظار بررسی است؛ مانده‌ها ممکن است پس از بررسی تغییر کنند.':'تراکنش در انتظار بررسی ثبت نشده است.'
  ];
  document.getElementById('assistant-analysis').innerHTML='<div class="dashboard-insights"><div class="insight-card"><span class="card-sub">درآمد</span><strong class="text-income">'+m(a.income)+'</strong></div><div class="insight-card"><span class="card-sub">هزینه</span><strong class="text-expense">'+m(a.expense)+'</strong></div><div class="insight-card"><span class="card-sub">مازاد دوره</span><strong>'+m(a.net)+'</strong></div></div><ul class="analysis-list">'+points.map(x=>'<li>'+e(x)+'</li>').join('')+'</ul>'+(a.top.length?'<h3>بیشترین مخارج</h3>'+a.top.map(([n,v])=>'<div class="stmt-row"><span>'+e(n)+'</span><strong>'+m(v)+'</strong></div>').join(''):'');
  document.getElementById('ai-result').textContent='';
}
function refresh(){
  if(!ctx)return;const s=ctx.getState(),sel=document.getElementById('bank-account'),old=sel.value;
  sel.innerHTML='<option value="">انتخاب حساب بانکی</option>'+s.accounts.filter(a=>!a.archived&&['bank','cash'].includes(a.type)).map(a=>'<option value="'+ctx.escapeHtml(a.id)+'">'+ctx.escapeHtml(a.name)+'</option>').join('');if([...sel.options].some(o=>o.value===old))sel.value=old;
  const mo=document.getElementById('assistant-month'),prev=mo.value,months=[...new Set([C.monthKey(C.today()),...s.transactions.map(t=>C.monthKey(t.date))])].filter(Boolean).sort().reverse();
  mo.innerHTML=months.map(x=>'<option value="'+x+'">'+ctx.formatJalaliMonth(x)+'</option>').join('');if(months.includes(prev))mo.value=prev;
  renderAnalysis();document.getElementById('ai-state').textContent=FinanceSync.aiAvailable()?'هوش مصنوعی آنلاین آماده است؛ ارسال اطلاعات فقط با تأیید انجام می‌شود.':'تحلیل محلی فعال است. برای تحلیل آنلاین، کلید API و مدل را در تنظیمات خصوصی Apps Script تعریف و وارد حساب شوید.';
}
function bind(o){
  ctx=o;
  document.getElementById('bank-file').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{loadText(await file.text());}catch(err){ctx.toast(err.message,'error');}});
  document.getElementById('bank-load-text').addEventListener('click',()=>{try{loadText(document.getElementById('bank-text').value);}catch(err){ctx.toast(err.message,'error');}});
  document.getElementById('bank-mode').addEventListener('change',toggleMode);
  document.getElementById('bank-form').addEventListener('change',discardPreview);
  document.getElementById('bank-preview').addEventListener('click',()=>{try{bankPreview();}catch(e){ctx.toast(e.message,'error');}});
  document.getElementById('bank-commit').addEventListener('click',()=>{
    const s=ctx.getState(),list=[...candidate];
    if(!list.length)return;
    ctx.confirm('ورود صورت‌حساب',ctx.toFa(list.length)+' تراکنش به‌صورت در انتظار بررسی وارد می‌شود. انتقال داخلی و دسته‌بندی را پس از ورود بررسی کنید.',()=>{
      try{
        const ids=new Set(s.transactions.map(t=>t.id)),newRows=list.filter(t=>!ids.has(t.id));
        C.validate({...C.snapshot(s),transactions:[...s.transactions,...newRows]});
        s.transactions.push(...newRows);ctx.audit('create','ورود صورت‌حساب: '+ctx.toFa(newRows.length)+' تراکنش');discardPreview();ctx.save();ctx.render();ctx.toast('تراکنش‌ها وارد شدند.','success');
      }catch(err){ctx.toast(err.message,'error');}
    });
  });
  document.getElementById('assistant-month').addEventListener('change',renderAnalysis);
  document.getElementById('ai-request').addEventListener('click',()=>{
    const s=ctx.getState(),a=financialSummary(s,document.getElementById('assistant-month').value||C.monthKey(C.today()));
    if(s.isSampleData){ctx.toast('برای تحلیل آنلاین داده نمونه ارسال نمی‌شود.','error');return;}
    if(!FinanceSync.aiAvailable()){ctx.toast('ابتدا هوش مصنوعی را در Apps Script تنظیم و وارد حساب شوید.','error');return;}
    const summary={income:a.income,expense:a.expense,net:a.net,budgetLimit:a.budgetLimit,budgetSpent:a.budgetSpent,scheduled:a.scheduled,goalTarget:a.goalTarget,goalSaved:a.goalSaved};
    ctx.confirm('ارسال خلاصه به سرویس هوش مصنوعی','فقط ۸ رقم تجمیعی درآمد، هزینه، مازاد، بودجه، تعهدات و اهداف به OpenAI API ارسال می‌شود؛ نام، حساب، شرح و تصویر رسید ارسال نمی‌شوند. ممکن است هزینه API داشته باشد. ادامه؟',async()=>{
      const btn=document.getElementById('ai-request');btn.disabled=true;
      try{const result=await ctx.call('ai',{summary,consent:true});document.getElementById('ai-result').textContent=result.text;}
      catch(err){ctx.toast(err.message,'error');}finally{btn.disabled=false;}
    });
  });
}
window.FinanceAdvanced={bind,refresh,parseStatement,buildImport,parseDate,financialSummary};
})();
