package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.List;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class DayModelTest {

    private static final TimeZone AMS = TimeZone.getTimeZone("Europe/Amsterdam");
    // Thursday 3 December 2026 00:00 in Amsterdam (UTC+1).
    private static final long D0 = 1_796_252_400_000L;
    private static final long MIN = 60_000L;

    private static long at(int h, int m) {
        return D0 + (h * 60L + m) * MIN;
    }

    private static JSONObject moment(String id, int h1, int m1, int h2, int m2, String color) throws Exception {
        return new JSONObject().put("id", id).put("kind", "moment").put("title", id)
            .put("startMs", at(h1, m1)).put("endMs", at(h2, m2)).put("color", color == null ? JSONObject.NULL : color)
            .put("done", false);
    }

    private static JSONObject task(String id, Integer h, boolean done) throws Exception {
        return new JSONObject().put("id", id).put("kind", "task").put("title", id)
            .put("startMs", h == null ? JSONObject.NULL : at(h, 0)).put("endMs", JSONObject.NULL).put("done", done);
    }

    private static JSONArray day() throws Exception {
        return new JSONArray()
            .put(moment("werk", 9, 0, 12, 30, "#7AA2FF"))
            .put(moment("lunch", 12, 30, 13, 15, "#FFB648"))
            .put(moment("werk2", 13, 15, 17, 0, null))
            .put(new JSONObject().put("id", "heledag").put("kind", "moment").put("startMs", JSONObject.NULL).put("endMs", JSONObject.NULL))
            .put(task("bellen", 15, false))
            .put(task("los", null, false))
            .put(task("klaar", 18, true));
    }

    @Test
    public void dayStartIsLocalMidnight() {
        assertEquals(D0, DayModel.dayStart(at(8, 12), AMS));
        assertEquals("Do 3 dec", Fmt.dateShort(at(8, 12), AMS));
    }

    @Test
    public void blocksAreTimedMomentsInMinutes() throws Exception {
        List<DialMath.Block> b = DayModel.blocks(day(), at(8, 12), AMS, 0xFF4BE3B0);
        assertEquals(3, b.size());
        assertEquals(540, b.get(0).from, 1e-9);
        assertEquals(750, b.get(0).to, 1e-9);
        assertEquals(0xFF7AA2FF, b.get(0).color);
        assertEquals(0xFF4BE3B0, b.get(2).color); // no colour → fallback (accent)
    }

    @Test
    public void nextItemIsTheFirstUpcomingNotDoneItem() throws Exception {
        assertEquals("werk", Json.str(DayModel.nextItem(day(), at(8, 12)), "id"));
        assertEquals("bellen", Json.str(DayModel.nextItem(day(), at(13, 20)), "id"));
        assertNull(DayModel.nextItem(day(), at(17, 30))); // "klaar" at 18:00 is done
    }

    @Test
    public void freeLabelSaysUntilWhen() throws Exception {
        assertEquals("vrij tot 09:00", DayModel.freeLabel(day(), at(8, 12), AMS));
        // 09:00–12:30, 12:30–13:15 and 13:15–17:00 are one busy stretch.
        assertEquals("bezet tot 17:00", DayModel.freeLabel(day(), at(10, 0), AMS));
        assertEquals("verder vrij", DayModel.freeLabel(day(), at(17, 0), AMS));
        JSONArray late = new JSONArray().put(moment("nacht", 23, 0, 25, 0, null));
        assertEquals("bezet tot middernacht", DayModel.freeLabel(late, at(23, 30), AMS));
        assertEquals("verder vrij", DayModel.freeLabel(null, at(8, 0), AMS));
    }

    @Test
    public void doneFraction() {
        assertEquals(-1f, DayModel.doneFraction(0, 0), 0f);
        assertEquals(2f / 9f, DayModel.doneFraction(2, 7), 1e-6f);
        assertEquals(1f, DayModel.doneFraction(3, 0), 0f);
        assertEquals("2 van 9 gedaan", Fmt.doneOf(2, 9));
    }
}
