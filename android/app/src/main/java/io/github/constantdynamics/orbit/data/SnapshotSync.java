package io.github.constantdynamics.orbit.data;

import android.content.Context;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.SnapshotOps;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.notify.ReminderScheduler;
import io.github.constantdynamics.orbit.timer.TimerController;
import io.github.constantdynamics.orbit.widget.Widgets;
import org.json.JSONArray;
import org.json.JSONObject;

/** sync(snapshot): persist it (with pending optimistic edits), adopt the timer, re-arm reminders, refresh widgets. */
public final class SnapshotSync {

    private SnapshotSync() {}

    public static void apply(Context c, JSONObject incoming) {
        long now = System.currentTimeMillis();
        long snapAt = Json.lng(incoming, "at", now);
        synchronized (OrbitStore.LOCK) {
            // Actions the app has not seen yet stay visible.
            JSONArray queued = OrbitStore.queued(c);
            for (int i = 0; i < queued.length(); i++) {
                JSONObject a = queued.optJSONObject(i);
                if (a != null && SnapshotOps.shouldReapply(a, 0, snapAt)) SnapshotOps.apply(incoming, a);
            }
            // Delivered ones only while this snapshot may predate the app applying them.
            JSONArray overlays = OrbitStore.overlays(c);
            JSONArray keep = new JSONArray();
            for (int i = 0; i < overlays.length(); i++) {
                JSONObject o = overlays.optJSONObject(i);
                JSONObject a = Json.obj(o, "action");
                long deliveredAt = Json.lng(o, "deliveredAt", 0);
                if (a == null || SnapshotOps.isSettled(deliveredAt, snapAt, now)) continue;
                keep.put(o);
                if (SnapshotOps.shouldReapply(a, deliveredAt, snapAt)) SnapshotOps.apply(incoming, a);
            }
            OrbitStore.putOverlays(c, keep);
            OrbitStore.putSnapshot(c, incoming);
        }
        TimerController.adopt(c, TimerState.fromJson(Json.obj(incoming, "timer")), Json.lng(incoming, "timerAt", 0));
        ReminderScheduler.reschedule(c, false);
        Widgets.refreshAll(c);
    }
}
