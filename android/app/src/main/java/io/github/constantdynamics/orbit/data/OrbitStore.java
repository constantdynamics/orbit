package io.github.constantdynamics.orbit.data;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Reminder;
import io.github.constantdynamics.orbit.core.ReminderPlan;
import io.github.constantdynamics.orbit.core.TimerState;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native persistence. SharedPreferences hold the latest NativeSnapshot, the
 * native timer (+ the time of its last change), the action queue for the app,
 * optimistic overlays and reminder bookkeeping. The web app's own state mirror
 * (saveState/loadState) is a file in filesDir written atomically.
 * All read-modify-write sequences run under {@link #LOCK}.
 */
public final class OrbitStore {

    private OrbitStore() {}

    public static final Object LOCK = new Object();

    private static final String PREFS = "orbit_native";
    private static final String K_SNAPSHOT = "snapshot";
    private static final String K_TIMER = "timer";
    private static final String K_TIMER_AT = "timerAt";
    private static final String K_ACTIONS = "actions";
    private static final String K_OVERLAYS = "overlays";
    private static final String K_REM_SCHEDULED = "remScheduled";
    private static final String K_REM_FIRED = "remFired";
    private static final String K_SNOOZES = "snoozes";
    private static final String STATE_FILE = "orbit-state.json";
    private static final long FIRED_TTL_MS = 3L * 24 * 3_600_000L;

    public static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---- Snapshot --------------------------------------------------------------

    public static JSONObject snapshot(Context c) {
        synchronized (LOCK) {
            return Json.parse(prefs(c).getString(K_SNAPSHOT, null));
        }
    }

    public static void putSnapshot(Context c, JSONObject snapshot) {
        synchronized (LOCK) {
            prefs(c).edit().putString(K_SNAPSHOT, snapshot == null ? null : snapshot.toString()).apply();
        }
    }

    // ---- Timer -----------------------------------------------------------------

    public static TimerState timer(Context c) {
        synchronized (LOCK) {
            return TimerState.fromJson(prefs(c).getString(K_TIMER, null));
        }
    }

    /** Epoch ms of the last timer change known to native (its own, or adopted from JS). */
    public static long timerAt(Context c) {
        synchronized (LOCK) {
            return prefs(c).getLong(K_TIMER_AT, 0);
        }
    }

    public static void putTimer(Context c, TimerState t, long at) {
        synchronized (LOCK) {
            prefs(c).edit().putString(K_TIMER, t == null ? null : t.toJson().toString()).putLong(K_TIMER_AT, at).commit();
        }
    }

    // ---- Action queue (drained by the app) -----------------------------------------

    public static void enqueue(Context c, JSONObject action) {
        synchronized (LOCK) {
            JSONArray q = Json.parseArray(prefs(c).getString(K_ACTIONS, null));
            q.put(action);
            prefs(c).edit().putString(K_ACTIONS, q.toString()).commit();
        }
    }

    public static JSONArray queued(Context c) {
        synchronized (LOCK) {
            return Json.parseArray(prefs(c).getString(K_ACTIONS, null));
        }
    }

    /** Returns and clears the queue; optimistic ones are kept as delivered overlays. */
    public static JSONArray drain(Context c, long now) {
        synchronized (LOCK) {
            JSONArray q = Json.parseArray(prefs(c).getString(K_ACTIONS, null));
            JSONArray overlays = Json.parseArray(prefs(c).getString(K_OVERLAYS, null));
            for (int i = 0; i < q.length(); i++) {
                JSONObject a = q.optJSONObject(i);
                if (a != null && io.github.constantdynamics.orbit.core.Actions.isOptimistic(a)) overlays.put(overlay(a, now));
            }
            prefs(c).edit().putString(K_ACTIONS, "[]").putString(K_OVERLAYS, overlays.toString()).commit();
            return q;
        }
    }

    // ---- Overlays: optimistic actions already delivered to the app ------------------

    public static void addOverlay(Context c, JSONObject action, long deliveredAt) {
        synchronized (LOCK) {
            JSONArray overlays = Json.parseArray(prefs(c).getString(K_OVERLAYS, null));
            overlays.put(overlay(action, deliveredAt));
            prefs(c).edit().putString(K_OVERLAYS, overlays.toString()).apply();
        }
    }

    public static JSONArray overlays(Context c) {
        synchronized (LOCK) {
            return Json.parseArray(prefs(c).getString(K_OVERLAYS, null));
        }
    }

    public static void putOverlays(Context c, JSONArray overlays) {
        synchronized (LOCK) {
            prefs(c).edit().putString(K_OVERLAYS, overlays.toString()).apply();
        }
    }

    private static JSONObject overlay(JSONObject action, long deliveredAt) {
        JSONObject o = new JSONObject();
        Json.put(o, "action", action);
        Json.put(o, "deliveredAt", deliveredAt);
        return o;
    }

    // ---- Reminder bookkeeping ----------------------------------------------------

    /** id → signature of reminders that currently have an alarm. */
    public static Map<String, String> scheduled(Context c) {
        synchronized (LOCK) {
            Map<String, String> out = new HashMap<>();
            JSONObject o = Json.parse(prefs(c).getString(K_REM_SCHEDULED, null));
            if (o == null) return out;
            for (Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                out.put(k, o.optString(k));
            }
            return out;
        }
    }

    public static void putScheduled(Context c, Map<String, String> map) {
        synchronized (LOCK) {
            prefs(c).edit().putString(K_REM_SCHEDULED, new JSONObject(map).toString()).apply();
        }
    }

    public static Set<String> firedKeys(Context c) {
        synchronized (LOCK) {
            Set<String> out = new HashSet<>();
            JSONObject o = Json.parse(prefs(c).getString(K_REM_FIRED, null));
            if (o == null) return out;
            for (Iterator<String> it = o.keys(); it.hasNext(); ) out.add(it.next());
            return out;
        }
    }

    /** Remember a firing; returns false when it was already recorded (= do not show twice). */
    public static boolean markFired(Context c, String fireKey, long now) {
        synchronized (LOCK) {
            JSONObject o = Json.parse(prefs(c).getString(K_REM_FIRED, null));
            if (o == null) o = new JSONObject();
            if (o.has(fireKey)) return false;
            JSONObject kept = new JSONObject();
            for (Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                long t = o.optLong(k, 0);
                if (now - t < FIRED_TTL_MS) Json.put(kept, k, t);
            }
            Json.put(kept, fireKey, now);
            prefs(c).edit().putString(K_REM_FIRED, kept.toString()).commit();
            return true;
        }
    }

    public static List<Reminder> snoozes(Context c) {
        synchronized (LOCK) {
            return ReminderPlan.parse(Json.parseArray(prefs(c).getString(K_SNOOZES, null)));
        }
    }

    public static void putSnoozes(Context c, List<Reminder> list) {
        synchronized (LOCK) {
            prefs(c).edit().putString(K_SNOOZES, ReminderPlan.toJson(list).toString()).commit();
        }
    }

    // ---- Web app state mirror (atomic file) ---------------------------------------------

    public static void saveState(Context c, String json) throws IOException {
        AtomicFile file = new AtomicFile(new File(c.getFilesDir(), STATE_FILE));
        synchronized (LOCK) {
            FileOutputStream out = file.startWrite();
            try {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
            } catch (IOException e) {
                file.failWrite(out);
                throw e;
            }
        }
    }

    public static String loadState(Context c) throws IOException {
        File f = new File(c.getFilesDir(), STATE_FILE);
        synchronized (LOCK) {
            if (!f.exists() && !new File(f.getPath() + ".bak").exists()) return null;
            byte[] bytes = new AtomicFile(f).readFully();
            return new String(bytes, StandardCharsets.UTF_8);
        }
    }
}
