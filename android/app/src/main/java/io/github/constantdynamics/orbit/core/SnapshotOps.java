package io.github.constantdynamics.orbit.core;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Optimistic edits of the stored NativeSnapshot (JSON) for things done outside
 * the app — a task ticked in the widget, a prep step marked done, a quick add —
 * so widgets update instantly, plus the rules that decide which of those edits
 * still have to be re-applied on top of a snapshot that arrives from JS.
 * Pure; JVM-testable.
 */
public final class SnapshotOps {

    private SnapshotOps() {}

    /** How long after delivery a sync may still predate the app applying an action. */
    public static final long DELIVERY_SLACK_MS = 1500;
    /** Delivered overlays are forgotten after this, whatever happens. */
    public static final long OVERLAY_TTL_MS = 10 * 60_000L;

    /** Apply one NativeAction's visible effect. Returns true when something changed. */
    public static boolean apply(JSONObject snap, JSONObject action) {
        if (snap == null || action == null) return false;
        String type = Json.str(action, "type");
        if ("taskDone".equals(type)) return markTaskDone(snap, Json.str(action, "taskId"));
        if ("prepDone".equals(type)) return markPrepDone(snap, Json.str(action, "occurrenceKey"), Json.str(action, "stepId"));
        if ("quickAdd".equals(type)) return addQuickItem(snap, Json.str(action, "text"), Json.str(action, "listId"), Json.lng(action, "at", 0));
        return false;
    }

    public static boolean markTaskDone(JSONObject snap, String taskId) {
        if (taskId == null) return false;
        boolean changed = false;
        JSONArray today = Json.arr(snap, "today");
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null || !taskId.equals(Json.str(it, "taskId")) || Json.bool(it, "done", false)) continue;
            boolean wasOverdue = Json.bool(it, "overdue", false);
            Json.put(it, "done", true);
            Json.put(it, "overdue", false);
            JSONObject counts = Json.obj(snap, "counts");
            if (counts != null) {
                Json.put(counts, "open", Math.max(0, Json.integer(counts, "open", 0) - 1));
                Json.put(counts, "done", Json.integer(counts, "done", 0) + 1);
                if (wasOverdue) Json.put(counts, "overdue", Math.max(0, Json.integer(counts, "overdue", 0) - 1));
            }
            changed = true;
        }
        if (changed) Json.put(snap, "today", sortDoneLast(today));
        changed |= replaceSteps(snap, taskId, null, null);
        changed |= dropReminders(snap, "task", taskId, null, null);
        return changed;
    }

    public static boolean markPrepDone(JSONObject snap, String occurrenceKey, String stepId) {
        if (occurrenceKey == null || stepId == null) return false;
        boolean changed = replaceSteps(snap, null, occurrenceKey, stepId);
        changed |= dropReminders(snap, "prep", null, occurrenceKey, stepId);
        return changed;
    }

    /** Shows a quick-added task as an open task row until the app has parsed and synced it. */
    public static boolean addQuickItem(JSONObject snap, String text, String listId, long at) {
        if (text == null || text.trim().isEmpty()) return false;
        String id = "quick:" + at;
        JSONArray today = Json.arr(snap, "today");
        for (int i = 0; i < today.length(); i++) {
            if (id.equals(Json.str(today.optJSONObject(i), "id"))) return false;
        }
        String icon = "check-circle";
        JSONArray lists = Json.arr(snap, "lists");
        for (int i = 0; i < lists.length(); i++) {
            JSONObject l = lists.optJSONObject(i);
            if (listId != null && listId.equals(Json.str(l, "id")) && Json.str(l, "icon") != null) icon = Json.str(l, "icon");
        }
        JSONObject item = new JSONObject();
        Json.put(item, "id", id);
        Json.put(item, "kind", "task");
        Json.put(item, "title", text.trim());
        Json.put(item, "time", null);
        Json.put(item, "startMs", null);
        Json.put(item, "endMs", null);
        Json.put(item, "icon", icon);
        Json.put(item, "color", null);
        Json.put(item, "done", false);
        Json.put(item, "overdue", false);
        Json.put(item, "taskId", null);
        Json.put(item, "occurrenceKey", null);
        // Before the first done item (the web app sorts open items first).
        List<JSONObject> rows = new ArrayList<>();
        boolean inserted = false;
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null) continue;
            if (!inserted && Json.bool(it, "done", false)) {
                rows.add(item);
                inserted = true;
            }
            rows.add(it);
        }
        if (!inserted) rows.add(item);
        Json.put(snap, "today", new JSONArray(rows));
        JSONObject counts = Json.obj(snap, "counts");
        if (counts != null) Json.put(counts, "open", Json.integer(counts, "open", 0) + 1);
        return true;
    }

    /** A neutral "Gedaan" step that replaces a step finished outside the app. */
    public static JSONObject doneStep(String originalId) {
        JSONObject s = new JSONObject();
        Json.put(s, "id", "done:" + originalId);
        Json.put(s, "kind", "free");
        Json.put(s, "title", "Gedaan");
        Json.put(s, "reason", "Tik voor je volgende stap");
        Json.put(s, "icon", "check-circle");
        Json.put(s, "color", null);
        Json.put(s, "minutes", null);
        Json.put(s, "taskId", null);
        Json.put(s, "occurrenceKey", null);
        Json.put(s, "stepId", null);
        return s;
    }

    private static boolean replaceSteps(JSONObject snap, String taskId, String occurrenceKey, String stepId) {
        boolean changed = false;
        JSONArray tl = Json.arr(snap, "nextTimeline");
        for (int i = 0; i < tl.length(); i++) {
            JSONObject e = tl.optJSONObject(i);
            JSONObject step = Json.obj(e, "step");
            if (step == null) continue;
            boolean match;
            if (taskId != null) {
                match = taskId.equals(Json.str(step, "taskId"));
            } else {
                match = "prep".equals(Json.str(step, "kind")) && Json.eq(occurrenceKey, Json.str(step, "occurrenceKey")) && Json.eq(stepId, Json.str(step, "stepId"));
            }
            if (match) {
                Json.put(e, "step", doneStep(Json.str(step, "id")));
                changed = true;
            }
        }
        return changed;
    }

    private static boolean dropReminders(JSONObject snap, String kind, String taskId, String occurrenceKey, String stepId) {
        JSONArray rem = Json.arr(snap, "reminders");
        JSONArray keep = new JSONArray();
        boolean changed = false;
        for (int i = 0; i < rem.length(); i++) {
            JSONObject r = rem.optJSONObject(i);
            if (r == null) continue;
            boolean match = kind.equals(Json.str(r, "kind")) && (taskId != null
                ? taskId.equals(Json.str(r, "taskId"))
                : Json.eq(occurrenceKey, Json.str(r, "occurrenceKey")) && Json.eq(stepId, Json.str(r, "stepId")));
            if (match) changed = true;
            else keep.put(r);
        }
        if (changed) Json.put(snap, "reminders", keep);
        return changed;
    }

    private static JSONArray sortDoneLast(JSONArray today) {
        List<JSONObject> open = new ArrayList<>();
        List<JSONObject> done = new ArrayList<>();
        for (int i = 0; i < today.length(); i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null) continue;
            (Json.bool(it, "done", false) ? done : open).add(it);
        }
        open.addAll(done);
        return new JSONArray(open);
    }

    // ---- Overlay bookkeeping -------------------------------------------------------

    /**
     * Should an action's effect be re-applied on top of an incoming snapshot?
     * Undelivered (queued) actions always; delivered ones only while the snapshot may
     * predate the app applying them. Quick adds are not re-applied once delivered: the
     * app then owns the real (parsed) task and would otherwise show it twice.
     *
     * @param deliveredAt 0 when still queued, else when it was emitted/drained (epoch ms)
     */
    public static boolean shouldReapply(JSONObject action, long deliveredAt, long snapshotAt) {
        if (!Actions.isOptimistic(action)) return false;
        if (deliveredAt <= 0) return true;
        if ("quickAdd".equals(Json.str(action, "type"))) return false;
        return snapshotAt < deliveredAt + DELIVERY_SLACK_MS;
    }

    /** May a delivered overlay be forgotten now? */
    public static boolean isSettled(long deliveredAt, long snapshotAt, long now) {
        return snapshotAt >= deliveredAt + DELIVERY_SLACK_MS || now - deliveredAt > OVERLAY_TTL_MS;
    }

    /**
     * Timer precedence: native keeps the time of its own last timer change and ignores
     * snapshot.timer when snapshot.timerAt is older than that.
     */
    public static boolean adoptSnapshotTimer(long snapshotTimerAt, long nativeTimerAt) {
        return snapshotTimerAt >= nativeTimerAt;
    }
}
