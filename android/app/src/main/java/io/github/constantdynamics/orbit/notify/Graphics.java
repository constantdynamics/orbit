package io.github.constantdynamics.orbit.notify;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.SweepGradient;
import android.graphics.drawable.Drawable;
import androidx.core.content.ContextCompat;
import io.github.constantdynamics.orbit.core.Colors;

/** Bitmaps for notifications and widgets: the progress ring and tinted icon badges. */
public final class Graphics {

    private Graphics() {}

    public static int dp(Context c, float dp) {
        return Math.round(dp * c.getResources().getDisplayMetrics().density);
    }

    /**
     * Progress ring: a faint full-circle track plus an arc (from 12 o'clock, clockwise)
     * with a sweep gradient accent → accent2 and rounded caps. Optional icon in the middle.
     */
    public static Bitmap ring(Context c, float progress, int accent, int accent2, int sizeDp, String icon, int iconColor) {
        int size = dp(c, sizeDp);
        float stroke = Math.max(dp(c, 3), size * 0.085f);
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        RectF r = new RectF(stroke / 2f + 1, stroke / 2f + 1, size - stroke / 2f - 1, size - stroke / 2f - 1);

        Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
        track.setStyle(Paint.Style.STROKE);
        track.setStrokeWidth(stroke);
        track.setColor(Colors.withAlpha(accent, 0.22f));
        cv.drawOval(r, track);

        float p = Math.max(0f, Math.min(1f, progress));
        if (p > 0f) {
            Paint arc = new Paint(Paint.ANTI_ALIAS_FLAG);
            arc.setStyle(Paint.Style.STROKE);
            arc.setStrokeWidth(stroke);
            arc.setStrokeCap(Paint.Cap.ROUND);
            float cx = size / 2f;
            float cy = size / 2f;
            // Gradient runs over the drawn part only, so the arc always ends in accent2.
            float span = Math.max(0.02f, p);
            SweepGradient g = new SweepGradient(cx, cy, new int[] { accent, accent2, accent2 }, new float[] { 0f, span, 1f });
            Matrix m = new Matrix();
            m.setRotate(-90f, cx, cy);
            g.setLocalMatrix(m);
            arc.setShader(g);
            cv.drawArc(r, -90f, 360f * p, false, arc);
        }

        if (icon != null) {
            int inner = Math.round(size * 0.46f);
            drawIcon(c, cv, icon, iconColor, (size - inner) / 2, (size - inner) / 2, inner);
        }
        return bmp;
    }

    /** Large icon: the duotone icon tinted in `color` on a soft round tinted background. */
    public static Bitmap badge(Context c, String icon, int color, int sizeDp) {
        int size = dp(c, sizeDp);
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
        bg.setColor(Colors.withAlpha(color, 0.2f));
        cv.drawCircle(size / 2f, size / 2f, size / 2f, bg);
        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(Math.max(1f, size * 0.025f));
        ring.setColor(Colors.withAlpha(color, 0.35f));
        cv.drawCircle(size / 2f, size / 2f, size / 2f - ring.getStrokeWidth(), ring);
        int inner = Math.round(size * 0.56f);
        drawIcon(c, cv, icon, color, (size - inner) / 2, (size - inner) / 2, inner);
        return bmp;
    }

    private static void drawIcon(Context c, Canvas cv, String icon, int color, int left, int top, int size) {
        Drawable d = ContextCompat.getDrawable(c, Icons.res(c, icon));
        if (d == null) return;
        d = d.mutate();
        d.setTint(color);
        d.setBounds(left, top, left + size, top + size);
        d.draw(cv);
    }
}
