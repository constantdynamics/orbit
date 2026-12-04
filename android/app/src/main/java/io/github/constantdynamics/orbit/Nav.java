package io.github.constantdynamics.orbit;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.speech.RecognizerIntent;
import io.github.constantdynamics.orbit.quickadd.QuickAddActivity;
import io.github.constantdynamics.orbit.receiver.ActionReceiver;

/** Routes inside the web app and the PendingIntents that lead there or to {@link ActionReceiver}. */
public final class Nav {

    private Nav() {}

    // Routes understood by the web app ("orbit:navigate" event).
    public static final String ROUTE_TODAY = "/vandaag/";
    public static final String ROUTE_PLAN_DAY = "/vandaag/?plan=1";
    public static final String ROUTE_FOCUS = "/focus/";
    public static final String ROUTE_PLANNING = "/planning/";

    /** Intent extra on launch intents: the route to open. */
    public static final String EXTRA_ROUTE = "route";

    public static Intent openIntent(Context c, String route) {
        Intent i = new Intent(c, MainActivity.class);
        i.setAction(Intent.ACTION_VIEW);
        // Distinct data per route keeps PendingIntents for different routes apart.
        i.setData(Uri.parse("orbit://open" + (route == null ? "/" : route)));
        i.putExtra(EXTRA_ROUTE, route);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return i;
    }

    public static PendingIntent open(Context c, String route) {
        return PendingIntent.getActivity(c, 0, openIntent(c, route), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    public static PendingIntent quickAdd(Context c, boolean voice) {
        Intent i = new Intent(c, QuickAddActivity.class);
        i.setData(Uri.parse("orbit://quickadd/" + (voice ? "voice" : "text")));
        i.putExtra(QuickAddActivity.EXTRA_VOICE, voice);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        return PendingIntent.getActivity(c, voice ? 2 : 1, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Explicit broadcast to ActionReceiver; `key` makes the PendingIntent unique (data URI). */
    public static Intent action(Context c, String action, String key) {
        Intent i = new Intent(c, ActionReceiver.class);
        i.setAction(action);
        i.setData(Uri.parse("orbit://" + action.substring(action.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT) + "/" + Uri.encode(key == null ? "" : key)));
        return i;
    }

    public static PendingIntent broadcast(Context c, Intent i) {
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Mutable template for widget collections (rows add their extras as fill-in). */
    public static PendingIntent template(Context c, Intent i) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getBroadcast(c, 0, i, flags);
    }

    /** Android's speech recognizer, Dutch, free-form. */
    public static Intent speech(String prompt) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "nl-NL");
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "nl-NL");
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        if (prompt != null && !prompt.isEmpty()) i.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        return i;
    }

    /** Best recognised text from a RecognizerIntent result, or null. */
    public static String speechResult(int resultCode, Intent data) {
        if (resultCode != android.app.Activity.RESULT_OK || data == null) return null;
        java.util.ArrayList<String> list = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (list == null || list.isEmpty()) return null;
        String t = list.get(0);
        return t == null || t.trim().isEmpty() ? null : t.trim();
    }
}
