package io.github.constantdynamics.orbit.widget;

import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.view.View;
import android.widget.RemoteViews;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Colors;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.core.Timeline;
import io.github.constantdynamics.orbit.notify.Icons;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/** Rows of the Vandaag widget (shared by RemoteCollectionItems and the RemoteViewsService). */
final class TodayRows {

    private TodayRows() {}

    private static final int LATE = 0xFFFF8A7A;

    /** The snapshot's today list, or nothing when it is from another day. */
    static List<JSONObject> items(JSONObject snap, long now) {
        List<JSONObject> out = new ArrayList<>();
        if (!isFresh(snap, now)) return out;
        JSONArray arr = Json.arr(snap, "today");
        for (int i = 0; i < arr.length(); i++) {
            JSONObject it = arr.optJSONObject(i);
            if (it != null) out.add(it);
        }
        return out;
    }

    static boolean isFresh(JSONObject snap, long now) {
        return snap != null && Timeline.dateKey(now, TimeZone.getDefault()).equals(Json.str(snap, "date"));
    }

    static long[] stableIds(List<JSONObject> items) {
        long[] ids = new long[items.size()];
        Set<Long> seen = new HashSet<>();
        for (int i = 0; i < items.size(); i++) {
            String id = Json.str(items.get(i), "id");
            long v = id == null ? i : id.hashCode();
            while (!seen.add(v)) v = v * 31 + i + 1;
            ids[i] = v;
        }
        return ids;
    }

    static RemoteViews row(Context c, JSONObject it, Theme th, long now) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_today_row);
        String kind = Json.str(it, "kind");
        String id = Json.str(it, "id");
        String taskId = Json.str(it, "taskId");
        boolean quick = id != null && id.startsWith("quick:");
        Long endMs = Json.lngOrNull(it, "endMs");
        boolean done = Json.bool(it, "done", false) || ("moment".equals(kind) && endMs != null && endMs <= now);
        boolean overdue = !done && Json.bool(it, "overdue", false);
        int color = th.color(Json.str(it, "color"));

        // Done rows are dimmed per view: View.setAlpha is not a RemoteViews method on every Android version.
        String time = Json.str(it, "time");
        int timeColor;
        if (quick) {
            rv.setTextViewText(R.id.r_time, "nieuw");
            timeColor = th.accent;
        } else if (overdue && time == null) {
            rv.setTextViewText(R.id.r_time, "te laat");
            timeColor = LATE;
        } else {
            String start = time == null ? "" : time.split("–")[0].trim();
            rv.setTextViewText(R.id.r_time, start);
            timeColor = overdue ? LATE : th.text2;
        }
        rv.setTextColor(R.id.r_time, done ? Colors.withAlpha(timeColor, 0.55f) : timeColor);

        int imageAlpha = done ? 140 : 255;
        Widgets.tint(rv, R.id.r_marker, color);
        rv.setInt(R.id.r_marker, "setImageAlpha", imageAlpha);
        rv.setImageViewResource(R.id.r_icon, Icons.res(c, Json.str(it, "icon")));
        Widgets.tint(rv, R.id.r_icon, color);
        rv.setInt(R.id.r_icon, "setImageAlpha", imageAlpha);

        rv.setTextViewText(R.id.r_title, Json.str(it, "title") == null ? "" : Json.str(it, "title"));
        rv.setTextColor(R.id.r_title, done ? th.text3 : th.text);
        rv.setInt(R.id.r_title, "setPaintFlags", done ? Paint.STRIKE_THRU_TEXT_FLAG | Paint.ANTI_ALIAS_FLAG : Paint.ANTI_ALIAS_FLAG);

        if ("task".equals(kind) && taskId != null) {
            rv.setViewVisibility(R.id.r_check, View.VISIBLE);
            rv.setImageViewResource(R.id.r_check, done ? R.drawable.ic_ph_check_circle : R.drawable.ic_ph_circle);
            Widgets.tint(rv, R.id.r_check, done ? th.accent : Colors.withAlpha(th.text2, 0.9f));
            if (!done) {
                rv.setOnClickFillInIntent(R.id.r_check, new Intent()
                    .putExtra(ActionReceiver.EXTRA_OP, "taskDone")
                    .putExtra(ActionReceiver.EXTRA_TASK, taskId));
            }
        } else {
            rv.setViewVisibility(R.id.r_check, View.INVISIBLE);
        }
        rv.setOnClickFillInIntent(R.id.r_root, new Intent()
            .putExtra(ActionReceiver.EXTRA_OP, "open")
            .putExtra(Nav.EXTRA_ROUTE, Nav.ROUTE_TODAY));
        return rv;
    }
}
