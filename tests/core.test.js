const assert=require('node:assert/strict');const C=require('../finance-core.js');
assert.equal(C.monthKey('2026-12-19'),'1405-09');assert.equal(C.monthKey('2026-12-22'),'1405-10');assert.equal(C.monthEnds('1405-09'),'2026-12-21');assert.equal(C.advance('2026-12-19','monthly'),'2027-01-18');
const a={id:'bank',name:'bank',type:'bank',openingBalance:1000}, l={id:'loan',name:'loan',type:'liability',openingBalance:500};
const tx=[{id:'a',type:'transfer',accountId:'bank',toAccountId:'loan',amountToman:100,date:'2026-12-19'},{id:'b',type:'adjustment',accountId:'loan',amountToman:-50,date:'2026-12-20'},{id:'c',type:'expense',accountId:'bank',amountToman:100,date:'2026-12-22'}];
assert.equal(C.balance(a,tx,'2026-12-21'),900);assert.equal(C.balance(l,tx,'2026-12-21'),350);
assert.deepEqual(C.netWorth([a,l],tx,'2026-12-21'),{assets:900,liabilities:350,netWorth:550});
assert.deepEqual(C.netWorth([{...a,openingBalance:-100},l],[],'2026-12-21'),{assets:0,liabilities:600,netWorth:-600});
assert.equal(C.balance({...a,openingDate:'2026-12-25'},tx,'2026-12-21'),0);
assert.equal(C.totals(tx).expense,100);assert.equal(C.num('۱۲۳٬۴۵۰'),123450);
const base=C.snapshot({transactions:[{id:'a',value:1}]});
const local=C.snapshot({transactions:[{id:'a',value:1},{id:'l',value:2}]});
const remote=C.snapshot({transactions:[{id:'a',value:3},{id:'r',value:4}]});
const merged=C.merge(base,local,remote);assert.equal(merged.conflicts.length,0);assert.equal(merged.data.transactions.length,3);
assert.equal(C.merge(base,C.snapshot({transactions:[{id:'a',value:2}]}),remote).conflicts.length,1);
assert.equal(C.merge(base,C.snapshot({transactions:[]}),remote).conflicts.length,1);
assert.deepEqual(C.parseCSV('id,description\r\n1,"foo, bar\nline ""two"""'),[['id','description'],['1','foo, bar\nline "two"']]);
assert.equal(C.csvCell('=HYPERLINK("evil")'),'"\'=HYPERLINK(""evil"")"');
assert.throws(()=>C.validate({accounts:[a],transactions:[{...tx[0],toAccountId:'missing'}]}));
assert.throws(()=>C.validate({accounts:[a,a],transactions:[]}));
console.log('Core tests passed');

const sampleAndReal = C.snapshot({
  accounts: [{id:'acc_mellat'},{id:'acc_blu'},{id:'real-account'}],
  transactions: [{id:'tx_1',accountId:'acc_blu'},{id:'real-expense',accountId:'acc_mellat'}],
  auditLog: [{id:'log_1'},{id:'actual-log'}]
});
const clean = C.withoutSampleData(sampleAndReal);
assert.deepEqual(clean.accounts.map(row=>row.id), ['acc_mellat','real-account']);
assert.deepEqual(clean.transactions.map(row=>row.id), ['real-expense']);
assert.deepEqual(clean.auditLog.map(row=>row.id), ['actual-log']);
const afterMerge = C.merge(C.snapshot({}), clean, C.withoutSampleData(sampleAndReal, [clean]));
assert.deepEqual(afterMerge.data, clean, 'legacy rows do not return on a fresh pull');

const forecastAccounts=[
  {id:'cash',type:'cash',openingBalance:1000},
  {id:'bank',type:'bank',openingBalance:400},
  {id:'loan',type:'liability',openingBalance:500}
];
const forecastSchedules=[
  {id:'weekly',kind:'expense',accountId:'cash',dueAmount:30,nextDate:'2026-12-21',interval:'weekly'},
  {id:'loan',kind:'transfer',accountId:'bank',toAccountId:'loan',dueAmount:100,nextDate:'2026-12-19',interval:'once'},
  {id:'internal',kind:'transfer',accountId:'cash',toAccountId:'bank',dueAmount:50,nextDate:'2026-12-21',interval:'once'},
  {id:'income',kind:'income',accountId:'bank',dueAmount:20,nextDate:'2026-12-21',interval:'once'}
];
const forecast=C.paymentForecast(forecastAccounts,[],forecastSchedules,'2026-12-22');
assert.equal(forecast.current,1400);
assert.equal(forecast.due,120,'all four remaining weekly payments in Dey');
assert.equal(forecast.overdue,130,'overdue loan and weekly payment');
assert.equal(forecast.expected,1170);
assert.deepEqual(forecast.rows.map(x=>x.expected),[800,370]);
const alreadyPosted={id:'schedule_loan_2026-12-19',date:'2026-12-19',type:'transfer',accountId:'bank',toAccountId:'loan',amountToman:100};
assert.equal(C.paymentForecast(forecastAccounts,[alreadyPosted],forecastSchedules,'2026-12-22').expected,1170);
