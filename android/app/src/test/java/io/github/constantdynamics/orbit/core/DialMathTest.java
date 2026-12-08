package io.github.constantdynamics.orbit.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.List;
import org.junit.Test;

/** Reference vectors: ANDROID-MAP Appendix B (CX 52, R 44, stroke 8, inset 6.2°, now 08:12). */
public class DialMathTest {

    private static final double EPS = 0.001;
    private static final int WERK = 0xFF7AA2FF;
    private static final int AFSPRAAK = 0xFFFFB648;
    private static final int SPORT = 0xFF4BE3B0;
    private static final int SLAAP = 0xFFB9A6FF;

    private static double m(int h, int min) {
        return h * 60 + min;
    }

    @Test
    public void mapsTheDayOntoAnOpenRing() {
        assertEquals(210, DialMath.ang(m(6, 0)), EPS);
        assertEquals(360, DialMath.ang(m(15, 0)), EPS);
        assertEquals(510, DialMath.ang(m(24, 0)), EPS);
        double[] t = DialMath.track();
        assertEquals(120, t[0], EPS);
        assertEquals(300, t[1], EPS);
    }

    @Test
    public void pointsMatchTheReference() {
        double[] a = DialMath.point(DialMath.ang(m(6, 0)), DialMath.R);
        assertEquals(30.000, a[0], EPS);
        assertEquals(90.105, a[1], EPS);
        double[] top = DialMath.point(DialMath.ang(m(15, 0)), DialMath.R);
        assertEquals(52.000, top[0], EPS);
        assertEquals(8.000, top[1], EPS);
        double[] end = DialMath.point(DialMath.ang(m(24, 0)), DialMath.R);
        assertEquals(74.000, end[0], EPS);
        assertEquals(90.105, end[1], EPS);
    }

    @Test
    public void elapsedAndSatelliteAtEightTwelve() {
        double[] e = DialMath.elapsed(m(8, 12));
        assertEquals(120.000, e[0], EPS);
        assertEquals(36.667, e[1], EPS);
        double[] s = DialMath.satellite(m(8, 12));
        assertEquals(11.598, s[0], EPS);
        assertEquals(69.428, s[1], EPS);
        // Before 06:00 nothing has elapsed and the satellite waits at the start.
        assertNull(DialMath.elapsed(m(5, 0)));
        double[] early = DialMath.satellite(m(5, 0));
        assertEquals(30.000, early[0], EPS);
        // After midnight-ish it stays clamped at the end.
        assertEquals(300, DialMath.elapsed(m(25, 0))[1], EPS);
    }

    @Test
    public void blocksMatchTheReference() {
        List<DialMath.Shape> s = DialMath.shapes(Arrays.asList(
            new DialMath.Block(m(9, 0), m(12, 30), WERK),
            new DialMath.Block(m(12, 30), m(13, 15), AFSPRAAK),
            new DialMath.Block(m(13, 15), m(17, 0), WERK),
            new DialMath.Block(m(18, 30), m(19, 30), SPORT),
            new DialMath.Block(m(22, 45), m(24, 0), SLAAP)));
        assertEquals(5, s.size());
        arc(s.get(0), 176.200, 45.933, WERK);
        assertTrue(s.get(1).dot);
        assertEquals(26.501, s.get(1).x, EPS);
        assertEquals(16.142, s.get(1).y, EPS);
        assertEquals(AFSPRAAK, s.get(1).color);
        arc(s.get(2), 247.033, 50.100, WERK);
        arc(s.get(3), 334.533, 4.267, SPORT);
        arc(s.get(4), 45.367, 8.433, SLAAP);
    }

    private static void arc(DialMath.Shape s, double start, double sweep, int color) {
        assertFalse(s.dot);
        assertEquals(start, s.start, EPS);
        assertEquals(sweep, s.sweep, EPS);
        assertEquals(color, s.color);
    }

    @Test
    public void laterStartWinsOnOverlapAndTheEarlierBlockResumes() {
        List<DialMath.Block> f = DialMath.flatten(Arrays.asList(
            new DialMath.Block(m(9, 0), m(17, 0), WERK),
            new DialMath.Block(m(12, 0), m(13, 0), AFSPRAAK)));
        assertEquals(3, f.size());
        assertEquals(m(9, 0), f.get(0).from, EPS);
        assertEquals(m(12, 0), f.get(0).to, EPS);
        assertEquals(WERK, f.get(0).color);
        assertEquals(AFSPRAAK, f.get(1).color);
        assertEquals(m(13, 0), f.get(2).from, EPS);
        assertEquals(m(17, 0), f.get(2).to, EPS);
        assertEquals(WERK, f.get(2).color);
    }

    @Test
    public void partialOverlapIsCutAtTheLaterStart() {
        List<DialMath.Block> f = DialMath.flatten(Arrays.asList(
            new DialMath.Block(m(10, 0), m(12, 0), WERK),
            new DialMath.Block(m(11, 0), m(13, 0), SPORT)));
        assertEquals(2, f.size());
        assertEquals(m(11, 0), f.get(0).to, EPS);
        assertEquals(m(11, 0), f.get(1).from, EPS);
        assertEquals(m(13, 0), f.get(1).to, EPS);
    }

    @Test
    public void clampsToTheRangeAndDropsEmptyBlocks() {
        List<DialMath.Block> f = DialMath.flatten(Arrays.asList(
            new DialMath.Block(m(4, 0), m(5, 0), WERK), // before 06:00
            new DialMath.Block(m(5, 0), m(7, 0), SPORT), // clamped to 06:00
            new DialMath.Block(m(23, 0), m(25, 0), SLAAP), // into tomorrow, clamped to 24:00
            new DialMath.Block(m(8, 0), m(8, 0), WERK))); // empty
        assertEquals(2, f.size());
        assertEquals(m(6, 0), f.get(0).from, EPS);
        assertEquals(m(24, 0), f.get(1).to, EPS);
    }

    @Test
    public void shortBlockBecomesADot() {
        // 44.6 min is the shortest block that still draws as an arc.
        assertTrue(DialMath.shape(new DialMath.Block(m(10, 0), m(10, 40), WERK)).dot);
        assertFalse(DialMath.shape(new DialMath.Block(m(10, 0), m(10, 50), WERK)).dot);
    }

    @Test
    public void satelliteStaysInsideTheBox() {
        for (int min = 0; min <= 1500; min += 5) {
            double[] s = DialMath.satellite(min);
            assertTrue(s[0] - DialMath.SAT_RING >= 0 && s[0] + DialMath.SAT_RING <= DialMath.BOX);
            assertTrue(s[1] - DialMath.SAT_RING >= 0 && s[1] + DialMath.SAT_RING <= DialMath.BOX);
        }
    }
}
