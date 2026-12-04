package io.github.constantdynamics.orbit.quickadd;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.ImageButton;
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
 * Floating "Snel toevoegen" card over the home screen (translucent, own task,
 * not in recents): text field with keyboard, list chips from snapshot.lists,
 * a Dutch speech button, "Toevoegen" → quickAdd action + "Toegevoegd" toast.
 */
public class QuickAddActivity extends AppCompatActivity {

    public static final String EXTRA_VOICE = "voice";

    private EditText input;
    private TextView addButton;
    private LinearLayout chips;
    private Theme theme;
    private String listId;
    /** The speech recognizer is in front: do not close when this window stops. */
    private boolean awaitingSpeech;

    private final ActivityResultLauncher<Intent> speech = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(),
        result -> {
            awaitingSpeech = false;
            String text = Nav.speechResult(result.getResultCode(), result.getData());
            if (text != null && input != null) {
                String cur = input.getText().toString().trim();
                String next = cur.isEmpty() ? text : cur + " " + text;
                input.setText(next);
                input.setSelection(next.length());
            }
            showKeyboard();
        }
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 34) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, R.anim.quick_add_enter, 0);
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, R.anim.quick_add_exit);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_quick_add);
        JSONObject snap = OrbitStore.snapshot(this);
        theme = Theme.of(snap);

        View root = findViewById(R.id.qa_root);
        View card = findViewById(R.id.qa_card);
        input = findViewById(R.id.qa_input);
        addButton = findViewById(R.id.qa_add);
        chips = findViewById(R.id.qa_chips);
        TextView title = findViewById(R.id.qa_title);
        TextView cancel = findViewById(R.id.qa_cancel);
        ImageButton mic = findViewById(R.id.qa_mic);

        // Palette from the app's theme.
        card.setBackground(rounded(theme.surface, Graphics.dp(this, 28), Colors.withAlpha(theme.accent, 0.25f)));
        title.setTextColor(theme.text);
        input.setTextColor(theme.text);
        input.setHintTextColor(theme.text3);
        input.setBackground(rounded(theme.surface2, Graphics.dp(this, 18), 0));
        mic.setBackground(oval(Colors.withAlpha(theme.accent, 0.18f)));
        mic.setImageResource(Icons.res(this, "microphone"));
        mic.setImageTintList(ColorStateList.valueOf(theme.accent));
        cancel.setTextColor(theme.text2);
        addButton.setBackground(rounded(theme.accent, Graphics.dp(this, 22), 0));
        addButton.setTextColor(theme.onAccent);

        root.setOnClickListener(v -> finish());
        card.setOnClickListener(v -> { /* swallow taps on the card */ });
        cancel.setOnClickListener(v -> finish());
        mic.setOnClickListener(v -> listen());
        addButton.setOnClickListener(v -> submit());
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

        // Edge-to-edge: keep the card above the keyboard and the navigation bar.
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        input.requestFocus();
        if (savedInstanceState == null && getIntent().getBooleanExtra(EXTRA_VOICE, false)) {
            input.post(this::listen);
        } else {
            showKeyboard();
        }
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
            Drawable icon = ContextCompat.getDrawable(this, Icons.res(this, Json.str(l, "icon")));
            if (icon != null) {
                int size = Graphics.dp(this, 18);
                icon = icon.mutate();
                icon.setBounds(0, 0, size, size);
            }
            chip.setCompoundDrawablesRelative(icon, null, null, null);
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
        for (int i = 0; i < chips.getChildCount(); i++) {
            TextView chip = (TextView) chips.getChildAt(i);
            boolean on = chip.getTag() != null && chip.getTag().equals(listId);
            chip.setBackground(rounded(on ? Colors.withAlpha(theme.accent, 0.22f) : theme.surface2, Graphics.dp(this, 16), on ? theme.accent : 0));
            chip.setTextColor(on ? theme.text : theme.text2);
            TextViewCompat.setCompoundDrawableTintList(chip, ColorStateList.valueOf(on ? theme.accent : theme.text3));
            chip.setSelected(on);
        }
    }

    private void updateAddEnabled() {
        boolean has = input.getText().toString().trim().length() > 0;
        addButton.setEnabled(has);
        addButton.setAlpha(has ? 1f : 0.45f);
    }

    private void listen() {
        try {
            awaitingSpeech = true;
            speech.launch(Nav.speech(getString(R.string.quick_add_speech_prompt)));
        } catch (ActivityNotFoundException | SecurityException e) {
            awaitingSpeech = false;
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
        else showKeyboard();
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

    private static GradientDrawable rounded(int color, float radius, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(radius);
        if (strokeColor != 0) d.setStroke(2, strokeColor);
        return d;
    }

    private static GradientDrawable oval(int color) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setColor(color);
        return d;
    }
}
