package io.github.constantdynamics.orbit.widget;

import android.app.PendingIntent;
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
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.HashMap;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * "Wat nu?" (Planetarium; small 2×2, wide-short 4×2, wide-tall): label row ("Wat nu?" + sparkle),
 * the step title, a meta line with the step's colour dot, and "Start" (starts the focus timer
 * without opening the app) or "Gedaan" for prep steps. While a timer runs: label, count-down,
 * Pauze/Hervat and Stop. The snapshot holds one step per moment and no alternatives, so there is
 * no "Volgende" (skip) button: that would be a fake feature.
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
            sizes.put(new SizeF(100f, 100f), build(c, snap, timer, now, R.layout.widget_next_small));
            sizes.put(new SizeF(220f, 100f), build(c, snap, timer, now, R.layout.widget_next));
            sizes.put(new SizeF(220f, 160f), build(c, snap, timer, now, R.layout.widget_next_tall));
            rv = new RemoteViews(sizes);
        } else {
            int[] dp = Widgets.sizeDp(m, id, 250, 110);
            int layout = dp[0] < 220 ? R.layout.widget_next_small : dp[1] >= 160 ? R.layout.widget_next_tall : R.layout.widget_next;
            rv = build(c, snap, timer, now, layout);
        }
        Widgets.push(m, id, rv);
    }

    private static RemoteViews build(Context c, JSONObject snap, TimerState timer, long now, int layout) {
        Theme th = Theme.of(snap);
        RemoteViews rv = new RemoteViews(c.getPackageName(), layout);
        Widgets.background(rv, th, true);
        rv.setTextColor(R.id.w_kicker, th.text2);
        rv.setTextColor(R.id.w_title, th.text);
        rv.setTextColor(R.id.w_meta, th.text2);
        rv.setTextColor(R.id.w_chrono, th.text);
        rv.setViewVisibility(R.id.w_chrono, View.GONE);
        rv.setViewVisibility(R.id.w_meta_row, View.VISIBLE);
        rv.setViewVisibility(R.id.w_meta_dot, View.GONE);
        rv.setViewVisibility(R.id.w_btn1, View.GONE);
        rv.setViewVisibility(R.id.w_btn2, View.GONE);
        rv.setViewVisibility(R.id.w_btns, View.GONE);
        label(rv, th, "Wat nu?", R.drawable.ic_ph_sparkle);

        if (timer != null) {
            label(rv, th, timer.isPaused() ? "Gepauzeerd" : "Focus", R.drawable.ic_ph_timer);
            rv.setTextViewText(R.id.w_title, timer.label.isEmpty() ? "Focus" : timer.label);
            rv.setViewVisibility(R.id.w_chrono, View.VISIBLE);
            rv.setChronometer(R.id.w_chrono, SystemClock.elapsedRealtime() + timer.remainingAt(now), null, timer.isRunning());
            rv.setChronometerCountDown(R.id.w_chrono, true);
            rv.setViewVisibility(R.id.w_meta_row, View.GONE);
            primary(c, rv, th, timer.isRunning() ? "Pauze" : "Hervat", timer.isRunning() ? R.drawable.ic_ph_pause : R.drawable.ic_ph_play,
                Nav.broadcast(c, Nav.action(c, timer.isRunning() ? ActionReceiver.TIMER_PAUSE : ActionReceiver.TIMER_RESUME, "widget")));
            rv.setViewVisibility(R.id.w_btn2, View.VISIBLE);
            Widgets.secondary(rv, R.id.w_btn2_bg, R.id.w_btn2_border, R.id.w_btn2_icon, R.id.w_btn2_text, th, R.drawable.ic_ph_stop, "Stop");
            rv.setOnClickPendingIntent(R.id.w_btn2, Nav.broadcast(c, Nav.action(c, ActionReceiver.TIMER_STOP, "widget")));
            rv.setOnClickPendingIntent(R.id.w_root, Nav.open(c, Nav.ROUTE_FOCUS));
        } else if (snap == null || Timeline.isStale(snap, now)) {
            rv.setTextViewText(R.id.w_title, "Open Orbit");
            rv.setTextViewText(R.id.w_meta, "Dan zie je hier wat nu het belangrijkst is");
            rv.setOnClickPendingIntent(R.id.w_root, Nav.open(c, Nav.ROUTE_TODAY));
        } else {
            JSONObject step = Timeline.currentStep(snap, now);
            rv.setOnClickPendingIntent(R.id.w_root, Nav.open(c, Nav.ROUTE_TODAY));
            if (step == null) {
                rv.setTextViewText(R.id.w_title, "Even niets");
                rv.setTextViewText(R.id.w_meta, "Geen afspraken of taken op dit moment");
            } else {
                rv.setTextViewText(R.id.w_title, Json.str(step, "title") == null ? "" : Json.str(step, "title"));
                rv.setTextViewText(R.id.w_meta, meta(step));
                rv.setViewVisibility(R.id.w_meta_dot, View.VISIBLE);
                Widgets.dot(rv, R.id.w_meta_dot, th.color(Json.str(step, "color")));
                String stepId = Json.str(step, "id");
                String occ = Json.str(step, "occurrenceKey");
                String prepStep = Json.str(step, "stepId");
                Long minutes = Json.lngOrNull(step, "minutes");
                if ("prep".equals(Json.str(step, "kind")) && occ != null && prepStep != null) {
                    primary(c, rv, th, "Gedaan", R.drawable.ic_ph_check, Nav.broadcast(c, Nav.action(c, ActionReceiver.PREP_DONE, stepId)
                        .putExtra(ActionReceiver.EXTRA_OCCURRENCE, occ)
                        .putExtra(ActionReceiver.EXTRA_STEP, prepStep)
                        .putExtra(ActionReceiver.EXTRA_TAG, stepId)));
                } else if (minutes != null && minutes > 0) {
                    primary(c, rv, th, "Start", R.drawable.ic_ph_play, Nav.broadcast(c, Nav.action(c, ActionReceiver.START_STEP, stepId)
                        .putExtra(ActionReceiver.EXTRA_STEP_JSON, step.toString())));
                }
            }
        }
        return rv;
    }

    /** "30 min · reason" when the step has a duration, else the reason. */
    static String meta(JSONObject step) {
        String reason = Json.str(step, "reason");
        Long minutes = Json.lngOrNull(step, "minutes");
        String dur = minutes != null && minutes > 0 ? Fmt.duration(minutes) : null;
        if (dur == null) return reason == null ? "" : reason;
        return reason == null || reason.isEmpty() ? dur : dur + " · " + reason;
    }

    private static void label(RemoteViews rv, Theme th, String text, int icon) {
        rv.setTextViewText(R.id.w_kicker, text);
        rv.setImageViewResource(R.id.w_label_icon, icon);
        Widgets.tint(rv, R.id.w_label_icon, th.accent);
    }

    private static void primary(Context c, RemoteViews rv, Theme th, String label, int icon, PendingIntent pi) {
        rv.setViewVisibility(R.id.w_btns, View.VISIBLE);
        rv.setViewVisibility(R.id.w_btn1, View.VISIBLE);
        Widgets.primary(rv, R.id.w_btn1_bg, R.id.w_btn1_icon, R.id.w_btn1_text, th, icon, label);
        rv.setOnClickPendingIntent(R.id.w_btn1, pi);
    }
}
