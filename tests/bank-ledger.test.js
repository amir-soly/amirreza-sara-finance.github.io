const test=require('node:test'),assert=require('node:assert/strict'),{createHash,webcrypto}=require('node:crypto');
globalThis.crypto??=webcrypto;
const C=require('../finance-core.js'),B=require('../bank-ledger.js');
const user='امیررضا';
const deb={bank:'blu',account:'',sender:'senderA',date:'1405/10/10',time:'19:40',rial:123000,balance:987654,round:0,type:'expense'};
const inc={...deb,bank:'saman',sender:'senderB',account:'123456789',type:'income',time:'19:40:53'};
const map=new Map([[B.group(deb),{id:'aa'}],[B.group(inc),{id:'bb'}]]);
const fresh=()=>C.snapshot({accounts:['aa','bb'].map(id=>({id,owner:user,name:id,openingBalance:20000,type:'bank'}))});
const load=(...rows)=>B.prepare(rows,map,user,'2026-12-31');
const now='2026-12-31T17:00:00.000Z';
test('server-compatible ID and inclusive date, no prior day or duplicate',async()=>{
 const list=await load(deb,deb,{...deb,date:'1405/10/09'});
 assert.equal(list.length,1);
 assert.equal(list[0].tx.id,'sms_'+createHash('sha256').update('blu|aa|2026-12-31T16:10:00.000Z|expense|123000|0|987654').digest('hex'));
 const s=fresh(),r=B.append(s,B.plan(list,s),now);
 assert.equal(r.transactions.length,1);assert.equal(B.plan(list,r).length,0);
 r.transactions=[];assert.equal(B.plan(list,r).length,0);
});
test('exact transfer preserves totals, tracks both IDs and restores original sides',async()=>{
 const list=await load(inc,deb),s=fresh(),p=B.plan(list,s);
 assert.equal(p.length,1);assert.equal(p[0].txs[0].type,'transfer');
 const r=B.append(s,p,now);
 assert.deepEqual(r.accounts.map(a=>C.balance(a,r.transactions)),[7700,32300]);
 assert.equal(B.plan(list,r).length,0);assert.equal(B.plan([list[0]],r).length,0);
 assert.equal(B.originals(r,r.transactions[0]).length,2);
});
test('manual overlap or already recorded side prevents a second debit',async()=>{
 const list=await load(deb,inc),s=fresh();
 s.transactions=[{...list[0].tx,id:'manual',externalRef:''}];assert.equal(B.plan(list,s).length,0);
 s.transactions=[list[1].tx];assert.equal(B.plan(list,s).length,0);
 s.transactions=[];s.accounts[0].openingDate='2027-01-01';assert.equal(B.plan(list,s).length,0);
});
test('multiple candidates, different amount, purchase and time outside window stay separate',async()=>{
 for(const rows of [[deb,inc,{...inc,balance:55}],[deb,{...inc,rial:123001}],[{...deb,purchase:true},inc],[deb,{...inc,time:'19:41:31'}]]){
  const list=await load(...rows);assert.equal(B.plan(list,fresh()).length,rows.length);
 }
});
test('rounding stays attached without counting savings as consumption',async()=>{
 const list=await load({...deb,round:5000}),s=fresh(),p=B.plan(list,s);
 const r=B.append(s,p,now);assert.equal(r.transactions.length,2);assert.equal(r.transactions[1].amountToman,-500);
 assert.equal(C.balance(r.accounts[0],r.transactions),7200);
});
test('live match only with consent and unmodified bank entries, respects receipts and role',async()=>{
 const list=await load(deb,inc),s=fresh();
 for(const p of list){s.transactions.push({...p.tx,updatedAt:now});s.auditLog.push({id:'log_'+p.tx.id,timestamp:now,action:'sms_import'})}
 assert.equal(B.reconcile(s,user,0),0);assert.equal(B.reconcile(s,'سارا',1),0);
 assert.equal(B.reconcile(s,user,Date.parse(now)+1),0);
 s.receipts=[{txId:list[0].tx.id}];assert.equal(B.reconcile(s,user,1),0);s.receipts=[];
 assert.equal(B.reconcile(s,user,1),1);assert.equal(B.reconcile(s,user,1),0);
 assert.equal(s.transactions[0].type,'transfer');assert.equal(B.plan(list,s).length,0);
 assert.equal(B.originals(s,s.transactions[0]).length,2);
});
