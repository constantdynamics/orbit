package io.github.constantdynamics.orbit.core;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Null-safe helpers around org.json (JS null ⇄ Java null). Pure; JVM-testable. */
public final class Json {

    private Json() {}

    /** String value, or null when missing or JSON null. */
    public static String str(JSONObject o, String key) {
        if (o == null || !o.has(key) || o.isNull(key)) return null;
        Object v = o.opt(key);
        return v == null ? null : String.valueOf(v);
    }

    public static long lng(JSONObject o, String key, long fallback) {
        if (o == null || !o.has(key) || o.isNull(key)) return fallback;
        return Math.round(o.optDouble(key, fallback));
    }

    /** Long value, or null when missing or JSON null. */
    public static Long lngOrNull(JSONObject o, String key) {
        if (o == null || !o.has(key) || o.isNull(key)) return null;
        double d = o.optDouble(key, Double.NaN);
        return Double.isNaN(d) ? null : Math.round(d);
    }

    public static int integer(JSONObject o, String key, int fallback) {
        if (o == null || !o.has(key) || o.isNull(key)) return fallback;
        return (int) Math.round(o.optDouble(key, fallback));
    }

    public static boolean bool(JSONObject o, String key, boolean fallback) {
        if (o == null || !o.has(key) || o.isNull(key)) return fallback;
        return o.optBoolean(key, fallback);
    }

    public static JSONArray arr(JSONObject o, String key) {
        JSONArray a = o == null ? null : o.optJSONArray(key);
        return a == null ? new JSONArray() : a;
    }

    public static JSONObject obj(JSONObject o, String key) {
        return o == null || o.isNull(key) ? null : o.optJSONObject(key);
    }

    /** put() that writes JSON null for Java null and never throws. */
    public static JSONObject put(JSONObject o, String key, Object value) {
        try {
            o.put(key, value == null ? JSONObject.NULL : value);
        } catch (JSONException ignored) {
            // only thrown for NaN/Infinity, which we never write
        }
        return o;
    }

    public static JSONObject parse(String s) {
        if (s == null || s.isEmpty()) return null;
        try {
            return new JSONObject(s);
        } catch (JSONException e) {
            return null;
        }
    }

    public static JSONArray parseArray(String s) {
        if (s == null || s.isEmpty()) return new JSONArray();
        try {
            return new JSONArray(s);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    public static boolean eq(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }
}
