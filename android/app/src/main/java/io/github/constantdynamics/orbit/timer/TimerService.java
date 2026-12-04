package io.github.constantdynamics.orbit.timer;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.notify.TimerNotification;

/**
 * Foreground service (type specialUse, "Focus timer") that keeps the live timer
 * notification up while a timer runs or is paused. It redraws the progress ring
 * every 15 s and finishes the timer at its end (the exact alarm is the backup
 * when the process sleeps).
 */
public class TimerService extends Service {

    private static final long TICK_MS = 15_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;

    /**
     * startForegroundService() was called and the service has not reached startForeground()
     * yet. Stopping it in that window crashes the app ("did not then call startForeground"),
     * so {@link #stop} leaves it to onStartCommand, which re-reads the (now empty) timer.
     */
    private static volatile boolean startPending;

    /** Start or refresh the service for the stored timer. */
    public static void update(Context c) {
        Context app = c.getApplicationContext();
        try {
            startPending = true;
            ContextCompat.startForegroundService(app, new Intent(app, TimerService.class));
        } catch (RuntimeException e) {
            startPending = false;
            // Background start not allowed (e.g. after a time change): show it without the service.
            TimerState t = OrbitStore.timer(app);
            if (t != null) TimerNotification.post(app, t);
        }
    }

    public static void stop(Context c) {
        if (startPending) return;
        Context app = c.getApplicationContext();
        app.stopService(new Intent(app, TimerService.class));
        NotificationManagerCompat.from(app).cancel(TimerNotification.ID);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        long now = System.currentTimeMillis();
        TimerState t = OrbitStore.timer(this);
        // Always enter the foreground first: startForegroundService() demands it.
        Notification n = TimerNotification.build(this, t, now);
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(TimerNotification.ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(TimerNotification.ID, n);
            }
        } catch (RuntimeException e) {
            startPending = false;
            if (t != null) TimerNotification.post(this, t);
            stopSelf();
            return START_NOT_STICKY;
        }
        startPending = false;
        // stop() may have skipped stopService() while we were starting: look again.
        t = OrbitStore.timer(this);
        if (t == null) {
            finish();
            return START_NOT_STICKY;
        }
        if (t.isDue(now)) {
            handler.post(tick);
        } else {
            schedule(t, now);
        }
        return START_STICKY;
    }

    private void tick() {
        long now = System.currentTimeMillis();
        TimerState t = OrbitStore.timer(this);
        if (t == null) {
            finish();
            return;
        }
        if (t.isDue(now)) {
            // Stops this service through TimerController.render().
            TimerController.finishIfDue(this, true);
            return;
        }
        TimerNotification.post(this, t);
        schedule(t, now);
    }

    private void schedule(TimerState t, long now) {
        handler.removeCallbacks(tick);
        if (!t.isRunning()) return;
        long left = t.endsMs - now;
        handler.postDelayed(tick, Math.max(200, Math.min(TICK_MS, left + 50)));
    }

    private void finish() {
        handler.removeCallbacks(tick);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tick);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
