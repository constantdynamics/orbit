package io.github.constantdynamics.orbit.core;

/**
 * What a tap on the check circle of a Vandaag widget row does.
 *
 * Collection rows are recycled: the list puts a new row's RemoteViews onto another row's old view, and
 * RemoteViews.reapply() only runs the new actions. A click the new row does not set keeps the OLD row's
 * fill-in intent, so a done task scrolled onto an open task's view would complete that open task. Every row
 * therefore sets the check's click, also when it does nothing but open the app.
 * Pure; JVM-testable.
 */
public final class RowClick {

    public static final String OP_OPEN = "open";
    public static final String OP_TASK_DONE = "taskDone";

    /** "open" or "taskDone". */
    public final String op;
    /** The task to complete (only for "taskDone"). */
    public final String taskId;

    private RowClick(String op, String taskId) {
        this.op = op;
        this.taskId = taskId;
    }

    /** Only an open task completes; a done task, a moment or a quick-added item opens Vandaag. */
    public static RowClick forCheck(String kind, String taskId, boolean done) {
        if ("task".equals(kind) && taskId != null && !done) return new RowClick(OP_TASK_DONE, taskId);
        return new RowClick(OP_OPEN, null);
    }
}
