package io.github.constantdynamics.orbit.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.TreeSet;

/**
 * Geometry of the mini day clock in the Vandaag widget (SPEC-PLANETARIUM §6a, widget row;
 * ANDROID-MAP Appendix B). Same mapping as the web dial (src/ui/kit/orbit.ts): 06:00 → 24:00
 * on a 300° open ring that starts at 210°, angles in degrees clockwise from 12 o'clock.
 * Android's Canvas.drawArc measures from 3 o'clock, so its start angle is {@code ang − 90}.
 * Pure; JVM-testable. Coordinates are in dp of a {@link #BOX}×{@link #BOX} box.
 */
public final class DialMath {

    private DialMath() {}

    /** Range in minutes since local midnight. */
    public static final int FROM = 360;
    public static final int TO = 1440;
    public static final double START = 210;
    public static final double SWEEP = 300;

    /** Widget dial box, centre, radius and stroke (dp). */
    public static final float BOX = 104f;
    public static final float C = 52f;
    public static final float R = 44f;
    public static final float STROKE = 8f;
    /**
     * Inset at both ends of a block. A round cap at R 44 / stroke 8 covers 5.209°, so the spec's
     * 5° would make neighbouring blocks touch; 6.2° leaves a 1.98° (1.5 dp) gap.
     */
    public static final double INSET = 6.2;
    /** Blocks whose arc would be shorter than this (degrees, after the insets) become a dot. */
    public static final double MIN_ARC = 0.5;

    /** Satellite ("now"): outer ring radius, disc radius, white core radius (dp). Crisp, no glow. */
    public static final float SAT_RING = 7f;
    public static final float SAT_DISC = 4.5f;
    public static final float SAT_CORE = 1.6f;

    /** Minutes since midnight → dial angle (no clamping). */
    public static double ang(double min) {
        return START + (min - FROM) / (TO - FROM) * SWEEP;
    }

    public static double clampMin(double min) {
        return Math.min(TO, Math.max(FROM, min));
    }

    /** Dial angle → Canvas.drawArc angle (0° = 3 o'clock), normalised to [0, 360). */
    public static double toCanvas(double deg) {
        double a = (deg - 90) % 360;
        return a < 0 ? a + 360 : a;
    }

    /** Point at dial angle {@code deg} and radius r around (C, C). */
    public static double[] point(double deg, double r) {
        double t = Math.toRadians(deg);
        return new double[] { C + r * Math.sin(t), C - r * Math.cos(t) };
    }

    /** The full track: Canvas start and sweep. */
    public static double[] track() {
        return new double[] { toCanvas(ang(FROM)), SWEEP };
    }

    /** Elapsed part of the day (Canvas start, sweep), or null before 06:00 (nothing to draw). */
    public static double[] elapsed(double nowMin) {
        double sweep = ang(clampMin(nowMin)) - ang(FROM);
        return sweep > MIN_ARC ? new double[] { toCanvas(ang(FROM)), sweep } : null;
    }

    /** Satellite centre for "now" (clamped to the range). */
    public static double[] satellite(double nowMin) {
        return point(ang(clampMin(nowMin)), R);
    }

    /** A time block in minutes since midnight with its colour (ARGB). */
    public static final class Block {
        public final double from;
        public final double to;
        public final int color;

        public Block(double from, double to, int color) {
            this.from = from;
            this.to = to;
            this.color = color;
        }

        @Override
        public String toString() {
            return "Block[" + from + "–" + to + " #" + Integer.toHexString(color) + "]";
        }
    }

    /** What to draw for one block: an arc (Canvas start/sweep) or a dot (centre). */
    public static final class Shape {
        public final boolean dot;
        public final double start;
        public final double sweep;
        public final double x;
        public final double y;
        public final int color;

        Shape(boolean dot, double start, double sweep, double x, double y, int color) {
            this.dot = dot;
            this.start = start;
            this.sweep = sweep;
            this.x = x;
            this.y = y;
            this.color = color;
        }
    }

    /**
     * Clamp to 06:00–24:00 and resolve overlaps: where blocks overlap, the one that starts later
     * wins (a one-off inside a fixed block shows on top; the fixed block resumes after it).
     * Empty or out-of-range blocks are dropped. The result is sorted and non-overlapping.
     */
    public static List<Block> flatten(List<Block> in) {
        List<Block> blocks = new ArrayList<>();
        for (Block b : in) {
            double f = clampMin(b.from);
            double t = clampMin(b.to);
            if (t > f) blocks.add(new Block(f, t, b.color));
        }
        if (blocks.isEmpty()) return blocks;
        TreeSet<Double> cuts = new TreeSet<>();
        for (Block b : blocks) {
            cuts.add(b.from);
            cuts.add(b.to);
        }
        List<Block> out = new ArrayList<>();
        Double prev = null;
        int prevWinner = -1;
        for (Double cut : cuts) {
            if (prev != null) {
                int winner = -1;
                for (int i = 0; i < blocks.size(); i++) {
                    Block b = blocks.get(i);
                    if (b.from <= prev && b.to >= cut && (winner < 0 || b.from >= blocks.get(winner).from)) winner = i;
                }
                if (winner >= 0) {
                    Block last = out.isEmpty() ? null : out.get(out.size() - 1);
                    if (last != null && winner == prevWinner && last.to == prev) {
                        out.set(out.size() - 1, new Block(last.from, cut, last.color));
                    } else {
                        out.add(new Block(prev, cut, blocks.get(winner).color));
                    }
                }
                prevWinner = winner;
            }
            prev = cut;
        }
        Collections.sort(out, (a, b) -> Double.compare(a.from, b.from));
        return out;
    }

    /** Arc (inset at both ends) for a block, or a dot of diameter STROKE at its middle when too short. */
    public static Shape shape(Block b) {
        double f = clampMin(b.from);
        double t = clampMin(b.to);
        double d1 = ang(f) + INSET;
        double d2 = ang(t) - INSET;
        if (d2 - d1 > MIN_ARC) return new Shape(false, toCanvas(d1), d2 - d1, 0, 0, b.color);
        double[] p = point(ang((f + t) / 2), R);
        return new Shape(true, 0, 0, p[0], p[1], b.color);
    }

    public static List<Shape> shapes(List<Block> blocks) {
        List<Shape> out = new ArrayList<>();
        for (Block b : flatten(blocks)) out.add(shape(b));
        return out;
    }
}
