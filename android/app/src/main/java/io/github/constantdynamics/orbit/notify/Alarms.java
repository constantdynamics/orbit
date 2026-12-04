package io.github.constantdynamics.orbit.notify;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.os.Build;

/** AlarmManager helpers: exact (when allowed) for timer ends and reminders, windowed for widgets. */
public final class Alarms {

    private Alarms() {}

    public static boolean canExact(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = c.getSystemService(AlarmManager.class);
        return am != null && am.canScheduleExactAlarms();
    }

    /** Wakes the device at `at` (exact when permitted, otherwise as close as Android allows). */
    public static void exact(Context c, long at, PendingIntent pi) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        try {
            if (canExact(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    /** Non-waking alarm delivered within `windowMs` after `at` (widget refresh). */
    public static void window(Context c, long at, long windowMs, PendingIntent pi) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.setWindow(AlarmManager.RTC, at, windowMs, pi);
    }

    public static void cancel(Context c, PendingIntent pi) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null && pi != null) am.cancel(pi);
    }
}
