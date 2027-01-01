package ir.amirsara.assistant.nativeapp;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

final class BankMessage {
    final String bank, canonical, account;
    private BankMessage(String bank, String canonical, String account) {
        this.bank=bank; this.canonical=canonical; this.account=account;
    }
    static String normalize(String value) {
        if(value==null) return "";
        StringBuilder s=new StringBuilder();
        for(char c:value.toCharArray()){
            if(c>='۰'&&c<='۹') c=(char)('0'+c-'۰');
            else if(c>='٠'&&c<='٩') c=(char)('0'+c-'٠');
            else if(c=='ي') c='ی'; else if(c=='ك') c='ک';
            else if(c=='\u00a0'||c=='\u202f'||c=='\u200c') c=' ';
            else if(c=='\r')c='\n';
            if(c=='\r'||(c>='\u200b'&&c<='\u200f')||(c>='\u202a'&&c<='\u202e')||(c>='\u2066'&&c<='\u2069'))continue;
            s.append(c);
        } return s.toString().trim();
    }
    static String sender(String input) {
        String s=normalize(input).replaceAll("[\\s()-]","");
        if(s.matches("00[0-9]+")) s="+"+s.substring(2);
        // Some Android carriers display the same Iranian sender with or without +98.
        if(s.matches("98[0-9]{10}"))s="+"+s;
        if(s.matches("0[0-9]{10}"))s="+98"+s.substring(1);
        return s.matches("[+0-9A-Za-z]{2,30}")?s:"";
    }
    static String account(String value){return normalize(value).replaceAll("[\\s-]","");}
    static String hash(String value) {
        try {
            byte[] b=MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder s=new StringBuilder(); for(byte v:b)s.append(String.format(Locale.ROOT,"%02x",v&255));
            return s.toString();
        }catch(Exception e){throw new IllegalStateException(e);}
    }
    static final String NUM="([0-9]+(?:[,٬][0-9]{3})*)";
    private static String amount(String value){
        if(!value.matches("(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)"))throw new IllegalArgumentException();
        long n=Long.parseLong(value.replace(",","").replace("٬",""));
        if(n<0||n>100000000000000L)throw new IllegalArgumentException();
        return Long.toString(n);
    }
    private static Matcher line(List<String> lines, String regex){
        Pattern p=Pattern.compile(regex);
        for(String l:lines){Matcher m=p.matcher(l);if(m.matches())return m;}
        return null;
    }
    static String unsupportedBank(String raw){
        String t=normalize(raw);
        if(t.matches("(?s).*(رمز|کد|ورود|OTP).*")||!t.matches("(?s).*(برداشت|واریز|انتقال|خرید).*")||!t.matches("(?s).*(مانده|موجودی).*"))return null;
        return t.startsWith("بلو")?"blu":t.startsWith("بانک سامان")?"saman":null;
    }
    static BankMessage parse(String raw){
        try {
            String text=normalize(raw).replaceAll("[ \\t]+"," ").replaceAll("(?m)^ +| +$","")
                .replaceAll("(?m)^(1[34][0-9]{2}[./-][0-9]{1,2}[./-][0-9]{1,2}) +([0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?)$","$1\n$2")
                .replaceAll("(?m)^([0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?) +(1[34][0-9]{2}[./-][0-9]{1,2}[./-][0-9]{1,2})$","$1\n$2");
            if(text.length()>1800||Pattern.compile("رمز|کد\\s*(?:ورود|تایید|تأیید|یکبار)|ورود به درگاه").matcher(text).find())return null;
            List<String> l=new ArrayList<>();for(String p:text.split("\\n"))if(!p.trim().isEmpty())l.add(p.trim());
            if(l.size()<5)return null;
            Matcher date=line(l,"(1[34][0-9]{2})[./-]([0-9]{1,2})[./-]([0-9]{1,2})");
            Matcher time=line(l,"([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?");
            if(date==null||time==null)return null;
            int m=Integer.parseInt(date.group(2)),d=Integer.parseInt(date.group(3));
            if(m<1||m>12||d<1||d>(m<=6?31:30)||Integer.parseInt(time.group(1))>23||Integer.parseInt(time.group(2))>59||(time.group(3)!=null&&Integer.parseInt(time.group(3))>59))return null;
            String dt=date.group(1)+"/"+date.group(2)+"/"+date.group(3),tm=time.group();
            if(l.get(0).equals("بلو")){
                String title=l.get(1).replace("رُند","رند").replace("رِند","رند");
                if(title.equals("انتقال پل")||title.equals("کارت به کارت")){
                    String all=String.join(" ",l);
                    boolean debit=all.contains("از حساب شما پرید"),credit=all.contains("به حساب شما نشست");
                    if(debit==credit)return null;
                    title=debit?"برداشت پول":"واریز پول";
                }
                boolean income=title.equals("واریز پول"),round=title.matches("برداشت\\s+ر[ُ]?ند");
                if(!income&&!round&&!title.equals("برداشت پول"))return null;
                Matcher bal=line(l,"موجودی\\s*:\\s*"+NUM+"\\s*ریال");
                if(bal==null)return null;
                int balanceIndex=l.indexOf(bal.group());
                if(balanceIndex<=2)return null;
                String transaction=String.join(" ",l.subList(2,balanceIndex)).replaceAll("\\s+"," ");
                Matcher main=Pattern.compile(NUM+"\\s*ریال").matcher(transaction);
                if(!main.find()||transaction.contains(income?"از حساب شما پرید":"به حساب شما نشست")||!transaction.contains(income?"به حساب شما نشست":"از حساب شما پرید"))return null;
                String a=amount(main.group(1));
                if(!round&&main.find())return null;
                if(Long.parseLong(a)<5)return null;
                String extra="";
                if(round){
                    Matcher r=Pattern.compile("و\\s+"+NUM+"\\s*ریال\\s+هم\\s+ر[ُ]?ند\\s+شد").matcher(transaction);
                    if(!r.find())return null;
                    extra="\nو "+amount(r.group(1))+" ریال هم رند شد.";
                }
                String canonical="بلو\n"+title+"\nدوست عزیز، "+a+" ریال\n"+(income?"به حساب شما نشست.":"از حساب شما پرید.")+extra+"\nموجودی: "+amount(bal.group(1))+" ریال\n"+tm+"\n"+dt;
                return new BankMessage("blu",canonical,"");
            }
            if(l.get(0).equals("بانک سامان")){
                Matcher a=Pattern.compile("^(برداشت|واریز)\\s+مبلغ\\s+"+NUM+"(?:\\s*ریال)?$").matcher(l.get(1));
                Matcher bal=line(l,"مانده\\s*:?\\s*"+NUM+"(?:\\s*ریال)?");
                if(!a.matches()||bal==null)return null;
                boolean income=a.group(1).equals("واریز");
                String direction=income?"به":"از";
                Matcher ac=line(l,direction+"\\s+([0-9]+(?:-[0-9]+){1,5})");
                if(ac==null||Long.parseLong(amount(a.group(2)))<5)return null;
                String desc=!income&&line(l,"خرید\\s*کالا")!=null?"\nخریدکالا":"";
                String canonical="بانک سامان\n"+a.group(1)+" مبلغ "+amount(a.group(2))+" ریال"+desc+"\n"+direction+" "+ac.group(1)+"\nمانده "+amount(bal.group(1))+"\n"+dt+"\n"+tm;
                return new BankMessage("saman",canonical,account(ac.group(1)));
            }
        }catch(RuntimeException ignored){}
        return null;
    }
}
