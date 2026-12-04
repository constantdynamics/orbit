package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class SnapshotOpsTest {

    private static final long T0 = 1_764_000_000_000L;

    private static JSONObject item(String id, String taskId, boolean done, boolean overdue) throws Exception {
        return new JSONObject().put("id", id).put("kind", taskId == null ? "moment" : "task").put("title", id)
            .put("taskId", taskId == null ? JSONObject.NULL : taskId).put("done", done).put("overdue", overdue)
            .put("startMs", JSONObject.NULL).put("endMs", JSONObject.NULL);
    }

    private static JSONObject step(String id, String kind, String taskId, String occ, String stepId) throws Exception {
        return new JSONObject().put("id", id).put("kind", kind).put("title", id)
            .put("taskId", taskId == null ? JSONObject.NULL : taskId)
            .put("occurrenceKey", occ == null ? JSONObject.NULL : occ)
            .put("stepId", stepId == null ? JSONObject.NULL : stepId);
    }

    private static JSONObject snapshot() throws Exception {
        JSONArray today = new JSONArray()
            .put(item("task:a", "a", false, true))
            .put(item("occ:m", null, false, false))
            .put(item("task:b", "b", false, false))
            .put(item("task:c", "c", true, false));
        JSONArray tl = new JSONArray()
            .put(new JSONObject().put("from", T0).put("step", step("task:a", "task", "a", null, null)))
            .put(new JSONObject().put("from", T0 + 1).put("step", step("prep:m@d:p", "prep", null, "m@d", "p")))
            .put(new JSONObject().put("from", T0 + 2).put("step", JSONObject.NULL));
        JSONArray rem = new JSONArray()
            .put(new JSONObject().put("id", "task:a").put("kind", "task").put("taskId", "a").put("atMs", T0 + 5))
            .put(new JSONObject().put("id", "prep:m@d:p").put("kind", "prep").put("occurrenceKey", "m@d").put("stepId", "p").put("atMs", T0 + 6))
            .put(new JSONObject().put("id", "start:m@d").put("kind", "start").put("occurrenceKey", "m@d").put("atMs", T0 + 7));
        JSONArray lists = new JSONArray().put(new JSONObject().put("id", "l1").put("name", "Werk").put("icon", "briefcase").put("kind", "tasks"));
        return new JSONObject().put("at", T0).put("today", today).put("nextTimeline", tl).put("reminders", rem).put("lists", lists)
            .put("counts", new JSONObject().put("open", 2).put("overdue", 1).put("done", 1).put("moments", 1));
    }

    @Test
    public void taskDoneUpdatesRowCountsStepsAndReminders() throws Exception {
        JSONObject s = snapshot();
        assertTrue(SnapshotOps.apply(s, Actions.taskDone("a", T0)));
        JSONArray today = s.getJSONArray("today");
        // done items move to the bottom, order of the rest is kept
        assertEquals("occ:m", today.getJSONObject(0).getString("id"));
        assertEquals("task:b", today.getJSONObject(1).getString("id"));
        assertEquals("task:a", today.getJSONObject(2).getString("id"));
        assertTrue(today.getJSONObject(2).getBoolean("done"));
        assertFalse(today.getJSONObject(2).getBoolean("overdue"));
        JSONObject counts = s.getJSONObject("counts");
        assertEquals(1, counts.getInt("open"));
        assertEquals(0, counts.getInt("overdue"));
        assertEquals(2, counts.getInt("done"));
        assertEquals("done:task:a", s.getJSONArray("nextTimeline").getJSONObject(0).getJSONObject("step").getString("id"));
        assertEquals(2, s.getJSONArray("reminders").length());
        // idempotent
        assertFalse(SnapshotOps.apply(s, Actions.taskDone("a", T0)));
        assertEquals(1, s.getJSONObject("counts").getInt("open"));
    }

    @Test
    public void prepDoneReplacesStepAndDropsItsReminderOnly() throws Exception {
        JSONObject s = snapshot();
        assertTrue(SnapshotOps.apply(s, Actions.prepDone("m@d", "p", T0)));
        JSONObject st = s.getJSONArray("nextTimeline").getJSONObject(1).getJSONObject("step");
        assertEquals("Gedaan", st.getString("title"));
        assertTrue(st.isNull("minutes"));
        JSONArray rem = s.getJSONArray("reminders");
        assertEquals(2, rem.length());
        assertEquals("start:m@d", rem.getJSONObject(1).getString("id"));
        assertTrue(s.getJSONArray("nextTimeline").getJSONObject(2).isNull("step"));
    }

    @Test
    public void quickAddInsertsOpenRowBeforeDoneItems() throws Exception {
        JSONObject s = snapshot();
        assertTrue(SnapshotOps.apply(s, Actions.quickAdd("  Melk halen  ", "l1", T0 + 9)));
        JSONArray today = s.getJSONArray("today");
        assertEquals(5, today.length());
        JSONObject row = today.getJSONObject(3);
        assertEquals("quick:" + (T0 + 9), row.getString("id"));
        assertEquals("Melk halen", row.getString("title"));
        assertEquals("briefcase", row.getString("icon"));
        assertEquals("task:c", today.getJSONObject(4).getString("id"));
        assertEquals(3, s.getJSONObject("counts").getInt("open"));
        assertFalse("same action twice adds one row", SnapshotOps.apply(s, Actions.quickAdd("Melk halen", "l1", T0 + 9)));
        assertFalse(SnapshotOps.apply(s, Actions.quickAdd("   ", null, T0 + 10)));
    }

    @Test
    public void reapplyRules() {
        JSONObject done = Actions.taskDone("a", T0);
        JSONObject quick = Actions.quickAdd("x", null, T0);
        JSONObject open = Actions.open("/vandaag/", T0);
        // queued: always
        assertTrue(SnapshotOps.shouldReapply(done, 0, T0 + 999_999));
        assertTrue(SnapshotOps.shouldReapply(quick, 0, T0 + 999_999));
        assertFalse(SnapshotOps.shouldReapply(open, 0, T0));
        // delivered: only snapshots that may predate the app applying it
        assertTrue(SnapshotOps.shouldReapply(done, T0, T0 - 50));
        assertTrue(SnapshotOps.shouldReapply(done, T0, T0 + 100));
        assertFalse(SnapshotOps.shouldReapply(done, T0, T0 + SnapshotOps.DELIVERY_SLACK_MS));
        assertFalse(SnapshotOps.shouldReapply(quick, T0, T0 - 50));
        assertTrue(SnapshotOps.isSettled(T0, T0 + SnapshotOps.DELIVERY_SLACK_MS, T0 + 2000));
        assertFalse(SnapshotOps.isSettled(T0, T0, T0 + 2000));
        assertTrue(SnapshotOps.isSettled(T0, T0, T0 + SnapshotOps.OVERLAY_TTL_MS + 1));
    }

    @Test
    public void timerPrecedence() {
        assertTrue(SnapshotOps.adoptSnapshotTimer(T0, T0));
        assertTrue(SnapshotOps.adoptSnapshotTimer(T0 + 1, T0));
        assertFalse(SnapshotOps.adoptSnapshotTimer(T0 - 1, T0));
    }

    @Test
    public void countsLabel() {
        assertEquals("3 open · 1 te laat", Fmt.counts(3, 1, 0));
        assertEquals("2 open", Fmt.counts(2, 0, 4));
        assertEquals("Alles gedaan", Fmt.counts(0, 0, 4));
        assertEquals("Niets open", Fmt.counts(0, 0, 0));
    }
}
