package io.github.constantdynamics.orbit.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.widget.RemoteViews;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Theme;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/**
 * "Snel toevoegen" (resizable 1×1 … 4×1), Planetarium: a surface pill with a hairline (no stars),
 * "+ Snel toevoegen…" and an accent mic. Both open the floating QuickAddActivity over the home
 * screen; the mic starts listening at once. Sizes: 1×1 tile, a flat pill in short cells, and the
 * 64 dp pill.
 */
public class QuickAddWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Widgets.refreshAll(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle newOptions) {
        Widgets.refreshAll(context);
    }

    static void update(Context c, AppWidgetManager m, int id, JSONObject snap) {
        Theme th = Theme.of(snap);
        RemoteViews rv;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Map<SizeF, RemoteViews> sizes = new HashMap<>();
            sizes.put(new SizeF(40f, 40f), small(c, th));
            sizes.put(new SizeF(180f, 40f), pill(c, th, R.layout.widget_quick_flat));
            sizes.put(new SizeF(180f, 64f), pill(c, th, R.layout.widget_quick));
            rv = new RemoteViews(sizes);
        } else {
            int[] dp = Widgets.sizeDp(m, id, 250, 64);
            rv = dp[0] < 170 ? small(c, th) : pill(c, th, dp[1] < 64 ? R.layout.widget_quick_flat : R.layout.widget_quick);
        }
        Widgets.push(m, id, rv);
    }

    private static RemoteViews small(Context c, Theme th) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_quick_small);
        Widgets.background(rv, th, false);
        Widgets.tint(rv, R.id.q_add_bg, th.accent);
        Widgets.tint(rv, R.id.q_add_icon, th.onAccent);
        rv.setOnClickPendingIntent(R.id.q_add, Nav.quickAdd(c, false));
        return rv;
    }

    private static RemoteViews pill(Context c, Theme th, int layout) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), layout);
        Widgets.background(rv, th, false);
        Widgets.tint(rv, R.id.q_add_icon, th.accent);
        rv.setTextColor(R.id.q_add_text, th.text2);
        rv.setOnClickPendingIntent(R.id.q_add, Nav.quickAdd(c, false));
        Widgets.tint(rv, R.id.q_mic_bg, th.accent);
        Widgets.tint(rv, R.id.q_mic_icon, th.onAccent);
        rv.setOnClickPendingIntent(R.id.q_mic, Nav.quickAdd(c, true));
        return rv;
    }
}
