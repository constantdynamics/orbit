package io.github.constantdynamics.orbit.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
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

/**
 * Refreshes every Orbit widget from the stored snapshot and arms the next refresh, plus the
 * Planetarium styling every widget shares: a `surface` card with the static star field and a
 * 1 dp hairline (no glow anywhere), opaque tints with the alpha in setImageAlpha.
 */
public final class Widgets {

    private Widgets() {}

    private static final String TAG = "OrbitWidgets";

    public static void refreshAll(Context context) {
        Context c = context.getApplicationContext();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        JSONObject snap = OrbitStore.snapshot(c);
        TimerState timer = OrbitStore.timer(c);
        long now = System.currentTimeMillis();

        int[] today = ids(c, m, TodayWidget.class);
        if (today.length > 0) {
            // One dial bitmap per refresh, shared by every size variant and widget id.
            Bitmap dial = DialRenderer.render(c, snap, Theme.of(snap), now);
            for (int id : today) TodayWidget.update(c, m, id, snap, dial, now);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) notifyListChanged(m, today);
        }
        int[] next = ids(c, m, NextWidget.class);
        for (int id : next) NextWidget.update(c, m, id, snap, timer, now);
        int[] quick = ids(c, m, QuickAddWidget.class);
        for (int id : quick) QuickAddWidget.update(c, m, id, snap);

        scheduleTick(c, snap, today.length > 0, today.length + next.length > 0, now);
    }

    /** updateAppWidget, but a rejected update (e.g. bitmaps over the host's memory limit) must not crash us. */
    static void push(AppWidgetManager m, int id, RemoteViews rv) {
        try {
            m.updateAppWidget(id, rv);
        } catch (IllegalArgumentException e) {
            Log.w(TAG, "widget update rejected", e);
        }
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

    /** Widget size in dp for the pre-Android-12 layout choice (portrait: min width × max height). */
    static int[] sizeDp(AppWidgetManager m, int id, int defW, int defH) {
        Bundle o = m.getAppWidgetOptions(id);
        int w = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return new int[] { w > 0 ? w : defW, h > 0 ? h : defH };
    }

    /**
     * Inexact (1-minute window), non-waking alarm at the next moment a widget changes; at most every
     * 15 minutes while a Vandaag widget shows the dial (its "now" satellite moves).
     */
    private static void scheduleTick(Context c, JSONObject snap, boolean dial, boolean any, long now) {
        PendingIntent pi = Nav.broadcast(c, Nav.action(c, ActionReceiver.WIDGET_TICK, "tick"));
        if (!any) {
            Alarms.cancel(c, pi);
            return;
        }
        long max = dial ? Timeline.DIAL_REFRESH_MS : Timeline.MAX_REFRESH_MS;
        Alarms.window(c, Timeline.nextBoundary(snap, now, TimeZone.getDefault(), max), 60_000L, pi);
    }

    /** Card background: `surface` fill, the star tile (optional) and the hairline. */
    static void background(RemoteViews rv, Theme th, boolean stars) {
        rv.setInt(R.id.w_bg, "setColorFilter", th.surface);
        if (stars) rv.setInt(R.id.w_stars, "setImageAlpha", th.starsAlpha);
        hairline(rv, R.id.w_border, th);
    }

    /** A 1 dp hairline drawable (widget_border / pill_stroke) in the theme's border colour. */
    static void hairline(RemoteViews rv, int viewId, Theme th) {
        rv.setInt(viewId, "setColorFilter", th.border);
        rv.setInt(viewId, "setImageAlpha", th.borderAlpha);
    }

    static void tint(RemoteViews rv, int viewId, int color) {
        rv.setInt(viewId, "setColorFilter", color | 0xFF000000);
    }

    /** A planet dot (circle drawable) in a colour. */
    static void dot(RemoteViews rv, int viewId, int color) {
        tint(rv, viewId, color);
    }

    /** Primary pill: accent fill, icon and label in onAccent. */
    static void primary(RemoteViews rv, int bgId, int iconId, int textId, Theme th, int icon, CharSequence text) {
        tint(rv, bgId, th.accent);
        rv.setInt(bgId, "setImageAlpha", 255);
        rv.setImageViewResource(iconId, icon);
        tint(rv, iconId, th.onAccent);
        rv.setTextColor(textId, th.onAccent);
        rv.setTextViewText(textId, text);
    }

    /** Secondary pill: surface2 fill + hairline, icon in text2, label in text. */
    static void secondary(RemoteViews rv, int bgId, int borderId, int iconId, int textId, Theme th, int icon, CharSequence text) {
        tint(rv, bgId, th.surface2);
        hairline(rv, borderId, th);
        rv.setImageViewResource(iconId, icon);
        tint(rv, iconId, th.text2);
        rv.setTextColor(textId, th.text);
        rv.setTextViewText(textId, text);
    }

    /** Progress fill (progress_fill ScaleDrawable): 0..1, a visible nub of 3% for any value above 0. */
    static void progress(RemoteViews rv, int fillId, int trackId, Theme th, float fraction) {
        tint(rv, trackId, th.surface2);
        tint(rv, fillId, th.accent);
        int level = fraction <= 0f ? 0 : Math.max(300, Math.round(Math.min(1f, fraction) * 10_000));
        rv.setInt(fillId, "setImageLevel", level);
    }
}
