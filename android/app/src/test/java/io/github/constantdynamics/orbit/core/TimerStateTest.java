package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.TimeZone;
import org.json.JSONObject;
import org.junit.Test;

public class TimerStateTest {

    private static final long T0 = 1_764_000_000_000L;
    private static final long MIN = 60_000L;

    @Test
    public void startClampsAndComputesEnd() {
        TimerState t = TimerState.start("ses-abc", "Focus", "timer", "t1", null, 25, T0);
        assertTrue(t.isRunning());
        assertEquals(25, t.durationMin);
        assertEquals(T0 + 25 * MIN, t.endsMs);
        assertEquals(25 * MIN, t.remainingMs);
        assertEquals(1, TimerState.start("s", "x", null, null, null, 0.2, T0).durationMin);
        assertEquals(600, TimerState.start("s", "x", null, null, null, 9999, T0).durationMin);
    }

    @Test
    public void pauseResumeKeepsRemainingTime() {
        TimerState t = TimerState.start("ses-abc", "Focus", null, null, null, 25, T0);
        TimerState p = t.paused(T0 + 10 * MIN);
        assertTrue(p.isPaused());
        assertEquals(15 * MIN, p.remainingMs);
        assertEquals(15 * MIN, p.remainingAt(T0 + 60 * MIN)); // paused: clock does not run
        TimerState r = p.resumed(T0 + 30 * MIN);
        assertTrue(r.isRunning());
        assertEquals(T0 + 45 * MIN, r.endsMs);
        assertEquals(t.startedMs, r.startedMs);
        assertEquals(t.sessionId, r.sessionId);
        // pausing a paused timer / resuming a running one is a no-op
        assertTrue(p.paused(T0) == p);
        assertTrue(r.resumed(T0) == r);
    }

    @Test
    public void extendRunningAndPaused() {
        TimerState t = TimerState.start("s", "x", null, null, null, 25, T0);
        TimerState e = t.extended(5, T0 + 10 * MIN);
        assertEquals(30, e.durationMin);
        assertEquals(T0 + 30 * MIN, e.endsMs);
        // an overdue running timer extends from now, not from its old end
        TimerState late = t.extended(5, T0 + 40 * MIN);
        assertEquals(T0 + 45 * MIN, late.endsMs);
        TimerState p = t.paused(T0 + 20 * MIN).extended(5, T0 + 50 * MIN);
        assertEquals(10 * MIN, p.remainingMs);
        assertEquals(30, p.durationMin);
    }

    @Test
    public void focusedMinutesAndProgress() {
        TimerState t = TimerState.start("s", "x", null, null, null, 25, T0);
        assertEquals(0, t.focusedMinAt(T0));
        assertEquals(10, t.focusedMinAt(T0 + 10 * MIN + 20_000));
        assertEquals(25, t.focusedMinAt(T0 + 99 * MIN));
        assertEquals(0.4f, t.progressAt(T0 + 10 * MIN), 0.001f);
        assertEquals(1f, t.progressAt(T0 + 30 * MIN), 0.001f);
        assertFalse(t.isDue(T0 + 25 * MIN - 1));
        assertTrue(t.isDue(T0 + 25 * MIN));
    }

    @Test
    public void jsonRoundTripKeepsNulls() throws Exception {
        TimerState t = TimerState.start("ses-0123456789ab", "Rapport schrijven", null, null, "m1@2026-12-04", 25, T0).paused(T0 + 5 * MIN);
        JSONObject json = t.toJson();
        assertTrue(json.isNull("icon"));
        assertTrue(json.isNull("taskId"));
        assertEquals("paused", json.getString("status"));
        TimerState back = TimerState.fromJson(new JSONObject(json.toString()));
        assertNotNull(back);
        assertTrue(t.sameAs(back));
        assertNull(back.icon);
        assertEquals("m1@2026-12-04", back.occurrenceKey);
        assertEquals(20 * MIN, back.remainingMs);
    }

    @Test
    public void parsesWebAppJson() {
        String js = "{\"sessionId\":\"ses-k2j3h4g5f6d7\",\"label\":\"Lezen\",\"icon\":\"book-open\",\"taskId\":null,"
            + "\"occurrenceKey\":null,\"durationMin\":30,\"status\":\"running\",\"startedMs\":1764000000000,"
            + "\"endsMs\":1764001800000,\"remainingMs\":1800000}";
        TimerState t = TimerState.fromJson(js);
        assertNotNull(t);
        assertEquals("book-open", t.icon);
        assertEquals(1764001800000L, t.endsMs);
        assertNull(TimerState.fromJson("{}"));
        assertNull(TimerState.fromJson((String) null));
    }

    @Test
    public void sessionIdsLookLikeTheWebApp() {
        String id = Actions.newId("ses");
        assertTrue(id, id.matches("ses-[a-z0-9]{12}"));
    }

    @Test
    public void timerActionShape() throws Exception {
        TimerState t = TimerState.start("s", "x", null, null, null, 25, T0);
        JSONObject a = Actions.timer(t, TimerState.ended(false, 7), T0 + 7 * MIN);
        assertEquals("timer", a.getString("type"));
        assertEquals(7, a.getJSONObject("ended").getInt("focusedMin"));
        assertFalse(a.getJSONObject("ended").getBoolean("completed"));
        assertEquals("s", a.getJSONObject("timer").getString("sessionId"));
        assertTrue(Actions.timer(null, null, T0).isNull("timer"));
    }

    @Test
    public void statusLines() {
        TimeZone tz = TimeZone.getTimeZone("Europe/Amsterdam");
        TimerState t = TimerState.start("s", "x", null, null, null, 25, T0);
        String clock = Fmt.clock(t.endsMs, tz);
        assertEquals("Nog 13 min · tot " + clock, Fmt.timerStatus(t, T0 + 12 * MIN + 30_000, tz));
        assertEquals("Nog 1 min · tot " + clock, Fmt.timerStatus(t, t.endsMs - 5_000, tz));
        TimerState p = t.paused(T0 + 12 * MIN + 56_000);
        assertEquals("Gepauzeerd · nog 12:04", Fmt.timerStatus(p, T0, tz));
        assertEquals("1 u 5 min", Fmt.duration(65));
        assertEquals("1:02:04", Fmt.mmss((62 * 60 + 4) * 1000L));
    }
}
