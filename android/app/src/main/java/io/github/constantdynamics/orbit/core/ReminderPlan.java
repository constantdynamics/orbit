package io.github.constantdynamics.orbit.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;

/**
 * Which reminders get an exact alarm. Rules:
 *  - at most the next {@link #MAX_ALARMS} (by time);
 *  - never more than {@link #GRACE_MS} late (e.g. after a reboot) — older ones are dropped;
 *  - a firing (id + time) that already happened is never scheduled again;
 *  - snoozes ("Over 10 min") are merged in;
 *  - when two reminders share an id the earliest wins.
 * Pure; JVM-testable.
 */
public final class ReminderPlan {

    private ReminderPlan() {}

    public static final int MAX_ALARMS = 60;
    public static final long GRACE_MS = 2 * 60_000L;
    /** A reminder delivered later than this (Doze, device off) is no longer shown. */
    public static final long MAX_LATE_ON_FIRE_MS = 10 * 60_000L;

    public static List<Reminder> parse(JSONArray arr) {
        List<Reminder> out = new ArrayList<>();
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) {
            Reminder r = Reminder.fromJson(arr.optJSONObject(i));
            if (r != null) out.add(r);
        }
        return out;
    }

    public static JSONArray toJson(List<Reminder> list) {
        JSONArray a = new JSONArray();
        for (Reminder r : list) a.put(r.toJson());
        return a;
    }

    public static List<Reminder> select(List<Reminder> fromSnapshot, List<Reminder> snoozes, Set<String> firedKeys, long now) {
        List<Reminder> all = new ArrayList<>();
        if (fromSnapshot != null) all.addAll(fromSnapshot);
        if (snoozes != null) all.addAll(snoozes);
        List<Reminder> keep = new ArrayList<>();
        for (Reminder r : all) {
            if (r.atMs < now - GRACE_MS) continue;
            if (firedKeys != null && firedKeys.contains(r.fireKey())) continue;
            keep.add(r);
        }
        Collections.sort(keep, (a, b) -> Long.compare(a.atMs, b.atMs));
        Set<String> ids = new HashSet<>();
        List<Reminder> out = new ArrayList<>();
        for (Reminder r : keep) {
            if (!ids.add(r.id)) continue;
            out.add(r);
            if (out.size() >= MAX_ALARMS) break;
        }
        return out;
    }

    /** Previously scheduled ids that are no longer wanted (their alarms must be cancelled). */
    public static Set<String> toCancel(Set<String> previouslyScheduled, List<Reminder> wanted) {
        Set<String> keep = new HashSet<>();
        for (Reminder r : wanted) keep.add(r.id);
        Set<String> out = new HashSet<>();
        if (previouslyScheduled == null) return out;
        for (String id : previouslyScheduled) if (!keep.contains(id)) out.add(id);
        return out;
    }

    /** Wanted reminders whose alarm is new or changed (others are already set correctly). */
    public static List<Reminder> toSchedule(Map<String, String> scheduledSignatures, List<Reminder> wanted) {
        List<Reminder> out = new ArrayList<>();
        for (Reminder r : wanted) {
            String prev = scheduledSignatures == null ? null : scheduledSignatures.get(r.id);
            if (!r.signature().equals(prev)) out.add(r);
        }
        return out;
    }

    /** Should a reminder that fires now still be shown? */
    public static boolean shouldShow(Reminder r, long now) {
        return now - r.atMs <= MAX_LATE_ON_FIRE_MS;
    }

    /** Snoozes that are still pending (not fired, not long past). */
    public static List<Reminder> pruneSnoozes(List<Reminder> snoozes, Set<String> firedKeys, long now) {
        List<Reminder> out = new ArrayList<>();
        for (Reminder r : snoozes) {
            if (firedKeys != null && firedKeys.contains(r.fireKey())) continue;
            if (r.atMs < now - 60 * 60_000L) continue;
            out.add(r);
        }
        return out;
    }
}
