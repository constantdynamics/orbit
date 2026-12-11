package io.github.constantdynamics.orbit.notify;

import android.app.Notification;
import android.content.Context;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Reminder;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;

/**
 * Reminder notifications per kind (prep / start / task / soon / morning / winddown), Planetarium style:
 * every Orbit notification uses the palette accent a1 (header, actions); the item or category
 * colour stays in the badge icon; the kind shows in the header ("Orbit · Voorbereiding · 17:30").
 */
public final class ReminderNotifier {

    private ReminderNotifier() {}

    /** All reminders share this id; the reminder id is the tag. */
    public static final int ID = 4300;

    public static void show(Context c, Reminder r) {
        Channels.ensure(c);
        Theme th = Theme.of(OrbitStore.snapshot(c));
        int color = th.color(r.color);
        String route = route(r);
        String icon = r.icon != null ? r.icon : defaultIcon(r.kind);
        boolean morning = "morning".equals(r.kind);
        boolean winddown = "winddown".equals(r.kind);

        NotificationCompat.Builder b = new NotificationCompat.Builder(c, morning ? Channels.MORNING : Channels.REMINDERS)
            .setSmallIcon(R.drawable.ic_stat_orbit)
            .setLargeIcon(Graphics.badge(c, icon, color, th, 48))
            .setContentTitle(r.title)
            .setContentText(r.body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(r.body))
            .setColor(th.accent)
            .setSubText(label(r.kind))
            .setWhen(r.atMs)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(Nav.open(c, route))
            .setCategory("start".equals(r.kind) || "soon".equals(r.kind) ? NotificationCompat.CATEGORY_EVENT : NotificationCompat.CATEGORY_REMINDER)
            .setPriority(winddown ? NotificationCompat.PRIORITY_LOW : morning ? NotificationCompat.PRIORITY_DEFAULT : NotificationCompat.PRIORITY_HIGH);

        switch (r.kind) {
            case "prep":
                if (r.occurrenceKey != null && r.stepId != null) {
                    b.addAction(R.drawable.ic_ph_check, "Gedaan", Nav.broadcast(c, Nav.action(c, ActionReceiver.PREP_DONE, r.tag())
                        .putExtra(ActionReceiver.EXTRA_OCCURRENCE, r.occurrenceKey)
                        .putExtra(ActionReceiver.EXTRA_STEP, r.stepId)
                        .putExtra(ActionReceiver.EXTRA_TAG, r.tag())));
                }
                b.addAction(R.drawable.ic_ph_clock_countdown, "Over 10 min", Nav.broadcast(c, Nav.action(c, ActionReceiver.SNOOZE, r.tag())
                    .putExtra(ActionReceiver.EXTRA_REMINDER, r.toJson().toString())));
                break;
            case "start":
                b.addAction(R.drawable.ic_ph_arrow_right, "Open", Nav.open(c, route));
                break;
            case "soon":
                if (r.startMs > System.currentTimeMillis()) {
                    // "Begint over …": the system counts down to the start, then the notification goes away
                    // (the start reminder, if any, takes over).
                    b.setWhen(r.startMs)
                        .setUsesChronometer(true)
                        .setChronometerCountDown(true)
                        .setTimeoutAfter(r.startMs - System.currentTimeMillis() + 60_000L);
                }
                if (r.taskId != null) {
                    b.addAction(R.drawable.ic_ph_check_circle, "Afvinken", Nav.broadcast(c, Nav.action(c, ActionReceiver.TASK_DONE, r.tag())
                        .putExtra(ActionReceiver.EXTRA_TASK, r.taskId)
                        .putExtra(ActionReceiver.EXTRA_TAG, r.tag())));
                } else {
                    b.addAction(R.drawable.ic_ph_arrow_right, "Open", Nav.open(c, route));
                }
                break;
            case "task":
                if (r.taskId != null) {
                    b.addAction(R.drawable.ic_ph_check_circle, "Afvinken", Nav.broadcast(c, Nav.action(c, ActionReceiver.TASK_DONE, r.tag())
                        .putExtra(ActionReceiver.EXTRA_TASK, r.taskId)
                        .putExtra(ActionReceiver.EXTRA_TAG, r.tag())));
                }
                break;
            case "morning":
                b.addAction(R.drawable.ic_ph_sun_horizon, "Plan je dag", Nav.open(c, Nav.ROUTE_PLAN_DAY));
                break;
            case "winddown":
                b.setSilent(true);
                break;
            default:
                break;
        }
        Notification n = b.build();
        try {
            NotificationManagerCompat.from(c).notify(r.tag(), ID, n);
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS not granted
        }
    }

    public static void cancel(Context c, String tag) {
        if (tag != null) NotificationManagerCompat.from(c).cancel(tag, ID);
    }

    static String route(Reminder r) {
        switch (r.kind) {
            case "morning":
                return Nav.ROUTE_PLAN_DAY;
            case "winddown":
                return Nav.ROUTE_PLANNING;
            default:
                return Nav.ROUTE_TODAY;
        }
    }

    /** Header label per kind (setSubText). */
    static String label(String kind) {
        switch (kind) {
            case "prep":
                return "Voorbereiding";
            case "start":
                return "Agenda";
            case "task":
                return "Taak";
            case "soon":
                return "Zo meteen";
            case "morning":
                return "Ochtend";
            case "winddown":
                return "Afbouwen";
            default:
                return null;
        }
    }

    static String defaultIcon(String kind) {
        switch (kind) {
            case "prep":
                return "list-checks";
            case "start":
                return "calendar-dots";
            case "soon":
                return "clock-countdown";
            case "morning":
                return "sun-horizon";
            case "winddown":
                return "moon-stars";
            default:
                return "check-circle";
        }
    }
}
