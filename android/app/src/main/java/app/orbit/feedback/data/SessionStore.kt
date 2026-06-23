package app.orbit.feedback.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Keystore-backed encrypted storage for the auth tokens (blueprint §1).
 * Access + refresh token plus the absolute expiry, so we can refresh ~60s early.
 */
class SessionStore(context: Context) {

    private val prefs: SharedPreferences = run {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "orbit_session",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var accessToken: String?
        get() = prefs.getString("access_token", null)
        private set(v) { prefs.edit().putString("access_token", v).apply() }

    var refreshToken: String?
        get() = prefs.getString("refresh_token", null)
        private set(v) { prefs.edit().putString("refresh_token", v).apply() }

    var userId: String?
        get() = prefs.getString("user_id", null)
        private set(v) { prefs.edit().putString("user_id", v).apply() }

    /** Absolute expiry in epoch millis. */
    var expiresAtMs: Long
        get() = prefs.getLong("expires_at_ms", 0L)
        private set(v) { prefs.edit().putLong("expires_at_ms", v).apply() }

    val hasSession: Boolean get() = !accessToken.isNullOrEmpty() && !refreshToken.isNullOrEmpty()

    /** True when the access token is missing or within 60s of expiry. */
    val needsRefresh: Boolean
        get() = accessToken.isNullOrEmpty() || System.currentTimeMillis() >= expiresAtMs - 60_000

    fun save(access: String, refresh: String, expiresInSec: Long, uid: String?) {
        prefs.edit()
            .putString("access_token", access)
            .putString("refresh_token", refresh)
            .putLong("expires_at_ms", System.currentTimeMillis() + expiresInSec * 1000)
            .apply { if (uid != null) putString("user_id", uid) }
            .apply()
    }

    fun clear() = prefs.edit().clear().apply()
}
