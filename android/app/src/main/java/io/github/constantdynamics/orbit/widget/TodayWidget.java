package io.github.constantdynamics.orbit.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.RemoteViews;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Fmt;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.List;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * "Vandaag" (4×2, resizable to 4×4): date + counts header with a "+" for quick add,
 * then today's agenda and tasks. Ticking a task's circle completes it without
 * opening the app; tapping a row opens /vandaag/.
 */
public class TodayWidget extends AppWidgetProvider {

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

    static void update(Context c, AppWidgetManager m, int id, JSONObject snap, long now) {
        Theme th = Theme.of(snap);
        TimeZone tz = TimeZone.getDefault();
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        Widgets.background(rv, th);

        boolean fresh = TodayRows.isFresh(snap, now);
        String label = fresh ? Json.str(snap, "dateLabel") : null;
        rv.setTextViewText(R.id.w_title, label != null ? label : Fmt.dateLabel(now, tz));
        rv.setTextColor(R.id.w_title, th.text);
        JSONObject counts = Json.obj(snap, "counts");
        String sub = fresh
            ? Fmt.counts(Json.integer(counts, "open", 0), Json.integer(counts, "overdue", 0), Json.integer(counts, "done", 0))
            : "Open Orbit om bij te werken";
        rv.setTextViewText(R.id.w_sub, sub);
        rv.setTextColor(R.id.w_sub, th.text2);

        Widgets.tint(rv, R.id.w_add_bg, th.accent);
        Widgets.tint(rv, R.id.w_add_icon, th.onAccent);
        rv.setOnClickPendingIntent(R.id.w_add, Nav.quickAdd(c, false));
        rv.setOnClickPendingIntent(R.id.w_header, Nav.open(c, Nav.ROUTE_TODAY));

        List<JSONObject> items = TodayRows.items(snap, now);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            RemoteViews.RemoteCollectionItems.Builder b = new RemoteViews.RemoteCollectionItems.Builder()
                .setHasStableIds(true)
                .setViewTypeCount(1);
            long[] stable = TodayRows.stableIds(items);
            for (int i = 0; i < items.size(); i++) b.addItem(stable[i], TodayRows.row(c, items.get(i), th, now));
            rv.setRemoteAdapter(R.id.w_list, b.build());
        } else {
            setServiceAdapter(c, rv, id);
        }
        rv.setPendingIntentTemplate(R.id.w_list, Nav.template(c, Nav.action(c, ActionReceiver.WIDGET_ITEM, "today")));
        rv.setEmptyView(R.id.w_list, R.id.w_empty);
        rv.setTextViewText(R.id.w_empty, fresh ? "Niets meer gepland voor vandaag" : "Open Orbit om je dag te laden");
        rv.setTextColor(R.id.w_empty, th.text3);
        rv.setOnClickPendingIntent(R.id.w_empty, Nav.open(c, Nav.ROUTE_TODAY));
        m.updateAppWidget(id, rv);
    }

    @SuppressWarnings("deprecation")
    private static void setServiceAdapter(Context c, RemoteViews rv, int id) {
        Intent svc = new Intent(c, TodayWidgetService.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        rv.setRemoteAdapter(R.id.w_list, svc);
    }
}
