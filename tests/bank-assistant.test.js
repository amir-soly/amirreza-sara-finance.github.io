const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const B=require('../bank-ledger'),C=require('../finance-core');
globalThis.crypto??=require('node:crypto').webcrypto;
test('guided permissions, no scan before date, no writes without selection, re-check after live update',async()=>{
 const elements=new Map(),storage=new Map(),calls=[];
 class Element{
   constructor(tag){this.tag=tag;this.children=[];this.value='';this.checked=false;this.textContent='';}
   set innerHTML(v){for(const m of v.matchAll(/id="([^"]+)"/g))elements.set(m[1],new Element('control'))}
   setAttribute(){}removeAttribute(){}querySelectorAll(){return []}
   showModal(){this.open=true}
   append(...items){this.children.push(...items)}
   prepend(...items){this.children.unshift(...items)}
   replaceChildren(...items){this.children=items}
   add(o){this.children.push(o)}
 }
 const get=id=>elements.get(id);
 elements.set('bank-start',new Element('button'));
 let granted=false,notifications=false,daily=false,stored=0,remote;
 const user='امیررضا',state={...C.snapshot({accounts:[{id:'one',owner:user,name:'بلو',type:'bank',openingBalance:0}]}),settings:{activeUser:user,onboarded:true}};
 remote=C.snapshot(state);
 const ctx={document:{getElementById:get,body:new Element(),createElement:t=>new Element(t),createTextNode:s=>s},
  window:{addEventListener(){}},BankLedger:B,FinanceCore:C,FinanceSync:{device:()=>true},navigator:{onLine:true},
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},Option:class{},confirm:()=>true,
  NativeBank:{wrapped:true,available:true,call:async(a,v)=>{
   calls.push(a);
   if(a==='status')return {permission:granted,notifications,dailyAllowed:notifications,daily,banks:{blu:{},saman:{}}};
   if(a==='permission')return {granted:granted=true};
   if(a==='notifications')notifications=true;
   if(a==='daily')daily=v.active;
   if(a==='testNotice')return {sent:notifications};
   if(a==='suggestions')return {rows:[]};
   if(a==='history'){assert.equal(v.date,'2026-12-31');return {rows:[{bank:'blu',account:'',sender:'A',date:'1405/10/10',time:'12:00',type:'expense',rial:250000,round:0,balance:500000}]}}
   return {};
  }}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../bank-assistant.js'),'utf8'),ctx);
 const api=async(a,b)=>{
   if(a==='smsConfig')return {banks:[]};
   if(a==='read')return {data:C.snapshot(remote),revision:'v1'};
   if(a==='commit'){assert.equal(b.baseRevision,'v1');stored++;remote=b.data;return {}}
   throw Error(a);
 };
 ctx.window.BankAssistant.bind({state:()=>state,stateSave:()=>true,api,busy:()=>false,sync:()=>{}});
 ctx.window.BankAssistant.open();await new Promise(r=>setImmediate(r));
 await get('bg-start').onclick();assert.ok(granted&&daily&&notifications);assert.ok(!calls.includes('history'));
 const scan=async()=>{get('bg-date').value='۱۴۰۵/۱۰/۱۰';await get('bg-scan').onclick();
 await get('bg-map').children.find(x=>x.textContent==='مقایسه با تراکنش‌ها').onclick()};
 await scan();assert.equal(stored,0);
 await get('bg-commit').onclick();assert.equal(stored,0);
 get('bg-preview').children[1].children[0].checked=true;
 remote.transactions.push({id:'manual',amountToman:25000,type:'expense',accountId:'one',date:'2026-12-31'});
 await get('bg-commit').onclick();assert.equal(stored,0);
 remote.transactions=[];await scan();get('bg-preview').children[1].children[0].checked=true;
 await get('bg-commit').onclick();assert.equal(stored,1);assert.equal(remote.transactions.length,1);
 await scan();assert.equal(get('bg-commit').hidden,true);
});
