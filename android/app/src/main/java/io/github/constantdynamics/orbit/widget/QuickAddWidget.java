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
 * "Snel toevoegen" (resizable 1×1 … 4×1): "+ Taak toevoegen" and a mic. Both open
 * the floating QuickAddActivity over the home screen; the mic starts listening at once.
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
            sizes.put(new SizeF(180f, 40f), wide(c, th));
            rv = new RemoteViews(sizes);
        } else {
            Bundle o = m.getAppWidgetOptions(id);
            int minWidth = o == null ? 250 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
            rv = minWidth > 0 && minWidth < 170 ? small(c, th) : wide(c, th);
        }
        m.updateAppWidget(id, rv);
    }

    private static RemoteViews small(Context c, Theme th) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_quick_small);
        Widgets.background(rv, th);
        Widgets.tint(rv, R.id.q_add_bg, th.accent);
        Widgets.tint(rv, R.id.q_add_icon, th.onAccent);
        rv.setOnClickPendingIntent(R.id.q_add, Nav.quickAdd(c, false));
        return rv;
    }

    private static RemoteViews wide(Context c, Theme th) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_quick);
        Widgets.background(rv, th);
        Widgets.tint(rv, R.id.q_add_bg, th.surface2);
        Widgets.tint(rv, R.id.q_add_icon, th.accent);
        rv.setTextColor(R.id.q_add_text, th.text);
        rv.setOnClickPendingIntent(R.id.q_add, Nav.quickAdd(c, false));
        Widgets.tint(rv, R.id.q_mic_bg, th.accent);
        Widgets.tint(rv, R.id.q_mic_icon, th.onAccent);
        rv.setOnClickPendingIntent(R.id.q_mic, Nav.quickAdd(c, true));
        return rv;
    }
}
