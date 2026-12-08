package io.github.constantdynamics.orbit.core;

import org.json.JSONObject;

/**
 * snapshot.theme as ARGB ints (defaults: Planetarium "Ruimte" + Aurora) plus the tokens the
 * native side derives from it (hairline, star intensity, danger). Pure; JVM-testable.
 * The snapshot carries "#RRGGBB" only; every alpha is derived here.
 */
public final class Theme {

    public final boolean amoled;
    public final int bg;
    public final int surface;
    public final int surface2;
    public final int text;
    public final int text2;
    public final int text3;
    public final int accent;
    public final int accent2;
    public final int onAccent;

    /** Opaque hairline colour; draw it with {@link #borderAlpha} (web `line`: 0.14 Ruimte / 0.12 AMOLED). */
    public final int border = Colors.BORDER_RGB;
    /** 0..255: 36 (0.14) on Ruimte, 31 (0.12) on AMOLED. */
    public final int borderAlpha;
    /** Image alpha of the star tile, which is baked at the Ruimte opacities (0.45 / 0.29); AMOLED 0.26 / 0.17. */
    public final int starsAlpha;
    /** "te laat" (web --danger). */
    public final int danger = Colors.DANGER;

    private Theme(JSONObject t) {
        amoled = "amoled".equals(Json.str(t, "base"));
        bg = Colors.parse(Json.str(t, "bg"), amoled ? Colors.AMOLED_BG : Colors.BG);
        surface = Colors.parse(Json.str(t, "surface"), amoled ? Colors.AMOLED_SURFACE : Colors.SURFACE);
        surface2 = Colors.parse(Json.str(t, "surface2"), amoled ? Colors.AMOLED_SURFACE2 : Colors.SURFACE2);
        text = Colors.parse(Json.str(t, "text"), Colors.TEXT);
        text2 = Colors.parse(Json.str(t, "text2"), Colors.TEXT2);
        text3 = Colors.parse(Json.str(t, "text3"), Colors.TEXT3);
        accent = Colors.parse(Json.str(t, "accent"), Colors.ACCENT);
        accent2 = Colors.parse(Json.str(t, "accent2"), Colors.ACCENT2);
        onAccent = Colors.parse(Json.str(t, "onAccent"), Colors.ON_ACCENT);
        borderAlpha = amoled ? 31 : 36;
        starsAlpha = amoled ? 148 : 255;
    }

    public static Theme of(JSONObject snapshot) {
        return new Theme(snapshot == null ? null : Json.obj(snapshot, "theme"));
    }

    /** Item/step colour, falling back to the palette accent. */
    public int color(String hex) {
        return Colors.parse(hex, accent);
    }

    /** The hairline as one ARGB colour (Canvas / GradientDrawable strokes; not for RemoteViews tints). */
    public int borderArgb() {
        return (border & 0x00FFFFFF) | (borderAlpha << 24);
    }

    /** Accent at an alpha (Canvas / GradientDrawable only). */
    public int accentAt(float alpha) {
        return Colors.withAlpha(accent, alpha);
    }

    /** A darker accent for a LIGHT notification shade (mint on white is about 1.6:1): 30% towards black. */
    public int accentOnLight() {
        return Colors.mix(accent, Colors.BLACK, 0.3f);
    }
}
