package io.github.constantdynamics.orbit;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import io.github.constantdynamics.orbit.core.Actions;
import io.github.constantdynamics.orbit.data.ActionBus;

/**
 * The WebView host. Registers OrbitNative and turns launch intents from widgets
 * and notifications (extra "route", e.g. "/vandaag/") into {type:"open", route} actions.
 */
public class MainActivity extends BridgeActivity {

    private boolean restoring;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(OrbitNativePlugin.class);
        // A recreated activity gets its original launch intent again: do not re-open that route.
        restoring = savedInstanceState != null;
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        restoring = false;
    }

    /** Also called by BridgeActivity.load() with the launch intent. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent == null || restoring) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String route = intent.getStringExtra(Nav.EXTRA_ROUTE);
        if (route == null || route.isEmpty()) return;
        intent.removeExtra(Nav.EXTRA_ROUTE);
        ActionBus.dispatch(this, Actions.open(route, System.currentTimeMillis()));
    }
}
