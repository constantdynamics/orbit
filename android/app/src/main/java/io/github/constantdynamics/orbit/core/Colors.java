package io.github.constantdynamics.orbit.core;

/** Hex colour helpers (ARGB ints, no android.graphics). Pure; JVM-testable. */
public final class Colors {

    private Colors() {}

    // Defaults: Planetarium "Ruimte" base + Aurora palette (src/domain/palette.ts BASES / DEFAULT_PALETTE).
    public static final int BG = 0xFF0E0B24;
    public static final int SURFACE = 0xFF18143A;
    public static final int SURFACE2 = 0xFF221D4D;
    public static final int TEXT = 0xFFF1EFFF;
    public static final int TEXT2 = 0xFFB9B3DE;
    public static final int TEXT3 = 0xFF918AC0;
    public static final int ACCENT = 0xFF4BE3B0;
    public static final int ACCENT2 = 0xFFA78BFA;
    public static final int ON_ACCENT = 0xFF0A0C14;
    // AMOLED zwart grounds (text and accents are shared with Ruimte).
    public static final int AMOLED_BG = 0xFF000000;
    public static final int AMOLED_SURFACE = 0xFF0D0B1E;
    public static final int AMOLED_SURFACE2 = 0xFF17142F;

    // Fixed Planetarium colours (palette-independent).
    /** Hairline colour (rgb of the web `line` token); its alpha comes from Theme.borderAlpha. */
    public static final int BORDER_RGB = 0xFFC8BEFF;
    /** Star dots of the star field. */
    public static final int STAR = 0xFFEBE6FF;
    /** Web --danger: "te laat". */
    public static final int DANGER = 0xFFFF6B7A;
    /** Category "slaap" (CATEGORY_COLORS.slaap). */
    public static final int SLEEP = 0xFFB9A6FF;
    public static final int BLACK = 0xFF000000;
    public static final int WHITE = 0xFFFFFFFF;

    /** Alpha channel 0..255. */
    public static int alpha(int color) {
        return (color >>> 24) & 255;
    }

    /** Fully opaque copy (RemoteViews tints must be opaque; put the alpha in setImageAlpha). */
    public static int opaque(int color) {
        return color | 0xFF000000;
    }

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
