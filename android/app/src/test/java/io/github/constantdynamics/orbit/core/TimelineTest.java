package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class TimelineTest {

    private static final long T0 = 1_764_000_000_000L; // 2025-11-24 16:00 UTC
    private static final long MIN = 60_000L;
    private static final TimeZone UTC = TimeZone.getTimeZone("UTC");

    private static JSONObject entry(long from, String title) throws Exception {
        JSONObject e = new JSONObject();
        e.put("from", from);
        if (title == null) e.put("step", JSONObject.NULL);
        else e.put("step", new JSONObject().put("id", title).put("title", title).put("kind", "task"));
        return e;
    }

    private static JSONObject snapshot() throws Exception {
        JSONArray tl = new JSONArray()
            .put(entry(T0, "a"))
            .put(entry(T0 + 15 * MIN, "b"))
            .put(entry(T0 + 45 * MIN, null))
            .put(entry(T0 + 60 * MIN, "c"));
        JSONArray today = new JSONArray()
            .put(new JSONObject().put("id", "occ:1").put("startMs", T0 + 20 * MIN).put("endMs", T0 + 80 * MIN))
            .put(new JSONObject().put("id", "task:1").put("startMs", JSONObject.NULL).put("endMs", JSONObject.NULL));
        return new JSONObject().put("at", T0).put("nextTimeline", tl).put("today", today);
    }

    @Test
    public void picksLatestEntryNotInTheFuture() throws Exception {
        JSONObject s = snapshot();
        JSONArray tl = s.getJSONArray("nextTimeline");
        assertEquals(-1, Timeline.currentIndex(tl, T0 - 1));
        assertEquals(0, Timeline.currentIndex(tl, T0));
        assertEquals(0, Timeline.currentIndex(tl, T0 + 15 * MIN - 1));
        assertEquals(1, Timeline.currentIndex(tl, T0 + 15 * MIN));
        assertEquals(2, Timeline.currentIndex(tl, T0 + 50 * MIN));
        assertNull(Timeline.currentStep(s, T0 + 50 * MIN)); // "nothing to do" entry
        assertEquals("c", Timeline.currentStep(s, T0 + 5 * 60 * MIN).optString("title"));
        assertEquals(-1, Timeline.currentIndex(new JSONArray(), T0));
    }

    @Test
    public void unorderedTimelineStillPicksLatestFrom() throws Exception {
        JSONArray tl = new JSONArray().put(entry(T0 + 30 * MIN, "late")).put(entry(T0, "early"));
        assertEquals(0, Timeline.currentIndex(tl, T0 + 31 * MIN));
        assertEquals(1, Timeline.currentIndex(tl, T0 + 29 * MIN));
    }

    @Test
    public void nextBoundaryIsTheEarliestChange() throws Exception {
        JSONObject s = snapshot();
        assertEquals(T0 + 15 * MIN, Timeline.nextBoundary(s, T0 + 1, UTC));
        assertEquals(T0 + 20 * MIN, Timeline.nextBoundary(s, T0 + 16 * MIN, UTC)); // item start
        assertEquals(T0 + 60 * MIN, Timeline.nextBoundary(s, T0 + 50 * MIN, UTC));
        // never more than 30 minutes ahead
        assertEquals(T0 + 80 * MIN, Timeline.nextBoundary(s, T0 + 61 * MIN, UTC)); // item end at +80
        assertEquals(T0 + 81 * MIN + 30 * MIN, Timeline.nextBoundary(s, T0 + 81 * MIN, UTC));
        // midnight caps it as well
        long beforeMidnight = Timeline.nextMidnight(T0, UTC) - 10 * MIN;
        assertEquals(Timeline.nextMidnight(T0, UTC), Timeline.nextBoundary(null, beforeMidnight, UTC));
    }

    @Test
    public void dialCadenceCapsTheBoundaryAtFifteenMinutes() throws Exception {
        JSONObject s = snapshot();
        assertEquals(T0 + 81 * MIN + 15 * MIN, Timeline.nextBoundary(s, T0 + 81 * MIN, UTC, Timeline.DIAL_REFRESH_MS));
        // Earlier changes still win, and the cap can never exceed MAX_REFRESH_MS.
        assertEquals(T0 + 15 * MIN, Timeline.nextBoundary(s, T0 + 1, UTC, Timeline.DIAL_REFRESH_MS));
        assertEquals(T0 + 81 * MIN + 30 * MIN, Timeline.nextBoundary(s, T0 + 81 * MIN, UTC, 3 * 3_600_000L));
    }

    @Test
    public void staleAfterTwelveHours() throws Exception {
        JSONObject s = snapshot();
        assertFalse(Timeline.isStale(s, T0 + 11 * 60 * MIN));
        assertTrue(Timeline.isStale(s, T0 + 13 * 60 * MIN));
        assertTrue(Timeline.isStale(null, T0));
    }

    @Test
    public void dateKeyIsLocal() {
        TimeZone ams = TimeZone.getTimeZone("Europe/Amsterdam");
        // 23:30 UTC on 2026-12-03 is already 4 December in Amsterdam.
        long t = 1_796_340_600_000L;
        assertEquals("2026-12-03", Timeline.dateKey(t, UTC));
        assertEquals("2026-12-04", Timeline.dateKey(t, ams));
        assertEquals("Vrijdag 4 december", Fmt.dateLabel(t, ams));
    }
}
