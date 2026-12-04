package io.github.constantdynamics.orbit.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Fmt;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.core.Timeline;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.notify.Icons;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.HashMap;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * "Wat nu?" (4×2 / 2×2 responsive): the step of the current nextTimeline entry with
 * "Start" (starts the focus timer without opening the app) or "Gedaan" for prep
 * steps. While a timer runs it shows the label, a count-down and Pauze/Stop.
 */
public class NextWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Widgets.refreshAll(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle newOptions) {
        Widgets.refreshAll(context);
    }

    @Override
    public void onEnabled(Context context) {
        Widgets.refreshAll(context);
    }

    @Override
    public void onDisabled(Context context) {
        Widgets.refreshAll(context);
    }

    static void update(Context c, AppWidgetManager m, int id, JSONObject snap, TimerState timer, long now) {
        RemoteViews rv;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Map<SizeF, RemoteViews> sizes = new HashMap<>();
            sizes.put(new SizeF(100f, 100f), build(c, snap, timer, now, true));
            sizes.put(new SizeF(220f, 100f), build(c, snap, timer, now, false));
            rv = new RemoteViews(sizes);
        } else {
            Bundle o = m.getAppWidgetOptions(id);
            int minWidth = o == null ? 250 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
            rv = build(c, snap, timer, now, minWidth > 0 && minWidth < 200);
        }
        m.updateAppWidget(id, rv);
    }

    private static RemoteViews build(Context c, JSONObject snap, TimerState timer, long now, boolean small) {
        Theme th = Theme.of(snap);
        RemoteViews rv = new RemoteViews(c.getPackageName(), small ? R.layout.widget_next_small : R.layout.widget_next);
        Widgets.background(rv, th);
        rv.setTextColor(R.id.w_kicker, th.accent);
        rv.setTextColor(R.id.w_title, th.text);
        rv.setTextColor(R.id.w_reason, th.text2);
        rv.setTextColor(R.id.w_chrono, th.text);
        rv.setViewVisibility(R.id.w_chrono, View.GONE);
        rv.setViewVisibility(R.id.w_reason, View.VISIBLE);
        rv.setViewVisibility(R.id.w_btn1, View.GONE);
        rv.setViewVisibility(R.id.w_btn2, View.GONE);

        String icon;
        int color;
        if (timer != null) {
            icon = timer.icon == null ? "timer" : timer.icon;
            color = th.accent;
            rv.setTextViewText(R.id.w_kicker, timer.isPaused() ? "Gepauzeerd" : "Focus");
            rv.setTextViewText(R.id.w_title, timer.label.isEmpty() ? "Focus" : timer.label);
            rv.setViewVisibility(R.id.w_chrono, View.VISIBLE);
            rv.setChronometer(R.id.w_chrono, SystemClock.elapsedRealtime() + timer.remainingAt(now), null, timer.isRunning());
            rv.setChronometerCountDown(R.id.w_chrono, true);
            rv.setTextViewText(R.id.w_reason, Fmt.timerStatus(timer, now, TimeZone.getDefault()));
            if (small) rv.setViewVisibility(R.id.w_reason, View.GONE);
            primary(c, rv, th, timer.isRunning() ? "Pauze" : "Hervat",
                Nav.broadcast(c, Nav.action(c, timer.isRunning() ? ActionReceiver.TIMER_PAUSE : ActionReceiver.TIMER_RESUME, "widget")));
            rv.setViewVisibility(R.id.w_btn2, View.VISIBLE);
            Widgets.pill(rv, R.id.w_btn2_bg, R.id.w_btn2_text, th.text, 40, th.text, "Stop");
            rv.setOnClickPendingIntent(R.id.w_btn2, Nav.broadcast(c, Nav.action(c, ActionReceiver.TIMER_STOP, "widget")));
            rv.setOnClickPendingIntent(R.id.w_root, Nav.open(c, Nav.ROUTE_FOCUS));
        } else if (snap == null || Timeline.isStale(snap, now)) {
            icon = "planet";
            color = th.accent;
            rv.setTextViewText(R.id.w_kicker, "Wat nu?");
            rv.setTextViewText(R.id.w_title, "Open Orbit");
            rv.setTextViewText(R.id.w_reason, "Dan zie je hier wat nu het belangrijkst is");
            rv.setOnClickPendingIntent(R.id.w_root, Nav.open(c, Nav.ROUTE_TODAY));
        } else {
            JSONObject step = Timeline.currentStep(snap, now);
            rv.setTextViewText(R.id.w_kicker, "Wat nu?");
            rv.setOnClickPendingIntent(R.id.w_root, Nav.open(c, Nav.ROUTE_TODAY));
            if (step == null) {
                icon = "sparkle";
                color = th.accent;
                rv.setTextViewText(R.id.w_title, "Even niets");
                rv.setTextViewText(R.id.w_reason, "Geen afspraken of taken op dit moment");
            } else {
                icon = Json.str(step, "icon");
                color = th.color(Json.str(step, "color"));
                rv.setTextViewText(R.id.w_title, Json.str(step, "title") == null ? "" : Json.str(step, "title"));
                rv.setTextViewText(R.id.w_reason, Json.str(step, "reason") == null ? "" : Json.str(step, "reason"));
                String stepId = Json.str(step, "id");
                String occ = Json.str(step, "occurrenceKey");
                String prepStep = Json.str(step, "stepId");
                Long minutes = Json.lngOrNull(step, "minutes");
                if ("prep".equals(Json.str(step, "kind")) && occ != null && prepStep != null) {
                    primary(c, rv, th, "Gedaan", Nav.broadcast(c, Nav.action(c, ActionReceiver.PREP_DONE, stepId)
                        .putExtra(ActionReceiver.EXTRA_OCCURRENCE, occ)
                        .putExtra(ActionReceiver.EXTRA_STEP, prepStep)
                        .putExtra(ActionReceiver.EXTRA_TAG, stepId)));
                } else if (minutes != null && minutes > 0) {
                    primary(c, rv, th, "Start", Nav.broadcast(c, Nav.action(c, ActionReceiver.START_STEP, stepId)
                        .putExtra(ActionReceiver.EXTRA_STEP_JSON, step.toString())));
                }
            }
        }
        rv.setImageViewResource(R.id.w_icon, Icons.res(c, icon));
        Widgets.tint(rv, R.id.w_icon, color);
        Widgets.tint(rv, R.id.w_icon_bg, color);
        rv.setInt(R.id.w_icon_bg, "setImageAlpha", 46);
        return rv;
    }

    private static void primary(Context c, RemoteViews rv, Theme th, String label, android.app.PendingIntent pi) {
        rv.setViewVisibility(R.id.w_btn1, View.VISIBLE);
        Widgets.pill(rv, R.id.w_btn1_bg, R.id.w_btn1_text, th.accent, 255, th.onAccent, label);
        rv.setOnClickPendingIntent(R.id.w_btn1, pi);
    }
}
