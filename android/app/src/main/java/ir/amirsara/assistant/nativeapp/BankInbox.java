package ir.amirsara.assistant.nativeapp;
import android.content.Context;
import android.database.Cursor;
import android.provider.Telephony;
import org.json.*;
import java.util.regex.*;
import java.util.*;

final class BankInbox {
    // Only typed transaction fields can leave the native scanner. No message text or contact list.
    static JSONObject fields(BankMessage m,String sender)throws Exception{
        String[] lines=m.canonical.split("\n");
        Matcher nums=Pattern.compile("([0-9]+) ریال").matcher(m.canonical);
        if(!nums.find())throw new IllegalArgumentException();
        long amount=Long.parseLong(nums.group(1)),round=0;
        if(lines[1].contains("رند")&&nums.find())round=Long.parseLong(nums.group(1));
        Matcher balance=Pattern.compile("(?:مانده |موجودی: )([0-9]+)").matcher(m.canonical);
        if(!balance.find())throw new IllegalArgumentException();
        boolean blu=m.bank.equals("blu");int n=lines.length;
        return new JSONObject().put("bank",m.bank).put("sender",sender).put("account",m.account)
            .put("rial",amount).put("round",round).put("balance",Long.parseLong(balance.group(1)))
            .put("time",lines[n-(blu?2:1)]).put("date",lines[n-(blu?1:2)])
            .put("type",lines[1].contains("واریز")?"income":"expense")
            .put("purchase",m.canonical.contains("خریدکالا"));
    }
    static JSONObject scan(Context c,long start)throws Exception{
        JSONArray rows=new JSONArray();int unsupported=0;
        Set<String> seen=new HashSet<>();
        try(Cursor cursor=c.getContentResolver().query(Telephony.Sms.Inbox.CONTENT_URI,
            new String[]{"address","body"},"date >= ? AND (body LIKE ? OR body LIKE ? OR body LIKE ?)",
            new String[]{Long.toString(start),"%بلو%","%بانک سامان%","%بانك سامان%"},"date DESC")){
            if(cursor==null)throw new IllegalStateException();
            while(cursor.moveToNext()){
                String sender=BankMessage.sender(cursor.getString(0));
                if(sender.isEmpty())continue;
                String raw=cursor.getString(1);BankMessage m=BankMessage.parse(raw);
                if(m==null){if(BankMessage.unsupportedBank(raw)!=null)unsupported++;continue;}
                if(!seen.add(BankMessage.hash(sender+m.canonical)))continue;
                if(rows.length()>=2000)throw new IllegalArgumentException();
                rows.put(fields(m,sender));
            }
        }
        return new JSONObject().put("rows",rows).put("unsupported",unsupported);
    }
}
