package io.github.constantdynamics.orbit.receiver;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import io.github.constantdynamics.orbit.notify.Channels;
import io.github.constantdynamics.orbit.notify.ReminderScheduler;
import io.github.constantdynamics.orbit.timer.TimerController;
import io.github.constantdynamics.orbit.widget.Widgets;

/**
 * Boot, app update, clock and time-zone changes, exact-alarm permission changes:
 * re-arm every reminder from the stored snapshot (dropping ones > 2 min late),
 * restore the timer (or finish it if it ended while the phone was off) and
 * refresh the widgets.
 */
public class SystemReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (action == null) return;
        switch (action) {
            case Intent.ACTION_BOOT_COMPLETED:
            case Intent.ACTION_MY_PACKAGE_REPLACED:
            case Intent.ACTION_TIME_CHANGED:
            case Intent.ACTION_TIMEZONE_CHANGED:
            case AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED:
                break;
            default:
                return;
        }
        Context c = context.getApplicationContext();
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                restoreAll(c);
            } finally {
                pending.finish();
            }
        }, "orbit-restore").start();
    }

    /**
     * Re-arm everything from the stored state. Also run when the app starts: a force stop
     * (or Samsung putting the app to sleep) cancels all alarms without any broadcast.
     */
    public static void restoreAll(Context c) {
        try {
            Channels.ensure(c);
            ReminderScheduler.reschedule(c, true);
            TimerController.restore(c);
            Widgets.refreshAll(c);
        } catch (RuntimeException e) {
            Log.e("OrbitSystem", "restore failed", e);
        }
    }
}
