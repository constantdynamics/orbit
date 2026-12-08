package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.Test;

public class ReminderPlanTest {

    private static final long T0 = 1_764_000_000_000L;
    private static final long MIN = 60_000L;

    private static Reminder r(String id, long at) {
        return new Reminder(id, "prep", at, "Sportkleren klaarleggen", "Hardlopen over 45 min (19:00)", "m1@2026-12-04", "p1", null, "person-simple-run", "#4BE3B0");
    }

    @Test
    public void dropsRemindersMoreThanTwoMinutesLate() {
        List<Reminder> in = Arrays.asList(r("late", T0 - 3 * MIN), r("slightly", T0 - MIN), r("future", T0 + 5 * MIN));
        List<Reminder> out = ReminderPlan.select(in, null, null, T0);
        assertEquals(2, out.size());
        assertEquals("slightly", out.get(0).id);
        assertEquals("future", out.get(1).id);
    }

    @Test
    public void neverRefiresTheSameFiring() {
        Reminder a = r("a", T0 + MIN);
        Set<String> fired = new HashSet<>(Collections.singletonList(a.fireKey()));
        assertTrue(ReminderPlan.select(Collections.singletonList(a), null, fired, T0).isEmpty());
        // the same id at another time is a new firing
        assertEquals(1, ReminderPlan.select(Collections.singletonList(r("a", T0 + 9 * MIN)), null, fired, T0).size());
    }

    @Test
    public void keepsOnlyTheNextSixtySorted() {
        List<Reminder> in = new ArrayList<>();
        for (int i = 100; i > 0; i--) in.add(r("r" + i, T0 + i * MIN));
        List<Reminder> out = ReminderPlan.select(in, null, null, T0);
        assertEquals(ReminderPlan.MAX_ALARMS, out.size());
        assertEquals("r1", out.get(0).id);
        assertEquals("r60", out.get(59).id);
    }

    @Test
    public void snoozesAreMergedAndDuplicatesCollapse() {
        Reminder orig = r("prep:x", T0 - 30 * MIN);
        Reminder snooze = orig.snoozed(T0, 10);
        assertEquals("snooze:prep:x", snooze.id);
        assertEquals("prep:x", snooze.tag());
        assertEquals(T0 + 10 * MIN, snooze.atMs);
        assertEquals("snooze:prep:x", snooze.snoozed(T0, 10).id); // no double prefix
        List<Reminder> out = ReminderPlan.select(Arrays.asList(r("dup", T0 + 5 * MIN), r("dup", T0 + 2 * MIN)), Collections.singletonList(snooze), null, T0);
        assertEquals(2, out.size());
        assertEquals(T0 + 2 * MIN, out.get(0).atMs);
        assertEquals("snooze:prep:x", out.get(1).id);
    }

    @Test
    public void cancelsRemovedAndReschedulesOnlyChanged() {
        Reminder keep = r("keep", T0 + MIN);
        Reminder moved = r("moved", T0 + 2 * MIN);
        Set<String> prev = new HashSet<>(Arrays.asList("keep", "moved", "gone"));
        Map<String, String> sigs = new HashMap<>();
        sigs.put("keep", keep.signature());
        sigs.put("moved", r("moved", T0 + 9 * MIN).signature());
        List<Reminder> wanted = Arrays.asList(keep, moved);
        assertEquals(Collections.singleton("gone"), ReminderPlan.toCancel(prev, wanted));
        List<Reminder> todo = ReminderPlan.toSchedule(sigs, wanted);
        assertEquals(1, todo.size());
        assertEquals("moved", todo.get(0).id);
    }

    @Test
    public void lateDeliveryIsSkipped() {
        Reminder a = r("a", T0);
        assertTrue(ReminderPlan.shouldShow(a, T0 + 9 * MIN));
        assertFalse(ReminderPlan.shouldShow(a, T0 + 11 * MIN));
    }

    @Test
    public void snoozePruning() {
        Reminder s1 = r("x", T0).snoozed(T0, 10);
        Reminder s2 = r("y", T0 - 3 * 60 * MIN).snoozed(T0 - 2 * 60 * MIN, 10);
        Set<String> fired = new HashSet<>();
        List<Reminder> kept = ReminderPlan.pruneSnoozes(Arrays.asList(s1, s2), fired, T0);
        assertEquals(1, kept.size());
        fired.add(s1.fireKey());
        assertTrue(ReminderPlan.pruneSnoozes(kept, fired, T0).isEmpty());
    }

    @Test
    public void jsonRoundTrip() {
        Reminder a = new Reminder("task:t1", "task", T0, "Bellen", "Gepland om 14:00", null, null, "t1", null, null);
        List<Reminder> back = ReminderPlan.parse(ReminderPlan.toJson(Collections.singletonList(a)));
        assertEquals(1, back.size());
        assertEquals(a.signature(), back.get(0).signature());
        assertEquals(null, back.get(0).icon);
        assertEquals(0L, back.get(0).startMs);
        assertFalse(a.toJson().has("startMs"));
    }

    @Test
    public void soonKeepsItsStartThroughJsonAndSnooze() {
        long start = T0 + 10 * MIN;
        Reminder soon = new Reminder("soon:task:t1", "soon", T0, "Bellen", "Begint over 10 min, om 14:30", null, null, "t1", null, null, start);
        Reminder back = ReminderPlan.parse(ReminderPlan.toJson(Collections.singletonList(soon))).get(0);
        assertEquals("soon", back.kind);
        assertEquals(start, back.startMs);
        assertEquals(start, soon.snoozed(T0, 5).startMs);
    }
}
