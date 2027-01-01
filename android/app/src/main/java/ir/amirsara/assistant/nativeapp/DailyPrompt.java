package ir.amirsara.assistant.nativeapp;
import android.app.*;
import android.content.*;
import androidx.work.*;
import java.time.*;
import java.util.concurrent.TimeUnit;

public final class DailyPrompt extends Worker {
    static final String CHANNEL="daily_check_v1";
    static final int[] HOURS={10,16,21};
    static final String[] TEXT={"برای امروز پرداختی در پیش داری؟","امروز چه خرجی داشتی؟ با یک لمس ثبتش کن.","خرج‌های امروز و تراکنش‌های بانکی را مرور کن."};
    public DailyPrompt(Context c,WorkerParameters p){super(c,p);}
    static boolean active(Context c){return c.getSharedPreferences("daily",0).getBoolean("active",false);}
    static boolean enabled(Context c){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        NotificationChannel ch=nm.getNotificationChannel(CHANNEL);
        return nm.areNotificationsEnabled()&&(ch==null||ch.getImportance()!=0);
    }
    static void set(Context c,boolean on){
        c.getSharedPreferences("daily",0).edit().putBoolean("active",on).apply();
        for(int i=0;i<3;i++){
            String name="daily-expense-"+i;
            if(!on){WorkManager.getInstance(c).cancelUniqueWork(name);continue;}
            ZonedDateTime now=ZonedDateTime.now(),target=now.withHour(HOURS[i]).withMinute(0).withSecond(0).withNano(0);
            if(!target.isAfter(now))target=target.plusDays(1);
            PeriodicWorkRequest job=new PeriodicWorkRequest.Builder(DailyPrompt.class,24,TimeUnit.HOURS)
                .setInitialDelay(Duration.between(now,target).toMillis(),TimeUnit.MILLISECONDS)
                .setInputData(new Data.Builder().putInt("slot",i).build()).build();
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(name,ExistingPeriodicWorkPolicy.KEEP,job);
        }
    }
    static boolean send(Context c,int slot){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"یادآوری روزانه",NotificationManager.IMPORTANCE_DEFAULT));
        if(!enabled(c))return false;
        Intent launch=new Intent(c,MainActivity.class).setAction("ir.amirsara.QUICK")
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap=PendingIntent.getActivity(c,701,launch,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify(710+slot,new Notification.Builder(c,CHANNEL).setSmallIcon(R.drawable.hamro_notice)
            .setContentTitle("همرو").setContentText(slot<0?"اعلان آزمایشی • برای ثبت سریع لمس کن":TEXT[slot])
            .setContentIntent(tap).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build());
        return true;
    }
    @Override public Result doWork(){
        Context c=getApplicationContext();int i=getInputData().getInt("slot",0);
        int h=LocalTime.now().getHour();
        if(active(c)&&h>=HOURS[i]&&h<HOURS[i]+3&&h<23)send(c,i);
        return Result.success();
    }
}
