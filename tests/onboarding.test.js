const assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const map=new Map(),store={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
const role='سارا',secret='a'.repeat(64),origin='https://example.com',location={origin,href:origin+'/app/',pathname:'/app/',search:''};
const ctx={window:{},localStorage:store,sessionStorage:store,location,history:{replaceState(){}},URL,URLSearchParams,crypto:crypto.webcrypto,console};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../finance-sync.js'),'utf8'),ctx);
const S=ctx.window.FinanceSync;const link=S.inviteLink(secret,role,S.DEFAULT_URL);assert.equal(S.parseInvite(link).role,role);assert.equal(S.parseInvite(link).secret,secret);
assert.equal(S.parseInvite(link.replace(origin,'https://bad.com')),null);assert.equal(S.parseInvite(link.replace(encodeURIComponent(S.DEFAULT_URL),encodeURIComponent('https://script.google.com/macros/s/malicious/exec'))),null);
const p=S.acceptInvite(link);assert.equal(p.deviceToken.length,64);assert.equal(S.acceptInvite(link).deviceToken,p.deviceToken);S.rememberDevice(S.DEFAULT_URL,p.deviceToken,role);assert.equal(S.device().role,role);assert.equal(S.token(S.DEFAULT_URL),p.deviceToken);S.forgetDevice();assert.equal(S.device(),null);assert.equal(S.pendingInvite(),null);
console.log('Client onboarding tests passed');
