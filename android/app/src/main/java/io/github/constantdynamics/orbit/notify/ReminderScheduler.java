package io.github.constantdynamics.orbit.notify;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Reminder;
import io.github.constantdynamics.orbit.core.ReminderPlan;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONObject;

/**
 * Exact alarms for snapshot.reminders (+ snoozes): replace-all semantics, at most the
 * next 60, removed ones cancelled by their stable id, unchanged ones left alone.
 */
public final class ReminderScheduler {

    private ReminderScheduler() {}

    /**
     * @param force re-set every alarm (after boot, app update, clock/time-zone change or a
     *              new exact-alarm permission, when previously set alarms may be gone)
     */
    public static void reschedule(Context c, boolean force) {
        long now = System.currentTimeMillis();
        synchronized (OrbitStore.LOCK) {
            JSONObject snap = OrbitStore.snapshot(c);
            List<Reminder> fromSnapshot = ReminderPlan.parse(Json.arr(snap, "reminders"));
            Set<String> fired = OrbitStore.firedKeys(c);
            List<Reminder> snoozes = ReminderPlan.pruneSnoozes(OrbitStore.snoozes(c), fired, now);
            OrbitStore.putSnoozes(c, snoozes);
            List<Reminder> wanted = ReminderPlan.select(fromSnapshot, snoozes, fired, now);

            Map<String, String> scheduled = OrbitStore.scheduled(c);
            for (String id : ReminderPlan.toCancel(scheduled.keySet(), wanted)) cancel(c, id);
            List<Reminder> todo = ReminderPlan.toSchedule(force ? new HashMap<>() : scheduled, wanted);
            for (Reminder r : todo) {
                Alarms.exact(c, Math.max(r.atMs, now + 500), pendingIntent(c, r));
            }
            Map<String, String> next = new HashMap<>();
            for (Reminder r : wanted) next.put(r.id, r.signature());
            OrbitStore.putScheduled(c, next);
        }
    }

    /** "Over 10 min": schedule the same reminder again. */
    public static void snooze(Context c, Reminder r, int minutes) {
        Reminder s = r.snoozed(System.currentTimeMillis(), minutes);
        synchronized (OrbitStore.LOCK) {
            List<Reminder> list = OrbitStore.snoozes(c);
            list.removeIf(x -> x.id.equals(s.id));
            list.add(s);
            OrbitStore.putSnoozes(c, list);
        }
        reschedule(c, false);
    }

    /** Called when an alarm fires; false when this firing was already handled. */
    public static boolean onFired(Context c, Reminder r) {
        long now = System.currentTimeMillis();
        if (!OrbitStore.markFired(c, r.fireKey(), now)) return false;
        synchronized (OrbitStore.LOCK) {
            Map<String, String> scheduled = OrbitStore.scheduled(c);
            if (scheduled.remove(r.id) != null) OrbitStore.putScheduled(c, scheduled);
            if (r.id.startsWith(Reminder.SNOOZE_PREFIX)) {
                List<Reminder> list = OrbitStore.snoozes(c);
                if (list.removeIf(x -> x.id.equals(r.id))) OrbitStore.putSnoozes(c, list);
            }
        }
        return true;
    }

    private static Intent intent(Context c, String id) {
        return Nav.action(c, ActionReceiver.REMINDER, id);
    }

    private static PendingIntent pendingIntent(Context c, Reminder r) {
        Intent i = intent(c, r.id).putExtra(ActionReceiver.EXTRA_REMINDER, r.toJson().toString());
        return Nav.broadcast(c, i);
    }

    private static void cancel(Context c, String id) {
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, intent(c, id), PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (pi != null) {
            Alarms.cancel(c, pi);
            pi.cancel();
        }
    }
}
