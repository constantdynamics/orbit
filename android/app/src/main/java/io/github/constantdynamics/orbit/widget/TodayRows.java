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
import io.github.constantdynamics.orbit.core.RowClick;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.core.Timeline;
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

    private static Intent openToday() {
        return new Intent().putExtra(ActionReceiver.EXTRA_OP, RowClick.OP_OPEN).putExtra(Nav.EXTRA_ROUTE, Nav.ROUTE_TODAY);
    }

    /**
     * One row: [checkbox (tasks) | category dot (moments)] title · time. Planetarium: no item icons and no
     * colour marker; open tasks show a text3 circle, done tasks an accent check and a struck-through title.
     */
    static RemoteViews row(Context c, JSONObject it, Theme th, long now) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_today_row);
        String kind = Json.str(it, "kind");
        String id = Json.str(it, "id");
        String taskId = Json.str(it, "taskId");
        String title = Json.str(it, "title") == null ? "" : Json.str(it, "title");
        boolean quick = id != null && id.startsWith("quick:");
        Long endMs = Json.lngOrNull(it, "endMs");
        boolean done = Json.bool(it, "done", false) || ("moment".equals(kind) && endMs != null && endMs <= now);
        boolean overdue = !done && Json.bool(it, "overdue", false);

        // Done rows are dimmed per view: View.setAlpha is not a RemoteViews method on every Android version.
        String time = Json.str(it, "time");
        int timeColor;
        if (quick) {
            rv.setTextViewText(R.id.r_time, "nieuw");
            timeColor = th.accent;
        } else if (overdue && time == null) {
            rv.setTextViewText(R.id.r_time, "te laat");
            timeColor = th.danger;
        } else {
            String start = time == null ? "" : time.split("–")[0].trim();
            rv.setTextViewText(R.id.r_time, start);
            timeColor = overdue ? th.danger : th.text2;
        }
        rv.setTextColor(R.id.r_time, done ? Colors.withAlpha(timeColor, 0.55f) : timeColor);

        rv.setTextViewText(R.id.r_title, title);
        rv.setTextColor(R.id.r_title, done ? th.text3 : th.text);
        rv.setInt(R.id.r_title, "setPaintFlags", done ? Paint.STRIKE_THRU_TEXT_FLAG | Paint.ANTI_ALIAS_FLAG : Paint.ANTI_ALIAS_FLAG);

        if ("task".equals(kind) && taskId != null) {
            rv.setViewVisibility(R.id.r_dot, View.GONE);
            rv.setViewVisibility(R.id.r_check, View.VISIBLE);
            rv.setImageViewResource(R.id.r_check, done ? R.drawable.ic_ph_check_circle : R.drawable.ic_ph_circle);
            Widgets.tint(rv, R.id.r_check, done ? th.accent : th.text3);
            rv.setContentDescription(R.id.r_check, done ? title + ": gedaan" : title + " afvinken");
        } else {
            // Agenda moments (and quick-added items) get a planet dot in their category colour.
            rv.setViewVisibility(R.id.r_check, View.GONE);
            rv.setViewVisibility(R.id.r_dot, View.VISIBLE);
            Widgets.dot(rv, R.id.r_dot, th.color(Json.str(it, "color")));
            rv.setInt(R.id.r_dot, "setImageAlpha", done ? 140 : 255);
        }
        // ALWAYS set the check's click (see RowClick): a recycled view keeps any click this row leaves unset.
        RowClick check = RowClick.forCheck(kind, taskId, done);
        rv.setOnClickFillInIntent(R.id.r_check, RowClick.OP_TASK_DONE.equals(check.op)
            ? new Intent().putExtra(ActionReceiver.EXTRA_OP, RowClick.OP_TASK_DONE).putExtra(ActionReceiver.EXTRA_TASK, check.taskId)
            : openToday());
        rv.setOnClickFillInIntent(R.id.r_root, openToday());
        return rv;
    }
}
