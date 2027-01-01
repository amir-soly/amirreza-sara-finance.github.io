package ir.amirsara.assistant.nativeapp;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;

final class BankNotice {
    private static final String CHANNEL="bank_updates_v1";
    static boolean enabled(Context c){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        NotificationChannel channel=nm.getNotificationChannel(CHANNEL);
        return nm.areNotificationsEnabled() && (channel==null||channel.getImportance()!=NotificationManager.IMPORTANCE_NONE);
    }
    static void show(Context c,String bank,String id,String result){
        try{
            NotificationManager nm=c.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"ثبت پیامک بانکی",NotificationManager.IMPORTANCE_DEFAULT));
            if(!enabled(c))return;
            String text;
            switch(result){
                case "queued":text="روی گوشی ذخیره شد. پس از اتصال، همگام می‌شود.";break;
                case "candidate":text="برای شروع ثبت، فرستنده بانک را تأیید کن.";break;
                case "imported":text="تراکنش ثبت شد. برای بررسی و نوشتن توضیح لمس کن.";break;
                case "duplicate":nm.cancel(id,1);return;
                case "review_required":text="یک ثبت مشابه پیدا شد. تراکنش‌ها را بررسی کن.";break;
                case "retry":text="ارسال انجام نشد. دوباره تلاش می‌کنم.";break;
                case "auth":text="اتصال بانک معتبر نیست. تنظیمات را بررسی کن.";break;
                case "format":text="قالب پیامک شناخته نشد. مبلغ را بررسی کن.";break;
                case "queue_full":text="صف پر است. این پیامک ذخیره نشد.";break;
                default:text="تراکنش ثبت نشد. وضعیت را در برنامه بررسی کن.";
            }
            Intent intent=new Intent(c,MainActivity.class).setAction("ir.amirsara.SMS_REVIEW")
                .putExtra("bank",bank).putExtra("setup","candidate".equals(result)||"auth".equals(result))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent tap=PendingIntent.getActivity(c,id.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
            Notification n=new Notification.Builder(c,CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("امیررضا و سارا • "+("blu".equals(bank)?"بلو":"سامان"))
                .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
                .setOnlyAlertOnce(!"imported".equals(result)).setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(tap).build();
            nm.notify(id,1,n);
        }catch(RuntimeException ignored){ /* Notification policy cannot interrupt persistence. */ }
    }
}
