package io.github.constantdynamics.orbit.widget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import io.github.constantdynamics.orbit.core.Colors;
import io.github.constantdynamics.orbit.core.DayModel;
import io.github.constantdynamics.orbit.core.DialMath;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import java.util.List;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Draws the Vandaag widget's mini day clock (104 dp) with {@link DialMath}: the 300° track in
 * surface2, the elapsed part in a1 at 0.20, today's agenda blocks as round-capped arcs in their
 * colours (dots when too short) and the "now" satellite (a2 ring + a2 disc + white core).
 * Crisp fills and rings only: no glow, no blur. No text (the centre is a TextClock).
 */
final class DialRenderer {

    private DialRenderer() {}

    static Bitmap render(Context c, JSONObject snap, Theme th, long now) {
        float density = c.getResources().getDisplayMetrics().density;
        int px = Math.max(1, Math.round(DialMath.BOX * density));
        Bitmap bmp = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        cv.scale(px / DialMath.BOX, px / DialMath.BOX);

        TimeZone tz = TimeZone.getDefault();
        boolean fresh = TodayRows.isFresh(snap, now);
        JSONArray today = fresh ? Json.arr(snap, "today") : new JSONArray();
        double nowMin = DayModel.minuteOfDay(now, DayModel.dayStart(now, tz));

        RectF oval = new RectF(DialMath.C - DialMath.R, DialMath.C - DialMath.R, DialMath.C + DialMath.R, DialMath.C + DialMath.R);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(DialMath.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);

        double[] track = DialMath.track();
        stroke.setColor(th.surface2);
        cv.drawArc(oval, (float) track[0], (float) track[1], false, stroke);

        double[] elapsed = DialMath.elapsed(nowMin);
        if (elapsed != null) {
            stroke.setColor(Colors.withAlpha(th.accent, 0.20f));
            cv.drawArc(oval, (float) elapsed[0], (float) elapsed[1], false, stroke);
        }

        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        fill.setStyle(Paint.Style.FILL);
        List<DialMath.Shape> shapes = DialMath.shapes(DayModel.blocks(today, now, tz, th.accent));
        for (DialMath.Shape s : shapes) {
            if (s.dot) {
                fill.setColor(s.color);
                cv.drawCircle((float) s.x, (float) s.y, DialMath.STROKE / 2f, fill);
            } else {
                stroke.setColor(s.color);
                cv.drawArc(oval, (float) s.start, (float) s.sweep, false, stroke);
            }
        }

        // Satellite: a2 ring, a2 disc with a card-coloured edge, white core (as the web dial; no halo).
        double[] sat = DialMath.satellite(nowMin);
        float sx = (float) sat[0];
        float sy = (float) sat[1];
        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(1.5f);
        ring.setColor(th.accent2);
        cv.drawCircle(sx, sy, DialMath.SAT_RING - 0.75f, ring);
        fill.setColor(th.surface);
        cv.drawCircle(sx, sy, DialMath.SAT_DISC + 1f, fill);
        fill.setColor(th.accent2);
        cv.drawCircle(sx, sy, DialMath.SAT_DISC, fill);
        fill.setColor(Colors.WHITE);
        cv.drawCircle(sx, sy, DialMath.SAT_CORE, fill);
        return bmp;
    }

    /** "Dagwijzer: werk 09:00 tot 12:30, …" for TalkBack (no current time: it would go stale). */
    static String describe(JSONObject snap, long now) {
        if (!TodayRows.isFresh(snap, now)) return "Dagwijzer";
        JSONArray today = Json.arr(snap, "today");
        StringBuilder sb = new StringBuilder("Dagwijzer");
        int n = 0;
        for (int i = 0; i < today.length() && n < 8; i++) {
            JSONObject it = today.optJSONObject(i);
            if (it == null || !"moment".equals(Json.str(it, "kind"))) continue;
            String time = Json.str(it, "time");
            if (time == null || Json.lngOrNull(it, "startMs") == null) continue;
            sb.append(n == 0 ? ": " : ", ").append(Json.str(it, "title") == null ? "afspraak" : Json.str(it, "title"))
                .append(' ').append(time.replace("–", " tot "));
            n++;
        }
        if (n == 0) sb.append(": niets gepland");
        return sb.toString();
    }
}
