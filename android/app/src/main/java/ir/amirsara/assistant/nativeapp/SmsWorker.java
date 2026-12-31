package ir.amirsara.assistant.nativeapp;

import android.content.Context;
import android.Manifest;
import android.content.pm.PackageManager;
import androidx.annotation.NonNull;
import androidx.work.*;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

public final class SmsWorker extends Worker {
    public SmsWorker(@NonNull Context context,@NonNull WorkerParameters parameters){super(context,parameters);}
    static void schedule(Context context){
        OneTimeWorkRequest request=new OneTimeWorkRequest.Builder(SmsWorker.class)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build();
        WorkManager.getInstance(context).enqueueUniqueWork("bank-sms-outbox",ExistingWorkPolicy.APPEND_OR_REPLACE,request);
    }
    @NonNull @Override public Result doWork(){
        SmsVault vault=new SmsVault(getApplicationContext());
        if(getApplicationContext().checkSelfPermission(Manifest.permission.RECEIVE_SMS)!=PackageManager.PERMISSION_GRANTED)return Result.retry();
        try{
            for(int i=0;i<10&&!isStopped();i++){
                JSONObject item=vault.first();if(item==null)return Result.success();
                try{
                    // Server independently checks signed connector, bank, account, date and duplicate.
                    String answer=send(item);
                    vault.complete(item,answer);
                }catch(Exception e){vault.transientFailure(item);return Result.retry();}
            }
            return vault.first()==null?Result.success():Result.retry();
        }catch(Exception e){return Result.retry();}
    }
    private static String send(JSONObject item)throws Exception{
        URL url=new URL(SmsVault.ENDPOINT);
        byte[] body=new JSONObject().put("action","ingestSms").put("token",item.getString("token"))
            .put("sms",item.getString("sms")).toString().getBytes(StandardCharsets.UTF_8);
        for(int hop=0;hop<4;hop++){
            HttpURLConnection c=(HttpURLConnection)url.openConnection();
            try{
                c.setConnectTimeout(15000);c.setReadTimeout(20000);c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                if(hop==0){
                    c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","text/plain; charset=utf-8");
                    c.setFixedLengthStreamingMode(body.length);try(OutputStream out=c.getOutputStream()){out.write(body);}
                }else c.setRequestMethod("GET");
                int code=c.getResponseCode();
                if(code==301||code==302||code==303){
                    String location=c.getHeaderField("Location");if(location==null)throw new IllegalStateException("Redirect missing");
                    URL dest=new URL(url,location);
                    // Apps Script content response redirect only; never resend token or SMS to any redirect.
                    if(!"https".equals(dest.getProtocol())||!"script.googleusercontent.com".equals(dest.getHost())||(dest.getPort()!=-1&&dest.getPort()!=443))throw new SecurityException("Invalid redirect");
                    url=dest;continue;
                }
                if(code!=200)throw new IllegalStateException("HTTP "+code);
                ByteArrayOutputStream result=new ByteArrayOutputStream();
                try(InputStream in=c.getInputStream()){byte[] bytes=new byte[2048];int n;while((n=in.read(bytes))!=-1){result.write(bytes,0,n);if(result.size()>32768)throw new IllegalStateException("Response too long");}}
                JSONObject response=new JSONObject(result.toString("UTF-8"));
                if(response.optInt("protocol")!=3)throw new IllegalStateException("Backend protocol");
                if(response.optBoolean("ok")){
                    String status=response.optString("result");
                    if("imported".equals(status)||"duplicate".equals(status)||"review_required".equals(status))return status;
                    throw new IllegalStateException("Unexpected response");
                }
                String error=response.optString("error");
                if(error.contains("SMS connector not authorized")||error.contains("different Saman account")||
                    error.contains("outside the active import period")||error.contains("Unsupported")||error.contains("Unknown")||
                    error.contains("Invalid SMS")||error.contains("Missing SMS"))return "rejected";
                // Lock, connectivity, Sheets and other unexpected errors remain queued.
                throw new IllegalStateException("Backend retry");
            }finally{c.disconnect();}
        }
        throw new IllegalStateException("Too many redirects");
    }
}
