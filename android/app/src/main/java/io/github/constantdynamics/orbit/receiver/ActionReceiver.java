package io.github.constantdynamics.orbit.receiver;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.core.Actions;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Reminder;
import io.github.constantdynamics.orbit.core.ReminderPlan;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.data.ActionBus;
import io.github.constantdynamics.orbit.notify.ReminderNotifier;
import io.github.constantdynamics.orbit.notify.ReminderScheduler;
import io.github.constantdynamics.orbit.notify.TimerNotification;
import io.github.constantdynamics.orbit.timer.TimerController;
import io.github.constantdynamics.orbit.widget.Widgets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Everything the user does outside the WebView ends up here: widget buttons and
 * rows, notification actions, the timer-end and reminder alarms and the widget
 * refresh tick. Work runs off the main thread (goAsync).
 */
public class ActionReceiver extends BroadcastReceiver {

    private static final String TAG = "OrbitAction";
    private static final String P = "io.github.constantdynamics.orbit.action.";

    public static final String TIMER_PAUSE = P + "TIMER_PAUSE";
    public static final String TIMER_RESUME = P + "TIMER_RESUME";
    public static final String TIMER_PLUS5 = P + "TIMER_PLUS5";
    public static final String TIMER_STOP = P + "TIMER_STOP";
    public static final String TIMER_END = P + "TIMER_END";
    public static final String TIMER_AGAIN = P + "TIMER_AGAIN";
    public static final String TIMER_DONE_DISMISS = P + "TIMER_DONE_DISMISS";
    public static final String START_STEP = P + "START_STEP";
    public static final String PREP_DONE = P + "PREP_DONE";
    public static final String TASK_DONE = P + "TASK_DONE";
    public static final String SNOOZE = P + "SNOOZE";
    public static final String REMINDER = P + "REMINDER";
    public static final String WIDGET_ITEM = P + "WIDGET_ITEM";
    public static final String WIDGET_TICK = P + "WIDGET_TICK";

    public static final String EXTRA_TIMER = "timer";
    public static final String EXTRA_REMINDER = "reminder";
    public static final String EXTRA_STEP_JSON = "stepJson";
    public static final String EXTRA_OCCURRENCE = "occurrenceKey";
    public static final String EXTRA_STEP = "stepId";
    public static final String EXTRA_TASK = "taskId";
    public static final String EXTRA_TAG = "tag";
    /** Widget list rows: "open" or "taskDone". */
    public static final String EXTRA_OP = "op";

    private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (action == null) return;
        Context c = context.getApplicationContext();
        // Opening the app must happen while the click's launch privilege is valid.
        if (WIDGET_ITEM.equals(action) && !"taskDone".equals(intent.getStringExtra(EXTRA_OP))) {
            String route = intent.getStringExtra(Nav.EXTRA_ROUTE);
            try {
                c.startActivity(Nav.openIntent(c, route == null ? Nav.ROUTE_TODAY : route));
            } catch (RuntimeException e) {
                Log.w(TAG, "open failed", e);
            }
            return;
        }
        PendingResult pending = goAsync();
        EXEC.execute(() -> {
            try {
                handle(c, action, intent);
            } catch (RuntimeException e) {
                Log.e(TAG, "action failed: " + action, e);
            } finally {
                pending.finish();
            }
        });
    }

    private static void handle(Context c, String action, Intent intent) {
        long now = System.currentTimeMillis();
        if (TIMER_PAUSE.equals(action)) {
            TimerController.pause(c);
        } else if (TIMER_RESUME.equals(action)) {
            TimerController.resume(c);
        } else if (TIMER_PLUS5.equals(action)) {
            TimerController.extend(c, TimerController.EXTEND_MIN);
        } else if (TIMER_STOP.equals(action)) {
            TimerController.stop(c);
        } else if (TIMER_END.equals(action)) {
            // Not due (e.g. extended meanwhile): render() re-arms the alarm.
            if (!TimerController.finishIfDue(c, true)) TimerController.render(c);
        } else if (TIMER_AGAIN.equals(action)) {
            TimerController.again(c, TimerState.fromJson(intent.getStringExtra(EXTRA_TIMER)), TimerController.EXTEND_MIN);
        } else if (TIMER_DONE_DISMISS.equals(action)) {
            TimerNotification.cancelDone(c);
        } else if (START_STEP.equals(action)) {
            TimerController.startFromStep(c, Json.parse(intent.getStringExtra(EXTRA_STEP_JSON)));
        } else if (PREP_DONE.equals(action)) {
            String occ = intent.getStringExtra(EXTRA_OCCURRENCE);
            String step = intent.getStringExtra(EXTRA_STEP);
            if (occ != null && step != null) {
                ReminderNotifier.cancel(c, intent.getStringExtra(EXTRA_TAG));
                ReminderNotifier.cancel(c, "prep:" + occ + ":" + step);
                ActionBus.dispatch(c, Actions.prepDone(occ, step, now));
                afterOptimistic(c);
            }
        } else if (TASK_DONE.equals(action) || WIDGET_ITEM.equals(action)) {
            String taskId = intent.getStringExtra(EXTRA_TASK);
            if (taskId != null) {
                ReminderNotifier.cancel(c, intent.getStringExtra(EXTRA_TAG));
                ReminderNotifier.cancel(c, "task:" + taskId);
                ReminderNotifier.cancel(c, "soon:task:" + taskId);
                ActionBus.dispatch(c, Actions.taskDone(taskId, now));
                afterOptimistic(c);
            }
        } else if (SNOOZE.equals(action)) {
            Reminder r = Reminder.fromJson(Json.parse(intent.getStringExtra(EXTRA_REMINDER)));
            if (r != null) {
                ReminderNotifier.cancel(c, r.tag());
                ReminderScheduler.snooze(c, r, 10);
            }
        } else if (REMINDER.equals(action)) {
            Reminder r = Reminder.fromJson(Json.parse(intent.getStringExtra(EXTRA_REMINDER)));
            if (r != null && ReminderScheduler.onFired(c, r) && ReminderPlan.shouldShow(r, now)) ReminderNotifier.show(c, r);
        } else if (WIDGET_TICK.equals(action)) {
            Widgets.refreshAll(c);
        }
    }

    private static void afterOptimistic(Context c) {
        ReminderScheduler.reschedule(c, false);
        Widgets.refreshAll(c);
    }
}
