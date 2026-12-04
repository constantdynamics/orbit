package io.github.constantdynamics.orbit.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.widget.RemoteViews;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.core.Timeline;
import io.github.constantdynamics.orbit.core.TimerState;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.notify.Alarms;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.TimeZone;
import org.json.JSONObject;

/** Refreshes every Orbit widget from the stored snapshot and arms the next refresh. */
public final class Widgets {

    private Widgets() {}

    public static void refreshAll(Context context) {
        Context c = context.getApplicationContext();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        JSONObject snap = OrbitStore.snapshot(c);
        TimerState timer = OrbitStore.timer(c);
        long now = System.currentTimeMillis();

        int[] today = ids(c, m, TodayWidget.class);
        for (int id : today) TodayWidget.update(c, m, id, snap, now);
        if (today.length > 0 && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            notifyListChanged(m, today);
        }
        int[] next = ids(c, m, NextWidget.class);
        for (int id : next) NextWidget.update(c, m, id, snap, timer, now);
        int[] quick = ids(c, m, QuickAddWidget.class);
        for (int id : quick) QuickAddWidget.update(c, m, id, snap);

        scheduleTick(c, snap, today.length + next.length > 0, now);
    }

    @SuppressWarnings("deprecation")
    private static void notifyListChanged(AppWidgetManager m, int[] ids) {
        m.notifyAppWidgetViewDataChanged(ids, R.id.w_list);
    }

    static int[] ids(Context c, AppWidgetManager m, Class<?> provider) {
        try {
            return m.getAppWidgetIds(new ComponentName(c, provider));
        } catch (RuntimeException e) {
            return new int[0];
        }
    }

    /** Inexact (1-minute window), non-waking alarm at the next moment a widget changes. */
    private static void scheduleTick(Context c, JSONObject snap, boolean any, long now) {
        PendingIntent pi = Nav.broadcast(c, Nav.action(c, ActionReceiver.WIDGET_TICK, "tick"));
        if (!any) {
            Alarms.cancel(c, pi);
            return;
        }
        Alarms.window(c, Timeline.nextBoundary(snap, now, TimeZone.getDefault()), 60_000L, pi);
    }

    /** Dark rounded background in snapshot.theme.bg with a soft accent glow. */
    static void background(RemoteViews rv, Theme th) {
        rv.setInt(R.id.w_bg, "setColorFilter", th.bg);
        rv.setInt(R.id.w_glow, "setColorFilter", th.accent);
        rv.setInt(R.id.w_glow, "setImageAlpha", th.amoled ? 34 : 52);
    }

    static void tint(RemoteViews rv, int viewId, int color) {
        rv.setInt(viewId, "setColorFilter", color);
    }

    /** A pill button made of a tinted background ImageView and a label. */
    static void pill(RemoteViews rv, int bgId, int textId, int bg, int bgAlpha, int fg, CharSequence text) {
        rv.setInt(bgId, "setColorFilter", bg);
        rv.setInt(bgId, "setImageAlpha", bgAlpha);
        rv.setTextColor(textId, fg);
        rv.setTextViewText(textId, text);
    }
}
