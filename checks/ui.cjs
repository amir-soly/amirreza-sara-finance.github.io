const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
 try{
 for(const mode of ['desktop','iPhone','AmirSaraNative/1.3']){
 const mobile=mode!=='desktop',errors=[];
 const page=await browser.newPage({viewport:{width:mobile?390:1400,height:850},userAgent:'Mozilla/5.0 '+mode,serviceWorkers:'block',reducedMotion:mode==='desktop'?'reduce':'no-preference'});
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
 await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:8787/')?r.continue():r.abort());
 await page.addInitScript(()=>{
 if(navigator.userAgent.includes('AmirSaraNative'))window.NativeBankSms={postMessage(s){queueMicrotask(()=>this.onmessage({data:JSON.stringify({id:JSON.parse(s).id,ok:true,banks:{blu:{},saman:{}},permission:false})}))}};
 localStorage.setItem('amir_sara_finance_v2',JSON.stringify({settings:{onboarded:true},accounts:[{id:'a1',name:'بلو',owner:'امیررضا',type:'bank',openingBalance:100000}],transactions:[{id:'t1',date:new Date().toISOString().slice(0,10),amount:800,amountToman:800,currency:'IRT',accountId:'a1',description:'آزمایش',externalRef:'sms:test',type:'expense',status:'pending',user:'امیررضا'}]}));
 });
 await page.goto('http://127.0.0.1:8787/');
 assert.equal(await page.title(),'همرو | Hamro');
 if(mobile){
   await page.waitForSelector('.launch-mark .ribbon-link',{state:'attached'});
   await page.waitForTimeout(510);
   await page.screenshot({path:'/tmp/'+(mode==='iPhone'?'ios':'android')+'-launch.png'});
 }
 await page.waitForSelector('#launch-cover',{state:'hidden'});
 await page.screenshot({path:'/tmp/'+(mode==='iPhone'?'ios':mobile?'android':'desktop')+'-home.png'});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const data=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('amir_sara_finance_v2')).transactions);
 await page.click('#home-recent [data-open-entry="t1"]');
 await page.fill('#note-text','تاکسی');
 await page.click('#note-form button[type=submit]');
 const t=(await data()).find(t=>t.id==='t1');
 assert.equal(t.description,'تاکسی');assert.equal(t.externalRef,'sms:test');
 assert.equal(await page.locator('#ios-bank').count(),mode==='iPhone'?1:0);
 assert.equal(await page.locator('#sms-bank').count(),mode.startsWith('Amir')?1:0);
 if(mobile){
 await page.click('#home-add-transaction');await page.fill('#tx-amount','۵٬۰۰۰');
 await page.click('#tx-form button[type=submit]');
 assert.ok((await data()).some(t=>t.amountToman===5000));
 }
 assert.deepEqual(errors,[]);console.log(mode,'OK');await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
