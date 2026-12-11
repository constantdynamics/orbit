package io.github.constantdynamics.orbit.quickadd;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Shader;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.widget.TextViewCompat;
import io.github.constantdynamics.orbit.Nav;
import io.github.constantdynamics.orbit.R;
import io.github.constantdynamics.orbit.core.Actions;
import io.github.constantdynamics.orbit.core.Colors;
import io.github.constantdynamics.orbit.core.Json;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.data.ActionBus;
import io.github.constantdynamics.orbit.data.OrbitStore;
import io.github.constantdynamics.orbit.notify.Graphics;
import io.github.constantdynamics.orbit.notify.Icons;
import io.github.constantdynamics.orbit.widget.Widgets;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Floating "Snel toevoegen" sheet over the home screen (translucent, own task, not in recents), Planetarium style
 * (SPEC-PLANETARIUM §9.1, ANDROID-MAP §3.2): surface + stars + 1 dp hairline, Outfit, a 1.5 dp a1 input, list
 * "planets", and a voice cluster. The full sheet does not fit above a keyboard, so it has two modes: text mode
 * while the keyboard is up, voice mode (cluster visible) while it is down or when opened from the widget mic.
 * There are no native parsed chips and no "Taak | Afspraak" switch: the app's parser decides the kind.
 * "Toevoegen" → quickAdd action + "Toegevoegd" toast. No glow anywhere.
 */
public class QuickAddActivity extends AppCompatActivity {

    public static final String EXTRA_VOICE = "voice";

    private EditText input;
    private View addButton;
    private ImageButton rowMic;
    private View voice;
    private View voiceMic;
    private TextView voiceLabel;
    private LinearLayout chips;
    private Theme theme;
    private String listId;
    /** The speech recognizer is in front: do not close when this window stops. */
    private boolean awaitingSpeech;
    private boolean voiceMode;
    private boolean imeVisible;
    private boolean imeSeen;

    private final ActivityResultLauncher<Intent> speech = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(),
        result -> {
            awaitingSpeech = false;
            setListening(false);
            String text = Nav.speechResult(result.getResultCode(), result.getData());
            if (text != null && input != null) {
                String cur = input.getText().toString().trim();
                String next = cur.isEmpty() ? text : cur + " " + text;
                input.setText(next);
                input.setSelection(next.length());
                // Text arrived: back to the keyboard so it can be checked and sent.
                showKeyboard();
            }
        }
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 34) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, R.anim.quick_add_enter, 0);
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, R.anim.quick_add_exit);
        }
        boolean voiceLaunch = savedInstanceState == null && getIntent().getBooleanExtra(EXTRA_VOICE, false);
        getWindow().setSoftInputMode(
            (voiceLaunch ? WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN : WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE)
                | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        );
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_quick_add);
        JSONObject snap = OrbitStore.snapshot(this);
        theme = Theme.of(snap);
        getWindow().setDimAmount(theme.amoled ? 0.60f : 0.62f);

        View root = findViewById(R.id.qa_root);
        View card = findViewById(R.id.qa_card);
        input = findViewById(R.id.qa_input);
        addButton = findViewById(R.id.qa_add);
        chips = findViewById(R.id.qa_chips);
        rowMic = findViewById(R.id.qa_mic);
        voice = findViewById(R.id.qa_voice);
        voiceMic = findViewById(R.id.qa_voice_mic);
        voiceLabel = findViewById(R.id.qa_voice_label);
        TextView cancel = findViewById(R.id.qa_cancel);

        style(card, cancel);

        root.setOnClickListener(v -> finish());
        card.setOnClickListener(v -> { /* swallow taps on the sheet */ });
        cancel.setOnClickListener(v -> finish());
        rowMic.setOnClickListener(v -> listen());
        voiceMic.setOnClickListener(v -> listen());
        addButton.setOnClickListener(v -> submit());
        input.setOnClickListener(v -> showKeyboard());
        input.setOnEditorActionListener((v, actionId, event) -> {
            boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN;
            if (actionId == EditorInfo.IME_ACTION_DONE || enter) {
                submit();
                return true;
            }
            return false;
        });
        input.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {}

            @Override
            public void afterTextChanged(Editable s) {
                updateAddEnabled();
            }
        });
        updateAddEnabled();
        buildChips(snap);

        // Edge-to-edge: keep the sheet above the keyboard and the navigation bar, and pick the mode from the
        // keyboard: up ⇒ text mode; down after it was up ⇒ voice mode (there is room for the cluster again).
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            boolean ime = insets.isVisible(WindowInsetsCompat.Type.ime());
            if (ime != imeVisible) {
                imeVisible = ime;
                if (ime) {
                    imeSeen = true;
                    setVoiceMode(false);
                } else if (imeSeen && !isFinishing()) {
                    setVoiceMode(true);
                }
            }
            return WindowInsetsCompat.CONSUMED;
        });

        setVoiceMode(voiceLaunch);
        if (voiceLaunch) {
            input.post(this::listen);
        } else {
            input.requestFocus();
            showKeyboard();
        }
    }

    // ---- Styling ----------------------------------------------------------------------------------------------

    private void style(View card, TextView cancel) {
        float r32 = dp(32);
        // Sheet: surface, the static star tile, then the 1 dp hairline on top. The first layer gives the outline.
        GradientDrawable fill = rounded(theme.surface, r32, 0, 0);
        GradientDrawable hairline = rounded(0, r32, dp(1), theme.borderArgb());
        Bitmap starsBmp = BitmapFactory.decodeResource(getResources(), R.drawable.pl_stars);
        Drawable sheet;
        if (starsBmp != null) {
            BitmapDrawable stars = new BitmapDrawable(getResources(), starsBmp);
            stars.setTileModeXY(Shader.TileMode.REPEAT, Shader.TileMode.REPEAT);
            stars.setAlpha(theme.starsAlpha);
            sheet = new LayerDrawable(new Drawable[] { fill, stars, hairline });
        } else {
            sheet = new LayerDrawable(new Drawable[] { fill, hairline });
        }
        card.setBackground(sheet);
        card.setClipToOutline(true);

        findViewById(R.id.qa_grip).setBackground(rounded(theme.text3, dp(2), 0, 0));
        ((TextView) findViewById(R.id.qa_title)).setTextColor(theme.text);
        ((TextView) findViewById(R.id.qa_label)).setTextColor(theme.text2);

        input.setTextColor(theme.text);
        input.setHintTextColor(theme.text3);
        input.setHighlightColor(Colors.withAlpha(theme.accent, 0.35f));
        input.setBackground(rounded(theme.surface2, dp(27), dp(1.5f), theme.accent));
        if (Build.VERSION.SDK_INT >= 29) {
            GradientDrawable cursor = new GradientDrawable();
            cursor.setColor(theme.accent);
            cursor.setSize(dp(2), dp(20));
            input.setTextCursorDrawable(cursor);
        }

        // Row mic (text mode): a secondary round button.
        rowMic.setBackground(oval(theme.surface2, dp(1), theme.borderArgb()));
        rowMic.setImageResource(Icons.res(this, "microphone"));
        rowMic.setImageTintList(ColorStateList.valueOf(theme.accent));

        // Voice cluster: dotted orbit (a1line), a1soft halo, solid a1 mic, a2 moon. No glow.
        GradientDrawable orbit = new GradientDrawable();
        orbit.setShape(GradientDrawable.OVAL);
        orbit.setColor(0);
        orbit.setStroke(dp(1.5f), Colors.withAlpha(theme.accent, 0.4f), dp(1.5f), dp(4));
        findViewById(R.id.qa_voice_orbit).setBackground(orbit);
        findViewById(R.id.qa_voice_halo).setBackground(oval(Colors.withAlpha(theme.accent, 0.16f), 0, 0));
        findViewById(R.id.qa_voice_moon).setBackground(oval(theme.accent2, 0, 0));
        voiceMic.setBackground(oval(theme.accent, 0, 0));
        ((ImageView) findViewById(R.id.qa_voice_mic_icon)).setImageTintList(ColorStateList.valueOf(theme.onAccent));
        voiceLabel.setTextColor(theme.text);
        ((TextView) findViewById(R.id.qa_voice_hint)).setTextColor(theme.text2);

        // Actions: secondary (surface2 + hairline) and primary (a1 / onAccent).
        cancel.setBackground(rounded(theme.surface2, dp(25), dp(1), theme.borderArgb()));
        cancel.setTextColor(theme.text);
        addButton.setBackground(rounded(theme.accent, dp(25), 0, 0));
        ((ImageView) findViewById(R.id.qa_add_icon)).setImageTintList(ColorStateList.valueOf(theme.onAccent));
        ((TextView) findViewById(R.id.qa_add_text)).setTextColor(theme.onAccent);
    }

    private void buildChips(JSONObject snap) {
        chips.removeAllViews();
        JSONArray lists = Json.arr(snap, "lists");
        View scroller = findViewById(R.id.qa_chips_scroll);
        scroller.setVisibility(lists.length() == 0 ? View.GONE : View.VISIBLE);
        for (int i = 0; i < lists.length(); i++) {
            JSONObject l = lists.optJSONObject(i);
            String id = Json.str(l, "id");
            String name = Json.str(l, "name");
            if (id == null || name == null) continue;
            TextView chip = (TextView) getLayoutInflater().inflate(R.layout.quick_add_chip, chips, false);
            chip.setText(name);
            chip.setTag(id);
            // A list colour (when the snapshot carries one) makes the chip a planet dot; else the list's line icon.
            String color = Json.str(l, "color");
            chip.setTag(R.id.qa_chips, color != null ? Integer.valueOf(Colors.parse(color, theme.accent)) : Json.str(l, "icon"));
            chip.setOnClickListener(v -> {
                listId = id.equals(listId) ? null : id;
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                styleChips();
            });
            chips.addView(chip);
        }
        styleChips();
    }

    private void styleChips() {
        int size = dp(14);
        for (int i = 0; i < chips.getChildCount(); i++) {
            TextView chip = (TextView) chips.getChildAt(i);
            boolean on = chip.getTag() != null && chip.getTag().equals(listId);
            chip.setBackground(on ? rounded(theme.accent, dp(22), 0, 0) : rounded(theme.surface, dp(22), dp(1), theme.borderArgb()));
            chip.setTextColor(on ? theme.onAccent : theme.text2);
            chip.setSelected(on);
            Object mark = chip.getTag(R.id.qa_chips);
            Drawable lead;
            if (mark instanceof Integer) {
                int c = (Integer) mark;
                // On the a1 fill a dot in a1 would vanish: give it a 1.5 dp onAccent ring (§6b).
                boolean ring = on && Colors.opaque(c) == Colors.opaque(theme.accent);
                GradientDrawable dot = oval(c, ring ? dp(1.5f) : 0, theme.onAccent);
                dot.setSize(size, size);
                lead = dot;
                TextViewCompat.setCompoundDrawableTintList(chip, null);
            } else {
                lead = ContextCompat.getDrawable(this, Icons.res(this, (String) mark));
                if (lead != null) lead = lead.mutate();
                int s = dp(18);
                TextViewCompat.setCompoundDrawableTintList(chip, ColorStateList.valueOf(on ? theme.onAccent : theme.text3));
                if (lead != null) lead.setBounds(0, 0, s, s);
            }
            if (lead != null && lead.getBounds().isEmpty()) lead.setBounds(0, 0, size, size);
            chip.setCompoundDrawablesRelative(lead, null, null, null);
        }
    }

    // ---- Modes and speech -------------------------------------------------------------------------------------

    /** Voice mode shows the cluster (and hides the row mic); text mode is the compact sheet above the keyboard. */
    private void setVoiceMode(boolean on) {
        voiceMode = on;
        voice.setVisibility(on ? View.VISIBLE : View.GONE);
        rowMic.setVisibility(on ? View.GONE : View.VISIBLE);
    }

    private void setListening(boolean on) {
        voiceLabel.setText(on ? R.string.quick_add_listening : R.string.quick_add_mic);
        voiceMic.setSelected(on);
        ViewCompat.setStateDescription(voiceMic, on ? getString(R.string.quick_add_listening) : null);
    }

    private void updateAddEnabled() {
        boolean has = input.getText().toString().trim().length() > 0;
        addButton.setEnabled(has);
        addButton.setAlpha(has ? 1f : 0.45f);
    }

    private void listen() {
        try {
            awaitingSpeech = true;
            hideKeyboard();
            setVoiceMode(true);
            setListening(true);
            speech.launch(Nav.speech(getString(R.string.quick_add_speech_prompt)));
        } catch (ActivityNotFoundException | SecurityException e) {
            awaitingSpeech = false;
            setListening(false);
            Toast.makeText(this, R.string.quick_add_no_speech, Toast.LENGTH_SHORT).show();
            showKeyboard();
        }
    }

    /** singleTask: tapping a widget again reuses this window (and may ask for speech). */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getBooleanExtra(EXTRA_VOICE, false) && !awaitingSpeech) input.post(this::listen);
        else if (!voiceMode) showKeyboard();
    }

    /** It lives in its own hidden task: once the user leaves (home, other app) it is gone. */
    @Override
    protected void onStop() {
        super.onStop();
        if (!awaitingSpeech && !isChangingConfigurations() && !isFinishing()) finish();
    }

    private void submit() {
        String text = input.getText().toString().trim();
        if (text.isEmpty()) return;
        addButton.setEnabled(false);
        input.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        ActionBus.dispatch(this, Actions.quickAdd(text, listId, System.currentTimeMillis()));
        Widgets.refreshAll(this);
        Toast.makeText(getApplicationContext(), R.string.quick_add_done, Toast.LENGTH_SHORT).show();
        hideKeyboard();
        finish();
    }

    private void showKeyboard() {
        input.postDelayed(() -> {
            input.requestFocus();
            WindowCompat.getInsetsController(getWindow(), input).show(WindowInsetsCompat.Type.ime());
        }, 120);
    }

    private void hideKeyboard() {
        WindowCompat.getInsetsController(getWindow(), input).hide(WindowInsetsCompat.Type.ime());
    }

    @Override
    @SuppressWarnings("deprecation")
    public void finish() {
        super.finish();
        if (Build.VERSION.SDK_INT < 34) overridePendingTransition(0, R.anim.quick_add_exit);
    }

    // ---- Drawables (strokes in dp) ----------------------------------------------------------------------------

    private int dp(float v) {
        return Graphics.dp(this, v);
    }

    private static GradientDrawable rounded(int color, float radius, int strokePx, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(radius);
        if (strokePx > 0) d.setStroke(strokePx, strokeColor);
        return d;
    }

    private static GradientDrawable oval(int color, int strokePx, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setColor(color);
        if (strokePx > 0) d.setStroke(strokePx, strokeColor);
        return d;
    }
}
