package io.github.constantdynamics.orbit.timer;

import android.app.PendingIntent;
import android.content.Context;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.core.Actions;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.SnapshotOps;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.data.ActionBus;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.notify.Alarms;
import io.github.constantdynamics.orbit.notify.TimerNotification;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import io.github.constantdynamics.orbit.widget.Widgets;
import java.util.function.UnaryOperator;
import org.json.JSONObject;

/**
 * Every timer change made outside the WebView (widget, notification, alarm) goes
 * through here: native state is updated immediately, the change is emitted/queued
 * as {type:"timer", timer, ended, at}, and the notification, end alarm and widgets
 * follow. Changes coming from the app (sync) are adopted via {@link #adopt}.
 */
public final class TimerController {

    private TimerController() {}

    public static final int EXTEND_MIN = 5;

    /** "Start" on the Wat nu? widget: a full TimerState from the step, without opening the app. */
    public static void startFromStep(Context c, JSONObject step) {
        long now = System.currentTimeMillis();
        TimerState t;
        synchronized (OrbitStore.LOCK) {
            if (OrbitStore.timer(c) != null || step == null) {
                t = null;
            } else {
                JSONObject snap = OrbitStore.snapshot(c);
                Long minutes = Json.lngOrNull(step, "minutes");
                int focus = Json.integer(snap, "focusMinutes", 25);
                t = TimerState.start(
                    Actions.newId("ses"),
                    Json.str(step, "title"),
                    Json.str(step, "icon"),
                    Json.str(step, "taskId"),
                    Json.str(step, "occurrenceKey"),
                    minutes != null && minutes > 0 ? minutes : focus,
                    now
                );
                OrbitStore.putTimer(c, t, now);
            }
        }
        if (t != null) ActionBus.dispatch(c, Actions.timer(t, null, now));
        afterChange(c);
    }

    /** "+5 min" on the Klaar! notification: a new short session with the same label. */
    public static void again(Context c, TimerState last, int minutes) {
        long now = System.currentTimeMillis();
        TimerState t = null;
        synchronized (OrbitStore.LOCK) {
            if (OrbitStore.timer(c) == null && last != null) {
                t = TimerState.start(Actions.newId("ses"), last.label, last.icon, last.taskId, last.occurrenceKey, minutes, now);
                OrbitStore.putTimer(c, t, now);
            }
        }
        TimerNotification.cancelDone(c);
        if (t != null) ActionBus.dispatch(c, Actions.timer(t, null, now));
        afterChange(c);
    }

    public static void pause(Context c) {
        change(c, t -> t.paused(System.currentTimeMillis()));
    }

    public static void resume(Context c) {
        change(c, t -> t.resumed(System.currentTimeMillis()));
    }

    public static void extend(Context c, int minutes) {
        change(c, t -> t.extended(minutes, System.currentTimeMillis()));
    }

    private static void change(Context c, UnaryOperator<TimerState> op) {
        long now = System.currentTimeMillis();
        TimerState next = null;
        synchronized (OrbitStore.LOCK) {
            TimerState cur = OrbitStore.timer(c);
            if (cur != null && !cur.isDue(now)) {
                TimerState n = op.apply(cur);
                if (n != cur) {
                    OrbitStore.putTimer(c, n, now);
                    next = n;
                }
            }
        }
        if (next != null) ActionBus.dispatch(c, Actions.timer(next, null, now));
        // A due timer finishes instead of being changed.
        if (!finishIfDue(c, true)) afterChange(c);
    }

    /** "Stop": ends early; ended = {completed:false, focusedMin}, timer = the last state. */
    public static void stop(Context c) {
        long now = System.currentTimeMillis();
        TimerState cur;
        synchronized (OrbitStore.LOCK) {
            cur = OrbitStore.timer(c);
            if (cur != null) OrbitStore.putTimer(c, null, now);
        }
        if (cur != null) ActionBus.dispatch(c, Actions.timer(cur, TimerState.ended(false, cur.focusedMinAt(now)), now));
        afterChange(c);
    }

    /**
     * Finishes a running timer whose end has passed: ended = {completed:true, focusedMin:durationMin}.
     * @param alert post the "Klaar!" notification (with sound)
     */
    public static boolean finishIfDue(Context c, boolean alert) {
        long now = System.currentTimeMillis();
        TimerState cur;
        synchronized (OrbitStore.LOCK) {
            cur = OrbitStore.timer(c);
            if (cur == null || !cur.isDue(now)) return false;
            OrbitStore.putTimer(c, null, now);
        }
        ActionBus.dispatch(c, Actions.timer(cur, TimerState.ended(true, cur.durationMin), now));
        afterChange(c);
        if (alert) TimerNotification.showDone(c, cur);
        return true;
    }

    /**
     * Adopt the app's timer from a snapshot unless native changed it more recently.
     * @return true when the native timer changed
     */
    public static boolean adopt(Context c, TimerState fromApp, long appTimerAt) {
        long now = System.currentTimeMillis();
        TimerState finishedByApp = null;
        boolean changed;
        synchronized (OrbitStore.LOCK) {
            long nativeAt = OrbitStore.timerAt(c);
            if (!SnapshotOps.adoptSnapshotTimer(appTimerAt, nativeAt)) return false;
            TimerState cur = OrbitStore.timer(c);
            changed = cur == null ? fromApp != null : !cur.sameAs(fromApp);
            // The app's watchdog may finish a timer just before our alarm: still ring.
            if (fromApp == null && cur != null && cur.isRunning() && cur.endsMs <= now + 1500) finishedByApp = cur;
            OrbitStore.putTimer(c, fromApp, Math.max(appTimerAt, nativeAt));
        }
        if (changed) render(c);
        if (finishedByApp != null) TimerNotification.showDone(c, finishedByApp);
        return changed;
    }

    /** Make service, notification and end alarm match the stored timer. */
    public static void render(Context c) {
        TimerState t = OrbitStore.timer(c);
        PendingIntent end = endAlarm(c);
        if (t == null) {
            Alarms.cancel(c, end);
            TimerService.stop(c);
            return;
        }
        if (t.isRunning()) Alarms.exact(c, t.endsMs, end);
        else Alarms.cancel(c, end);
        TimerService.update(c);
    }

    /** After boot/update: restore the running timer, or finish it if it ended while the phone was off. */
    public static void restore(Context c) {
        TimerState t = OrbitStore.timer(c);
        long now = System.currentTimeMillis();
        if (t != null && t.isDue(now)) {
            // Only ring when it just ended; a timer that ran out long ago finishes silently.
            finishIfDue(c, now - t.endsMs < 2 * 60_000L);
            return;
        }
        render(c);
    }

    private static void afterChange(Context c) {
        render(c);
        Widgets.refreshAll(c);
    }

    static PendingIntent endAlarm(Context c) {
        return Nav.broadcast(c, Nav.action(c, ActionReceiver.TIMER_END, "end"));
    }
}
