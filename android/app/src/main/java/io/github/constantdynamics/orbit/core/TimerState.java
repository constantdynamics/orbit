package io.github.constantdynamics.orbit.core;

import org.json.JSONObject;

/**
 * Mirror of the web app's TimerState (src/domain/types.ts) plus the same
 * start/pause/resume/extend/stop math as src/store/actions.ts. Immutable-ish:
 * every operation returns a new instance. Pure; JVM-testable.
 */
public final class TimerState {

    public static final String RUNNING = "running";
    public static final String PAUSED = "paused";

    public final String sessionId;
    public final String label;
    public final String icon;
    public final String taskId;
    public final String occurrenceKey;
    public final int durationMin;
    public final String status;
    public final long startedMs;
    /** Running: epoch ms when it ends. Paused: ignored. */
    public final long endsMs;
    /** Paused: ms left. Running: ignored. */
    public final long remainingMs;

    public TimerState(
        String sessionId,
        String label,
        String icon,
        String taskId,
        String occurrenceKey,
        int durationMin,
        String status,
        long startedMs,
        long endsMs,
        long remainingMs
    ) {
        this.sessionId = sessionId;
        this.label = label == null ? "" : label;
        this.icon = icon;
        this.taskId = taskId;
        this.occurrenceKey = occurrenceKey;
        this.durationMin = durationMin;
        this.status = PAUSED.equals(status) ? PAUSED : RUNNING;
        this.startedMs = startedMs;
        this.endsMs = endsMs;
        this.remainingMs = remainingMs;
    }

    // ---- JSON -----------------------------------------------------------------

    public static TimerState fromJson(JSONObject o) {
        if (o == null) return null;
        String sessionId = Json.str(o, "sessionId");
        if (sessionId == null) return null;
        return new TimerState(
            sessionId,
            Json.str(o, "label"),
            Json.str(o, "icon"),
            Json.str(o, "taskId"),
            Json.str(o, "occurrenceKey"),
            Json.integer(o, "durationMin", 25),
            Json.str(o, "status"),
            Json.lng(o, "startedMs", 0),
            Json.lng(o, "endsMs", 0),
            Json.lng(o, "remainingMs", 0)
        );
    }

    public static TimerState fromJson(String s) {
        return fromJson(Json.parse(s));
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        Json.put(o, "sessionId", sessionId);
        Json.put(o, "label", label);
        Json.put(o, "icon", icon);
        Json.put(o, "taskId", taskId);
        Json.put(o, "occurrenceKey", occurrenceKey);
        Json.put(o, "durationMin", durationMin);
        Json.put(o, "status", status);
        Json.put(o, "startedMs", startedMs);
        Json.put(o, "endsMs", endsMs);
        Json.put(o, "remainingMs", remainingMs);
        return o;
    }

    // ---- Queries --------------------------------------------------------------

    public boolean isRunning() {
        return RUNNING.equals(status);
    }

    public boolean isPaused() {
        return PAUSED.equals(status);
    }

    public long totalMs() {
        return Math.max(1, durationMin) * 60_000L;
    }

    /** Ms left at `now` (never negative). */
    public long remainingAt(long now) {
        return isRunning() ? Math.max(0, endsMs - now) : Math.max(0, remainingMs);
    }

    /** 0..1 share of the session that has passed at `now`. */
    public float progressAt(long now) {
        double p = 1.0 - (double) remainingAt(now) / (double) totalMs();
        return (float) Math.max(0, Math.min(1, p));
    }

    /** A running timer whose end time has passed. */
    public boolean isDue(long now) {
        return isRunning() && endsMs <= now;
    }

    /** Minutes actually focused when stopped early at `now` (same rounding as stopTimer in JS). */
    public int focusedMinAt(long now) {
        long remaining = remainingAt(now);
        return (int) Math.max(0, Math.round((durationMin * 60_000.0 - remaining) / 60_000.0));
    }

    // ---- Transitions ----------------------------------------------------------

    /** New running timer (minutes clamped to 1..600 like the web app). */
    public static TimerState start(String sessionId, String label, String icon, String taskId, String occurrenceKey, double minutes, long now) {
        int m = (int) Math.max(1, Math.min(600, Math.round(minutes)));
        long ms = m * 60_000L;
        return new TimerState(sessionId, label, icon, taskId, occurrenceKey, m, RUNNING, now, now + ms, ms);
    }

    public TimerState paused(long now) {
        if (!isRunning()) return this;
        return new TimerState(sessionId, label, icon, taskId, occurrenceKey, durationMin, PAUSED, startedMs, endsMs, Math.max(0, endsMs - now));
    }

    public TimerState resumed(long now) {
        if (!isPaused()) return this;
        return new TimerState(sessionId, label, icon, taskId, occurrenceKey, durationMin, RUNNING, startedMs, now + remainingMs, remainingMs);
    }

    /** "+5 min": a running timer extends from max(end, now); a paused one adds to the remaining time. */
    public TimerState extended(int minutes, long now) {
        long add = minutes * 60_000L;
        if (isRunning()) {
            return new TimerState(sessionId, label, icon, taskId, occurrenceKey, durationMin + minutes, RUNNING, startedMs, Math.max(endsMs, now) + add, remainingMs);
        }
        return new TimerState(sessionId, label, icon, taskId, occurrenceKey, durationMin + minutes, PAUSED, startedMs, endsMs, remainingMs + add);
    }

    /** `ended` payload for the timer action. */
    public static JSONObject ended(boolean completed, int focusedMin) {
        JSONObject o = new JSONObject();
        Json.put(o, "completed", completed);
        Json.put(o, "focusedMin", focusedMin);
        return o;
    }

    public boolean sameAs(TimerState other) {
        return other != null && toJson().toString().equals(other.toJson().toString());
    }
}
