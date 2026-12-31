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
                if(parsed!=null&&new SmsVault(context).accept(parsed,sender,System.currentTimeMillis()))SmsWorker.schedule(context);
            }catch(Exception ignored){}finally{result.finish();}
        },"bank-sms-receive").start();
    }
}
