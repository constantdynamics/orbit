package io.github.constantdynamics.orbit.core;

import java.util.Calendar;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/** "Wat nu?" timeline selection and widget refresh boundaries. Pure; JVM-testable. */
public final class Timeline {

    private Timeline() {}

    /** The timeline covers 12 hours from the snapshot; after that the widget asks to open the app. */
    public static final long HORIZON_MS = 12 * 3_600_000L;
    /** Widgets refresh at least this often. */
    public static final long MAX_REFRESH_MS = 30 * 60_000L;

    /** Index of the entry with the latest `from` ≤ now, or -1 (none yet / empty). */
    public static int currentIndex(JSONArray timeline, long now) {
        int best = -1;
        long bestFrom = Long.MIN_VALUE;
        if (timeline == null) return -1;
        for (int i = 0; i < timeline.length(); i++) {
            JSONObject e = timeline.optJSONObject(i);
            if (e == null) continue;
            long from = Json.lng(e, "from", Long.MAX_VALUE);
            if (from <= now && from >= bestFrom) {
                best = i;
                bestFrom = from;
            }
        }
        return best;
    }

    /** The step to show now (may be null = nothing to do). */
    public static JSONObject currentStep(JSONObject snapshot, long now) {
        if (snapshot == null) return null;
        JSONArray tl = Json.arr(snapshot, "nextTimeline");
        int i = currentIndex(tl, now);
        return i < 0 ? null : Json.obj(tl.optJSONObject(i), "step");
    }

    /** True when the snapshot can no longer say what to do now (older than its 12 h horizon). */
    public static boolean isStale(JSONObject snapshot, long now) {
        if (snapshot == null) return true;
        long at = Json.lng(snapshot, "at", 0);
        return now - at > HORIZON_MS || at - now > HORIZON_MS;
    }

    /**
     * Next moment a widget's content changes: the next timeline step, the next start/end of
     * a today item, the snapshot's horizon and local midnight — at most MAX_REFRESH_MS ahead.
     */
    public static long nextBoundary(JSONObject snapshot, long now, TimeZone tz) {
        return nextBoundary(snapshot, now, tz, MAX_REFRESH_MS);
    }

    /** Dial cadence: the Vandaag widget's satellite moves 0.28°/min, so refresh at least every 15 min. */
    public static final long DIAL_REFRESH_MS = 15 * 60_000L;

    /** As {@link #nextBoundary(JSONObject, long, TimeZone)} but at most {@code maxMs} ahead. */
    public static long nextBoundary(JSONObject snapshot, long now, TimeZone tz, long maxMs) {
        long next = now + Math.max(60_000L, Math.min(maxMs, MAX_REFRESH_MS));
        next = Math.min(next, nextMidnight(now, tz));
        if (snapshot == null) return next;
        JSONArray tl = Json.arr(snapshot, "nextTimeline");
        for (int i = 0; i < tl.length(); i++) {
            long from = Json.lng(tl.optJSONObject(i), "from", 0);
            if (from > now) next = Math.min(next, from);
        }
        JSONArray today = Json.arr(snapshot, "today");
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            Long s = Json.lngOrNull(it, "startMs");
            Long e = Json.lngOrNull(it, "endMs");
            if (s != null && s > now) next = Math.min(next, s);
            if (e != null && e > now) next = Math.min(next, e);
        }
        long horizon = Json.lng(snapshot, "at", now) + HORIZON_MS;
        if (horizon > now) next = Math.min(next, horizon + 1000);
        return Math.max(next, now + 1000);
    }

    public static long nextMidnight(long now, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(now);
        c.add(Calendar.DAY_OF_YEAR, 1);
        c.set(Calendar.HOUR_OF_DAY, 0);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 1);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    /** Local "YYYY-MM-DD" like dateKey() in the web app. */
    public static String dateKey(long now, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(now);
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }
}
