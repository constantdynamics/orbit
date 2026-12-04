package io.github.constantdynamics.orbit.core;

/** File names that come from JS, reduced to one safe path segment (no traversal, no hidden files). */
public final class FileNames {

    private FileNames() {}

    public static final int MAX_LENGTH = 120;

    /**
     * The last path segment of {@code name}; characters other than letters, digits, space and
     * {@code . - _ ( )} become "_", leading dots are dropped and long names are cut (keeping
     * the extension). Returns {@code fallback} when nothing usable is left.
     */
    public static String safe(String name, String fallback) {
        if (name == null) return fallback;
        String s = name.trim();
        int slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
        if (slash >= 0) s = s.substring(slash + 1);
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            boolean ok = Character.isLetterOrDigit(ch) || ch == ' ' || ch == '.' || ch == '-' || ch == '_' || ch == '(' || ch == ')';
            b.append(ok ? ch : '_');
        }
        s = b.toString().trim();
        int lead = 0;
        while (lead < s.length() && s.charAt(lead) == '.') lead++;
        s = s.substring(lead).trim();
        if (s.length() > MAX_LENGTH) {
            int dot = s.lastIndexOf('.');
            String ext = dot > 0 && s.length() - dot <= 10 ? s.substring(dot) : "";
            s = s.substring(0, MAX_LENGTH - ext.length()).trim() + ext;
        }
        return s.isEmpty() ? fallback : s;
    }
}
