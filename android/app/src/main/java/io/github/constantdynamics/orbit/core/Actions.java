package io.github.constantdynamics.orbit.core;

import java.security.SecureRandom;
import org.json.JSONObject;

/** Builders for NativeAction JSON (src/native/bridge.ts) and ids. Pure; JVM-testable. */
public final class Actions {

    private Actions() {}

    private static final String ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
    private static final SecureRandom RANDOM = new SecureRandom();

    /** Same shape as newId() in src/domain/ids.ts: prefix + "-" + 12 random [a-z0-9]. */
    public static String newId(String prefix) {
        StringBuilder sb = new StringBuilder(prefix).append('-');
        for (int i = 0; i < 12; i++) sb.append(ALPHABET.charAt(RANDOM.nextInt(36)));
        return sb.toString();
    }

    public static JSONObject quickAdd(String text, String listId, long at) {
        JSONObject o = base("quickAdd", at);
        Json.put(o, "text", text);
        Json.put(o, "listId", listId);
        return o;
    }

    /** timer = the new state (or, when ended, the last state); ended = null for start/pause/resume/+5. */
    public static JSONObject timer(TimerState timer, JSONObject ended, long at) {
        JSONObject o = base("timer", at);
        Json.put(o, "timer", timer == null ? null : timer.toJson());
        Json.put(o, "ended", ended);
        return o;
    }

    public static JSONObject prepDone(String occurrenceKey, String stepId, long at) {
        JSONObject o = base("prepDone", at);
        Json.put(o, "occurrenceKey", occurrenceKey);
        Json.put(o, "stepId", stepId);
        return o;
    }

    public static JSONObject taskDone(String taskId, long at) {
        JSONObject o = base("taskDone", at);
        Json.put(o, "taskId", taskId);
        return o;
    }

    public static JSONObject open(String route, long at) {
        JSONObject o = base("open", at);
        Json.put(o, "route", route);
        return o;
    }

    private static JSONObject base(String type, long at) {
        JSONObject o = new JSONObject();
        Json.put(o, "type", type);
        Json.put(o, "at", at);
        return o;
    }

    /** Actions whose effect is shown optimistically in the widgets until the app has applied them. */
    public static boolean isOptimistic(JSONObject action) {
        String t = Json.str(action, "type");
        return "taskDone".equals(t) || "prepDone".equals(t) || "quickAdd".equals(t);
    }
}
