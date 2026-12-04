package io.github.constantdynamics.orbit.notify;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Context;
import android.content.res.ColorStateList;
import android.os.Build;
import android.os.SystemClock;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Colors;
import io.github.constantdynamics.orbit.core.Fmt;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * The live focus-timer notification (DecoratedCustomViewStyle with custom
 * collapsed/expanded RemoteViews: icon, label, count-down Chronometer, status
 * line, progress ring/bar in the palette) and the "Klaar!" alert.
 * Text uses the system notification text appearances, so it reads in light and dark.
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
            .setCustomContentView(collapsed(c, t, th, label, status, icon, now))
            .setCustomBigContentView(expanded(c, t, th, label, status, icon, now));

        if (t.isRunning()) {
            b.addAction(R.drawable.ic_ph_pause, "Pauze", action(c, ActionReceiver.TIMER_PAUSE));
        } else {
            b.addAction(R.drawable.ic_ph_play, "Hervat", action(c, ActionReceiver.TIMER_RESUME));
        }
        b.addAction(R.drawable.ic_ph_plus, "+5 min", action(c, ActionReceiver.TIMER_PLUS5));
        b.addAction(R.drawable.ic_ph_stop, "Stop", action(c, ActionReceiver.TIMER_STOP));
        return b.build();
    }

    private static RemoteViews collapsed(Context c, TimerState t, Theme th, String label, String status, String icon, long now) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_timer_collapsed);
        rv.setImageViewResource(R.id.n_icon, Icons.res(c, icon));
        rv.setInt(R.id.n_icon, "setColorFilter", th.accent);
        bindText(rv, t, label, status, now);
        rv.setProgressBar(R.id.n_progress, 1000, Math.round(t.progressAt(now) * 1000), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            rv.setColorStateList(R.id.n_progress, "setProgressTintList", ColorStateList.valueOf(th.accent));
            rv.setColorStateList(R.id.n_progress, "setProgressBackgroundTintList", ColorStateList.valueOf(Colors.withAlpha(th.accent, 0.25f)));
        }
        return rv;
    }

    private static RemoteViews expanded(Context c, TimerState t, Theme th, String label, String status, String icon, long now) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_timer_expanded);
        rv.setImageViewBitmap(R.id.n_ring, Graphics.ring(c, t.progressAt(now), th.accent, th.accent2, 64, icon, th.accent));
        bindText(rv, t, label, status, now);
        return rv;
    }

    private static void bindText(RemoteViews rv, TimerState t, String label, String status, long now) {
        rv.setTextViewText(R.id.n_label, label);
        rv.setTextViewText(R.id.n_status, status);
        long remaining = t.remainingAt(now);
        rv.setChronometer(R.id.n_chrono, SystemClock.elapsedRealtime() + remaining, null, t.isRunning());
        rv.setChronometerCountDown(R.id.n_chrono, true);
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

    /** High-importance "Klaar!" with sound + vibration and actions "+5 min" / "Klaar". */
    public static void showDone(Context c, TimerState last) {
        JSONObject snap = OrbitStore.snapshot(c);
        JSONObject notify = Json.obj(snap, "notify");
        if (notify != null && (!Json.bool(notify, "enabled", true) || !Json.bool(notify, "timer", true))) return;
        Channels.ensure(c);
        Theme th = Theme.of(snap);
        String label = last.label.isEmpty() ? "Focus" : last.label;
        Notification n = new NotificationCompat.Builder(c, Channels.TIMER_DONE)
            .setSmallIcon(R.drawable.ic_stat_orbit)
            .setLargeIcon(Graphics.badge(c, last.icon == null ? DEFAULT_ICON : last.icon, th.accent, 64))
            .setContentTitle("Klaar!")
            .setContentText(label + " · " + Fmt.duration(last.durationMin) + " gefocust")
            .setColor(th.accent)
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
