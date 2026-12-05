package io.github.constantdynamics.orbit.notify;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import androidx.core.content.ContextCompat;
import io.github.constantdynamics.orbit.core.Theme;

/** Bitmaps for notifications (Planetarium): the round icon badge. Crisp fills only, no glow. */
public final class Graphics {

    private Graphics() {}

    public static int dp(Context c, float dp) {
        return Math.round(dp * c.getResources().getDisplayMetrics().density);
    }

    /**
     * Large-icon badge (SPEC §8): an opaque `surface2` disc with a 1 dp hairline and the line icon at
     * 50% in {@code color}. The dark disc reads on both the light and the dark notification shade.
     */
    public static Bitmap badge(Context c, String icon, int color, Theme th, int sizeDp) {
        int size = Math.max(1, dp(c, sizeDp));
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        float r = size / 2f;
        Paint disc = new Paint(Paint.ANTI_ALIAS_FLAG);
        disc.setColor(th.surface2);
        cv.drawCircle(r, r, r, disc);
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setStyle(Paint.Style.STROKE);
        float w = Math.max(1f, c.getResources().getDisplayMetrics().density);
        line.setStrokeWidth(w);
        line.setColor(th.borderArgb());
        cv.drawCircle(r, r, r - w / 2f, line);
        int inner = Math.round(size * 0.5f);
        drawIcon(c, cv, icon, color | 0xFF000000, (size - inner) / 2, (size - inner) / 2, inner);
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
