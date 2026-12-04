package io.github.constantdynamics.orbit.core;

/** Hex colour helpers (ARGB ints, no android.graphics). Pure; JVM-testable. */
public final class Colors {

    private Colors() {}

    // Defaults: "ruimte" base + Nebula palette (src/domain/palette.ts).
    public static final int BG = 0xFF0B1020;
    public static final int SURFACE = 0xFF141B36;
    public static final int SURFACE2 = 0xFF1B2445;
    public static final int TEXT = 0xFFEEF1FF;
    public static final int TEXT2 = 0xFFB4BBDA;
    public static final int TEXT3 = 0xFF8790B5;
    public static final int ACCENT = 0xFF9B8CFF;
    public static final int ACCENT2 = 0xFF5DE4F0;
    public static final int ON_ACCENT = 0xFF0A0C14;

    /** "#RRGGBB" / "#AARRGGBB" → ARGB, or fallback. */
    public static int parse(String hex, int fallback) {
        if (hex == null) return fallback;
        String h = hex.trim();
        if (h.startsWith("#")) h = h.substring(1);
        try {
            if (h.length() == 6) return 0xFF000000 | (int) Long.parseLong(h, 16);
            if (h.length() == 8) return (int) Long.parseLong(h, 16);
        } catch (NumberFormatException ignored) {
            // fall through
        }
        return fallback;
    }

    public static int withAlpha(int color, float alpha) {
        int a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
        return (color & 0x00FFFFFF) | (a << 24);
    }

    /** Linear mix, t = 0 → a, 1 → b (alpha of a). */
    public static int mix(int a, int b, float t) {
        int r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
        int g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
        int bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
        return (a & 0xFF000000) | (r << 16) | (g << 8) | bl;
    }
}
