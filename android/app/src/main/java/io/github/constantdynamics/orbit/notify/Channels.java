package io.github.constantdynamics.orbit.notify;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.RingtoneManager;

/** Notification channels (names/descriptions are shown in Android's settings, so Dutch). */
public final class Channels {

    private Channels() {}

    public static final String TIMER = "timer";
    public static final String TIMER_DONE = "timer_done";
    public static final String REMINDERS = "reminders";
    public static final String MORNING = "morning";

    private static final long[] VIBRATE = { 0, 250, 120, 250 };

    public static void ensure(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel timer = new NotificationChannel(TIMER, "Timer", NotificationManager.IMPORTANCE_LOW);
        timer.setDescription("Lopende focustimer met aftelling en knoppen");
        timer.setSound(null, null);
        timer.enableVibration(false);
        timer.setShowBadge(false);
        timer.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);

        NotificationChannel done = new NotificationChannel(TIMER_DONE, "Timer klaar", NotificationManager.IMPORTANCE_HIGH);
        done.setDescription("Melding met geluid als je focustimer afloopt");
        done.enableVibration(true);
        done.setVibrationPattern(VIBRATE);
        done.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), audio());
        done.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);

        NotificationChannel rem = new NotificationChannel(REMINDERS, "Herinneringen", NotificationManager.IMPORTANCE_HIGH);
        rem.setDescription("Voorbereidingen, het begin van afspraken en geplande taken");
        rem.enableVibration(true);
        rem.setVibrationPattern(VIBRATE);
        rem.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), audio());

        NotificationChannel morning = new NotificationChannel(MORNING, "Ochtend", NotificationManager.IMPORTANCE_DEFAULT);
        morning.setDescription("Je dagplan staat klaar: één melding in de ochtend");

        nm.createNotificationChannels(java.util.Arrays.asList(timer, done, rem, morning));
    }

    private static AudioAttributes audio() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }
}
