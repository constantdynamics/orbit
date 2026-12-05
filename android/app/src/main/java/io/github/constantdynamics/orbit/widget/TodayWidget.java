package io.github.constantdynamics.orbit.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.DayModel;
import io.github.constantdynamics.orbit.core.Fmt;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.notify.Icons;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * "Vandaag" in three sizes (Planetarium):
 * S (narrow or short): short date + counts + "+", then today's rows;
 * M: short date + "+", the mini day clock (live TextClock, "vrij tot / bezet tot") next to
 * "Volgende" and "N van M gedaan" (today's tasks);
 * L: M plus the rows. Ticking a task's circle completes it without opening the app; tapping a row
 * or the header opens /vandaag/.
 */
public class TodayWidget extends AppWidgetProvider {

    /** Size keys (dp): S fits anything from 180×110, M needs room for the 104 dp dial row, L adds rows. */
    static final float S_W = 180f, S_H = 110f, M_W = 250f, M_H = 174f, L_H = 300f;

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

    private enum Size { S, M, L }

    static void update(Context c, AppWidgetManager m, int id, JSONObject snap, Bitmap dial, long now) {
        Theme th = Theme.of(snap);
        List<JSONObject> items = TodayRows.items(snap, now);
        RemoteViews rv;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Map<SizeF, RemoteViews> sizes = new HashMap<>();
            sizes.put(new SizeF(S_W, S_H), build(c, id, snap, th, items, dial, now, Size.S));
            sizes.put(new SizeF(M_W, M_H), build(c, id, snap, th, items, dial, now, Size.M));
            sizes.put(new SizeF(M_W, L_H), build(c, id, snap, th, items, dial, now, Size.L));
            rv = new RemoteViews(sizes);
        } else {
            int[] dp = Widgets.sizeDp(m, id, 250, 180);
            Size size = dp[0] < M_W || dp[1] < M_H ? Size.S : dp[1] >= L_H ? Size.L : Size.M;
            rv = build(c, id, snap, th, items, dial, now, size);
        }
        Widgets.push(m, id, rv);
    }

    private static RemoteViews build(Context c, int id, JSONObject snap, Theme th, List<JSONObject> items, Bitmap dial, long now, Size size) {
        TimeZone tz = TimeZone.getDefault();
        boolean fresh = TodayRows.isFresh(snap, now);
        RemoteViews rv = new RemoteViews(c.getPackageName(), size == Size.S ? R.layout.widget_today : R.layout.widget_today_dial);
        Widgets.background(rv, th, true);

        rv.setTextViewText(R.id.w_title, Fmt.dateShort(now, tz));
        rv.setTextColor(R.id.w_title, th.text);
        rv.setContentDescription(R.id.w_header, "Vandaag, " + Fmt.dateLabel(now, tz));
        Widgets.tint(rv, R.id.w_add_bg, th.accent);
        Widgets.tint(rv, R.id.w_add_icon, th.onAccent);
        rv.setOnClickPendingIntent(R.id.w_add, Nav.quickAdd(c, false));
        rv.setOnClickPendingIntent(R.id.w_header, Nav.open(c, Nav.ROUTE_TODAY));

        JSONObject counts = Json.obj(snap, "counts");
        int open = Json.integer(counts, "open", 0);
        int done = Json.integer(counts, "done", 0);
        if (size == Size.S) {
            String sub = fresh ? Fmt.counts(open, Json.integer(counts, "overdue", 0), done) : "Open Orbit om bij te werken";
            rv.setTextViewText(R.id.w_sub, sub);
            rv.setTextColor(R.id.w_sub, th.text2);
        } else {
            bindDial(c, rv, snap, th, dial, fresh, open, done, now, tz);
        }

        if (size != Size.M) {
            rv.setViewVisibility(R.id.w_list_box, View.VISIBLE);
            bindList(c, rv, id, th, items, now);
            rv.setEmptyView(R.id.w_list, R.id.w_empty);
            rv.setTextViewText(R.id.w_empty, fresh ? "Niets meer gepland voor vandaag" : "Open Orbit om je dag te laden");
            rv.setTextColor(R.id.w_empty, th.text3);
            rv.setOnClickPendingIntent(R.id.w_empty, Nav.open(c, Nav.ROUTE_TODAY));
        }
        return rv;
    }

    private static void bindDial(Context c, RemoteViews rv, JSONObject snap, Theme th, Bitmap dial, boolean fresh, int open, int done, long now, TimeZone tz) {
        if (dial != null) rv.setImageViewBitmap(R.id.w_dial, dial);
        rv.setContentDescription(R.id.w_dial, DialRenderer.describe(snap, now));
        rv.setOnClickPendingIntent(R.id.w_body, Nav.open(c, Nav.ROUTE_TODAY));
        rv.setTextColor(R.id.w_clock, th.text);
        JSONArray today = fresh ? Json.arr(snap, "today") : new JSONArray();
        rv.setTextViewText(R.id.w_free, fresh ? DayModel.freeLabel(today, now, tz) : "");
        rv.setTextColor(R.id.w_free, th.text2);

        rv.setTextColor(R.id.w_next_label, th.text2);
        JSONObject next = DayModel.nextItem(today, now);
        if (!fresh) {
            rv.setImageViewResource(R.id.w_next_icon, R.drawable.ic_ph_planet);
            Widgets.tint(rv, R.id.w_next_icon, th.accent);
            rv.setTextViewText(R.id.w_next_label, "Vandaag");
            rv.setTextViewText(R.id.w_next_title, "Open Orbit om je dag te laden");
            rv.setTextColor(R.id.w_next_title, th.text2);
        } else if (next == null) {
            rv.setImageViewResource(R.id.w_next_icon, R.drawable.ic_ph_sparkle);
            Widgets.tint(rv, R.id.w_next_icon, th.accent);
            rv.setTextViewText(R.id.w_next_label, "Volgende");
            rv.setTextViewText(R.id.w_next_title, "Niets meer gepland");
            rv.setTextColor(R.id.w_next_title, th.text2);
        } else {
            rv.setImageViewResource(R.id.w_next_icon, Icons.res(c, Json.str(next, "icon")));
            Widgets.tint(rv, R.id.w_next_icon, th.color(Json.str(next, "color")));
            rv.setTextViewText(R.id.w_next_label, "Volgende");
            String title = Json.str(next, "title") == null ? "" : Json.str(next, "title");
            Long start = Json.lngOrNull(next, "startMs");
            rv.setTextViewText(R.id.w_next_title, start == null ? title : title + " · " + Fmt.clock(start, tz));
            rv.setTextColor(R.id.w_next_title, th.text);
        }

        float fraction = DayModel.doneFraction(done, open);
        if (!fresh || fraction < 0) {
            rv.setViewVisibility(R.id.w_prog, View.GONE);
        } else {
            rv.setViewVisibility(R.id.w_prog, View.VISIBLE);
            Widgets.progress(rv, R.id.w_prog_fill, R.id.w_prog_track, th, fraction);
            rv.setTextViewText(R.id.w_prog_text, Fmt.doneOf(done, done + open));
            rv.setTextColor(R.id.w_prog_text, th.text2);
        }
    }

    private static void bindList(Context c, RemoteViews rv, int id, Theme th, List<JSONObject> items, long now) {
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
    }

    @SuppressWarnings("deprecation")
    private static void setServiceAdapter(Context c, RemoteViews rv, int id) {
        Intent svc = new Intent(c, TodayWidgetService.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        rv.setRemoteAdapter(R.id.w_list, svc);
    }
}
