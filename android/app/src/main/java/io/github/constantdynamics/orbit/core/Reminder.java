package io.github.constantdynamics.orbit.core;

import org.json.JSONObject;

/** Mirror of Reminder in src/domain/agenda.ts. Pure; JVM-testable. */
public final class Reminder {

    public static final String SNOOZE_PREFIX = "snooze:";

    public final String id;
    /** prep | start | task | morning | winddown */
    public final String kind;
    public final long atMs;
    public final String title;
    public final String body;
    public final String occurrenceKey;
    public final String stepId;
    public final String taskId;
    public final String icon;
    public final String color;

    public Reminder(String id, String kind, long atMs, String title, String body, String occurrenceKey, String stepId, String taskId, String icon, String color) {
        this.id = id;
        this.kind = kind == null ? "task" : kind;
        this.atMs = atMs;
        this.title = title == null ? "" : title;
        this.body = body == null ? "" : body;
        this.occurrenceKey = occurrenceKey;
        this.stepId = stepId;
        this.taskId = taskId;
        this.icon = icon;
        this.color = color;
    }

    public static Reminder fromJson(JSONObject o) {
        if (o == null || Json.str(o, "id") == null) return null;
        return new Reminder(
            Json.str(o, "id"),
            Json.str(o, "kind"),
            Json.lng(o, "atMs", 0),
            Json.str(o, "title"),
            Json.str(o, "body"),
            Json.str(o, "occurrenceKey"),
            Json.str(o, "stepId"),
            Json.str(o, "taskId"),
            Json.str(o, "icon"),
            Json.str(o, "color")
        );
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        Json.put(o, "id", id);
        Json.put(o, "kind", kind);
        Json.put(o, "atMs", atMs);
        Json.put(o, "title", title);
        Json.put(o, "body", body);
        Json.put(o, "occurrenceKey", occurrenceKey);
        Json.put(o, "stepId", stepId);
        Json.put(o, "taskId", taskId);
        Json.put(o, "icon", icon);
        Json.put(o, "color", color);
        return o;
    }

    /** Identity of one firing: the same id at another time is a new firing. */
    public String fireKey() {
        return id + "@" + atMs;
    }

    /** Notification tag: a snooze replaces the notification of the reminder it came from. */
    public String tag() {
        return id.startsWith(SNOOZE_PREFIX) ? id.substring(SNOOZE_PREFIX.length()) : id;
    }

    /** Signature used to skip re-scheduling alarms that did not change. */
    public String signature() {
        return toJson().toString();
    }

    /** "Over 10 min": the same reminder again, `minutes` from now. */
    public Reminder snoozed(long now, int minutes) {
        String sid = id.startsWith(SNOOZE_PREFIX) ? id : SNOOZE_PREFIX + id;
        return new Reminder(sid, kind, now + minutes * 60_000L, title, body, occurrenceKey, stepId, taskId, icon, color);
    }
}
