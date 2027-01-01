package ir.amirsara.assistant.nativeapp;
import org.junit.Test;
import static org.junit.Assert.*;
public class BankMessageTest {
    @Test public void bluDepositWrapped(){
        BankMessage m=BankMessage.parse("بلو\nواریز پول\nآزمایشی عزیز،\n12,300,000ریال به حساب\nشما نشست.\nموجودی: 13,456,789 ریال\n۶:۵۳\n۱۴۰۵.۱۰.۸");
        assertNotNull(m);assertEquals("blu",m.bank);assertTrue(m.canonical.contains("12300000 ریال\nبه حساب شما نشست."));
        assertFalse(m.canonical.contains("آزمایشی"));assertTrue(m.canonical.endsWith("6:53\n1405/10/8"));
    }
    @Test public void bluExpenseAndRound(){
        BankMessage m=BankMessage.parse("بلو\nبرداشت رُند\nآزمایشی عزیز،\n۱۸۰,۰۰۰ریال از حساب شما پرید.\nو ۳۰,۰۰۰ ریال هم رند شد.\nموجودی: ۱,۰۱۳,۴۵۶ ریال\n۲۳:۰۱\n۱۴۰۵.۱۰.۹");
        assertNotNull(m);assertTrue(m.canonical.contains("30000 ریال هم رند شد"));
        assertNotNull(BankMessage.parse("بلو\nبرداشت پول\nآزمایشی 123,000ریال\nاز حساب\nشما پرید.\nموجودی: 345000 ریال\n10:13\n1405.10.8"));
    }
    @Test public void samanDepositAndExpense(){
        BankMessage m=BankMessage.parse("بانک سامان\nواریز مبلغ 12,300,000ریال\nبه 1234-567-8901234-5\nمانده 12,345,678\n1405/10/10\n10:13");
        assertNotNull(m);assertEquals("saman",m.bank);assertEquals("123456789012345",m.account);
        assertTrue(m.canonical.contains("واریز مبلغ 12300000 ریال"));
        BankMessage debit=BankMessage.parse("بانک سامان\nبرداشت مبلغ 250,000\nخریدکالا\nاز 1234-567-8901234-5\nمانده 8,000,000\n1405/10/10\n18:34:03");
        assertNotNull(debit);assertTrue(debit.canonical.contains("خریدکالا"));
    }
    @Test public void ignoresNonTransactionAndIncomplete(){
        assertNull(BankMessage.parse("بانک سامان\nورود به درگاه بانکی\n1405/10/10\n09:57:24"));
        assertNull(BankMessage.parse("بلو\nرمز پویا 123456\nموجودی: 900000 ریال\n1405/10/10\n09:57"));
        assertNull(BankMessage.parse("بلو\nانتقال پل\n100000 ریال"));
        assertNull(BankMessage.parse("بانک سامان\nواریز مبلغ 12,3ریال\nبه 1234-567-8901234-5\nمانده 1000\n1405/10/10\n10:13"));
        assertNull(BankMessage.parse("بلو\nبرداشت پول\n120000 ریال از حساب شما پرید.\nموجودی: 10000 ریال\n25:13\n1405/10/10"));
    }
    @Test public void normalizesSenderAndAccount(){
        assertEquals("+989123456789",BankMessage.sender("00989123456789"));
        assertEquals("+989123456789",BankMessage.sender("09123456789"));
        assertEquals("+989123456789",BankMessage.sender("۰۹۱۲۳۴۵۶۷۸۹"));
        assertEquals("",BankMessage.sender("https://fake.example"));
        assertEquals("12345678",BankMessage.account("۱۲۳۴-۵۶۷۸"));
    }

    @Test public void transferAndSpacing(){
        String s="بلو\r\nانتقال پل\r\nدوست عزیز، 12,000 ریال از حساب شما پرید.\r\nموجودی: 41,000 ریال\r\n۱۴۰۵.۱۰.۱۱ ۹:۲۷";
        assertNotNull(BankMessage.parse(s));
        assertNull(BankMessage.parse(s.replace("از حساب شما پرید","نامشخص")));
        assertNull(BankMessage.parse(s.replace("12,000","12,000 ریال و 4,000")));
        assertNull(BankMessage.unsupportedBank(s+" رمز پویا"));
        assertEquals("blu",BankMessage.unsupportedBank(s));
    }
}
