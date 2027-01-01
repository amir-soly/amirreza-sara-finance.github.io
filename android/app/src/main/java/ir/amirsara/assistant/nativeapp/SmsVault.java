package ir.amirsara.assistant.nativeapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** All connector credentials, filtered SMS data and pending entries are encrypted at rest. */
final class SmsVault {
    static final String ENDPOINT="https://script.google.com/macros/s/AKfycbw_d6iCwn8b5ryd19DL0CRrrHDRdPfcx2gY6ubHO6zg6VzGNX2MBiqVJRnqE8EeWmxv/exec";
    private static final String ALIAS="bank-sms-vault-1";
    static final Object LOCK=new Object();
    final SharedPreferences p;
    SmsVault(Context c){p=c.getApplicationContext().getSharedPreferences("bank_sms_vault",Context.MODE_PRIVATE);}
    private SecretKey key() throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        KeyGenerator kg=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return kg.generateKey();
    }
    JSONObject read() throws Exception{
        String raw=p.getString("cipher","");
        if(raw.isEmpty())return new JSONObject().put("banks",new JSONObject()).put("queue",new JSONArray());
        String[] parts=raw.split(":",2);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        return new JSONObject(new String(c.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8));
    }
    void write(JSONObject state) throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
        String v=Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(c.doFinal(state.toString().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
        if(!p.edit().putString("cipher",v).commit())throw new IllegalStateException("Storage error");
    }
    static boolean bank(String s){return "blu".equals(s)||"saman".equals(s);}
    JSONObject info() throws Exception{
        synchronized(LOCK){
            JSONObject st=read(),out=new JSONObject(),banks=st.getJSONObject("banks");JSONArray q=st.getJSONArray("queue");
            for(String b:new String[]{"blu","saman"}){
                JSONObject c=banks.optJSONObject(b);
                int pending=0;for(int i=0;i<q.length();i++)if(b.equals(q.getJSONObject(i).optString("bank")))pending++;
                JSONObject item=new JSONObject().put("active",c!=null).put("pending",pending);
                if(c!=null)item.put("sender",c.optString("sender")).put("candidate",c.optString("candidate"))
                    .put("last",c.optString("last")).put("review",c.optInt("review")).put("rejected",c.optInt("rejected"))
                    .put("candidateCount",c.optJSONArray("candidateQueue")==null?0:c.optJSONArray("candidateQueue").length());
                JSONArray entries=new JSONArray();
                if(c!=null){
                    JSONArray history=c.optJSONArray("events");
                    if(history!=null)for(int i=history.length()-1;i>=0;i--)entries.put(history.getJSONObject(i));
                    for(int i=0;i<q.length();i++){
                        JSONObject e=q.getJSONObject(i);
                        if(b.equals(e.optString("bank")))entries.put(summary(e,e.optString("state","queued")));
                    }
                }
                out.put(b,item.put("events",entries));
            }return out;
        }
    }
    void configure(String bank,String token,String url,String sender,String samanAccount) throws Exception{
        if(!bank(bank)||!token.matches("[a-f0-9]{64}")||!ENDPOINT.equals(url))throw new IllegalArgumentException("Invalid connector");
        String normalized=BankMessage.sender(sender),acct=BankMessage.account(samanAccount);
        if(!sender.trim().isEmpty()&&normalized.isEmpty())throw new IllegalArgumentException("Invalid sender");
        if("saman".equals(bank)&&!acct.matches("[0-9]{8,30}"))throw new IllegalArgumentException("Invalid account");
        synchronized(LOCK){
            JSONObject st=read(),banks=st.getJSONObject("banks");JSONArray q=st.getJSONArray("queue");
            JSONObject c=new JSONObject().put("token",token).put("sender",normalized).put("accountHash","saman".equals(bank)?BankMessage.hash(acct):"")
                .put("started",System.currentTimeMillis()).put("last","").put("candidateQueue",new JSONArray());
            JSONArray next=new JSONArray();
            for(int i=0;i<q.length();i++)if(!bank.equals(q.getJSONObject(i).optString("bank")))next.put(q.getJSONObject(i));
            if(next.length()!=q.length())throw new IllegalStateException("Pending queue");
            JSONObject prior=banks.optJSONObject(bank);
            if(prior!=null&&prior.optJSONArray("candidateQueue")!=null&&prior.optJSONArray("candidateQueue").length()>0)throw new IllegalStateException("Pending sender");
            JSONArray hints=st.optJSONArray("suggestions");
            if(hints!=null)for(int i=hints.length()-1;i>=0;i--)if(bank.equals(hints.getJSONObject(i).optString("bank")))hints.remove(i);
            st.put("queue",next);banks.put(bank,c);write(st);
        }
    }
    void disable(String bank) throws Exception{
        if(!bank(bank))throw new IllegalArgumentException("Invalid bank");
        synchronized(LOCK){
            JSONObject st=read();st.getJSONObject("banks").remove(bank);st.put("discover",false);st.remove("suggestions");JSONArray q=st.getJSONArray("queue"),next=new JSONArray();
            for(int i=0;i<q.length();i++)if(!bank.equals(q.getJSONObject(i).optString("bank")))next.put(q.getJSONObject(i));
            st.put("queue",next);write(st);
        }
    }
    private static JSONObject summary(JSONObject item,String result)throws Exception{
        JSONObject e=new JSONObject().put("at",item.optLong("received")).put("result",result);
        String sms=item.optString("sms","");
        java.util.regex.Matcher m=java.util.regex.Pattern.compile("([0-9]+) ریال").matcher(sms);
        if(m.find())e.put("rial",m.group(1)).put("income",sms.contains("واریز"));
        return e;
    }
    private static void record(JSONObject c,JSONObject item,String result)throws Exception{
        JSONArray history=c.optJSONArray("events");if(history==null)history=new JSONArray();
        history.put(summary(item,result));while(history.length()>40)history.remove(0);
        c.put("events",history).put("last",result);
    }
    boolean unsupported(String bank,String sender,long time)throws Exception{
        synchronized(LOCK){
            JSONObject st=read(),c=st.getJSONObject("banks").optJSONObject(bank);
            if(c==null||sender.isEmpty()||!sender.equals(c.optString("sender")))return false;
            record(c,new JSONObject().put("received",time),"format");write(st);return true;
        }
    }
    void discovery(boolean enabled)throws Exception{
        synchronized(LOCK){
            JSONObject st=read();st.put("discover",enabled);
            if(!enabled)st.remove("suggestions");
            write(st);
        }
    }
    JSONObject suggestions()throws Exception{
        synchronized(LOCK){
            JSONObject st=read();JSONArray rows=st.optJSONArray("suggestions");
            return new JSONObject().put("active",st.optBoolean("discover")).put("rows",rows==null?new JSONArray():rows);
        }
    }
    boolean suggest(BankMessage msg,String sender)throws Exception{
        synchronized(LOCK){
            JSONObject st=read();if(!st.optBoolean("discover")||st.getJSONObject("banks").has(msg.bank))return false;
            JSONArray rows=st.optJSONArray("suggestions");if(rows==null)rows=new JSONArray();
            if(rows.length()>=100)return false;
            rows.put(BankInbox.fields(msg,sender));st.put("suggestions",rows);write(st);return true;
        }
    }
    boolean accept(BankMessage msg,String sender,long received) throws Exception{
        if(sender.isEmpty())return false;
        synchronized(LOCK){
            JSONObject st=read(),c=st.getJSONObject("banks").optJSONObject(msg.bank);if(c==null)return false;
            if(received<c.optLong("started")-120000||received>System.currentTimeMillis()+300000)return false;
            if("saman".equals(msg.bank)&&!BankMessage.hash(msg.account).equals(c.optString("accountHash")))return false;
            String approved=c.optString("sender");
            String id=BankMessage.hash(msg.bank+"|"+msg.canonical);
            JSONObject entry=new JSONObject().put("id",id).put("bank",msg.bank).put("sms",msg.canonical).put("received",received);
            JSONArray q=st.getJSONArray("queue");
            if(approved.isEmpty()){
                // First sender stays local until the user explicitly confirms it.
                String candidate=c.optString("candidate");
                if(!candidate.isEmpty()&&!candidate.equals(sender))return false;
                JSONArray local=c.optJSONArray("candidateQueue");if(local==null)local=new JSONArray();
                for(int i=0;i<local.length();i++)if(id.equals(local.getJSONObject(i).optString("id")))return false;
                if(local.length()>=25){c.put("last","queue_full");write(st);return false;}
                local.put(entry);c.put("candidate",sender).put("candidateQueue",local);write(st);return false;
            }
            if(!approved.equals(sender)){record(c,new JSONObject().put("received",received),"sender_changed");write(st);return false;}
            for(int i=0;i<q.length();i++)if(id.equals(q.getJSONObject(i).optString("id")))return false;
            if(q.length()>=250){c.put("last","queue_full");write(st);return false;}
            q.put(entry);c.put("last","queued");write(st);return true;
        }
    }
    boolean approve(String bank,String candidate,boolean allow)throws Exception{
        if(!bank(bank))return false;
        synchronized(LOCK){
            JSONObject st=read(),c=st.getJSONObject("banks").optJSONObject(bank);
            if(c==null||candidate.isEmpty()||!candidate.equals(c.optString("candidate")))return false;
            JSONArray q=st.getJSONArray("queue"),local=c.optJSONArray("candidateQueue");
            if(allow){
                if(q.length()+local.length()>250)throw new IllegalStateException("Queue full");
                c.put("sender",candidate);
                for(int i=0;i<local.length();i++)q.put(local.getJSONObject(i));
            }
            c.remove("candidate");c.put("candidateQueue",new JSONArray()).put("last",allow?"queued":"sender_rejected");write(st);return allow;
        }
    }
    JSONObject first()throws Exception{return first(java.util.Collections.emptySet());}
    JSONObject first(java.util.Set<String> attempted)throws Exception{
        synchronized(LOCK){
            JSONObject st=read();JSONArray q=st.getJSONArray("queue");if(q.length()==0)return null;
            for(int i=0;i<q.length();i++){
            JSONObject item=q.getJSONObject(i);if(attempted.contains(item.getString("id")))continue;
            JSONObject c=st.getJSONObject("banks").optJSONObject(item.optString("bank"));
            if(c==null)continue;
            return new JSONObject(item.toString()).put("token",c.getString("token"));
            }return null;
        }
    }
    void complete(JSONObject item,String result)throws Exception{
        synchronized(LOCK){
            JSONObject st=read(),c=st.getJSONObject("banks").optJSONObject(item.optString("bank"));if(c==null||!item.optString("token").equals(c.optString("token")))return;
            JSONArray q=st.getJSONArray("queue"),next=new JSONArray();
            boolean found=false;
            for(int i=0;i<q.length();i++){JSONObject entry=q.getJSONObject(i);if(!found&&entry.optString("id").equals(item.optString("id")))found=true;else next.put(entry);}
            if(!found)return;
            record(c,item,result);
            if("review_required".equals(result))c.put("review",c.optInt("review")+1);
            else if(!"imported".equals(result)&&!"duplicate".equals(result))c.put("rejected",c.optInt("rejected")+1);
            st.put("queue",next);write(st);
        }
    }
    void transientFailure(JSONObject item)throws Exception{
        synchronized(LOCK){
            JSONObject st=read(),c=st.getJSONObject("banks").optJSONObject(item.optString("bank"));
            if(c!=null&&item.optString("token").equals(c.optString("token"))){JSONArray q=st.getJSONArray("queue");
                for(int i=0;i<q.length();i++)if(item.getString("id").equals(q.getJSONObject(i).getString("id"))){
                    JSONObject failed=q.getJSONObject(i);q.remove(i);q.put(failed.put("state","retry"));break;
                }
                c.put("last","retry");write(st);}
        }
    }
}
