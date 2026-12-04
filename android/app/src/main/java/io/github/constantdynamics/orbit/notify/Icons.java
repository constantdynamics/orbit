package io.github.constantdynamics.orbit.notify;

import android.annotation.SuppressLint;
import android.content.Context;
import io.github.constantdynamics.orbit.R;
import java.util.concurrent.ConcurrentHashMap;

/** Phosphor icon name ("person-simple-run") → generated drawable (ic_ph_person_simple_run). */
public final class Icons {

    private Icons() {}

    private static final ConcurrentHashMap<String, Integer> CACHE = new ConcurrentHashMap<>();

    @SuppressLint("DiscouragedApi")
    public static int res(Context c, String name) {
        if (name == null || name.isEmpty()) return R.drawable.ic_ph_circle;
        Integer cached = CACHE.get(name);
        if (cached != null) return cached;
        int id = c.getResources().getIdentifier("ic_ph_" + name.replace('-', '_'), "drawable", c.getPackageName());
        if (id == 0) id = R.drawable.ic_ph_circle;
        CACHE.put(name, id);
        return id;
    }
}
