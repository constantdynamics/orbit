package io.github.constantdynamics.orbit.core;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** Dutch user-facing formatting. Pure; JVM-testable. */
public final class Fmt {

    private Fmt() {}

    public static final Locale NL = Locale.forLanguageTag("nl-NL");

    /** "14:35" (24 h). */
    public static String clock(long ms, TimeZone tz) {
        SimpleDateFormat f = new SimpleDateFormat("HH:mm", NL);
        f.setTimeZone(tz);
        return f.format(new Date(ms));
    }

    /** Whole minutes left, rounded up ("Nog 1 min" for the last minute). */
    public static long minutesLeft(long remainingMs) {
        return Math.max(0, (remainingMs + 59_999) / 60_000);
    }

    /** "12 min", "1 u", "1 u 5 min". */
    public static String duration(long minutes) {
        if (minutes < 60) return minutes + " min";
        long h = minutes / 60;
        long m = minutes % 60;
        return m == 0 ? h + " u" : h + " u " + m + " min";
    }

    /** "12:04" or "1:02:04". */
    public static String mmss(long ms) {
        long s = Math.max(0, (ms + 999) / 1000);
        long h = s / 3600;
        long m = (s % 3600) / 60;
        long sec = s % 60;
        return h > 0 ? String.format(Locale.ROOT, "%d:%02d:%02d", h, m, sec) : String.format(Locale.ROOT, "%d:%02d", m, sec);
    }

    /** "Nog 12 min · tot 14:35" / "Gepauzeerd · nog 12:04". */
    public static String timerStatus(TimerState t, long now, TimeZone tz) {
        if (t == null) return "";
        if (t.isPaused()) return "Gepauzeerd · nog " + mmss(t.remainingMs);
        long left = t.remainingAt(now);
        if (left <= 0) return "Klaar";
        return "Nog " + duration(minutesLeft(left)) + " · tot " + clock(t.endsMs, tz);
    }

    /** "3 open · 1 te laat" for the Vandaag widget header. */
    public static String counts(int open, int overdue, int done) {
        if (open <= 0) return done > 0 ? "Alles gedaan" : "Niets open";
        return overdue > 0 ? open + " open · " + overdue + " te laat" : open + " open";
    }

    private static final String[] DAYS = { "Zo", "Ma", "Di", "Wo", "Do", "Vr", "Za" };
    private static final String[] MONTHS = { "jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec" };

    /** "Do 3 dec" (widget header). Fixed Dutch abbreviations: Java's nl CLDR gives "do 3 dec.". */
    public static String dateShort(long now, TimeZone tz) {
        java.util.Calendar c = java.util.Calendar.getInstance(tz);
        c.setTimeInMillis(now);
        return DAYS[c.get(java.util.Calendar.DAY_OF_WEEK) - 1] + " " + c.get(java.util.Calendar.DAY_OF_MONTH) + " "
            + MONTHS[c.get(java.util.Calendar.MONTH)];
    }

    /** "2 van 9 gedaan" (today's tasks). */
    public static String doneOf(int done, int total) {
        return done + " van " + total + " gedaan";
    }

    /** "Klaar om 14:35" (timer end). */
    public static String endsAt(long endsMs, TimeZone tz) {
        return "Klaar om " + clock(endsMs, tz);
    }

    /** "Vrijdag 4 december" — used when the stored snapshot is from another day. */
    public static String dateLabel(long now, TimeZone tz) {
        SimpleDateFormat f = new SimpleDateFormat("EEEE d MMMM", NL);
        f.setTimeZone(tz);
        String s = f.format(new Date(now));
        return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }
}
