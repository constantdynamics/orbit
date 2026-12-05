package io.github.constantdynamics.orbit.notify;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Build;
import android.os.SystemClock;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Fmt;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * The live focus-timer notification in Planetarium style (DecoratedCustomViewStyle with
 * custom views: a one-line "Focus · 24:13 · label" + 4 dp bar collapsed; a big count-down,
 * the activity badge and an 8 dp bar with "Klaar om …" expanded) and the "Focus klaar" alert.
 * Accent a1 (setColor and the bars), the mono planet small icon, line-only action icons.
 * Text uses the system notification text appearances, so it reads on light and dark shades.
 */
public final class TimerNotification {

    private TimerNotification() {}

    public static final int ID = 4201;
    public static final int ID_DONE = 4202;
    private static final String DEFAULT_ICON = "timer";

    public static Notification build(Context c, TimerState t, long now) {
        Channels.ensure(c);
        Theme th = Theme.of(OrbitStore.snapshot(c));
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, Channels.TIMER)
            .setSmallIcon(R.drawable.ic_stat_orbit)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setLocalOnly(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setColor(th.accent)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(Nav.open(c, Nav.ROUTE_FOCUS));
        if (t == null) return b.setContentTitle("Focustimer").build();

        String label = t.label.isEmpty() ? "Focus" : t.label;
        String status = Fmt.timerStatus(t, now, TimeZone.getDefault());
        String icon = t.icon == null ? DEFAULT_ICON : t.icon;
        b.setContentTitle(label)
            .setContentText(status)
            .setSubText(t.isPaused() ? "Gepauzeerd" : "Focus")
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(collapsed(c, t, th, label, now))
            .setCustomBigContentView(expanded(c, t, th, label, icon, now));

        if (t.isRunning()) {
            b.addAction(R.drawable.ic_ph_pause, "Pauze", action(c, ActionReceiver.TIMER_PAUSE));
        } else {
            b.addAction(R.drawable.ic_ph_play, "Hervat", action(c, ActionReceiver.TIMER_RESUME));
        }
        b.addAction(R.drawable.ic_ph_plus, "+5 min", action(c, ActionReceiver.TIMER_PLUS5));
        b.addAction(R.drawable.ic_ph_stop, "Stop", action(c, ActionReceiver.TIMER_STOP));
        return b.build();
    }

    /** Collapsed: one line "Focus · 24:13 · label" and a 4 dp bar. */
    private static RemoteViews collapsed(Context c, TimerState t, Theme th, String label, long now) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_timer_collapsed);
        String prefix = t.isPaused() ? "Gepauzeerd" : "Focus";
        // Chronometer formats with %s: a literal % in the label must be escaped, or only the time shows.
        String format = prefix + " · %s · " + label.replace("%", "%%");
        rv.setChronometer(R.id.n_chrono, SystemClock.elapsedRealtime() + t.remainingAt(now), format, t.isRunning());
        rv.setChronometerCountDown(R.id.n_chrono, true);
        progress(c, rv, th, t.progressAt(now));
        return rv;
    }

    /** Expanded: big count-down + label + badge, then an 8 dp bar and "Klaar om 14:35". */
    private static RemoteViews expanded(Context c, TimerState t, Theme th, String label, String icon, long now) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_timer_expanded);
        rv.setImageViewBitmap(R.id.n_badge, Graphics.badge(c, icon, th.accent, th, 48));
        rv.setTextViewText(R.id.n_label, label);
        rv.setChronometer(R.id.n_chrono, SystemClock.elapsedRealtime() + t.remainingAt(now), null, t.isRunning());
        rv.setChronometerCountDown(R.id.n_chrono, true);
        String status = t.isPaused() || t.remainingAt(now) <= 0
            ? Fmt.timerStatus(t, now, TimeZone.getDefault())
            : Fmt.endsAt(t.endsMs, TimeZone.getDefault());
        rv.setTextViewText(R.id.n_status, status);
        progress(c, rv, th, t.progressAt(now));
        return rv;
    }

    /**
     * Progress fill in a1 on a faint a1 track. The shade can be light or dark: on Android 12+ the host
     * picks the colour by night mode when it applies the views; before that we decide from our own
     * uiMode (the timer re-posts every 15 s, so it follows a switch). On a light shade a1 is darkened.
     */
    private static void progress(Context c, RemoteViews rv, Theme th, float fraction) {
        int level = fraction <= 0f ? 0 : Math.max(300, Math.round(Math.min(1f, fraction) * 10_000));
        rv.setInt(R.id.n_prog_fill, "setImageLevel", level);
        rv.setInt(R.id.n_prog_track, "setImageAlpha", 64);
        int light = th.accentOnLight();
        int dark = th.accent | 0xFF000000;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            rv.setColorInt(R.id.n_prog_fill, "setColorFilter", light, dark);
            rv.setColorInt(R.id.n_prog_track, "setColorFilter", light, dark);
        } else {
            int night = c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
            int color = night == Configuration.UI_MODE_NIGHT_YES ? dark : light;
            rv.setInt(R.id.n_prog_fill, "setColorFilter", color);
            rv.setInt(R.id.n_prog_track, "setColorFilter", color);
        }
    }

    private static PendingIntent action(Context c, String action) {
        return Nav.broadcast(c, Nav.action(c, action, "timer"));
    }

    /** Post (or refresh) the live notification without the service. */
    public static void post(Context c, TimerState t) {
        try {
            NotificationManagerCompat.from(c).notify(ID, build(c, t, System.currentTimeMillis()));
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS not granted
        }
    }

    /** High-importance "Focus klaar" with sound + vibration and actions "+5 min" / "Klaar". */
    public static void showDone(Context c, TimerState last) {
        JSONObject snap = OrbitStore.snapshot(c);
        JSONObject notify = Json.obj(snap, "notify");
        if (notify != null && (!Json.bool(notify, "enabled", true) || !Json.bool(notify, "timer", true))) return;
        Channels.ensure(c);
        Theme th = Theme.of(snap);
        String label = last.label.isEmpty() ? "Focus" : last.label;
        Notification n = new NotificationCompat.Builder(c, Channels.TIMER_DONE)
            .setSmallIcon(R.drawable.ic_stat_orbit)
            .setLargeIcon(Graphics.badge(c, "check-circle", th.accent, th, 48))
            .setContentTitle("Focus klaar")
            .setContentText(label + " · " + Fmt.duration(last.durationMin) + " gefocust")
            .setColor(th.accent)
            .setSubText("Focus")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(Nav.open(c, Nav.ROUTE_FOCUS))
            .addAction(R.drawable.ic_ph_plus, "+5 min", Nav.broadcast(c, Nav.action(c, ActionReceiver.TIMER_AGAIN, last.sessionId)
                .putExtra(ActionReceiver.EXTRA_TIMER, last.toJson().toString())))
            .addAction(R.drawable.ic_ph_check, "Klaar", Nav.broadcast(c, Nav.action(c, ActionReceiver.TIMER_DONE_DISMISS, last.sessionId)))
            .build();
        try {
            NotificationManagerCompat.from(c).notify(ID_DONE, n);
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS not granted
        }
    }

    public static void cancelDone(Context c) {
        NotificationManagerCompat.from(c).cancel(ID_DONE);
    }
}
