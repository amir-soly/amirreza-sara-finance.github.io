const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('index.html');
const template=html.match(/<template id="bank-sms-template">([\s\S]*?)<\/template>/);
assert.ok(template);
assert.ok(template[1].includes('id="bank-sms-card"'));
assert.ok(!html.replace(template[0],'').includes('id="sms-open"'));
assert.ok(html.includes('if(NativeBank.available)BankSms.bind('));
for(const file of ['index.html','bank-sms.js','bank-sms-guide.html']){
  assert.doesNotMatch(read(file),/Tasker|Shortcuts|sms-copy-key|sms-key-panel/);
}
function boot(userAgent,channel){
  let touched=0,mounted=0;
  const nodes=new Map();
  const element=id=>{
    if(!nodes.has(id))nodes.set(id,{value:id==='sms-bank'?'blu':'',hidden:true,addEventListener(){},replaceWith(){mounted++},content:{cloneNode(){return {}}}});
    return nodes.get(id);
  };
  const ctx={navigator:{userAgent},window:{NativeBankSms:channel,addEventListener(){}},document:{getElementById(id){touched++;return element(id)}},setInterval(){},setTimeout,clearTimeout,console};
  vm.createContext(ctx);
  vm.runInContext(read('native-bank-sms.js'),ctx);
  ctx.NativeBank=ctx.window.NativeBank;
  vm.runInContext(read('bank-sms.js'),ctx);
  ctx.window.BankSms.bind({call(){throw Error('Unexpected server call before explicit enrollment')},getState(){return {accounts:[],settings:{}}}});
  return {available:ctx.NativeBank.available,touched,mounted};
}
assert.deepEqual(boot('Android Chrome Mobile',undefined),{available:false,touched:0,mounted:0});
assert.deepEqual(boot('Android Chrome Mobile AmirSaraNative/1.1',undefined),{available:false,touched:0,mounted:0});
assert.deepEqual(boot('Desktop Chrome',{postMessage(){}}),{available:false,touched:0,mounted:0});
const channel={postMessage(raw){const r=JSON.parse(raw);assert.equal(r.action,'status');this.onmessage({data:JSON.stringify({id:r.id,ok:true,banks:{},permission:false})})}};
const native=boot('Android AmirSaraNative/1.1',channel);
assert.equal(native.available,true);assert.equal(native.mounted,1);assert.ok(native.touched>0);
console.log('Platform gating tests passed (web/PWA inaccessible; native bridge active).');
