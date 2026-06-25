package app.orbit.feedback.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * One-tap account + transparent token refresh over plain HTTP (blueprint §1).
 * No Supabase SDK: just the GoTrue / edge-function endpoints.
 */
class AuthClient(
    private val http: OkHttpClient,
    private val session: SessionStore,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val jsonType = "application/json".toMediaType()

    /** Ensures a valid access token, minting an account on first run and refreshing when stale. */
    suspend fun ensureAccessToken(): String = withContext(Dispatchers.IO) {
        if (!session.hasSession) {
            mintAccount()
        } else if (session.needsRefresh) {
            runCatching { refresh() }.getOrElse {
                // Refresh failed (e.g. revoked token) — fall back to a fresh account.
                mintAccount()
            }
        }
        session.accessToken ?: error("no access token after ensure")
    }

    private fun mintAccount() {
        val req = Request.Builder()
            .url(SupaConfig.baseUrl + SupaConfig.INSTANT_ACCOUNT)
            .header("apikey", SupaConfig.anonKey)
            .header("Authorization", "Bearer ${SupaConfig.anonKey}")
            .post("{}".toRequestBody(jsonType))
            .build()
        http.newCall(req).execute().use { resp ->
            val body = resp.body?.string().orEmpty()
            require(resp.isSuccessful) { "instant-account failed: ${resp.code} $body" }
            val obj = json.parseToJsonElement(body).jsonObject
            val uid = (obj["user"] as? JsonObject)?.get("id")?.jsonPrimitive?.contentOrNull
            session.save(
                access = obj.str("access_token"),
                refresh = obj.str("refresh_token"),
                expiresInSec = obj["expires_in"]?.jsonPrimitive?.longOrNull ?: 3600L,
                uid = uid,
            )
        }
    }

    private fun refresh() {
        val refreshToken = session.refreshToken ?: error("no refresh token")
        val payload = """{"refresh_token":"$refreshToken"}"""
        val req = Request.Builder()
            .url(SupaConfig.baseUrl + SupaConfig.TOKEN_REFRESH)
            .header("apikey", SupaConfig.anonKey)
            .post(payload.toRequestBody(jsonType))
            .build()
        http.newCall(req).execute().use { resp ->
            val body = resp.body?.string().orEmpty()
            require(resp.isSuccessful) { "token refresh failed: ${resp.code} $body" }
            val obj = json.parseToJsonElement(body).jsonObject
            val uid = (obj["user"] as? JsonObject)?.get("id")?.jsonPrimitive?.contentOrNull
            session.save(
                access = obj.str("access_token"),
                refresh = obj.str("refresh_token"),
                expiresInSec = obj["expires_in"]?.jsonPrimitive?.longOrNull ?: 3600L,
                uid = uid,
            )
        }
    }

    private fun JsonObject.str(key: String): String =
        this[key]?.jsonPrimitive?.contentOrNull ?: error("missing field: $key")
}
