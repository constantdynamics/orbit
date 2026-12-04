package io.github.constantdynamics.orbit.data;

import android.content.Context;
import io.github.constantdynamics.orbit.OrbitNativePlugin;
import io.github.constantdynamics.orbit.core.Actions;
import io.github.constantdynamics.orbit.core.SnapshotOps;
import org.json.JSONObject;

/**
 * Delivers a NativeAction to the web app: emitted as an "action" event when the
 * WebView is alive and listening, otherwise appended to the queue that
 * drainActions() returns. Never both. Optimistic effects (task ticked, prep
 * done, quick add) are applied to the stored snapshot right away.
 */
public final class ActionBus {

    private ActionBus() {}

    public static void dispatch(Context c, JSONObject action) {
        long now = System.currentTimeMillis();
        if (Actions.isOptimistic(action)) {
            synchronized (OrbitStore.LOCK) {
                JSONObject snap = OrbitStore.snapshot(c);
                if (snap != null && SnapshotOps.apply(snap, action)) OrbitStore.putSnapshot(c, snap);
            }
        }
        OrbitNativePlugin plugin = OrbitNativePlugin.live();
        if (plugin != null && plugin.emitAction(action)) {
            if (Actions.isOptimistic(action)) OrbitStore.addOverlay(c, action, now);
        } else {
            OrbitStore.enqueue(c, action);
        }
    }
}
