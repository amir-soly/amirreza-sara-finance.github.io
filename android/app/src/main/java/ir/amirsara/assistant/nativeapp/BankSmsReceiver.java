package ir.amirsara.assistant.nativeapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

public final class BankSmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent){
        if(!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction()))return;
        PendingResult result=goAsync();
        new Thread(()->{
            try{
                SmsMessage[] parts=Telephony.Sms.Intents.getMessagesFromIntent(intent);
                if(parts==null||parts.length==0)return;
                String sender=BankMessage.sender(parts[0].getOriginatingAddress());
                if(sender.isEmpty())return;
                StringBuilder body=new StringBuilder();
                for(SmsMessage p:parts){
                    if(!sender.equals(BankMessage.sender(p.getOriginatingAddress()))||p.getMessageBody()==null)return;
                    body.append(p.getMessageBody());if(body.length()>1800)return;
                }
                BankMessage parsed=BankMessage.parse(body.toString());
                // NO inbox access, NO general forwarding, NO SMS/OTP logs.
                SmsVault vault=new SmsVault(context);
                long now=System.currentTimeMillis();
                if(parsed==null){
                    String bank=BankMessage.unsupportedBank(body.toString());
                    if(bank!=null&&vault.unsupported(bank,sender,now))BankNotice.show(context,bank,"format-"+bank,"format");
                    return;
                }
                String id=BankMessage.hash(parsed.bank+"|"+parsed.canonical);
                if(vault.accept(parsed,sender,now)){
                    BankNotice.show(context,parsed.bank,id,"queued");
                    SmsWorker.schedule(context);
                }else{
                    org.json.JSONObject info=vault.info().getJSONObject(parsed.bank);
                    if(!info.optBoolean("active")&&vault.suggest(parsed,sender))BankNotice.show(context,parsed.bank,"guide-"+parsed.bank,"candidate");
                    else if("sender_changed".equals(info.optString("last")))BankNotice.show(context,parsed.bank,"sender-"+parsed.bank,"candidate");
                    else if(sender.equals(info.optString("candidate")))BankNotice.show(context,parsed.bank,"candidate-"+parsed.bank,"candidate");
                    else if("queue_full".equals(info.optString("last")))BankNotice.show(context,parsed.bank,"full-"+parsed.bank,"queue_full");
                }
            }catch(Exception ignored){}finally{result.finish();}
        },"bank-sms-receive").start();
    }
}
