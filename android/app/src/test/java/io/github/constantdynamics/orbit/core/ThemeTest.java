package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.TimeZone;
import org.json.JSONObject;
import org.junit.Test;

public class ThemeTest {

    @Test
    public void defaultsArePlanetariumRuimteAurora() {
        Theme t = Theme.of(null);
        assertFalse(t.amoled);
        assertEquals(0xFF0E0B24, t.bg);
        assertEquals(0xFF18143A, t.surface);
        assertEquals(0xFF221D4D, t.surface2);
        assertEquals(0xFF4BE3B0, t.accent);
        assertEquals(0xFFA78BFA, t.accent2);
        assertEquals(0xFF0A0C14, t.onAccent);
        assertEquals(36, t.borderAlpha);
        assertEquals(255, t.starsAlpha);
        assertEquals(0x24C8BEFF, t.borderArgb());
        assertEquals(0xFFFF6B7A, t.danger);
    }

    @Test
    public void readsTheSnapshotAndDerivesAmoledTokens() throws Exception {
        JSONObject snap = new JSONObject().put("theme", new JSONObject()
            .put("base", "amoled").put("bg", "#000000").put("surface", "#0D0B1E").put("accent", "#FFB648")
            .put("accent2", "bad").put("onAccent", "#0A0C14"));
        Theme t = Theme.of(snap);
        assertTrue(t.amoled);
        assertEquals(0xFF0D0B1E, t.surface);
        assertEquals(0xFF17142F, t.surface2); // missing → AMOLED fallback, not the Ruimte one
        assertEquals(0xFFFFB648, t.accent);
        assertEquals(0xFFA78BFA, t.accent2); // invalid → default
        assertEquals(31, t.borderAlpha);
        assertEquals(148, t.starsAlpha);
        assertEquals(0x1FC8BEFF, t.borderArgb());
        assertEquals(0xFFFFB648, t.color(null));
        assertEquals(0xFF7AA2FF, t.color("#7AA2FF"));
    }

    @Test
    public void accentOnLightIsDarker() {
        Theme t = Theme.of(null);
        int d = t.accentOnLight();
        assertEquals(0xFF, Colors.alpha(d));
        assertTrue(((d >> 8) & 255) < ((t.accent >> 8) & 255));
        assertEquals(0x334BE3B0, t.accentAt(0.2f));
    }

    @Test
    public void formatsNewLabels() {
        TimeZone ams = TimeZone.getTimeZone("Europe/Amsterdam");
        long t = 1_796_340_600_000L; // Fri 4 Dec 2026 00:30 Amsterdam
        assertEquals("Vr 4 dec", Fmt.dateShort(t, ams));
        assertEquals("Klaar om 00:30", Fmt.endsAt(t, ams));
        assertEquals("Zo 1 mrt", Fmt.dateShort(1_772_323_200_000L + 3_600_000L, ams)); // Sunday 2026-03-01 02:00 Amsterdam
    }
}
