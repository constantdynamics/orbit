package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FileNamesTest {

    private static final String FB = "orbit.txt";

    @Test
    public void keepsNormalNames() {
        assertEquals("orbit-backup-2026-12-04.json", FileNames.safe("orbit-backup-2026-12-04.json", FB));
        assertEquals("Café week (49).txt", FileNames.safe("Café week (49).txt", FB));
    }

    @Test
    public void stripsDirectoriesAndTraversal() {
        assertEquals("orbit_native.xml", FileNames.safe("../../shared_prefs/orbit_native.xml", FB));
        assertEquals("c.json", FileNames.safe("a/b\\c.json", FB));
        assertEquals(FB, FileNames.safe("..", FB));
        assertEquals(FB, FileNames.safe("share/", FB));
        assertEquals("hidden", FileNames.safe(".hidden", FB));
    }

    @Test
    public void replacesOddCharactersAndFallsBack() {
        assertEquals("rapport_ week 49_.txt", FileNames.safe("rapport: week 49?.txt", FB));
        assertEquals(FB, FileNames.safe(null, FB));
        assertEquals(FB, FileNames.safe("   ", FB));
    }

    @Test
    public void cutsLongNamesKeepingTheExtension() {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 300; i++) b.append('x');
        String s = FileNames.safe(b + ".json", FB);
        assertEquals(FileNames.MAX_LENGTH, s.length());
        assertTrue(s.endsWith("x.json"));
    }
}
