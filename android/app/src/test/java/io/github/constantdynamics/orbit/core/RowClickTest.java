package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class RowClickTest {

    @Test
    public void openTaskCompletesItself() {
        RowClick r = RowClick.forCheck("task", "a", false);
        assertEquals(RowClick.OP_TASK_DONE, r.op);
        assertEquals("a", r.taskId);
    }

    @Test
    public void everyOtherRowStillSetsAClickThatOnlyOpensTheApp() {
        // A recycled view keeps the previous row's taskDone intent unless the new row overrides it.
        for (RowClick r : new RowClick[] {
            RowClick.forCheck("task", "a", true),       // done task
            RowClick.forCheck("moment", null, false),   // agenda moment (check hidden, but set anyway)
            RowClick.forCheck("task", null, false),     // task row without a task id
            RowClick.forCheck(null, "a", false),
        }) {
            assertEquals(RowClick.OP_OPEN, r.op);
            assertNull(r.taskId);
        }
    }
}
