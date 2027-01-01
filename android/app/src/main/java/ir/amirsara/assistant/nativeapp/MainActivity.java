package ir.amirsara.assistant.nativeapp;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.FrameLayout;
import androidx.webkit.*;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.graphics.Insets;
import org.json.JSONObject;
import java.util.Collections;
import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    // AndroidX's DEFAULT_DOMAIN is an unused, reserved local-asset origin, not a remote site.
    // https://developer.android.com/reference/androidx/webkit/WebViewAssetLoader
    private static final String ASSET_HOST=WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final String ORIGIN="https://"+ASSET_HOST;
    private static final String HOME=ORIGIN+"/assets/index.html";
    private static final int SMS_PERMISSION=810,FILE_PICKER=811;
    private WebView web;
    private JavaScriptReplyProxy permissionReply;
    private String permissionId;
    private ValueCallback<Uri[]> files;
    private boolean bridge;

    private long permittedStart;
    private void scan(JavaScriptReplyProxy reply,String rid,long start){
        new Thread(()->{
            try{
                JSONObject result=BankInbox.scan(getApplicationContext(),start);
                runOnUiThread(()->respond(reply,rid,result));
            }catch(Exception e){
                runOnUiThread(()->error(reply,rid,e instanceof IllegalArgumentException?"بازه کوتاه‌تری انتخاب کن.":"خواندن پیامک‌ها ممکن نشد. مجوز پیامک را بررسی کن."));
            }
        },"bank-history").start();
    }
    private void ask(JavaScriptReplyProxy reply,String id,String permission,int code){
        if(permissionReply!=null){error(reply,id,"درخواست دیگری در جریان است.");return;}
        permissionReply=reply;permissionId=id;
        requestPermissions(new String[]{permission},code);
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(0xfff7f8fc);
        web=new WebView(this);web.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));root.addView(web);setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root,(view,insets)->{
            Insets i=insets.getInsets(WindowInsetsCompat.Type.systemBars()|WindowInsetsCompat.Type.displayCutout()|WindowInsetsCompat.Type.ime());
            view.setPadding(i.left,i.top,i.right,i.bottom);return insets;
        });
        ViewCompat.requestApplyInsets(root);
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString()+" AmirSaraNative/1.3");
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setSupportMultipleWindows(false);
        if(android.os.Build.VERSION.SDK_INT>=26)settings.setSafeBrowsingEnabled(true);
        WebViewAssetLoader assets=new WebViewAssetLoader.Builder().addPathHandler("/assets/",new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                Uri u=req.getUrl();
                // Fail closed on the reserved local host: missing files never fall back to the internet.
                if(ASSET_HOST.equals(u.getHost())){
                    if(!isAsset(u))return blocked();
                    WebResourceResponse local=assets.shouldInterceptRequest(u);
                    if(local==null)return blocked();
                    if("/assets/index.html".equals(u.getPath())){
                        Map<String,String> headers=new HashMap<>();
                        if(local.getResponseHeaders()!=null)headers.putAll(local.getResponseHeaders());
                        headers.put("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://script.google.com https://script.googleusercontent.com; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; frame-src 'none'; base-uri 'self'");
                        local.setResponseHeaders(headers);
                    }
                    return local;
                }
                // API traffic may leave the app only for the existing Google Apps Script endpoint.
                // Remote pages, scripts and iframes are not loaded inside this WebView.
                if("https".equals(u.getScheme())&&(u.getPort()==-1||u.getPort()==443)&&
                    (SmsVault.ENDPOINT.equals(u.toString())||("script.googleusercontent.com".equals(u.getHost())&&"/macros/echo".equals(u.getPath()))))return null;
                if("blob".equals(u.getScheme())||"data".equals(u.getScheme()))return null;
                return blocked();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){
                if(!req.isForMainFrame())return true;
                Uri u=req.getUrl();
                if(isAsset(u))return false;
                if("https".equals(u.getScheme())&&!ASSET_HOST.equals(u.getHost()))try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(files!=null)files.onReceiveValue(null);files=callback;
                try{startActivityForResult(params.createIntent(),FILE_PICKER);return true;}
                catch(Exception e){files.onReceiveValue(null);files=null;return false;}
            }
        });
        bridge=WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
        if(!bridge)android.widget.Toast.makeText(this,"برای فعال شدن پیامک، Android System WebView را به‌روز کن.",android.widget.Toast.LENGTH_LONG).show();
        if(bridge) WebViewCompat.addWebMessageListener(web,"NativeBankSms",Collections.singleton(ORIGIN),
            (view,message,origin,isMainFrame,reply)->{
                // Only the bundled main page, never an iframe or an external page. The channel cannot
                // read SMS bodies, send SMS, access files, or retrieve connector credentials.
                if(!isMainFrame||!"https".equals(origin.getScheme())||!ASSET_HOST.equals(origin.getHost())||(origin.getPort()!=-1&&origin.getPort()!=443)||view.getUrl()==null||
                    !isAsset(Uri.parse(view.getUrl()))||!"/assets/index.html".equals(Uri.parse(view.getUrl()).getPath()))return;
                String raw=message.getData();if(raw==null||raw.length()>4096)return;
                handle(raw,reply);
            });
        web.loadUrl(HOME+reviewHash(getIntent()));
        try{JSONObject banks=new SmsVault(this).info();
            if(banks.getJSONObject("blu").optBoolean("active")||banks.getJSONObject("saman").optBoolean("active"))SmsWorker.ensureRecovery(this);
        }catch(Exception ignored){}
        try{if(new SmsVault(this).first()!=null)SmsWorker.schedule(this);}catch(Exception ignored){}
    }
    private static boolean isAsset(Uri u){
        return "https".equals(u.getScheme())&&ASSET_HOST.equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443)&&u.getPath()!=null&&u.getPath().startsWith("/assets/");
    }
    private static WebResourceResponse blocked(){
        return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private String reviewHash(Intent i){
        if(i!=null&&"ir.amirsara.QUICK".equals(i.getAction()))return "#quick";
        if(i==null||!"ir.amirsara.SMS_REVIEW".equals(i.getAction()))return "";
        String b="saman".equals(i.getStringExtra("bank"))?"saman":"blu";
        return i.getBooleanExtra("setup",false)?"#setup-"+b:"#sms-review";
    }
    @Override protected void onNewIntent(Intent i){
        super.onNewIntent(i);setIntent(i);
        String hash=reviewHash(i);
        if(web!=null&&!hash.isEmpty())web.evaluateJavascript("window.dispatchEvent(new CustomEvent('banknotice',{detail:'"+hash+"'}))",null);
    }
    private boolean permitted(){return checkSelfPermission(Manifest.permission.RECEIVE_SMS)==PackageManager.PERMISSION_GRANTED;}
    private void respond(JavaScriptReplyProxy reply,String id,JSONObject data){
        try{reply.postMessage(data.put("id",id).put("ok",true).toString());}catch(Exception ignored){}
    }
    private void error(JavaScriptReplyProxy reply,String id,String message){
        try{reply.postMessage(new JSONObject().put("id",id).put("ok",false).put("error",message).toString());}catch(Exception ignored){}
    }
    private void handle(String raw,JavaScriptReplyProxy reply){
        String id="";
        try{
            JSONObject request=new JSONObject(raw);id=request.getString("id");final String rid=id;
            String action=request.getString("action"),bank=request.optString("bank");SmsVault vault=new SmsVault(this);
            if("history".equals(action)){
                if(permissionReply!=null){error(reply,id,"کمی صبر کن.");return;}
                String iso=request.getString("date");
                java.time.LocalDate day=java.time.LocalDate.parse(iso);
                if(day.isAfter(java.time.LocalDate.now(java.time.ZoneId.of("Asia/Tehran")))||day.getYear()<1970)throw new IllegalArgumentException();
                String label=request.getString("label");
                if(!label.matches("[0-9]{4}/[0-9]{2}/[0-9]{2}"))throw new IllegalArgumentException();
                final long start=day.atStartOfDay(java.time.ZoneId.of("Asia/Tehran")).toInstant().toEpochMilli();
                new AlertDialog.Builder(this).setTitle("مرور پیامک‌های بانک از "+label)
                  .setMessage("فقط این بار صندوق دریافتی برای یافتن تراکنش‌های بلو و سامان از این تاریخ روی گوشی بررسی می‌شود. متن پیامک‌ها ارسال نمی‌شود. ثبت پس از انتخاب و تأیید توست.")
                  .setNegativeButton("انصراف",(d,w)->error(reply,rid,"لغو شد."))
                  .setOnCancelListener(d->error(reply,rid,"لغو شد."))
                  .setPositiveButton("بررسی کن",(d,w)->{
                     if(checkSelfPermission(Manifest.permission.READ_SMS)==PackageManager.PERMISSION_GRANTED)scan(reply,rid,start);
                     else if(permissionReply==null){permittedStart=start;ask(reply,rid,Manifest.permission.READ_SMS,813);}else error(reply,rid,"درخواست دیگری در جریان است.");
                  }).show();return;
            }
            if("settings".equals(action)){
                startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));
                respond(reply,id,new JSONObject());return;
            }
            if("daily".equals(action)){
                DailyPrompt.set(this,request.optBoolean("active"));
                respond(reply,id,new JSONObject().put("active",DailyPrompt.active(this)));return;
            }
            if("testNotice".equals(action)){
                respond(reply,id,new JSONObject().put("sent",DailyPrompt.send(this,-1)));return;
            }
            if("discover".equals(action)){
                vault.discovery(request.optBoolean("active"));respond(reply,id,new JSONObject());return;
            }
            if("suggestions".equals(action)){
                respond(reply,id,vault.suggestions());return;
            }
            if("notifications".equals(action)){
                if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                    {ask(reply,id,Manifest.permission.POST_NOTIFICATIONS,812);return;}
                else if(!BankNotice.enabled(this)||!DailyPrompt.enabled(this))startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));
                respond(reply,id,new JSONObject());return;
            }
            if("status".equals(action)){respond(reply,id,new JSONObject().put("suggested",vault.suggestions().getJSONArray("rows").length()>0).put("daily",DailyPrompt.active(this)).put("dailyAllowed",DailyPrompt.enabled(this))
                .put("backgroundRestricted",android.os.Build.VERSION.SDK_INT>=28&&getSystemService(android.app.ActivityManager.class).isBackgroundRestricted())
                .put("history",checkSelfPermission(Manifest.permission.READ_SMS)==PackageManager.PERMISSION_GRANTED)
                .put("notifications",BankNotice.enabled(this)).put("permission",permitted()).put("banks",vault.info()));return;}
            if("permission".equals(action)){
                if(permitted()){respond(reply,id,new JSONObject().put("granted",true));return;}
                if(permissionReply!=null){error(reply,id,"درخواست مجوز در حال انجام است.");return;}
                new AlertDialog.Builder(this).setTitle("ثبت پیامک بانکی")
                    .setMessage("برای ثبت خودکار، اجازه دریافت پیامک جدید لازم است. فقط پیامک تراکنش بلو و سامان از فرستنده تأییدشده بررسی و اطلاعات مالی ضروری به شیت خودت ارسال می‌شود. پیامک‌های دیگر و رمزها منتقل نمی‌شوند.")
                    .setNegativeButton("فعلاً نه",(d,w)->error(reply,rid,"مجوز دریافت پیامک داده نشد."))
                    .setPositiveButton("ادامه",(d,w)->{permissionReply=reply;permissionId=rid;requestPermissions(new String[]{Manifest.permission.RECEIVE_SMS},SMS_PERMISSION);})
                    .setOnCancelListener(d->error(reply,rid,"مجوز دریافت پیامک داده نشد.")).show();return;
            }
            if("configure".equals(action)){
                if(!permitted()){error(reply,id,"مجوز پیامک فعال نیست.");return;}
                SmsWorker.ensureRecovery(this);
                vault.configure(bank,request.getString("token"),request.getString("url"),request.optString("sender"),request.optString("samanAccount"));
                respond(reply,id,new JSONObject().put("banks",vault.info()).put("permission",true));return;
            }
            if("disable".equals(action)){vault.disable(bank);respond(reply,id,new JSONObject().put("banks",vault.info()).put("permission",permitted()));return;}
            if("disableAll".equals(action)){vault.disable("blu");vault.disable("saman");respond(reply,id,new JSONObject().put("banks",vault.info()).put("permission",permitted()));return;}
            if("retry".equals(action)){SmsWorker.schedule(this);respond(reply,id,new JSONObject());return;}
            if("approve".equals(action)||"reject".equals(action)){
                if(!permitted()){error(reply,id,"مجوز پیامک فعال نیست.");return;}
                JSONObject c=vault.info().optJSONObject(bank);String candidate=c==null?"":c.optString("candidate");
                if(candidate.isEmpty()||!candidate.equals(request.optString("sender"))){error(reply,id,"فرستنده‌ای برای تأیید وجود ندارد.");return;}
                boolean allow="approve".equals(action);
                new AlertDialog.Builder(this).setTitle(allow?"تأیید فرستنده بانکی":"رد فرستنده")
                    .setMessage((allow?"این شماره را با فرستنده رسمی پیامک بانک خود مقایسه کن. پس از تأیید، فقط پیامک‌های تراکنش همین فرستنده ثبت می‌شوند.\n\n":"پیام‌های منتظر این فرستنده ارسال نمی‌شوند.\n\n")+candidate)
                    .setNegativeButton("انصراف",(d,w)->error(reply,rid,"لغو شد."))
                    .setPositiveButton(allow?"تأیید فرستنده":"رد",(d,w)->{
                        try{if(vault.approve(bank,candidate,allow))SmsWorker.schedule(this);
                            getSystemService(android.app.NotificationManager.class).cancel("candidate-"+bank,1);respond(reply,rid,new JSONObject().put("banks",vault.info()).put("permission",permitted()));}
                        catch(Exception e){error(reply,rid,"تغییر فرستنده انجام نشد.");}
                    }).setOnCancelListener(d->error(reply,rid,"لغو شد.")).show();return;
            }
            error(reply,id,"عملیات نامعتبر");
        }catch(Exception e){error(reply,id,"تنظیمات انجام نشد؛ اتصال و اطلاعات بانک را بررسی کنید.");}
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        if((code==812||code==813)&&permissionReply!=null){
            JavaScriptReplyProxy r=permissionReply;String rid=permissionId;permissionReply=null;permissionId=null;
            if(code==813){
                if(checkSelfPermission(Manifest.permission.READ_SMS)==PackageManager.PERMISSION_GRANTED)scan(r,rid,permittedStart);
                else error(r,rid,"اندروید اجازه خواندن سوابق را نداد. مجوز پیامک یا محدودیت نصب را بررسی کن.");
            }else respond(r,rid,new JSONObject());
            return;
        }
        if(code==SMS_PERMISSION&&permissionReply!=null){
            try{respond(permissionReply,permissionId,new JSONObject().put("granted",permitted()));}catch(Exception ignored){}
            permissionReply=null;permissionId=null;
        }
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode==FILE_PICKER&&files!=null){files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode,data));files=null;}
    }
    @Override protected void onResume(){super.onResume();if(web!=null&&bridge)web.evaluateJavascript("window.dispatchEvent(new Event('nativebankresume'))",null);}
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
}
