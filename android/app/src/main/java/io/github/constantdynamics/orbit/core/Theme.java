package io.github.constantdynamics.orbit.core;

import org.json.JSONObject;

/** snapshot.theme as ARGB ints (defaults: "ruimte" + Nebula). Pure; JVM-testable. */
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

    private Theme(JSONObject t) {
        amoled = "amoled".equals(Json.str(t, "base"));
        bg = Colors.parse(Json.str(t, "bg"), Colors.BG);
        surface = Colors.parse(Json.str(t, "surface"), Colors.SURFACE);
        surface2 = Colors.parse(Json.str(t, "surface2"), Colors.SURFACE2);
        text = Colors.parse(Json.str(t, "text"), Colors.TEXT);
        text2 = Colors.parse(Json.str(t, "text2"), Colors.TEXT2);
        text3 = Colors.parse(Json.str(t, "text3"), Colors.TEXT3);
        accent = Colors.parse(Json.str(t, "accent"), Colors.ACCENT);
        accent2 = Colors.parse(Json.str(t, "accent2"), Colors.ACCENT2);
        onAccent = Colors.parse(Json.str(t, "onAccent"), Colors.ON_ACCENT);
    }

    public static Theme of(JSONObject snapshot) {
        return new Theme(snapshot == null ? null : Json.obj(snapshot, "theme"));
    }

    /** Item/step colour, falling back to the palette accent. */
    public int color(String hex) {
        return Colors.parse(hex, accent);
    }
}
