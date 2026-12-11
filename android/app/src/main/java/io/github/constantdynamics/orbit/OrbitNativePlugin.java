package io.github.constantdynamics.orbit;

import android.Manifest;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;
import io.github.constantdynamics.orbit.core.FileNames;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.data.SnapshotSync;
import io.github.constantdynamics.orbit.notify.Alarms;
import io.github.constantdynamics.orbit.notify.Channels;
import io.github.constantdynamics.orbit.receiver.SystemReceiver;
import io.github.constantdynamics.orbit.widget.NextWidget;
import io.github.constantdynamics.orbit.widget.QuickAddWidget;
import io.github.constantdynamics.orbit.widget.TodayWidget;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.lang.ref.WeakReference;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Capacitor plugin "OrbitNative" — the contract in src/native/bridge.ts.
 * Plugin methods run on Capacitor's plugin thread.
 */
@CapacitorPlugin(
    name = "OrbitNative",
    permissions = { @Permission(alias = OrbitNativePlugin.NOTIFICATIONS, strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class OrbitNativePlugin extends Plugin {

    static final String NOTIFICATIONS = "notifications";
    private static final String EVENT_ACTION = "action";
    private static final String TAG = "OrbitNative";
    private static final String SHARE_DIR = "share";

    private static volatile WeakReference<OrbitNativePlugin> live = new WeakReference<>(null);

    /** The plugin of the running WebView, or null when the app UI is not alive. */
    public static OrbitNativePlugin live() {
        return live.get();
    }

    @Override
    public void load() {
        live = new WeakReference<>(this);
        Channels.ensure(getContext());
        Context app = getContext().getApplicationContext();
        new Thread(() -> SystemReceiver.restoreAll(app), "orbit-restore").start();
    }

    @Override
    protected void handleOnDestroy() {
        if (live.get() == this) live = new WeakReference<>(null);
    }

    /** Emit an action to JS; false when nobody listens (then the caller queues it). */
    public boolean emitAction(JSONObject action) {
        if (bridge == null || !hasListeners(EVENT_ACTION)) return false;
        JSObject data = new JSObject();
        data.put("action", action.toString());
        notifyListeners(EVENT_ACTION, data);
        return true;
    }

    // ---- Snapshot & actions ---------------------------------------------------------

    @PluginMethod
    public void sync(PluginCall call) {
        JSONObject snap = Json.parse(call.getString("snapshot"));
        if (snap == null) {
            call.reject("Ongeldige snapshot");
            return;
        }
        SnapshotSync.apply(getContext(), snap);
        call.resolve();
    }

    @PluginMethod
    public void drainActions(PluginCall call) {
        JSONArray actions = OrbitStore.drain(getContext(), System.currentTimeMillis());
        JSObject res = new JSObject();
        res.put("actions", actions.toString());
        call.resolve(res);
    }

    // ---- State mirror -----------------------------------------------------------------

    @PluginMethod
    public void saveState(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json ontbreekt");
            return;
        }
        try {
            OrbitStore.saveState(getContext(), json);
            call.resolve();
        } catch (IOException e) {
            call.reject("Opslaan mislukt", e);
        }
    }

    @PluginMethod
    public void loadState(PluginCall call) {
        JSObject res = new JSObject();
        try {
            String json = OrbitStore.loadState(getContext());
            res.put("json", json == null ? JSONObject.NULL : json);
        } catch (IOException e) {
            res.put("json", JSONObject.NULL);
        }
        call.resolve(res);
    }

    // ---- Permissions ------------------------------------------------------------------

    @PluginMethod
    public void permissions(PluginCall call) {
        call.resolve(permissionReport());
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState(NOTIFICATIONS) != PermissionState.GRANTED) {
            requestPermissionForAlias(NOTIFICATIONS, call, "notificationsResult");
        } else {
            call.resolve(permissionReport());
        }
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        call.resolve(permissionReport());
    }

    private JSObject permissionReport() {
        Context c = getContext();
        String notifications;
        boolean enabled = NotificationManagerCompat.from(c).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= 33) {
            PermissionState s = getPermissionState(NOTIFICATIONS);
            if (s == PermissionState.GRANTED) notifications = enabled ? "granted" : "denied";
            else if (s == PermissionState.DENIED) notifications = "denied";
            else notifications = "prompt";
        } else {
            notifications = enabled ? "granted" : "denied";
        }
        PowerManager pm = c.getSystemService(PowerManager.class);
        AppWidgetManager awm = AppWidgetManager.getInstance(c);
        JSObject res = new JSObject();
        res.put("notifications", notifications);
        res.put("exactAlarms", Alarms.canExact(c));
        res.put("batteryUnrestricted", pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName()));
        res.put("canPinWidgets", awm != null && awm.isRequestPinAppWidgetSupported());
        return res;
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Context c = getContext();
        String pkg = c.getPackageName();
        String target = call.getString("target", "app");
        Intent intent;
        switch (target) {
            case "battery": {
                PowerManager pm = c.getSystemService(PowerManager.class);
                boolean ignoring = pm != null && pm.isIgnoringBatteryOptimizations(pkg);
                intent = ignoring
                    ? new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                    : new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg));
                break;
            }
            case "notifications":
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
                break;
            case "exactAlarms":
                intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && Build.VERSION.SDK_INT < 33
                    ? new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg))
                    : appDetails(pkg);
                break;
            default:
                intent = appDetails(pkg);
                break;
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException e) {
            try {
                c.startActivity(appDetails(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (RuntimeException ignored) {
                call.reject("Instellingen openen mislukt");
                return;
            }
        }
        call.resolve();
    }

    private static Intent appDetails(String pkg) {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
    }

    // ---- QR, speech, widgets, haptics ----------------------------------------------------

    @PluginMethod
    public void scanQr(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Geen scherm beschikbaar");
            return;
        }
        GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build();
        GmsBarcodeScanner scanner = GmsBarcodeScanning.getClient(getActivity(), options);
        scanner
            .startScan()
            .addOnSuccessListener(barcode -> {
                JSObject res = new JSObject();
                String raw = barcode.getRawValue();
                res.put("text", raw == null ? JSONObject.NULL : raw);
                call.resolve(res);
            })
            .addOnCanceledListener(() -> {
                JSObject res = new JSObject();
                res.put("text", JSONObject.NULL);
                call.resolve(res);
            })
            .addOnFailureListener(e -> call.reject("QR-scanner niet beschikbaar: " + e.getMessage()));
    }

    /** Speech to text (Dutch). Resolves {text:null} on cancel or without a recognizer; never rejects. */
    @PluginMethod
    public void listen(PluginCall call) {
        Intent intent = Nav.speech(call.getString("prompt", ""));
        if (getActivity() == null || intent.resolveActivity(getContext().getPackageManager()) == null) {
            resolveText(call, null);
            return;
        }
        try {
            startActivityForResult(call, intent, "listenResult");
        } catch (ActivityNotFoundException | SecurityException e) {
            resolveText(call, null);
        }
    }

    @ActivityCallback
    private void listenResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        resolveText(call, Nav.speechResult(result.getResultCode(), result.getData()));
    }

    private static void resolveText(PluginCall call, String text) {
        JSObject res = new JSObject();
        res.put("text", text == null ? JSONObject.NULL : text);
        call.resolve(res);
    }

    /**
     * Writes text (UTF-8) to cache/share/<fileName> and opens the share sheet for it.
     * {ok:true} once the chooser starts, {ok:false} on any error; never rejects.
     */
    @PluginMethod
    public void shareFile(PluginCall call) {
        Context c = getContext();
        Intent chooser;
        try {
            String fileName = FileNames.safe(call.getString("fileName"), "orbit.txt");
            String mimeType = call.getString("mimeType");
            if (mimeType == null || mimeType.trim().isEmpty()) mimeType = "application/octet-stream";
            String text = call.getString("text", "");
            String title = call.getString("title", "");
            File dir = new File(c.getCacheDir(), SHARE_DIR);
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Kan " + dir + " niet aanmaken");
            pruneShareDir(dir, fileName);
            File file = new File(dir, fileName);
            try (FileOutputStream out = new FileOutputStream(file, false)) {
                out.write((text == null ? "" : text).getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ShareFileProvider.AUTHORITY_SUFFIX, file);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(mimeType)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(fileName, uri));
            chooser = Intent.createChooser(send, title == null || title.isEmpty() ? null : title)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception e) {
            Log.w(TAG, "shareFile failed", e);
            resolveOk(call, false);
            return;
        }
        getBridge().executeOnMainThread(() -> {
            try {
                Activity activity = getActivity();
                if (activity != null) {
                    activity.startActivity(chooser);
                } else {
                    c.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                }
                resolveOk(call, true);
            } catch (RuntimeException e) {
                Log.w(TAG, "shareFile: no chooser", e);
                resolveOk(call, false);
            }
        });
    }

    /** Old exports are only needed while a share target reads them: drop the ones older than a day. */
    private static void pruneShareDir(File dir, String keep) {
        File[] files = dir.listFiles();
        if (files == null) return;
        long cutoff = System.currentTimeMillis() - 24 * 3_600_000L;
        for (File f : files) {
            if (!f.getName().equals(keep) && f.lastModified() < cutoff) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private static void resolveOk(PluginCall call, boolean ok) {
        JSObject res = new JSObject();
        res.put("ok", ok);
        call.resolve(res);
    }

    @PluginMethod
    public void pinWidget(PluginCall call) {
        Context c = getContext();
        String kind = call.getString("kind", "today");
        Class<?> provider;
        switch (kind) {
            case "next":
                provider = NextWidget.class;
                break;
            case "add":
                provider = QuickAddWidget.class;
                break;
            default:
                provider = TodayWidget.class;
                break;
        }
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        boolean ok = false;
        try {
            ok = m != null && m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(c, provider), null, null);
        } catch (RuntimeException ignored) {
            // launcher refused
        }
        resolveOk(call, ok);
    }

    @PluginMethod
    public void haptic(PluginCall call) {
        String kind = call.getString("kind", "tick");
        getBridge().executeOnMainThread(() -> {
            View v = getBridge().getWebView();
            if (v == null) return;
            int effect;
            switch (kind) {
                case "success":
                    effect = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
                    break;
                case "warning":
                    effect = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
                    break;
                default:
                    effect = HapticFeedbackConstants.CLOCK_TICK;
                    break;
            }
            v.performHapticFeedback(effect);
        });
        call.resolve();
    }

    /**
     * Keep the screen on while a pairing code is shown (PROTOCOL §6.6): add or clear FLAG_KEEP_SCREEN_ON on the
     * activity window, on the UI thread, then resolve (void). Without an activity there is nothing to keep on.
     */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity a = getActivity();
        if (a == null) {
            call.resolve();
            return;
        }
        a.runOnUiThread(() -> {
            if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }
}
