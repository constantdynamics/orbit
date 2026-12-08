package io.github.constantdynamics.orbit.core;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.List;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the Vandaag widget derives from snapshot.today[]: the dial blocks, the next item,
 * the "vrij tot / bezet tot" label and the "N van M gedaan" progress. Pure; JVM-testable.
 * Only data the snapshot really has is used (no sleep arc: the snapshot carries no sleep window).
 */
public final class DayModel {

    private DayModel() {}

    /** Local midnight of the day that contains {@code now}. */
    public static long dayStart(long now, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(now);
        c.set(Calendar.HOUR_OF_DAY, 0);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    /** Minutes since local midnight (may exceed 1440 for times on the next day). */
    public static double minuteOfDay(long ms, long dayStart) {
        return (ms - dayStart) / 60_000.0;
    }

    /** Timed agenda moments of today as dial blocks (all-day items and tasks are not blocks). */
    public static List<DialMath.Block> blocks(JSONArray today, long now, TimeZone tz, int fallbackColor) {
        List<DialMath.Block> out = new ArrayList<>();
        if (today == null) return out;
        long d0 = dayStart(now, tz);
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null || !"moment".equals(Json.str(it, "kind"))) continue;
            Long s = Json.lngOrNull(it, "startMs");
            Long e = Json.lngOrNull(it, "endMs");
            if (s == null || e == null || e <= s) continue;
            out.add(new DialMath.Block(minuteOfDay(s, d0), minuteOfDay(e, d0), Colors.parse(Json.str(it, "color"), fallbackColor)));
        }
        return out;
    }

    /** The first item that has not happened yet: not done and starting after now (earliest first). */
    public static JSONObject nextItem(JSONArray today, long now) {
        JSONObject best = null;
        long bestStart = Long.MAX_VALUE;
        if (today == null) return null;
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null || Json.bool(it, "done", false)) continue;
            Long s = Json.lngOrNull(it, "startMs");
            if (s == null || s <= now) continue;
            if (s < bestStart) {
                best = it;
                bestStart = s;
            }
        }
        return best;
    }

    /** Merged busy intervals [start, end] (ms) of today's timed moments, sorted. */
    static List<long[]> busy(JSONArray today) {
        List<long[]> list = new ArrayList<>();
        if (today == null) return list;
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null || !"moment".equals(Json.str(it, "kind"))) continue;
            Long s = Json.lngOrNull(it, "startMs");
            Long e = Json.lngOrNull(it, "endMs");
            if (s != null && e != null && e > s) list.add(new long[] { s, e });
        }
        Collections.sort(list, (a, b) -> Long.compare(a[0], b[0]));
        List<long[]> merged = new ArrayList<>();
        for (long[] iv : list) {
            long[] last = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            // Back-to-back blocks (gap under a minute) count as one busy stretch.
            if (last != null && iv[0] <= last[1] + 60_000L) last[1] = Math.max(last[1], iv[1]);
            else merged.add(new long[] { iv[0], iv[1] });
        }
        return merged;
    }

    /**
     * "bezet tot 13:15" while a moment runs, "vrij tot 12:30" before the next one today, else
     * "verder vrij". Stays true between widget refreshes (unlike "45 min vrij").
     */
    public static String freeLabel(JSONArray today, long now, TimeZone tz) {
        long midnight = Timeline.nextMidnight(now, tz);
        for (long[] iv : busy(today)) {
            if (iv[0] <= now && now < iv[1]) return "bezet tot " + (iv[1] >= midnight ? "middernacht" : Fmt.clock(iv[1], tz));
            if (iv[0] > now && iv[0] < midnight) return "vrij tot " + Fmt.clock(iv[0], tz);
        }
        return "verder vrij";
    }

    /** Fraction 0..1 of today's tasks that are done, or -1 when there are none. */
    public static float doneFraction(int done, int open) {
        int total = done + open;
        return total <= 0 ? -1f : Math.max(0f, Math.min(1f, done / (float) total));
    }
}
