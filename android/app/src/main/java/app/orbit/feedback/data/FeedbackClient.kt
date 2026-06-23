package app.orbit.feedback.data

import app.orbit.feedback.model.FeedbackInsert
import app.orbit.feedback.model.FeedbackRow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * PostgREST client for orbit_feedback over plain HTTP (blueprint §2, steps 4–5).
 * Idempotent push (ignore-duplicates upsert) so re-uploads keep the dev's reply.
 */
class FeedbackClient(
    private val http: OkHttpClient,
    private val auth: AuthClient,
) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val jsonType = "application/json".toMediaType()
    private val table get() = "${SupaConfig.baseUrl}${SupaConfig.REST}/${SupaConfig.FEEDBACK_TABLE}"

    /** Insert-only, idempotent on (user_id, client_id). Existing rows keep their status/reply. */
    suspend fun push(items: List<FeedbackInsert>) = withContext(Dispatchers.IO) {
        if (items.isEmpty()) return@withContext
        val token = auth.ensureAccessToken()
        val body = json.encodeToString(items)
        val req = Request.Builder()
            .url("$table?on_conflict=user_id,client_id")
            .header("apikey", SupaConfig.anonKey)
            .header("Authorization", "Bearer $token")
            .header("Content-Type", "application/json")
            .header("Prefer", "resolution=ignore-duplicates,return=minimal")
            .post(body.toRequestBody(jsonType))
            .build()
        http.newCall(req).execute().use { resp ->
            require(resp.isSuccessful) { "feedback push failed: ${resp.code} ${resp.body?.string()}" }
        }
    }

    /** All tickets for this user, including server-only crash tickets. */
    suspend fun pullAll(): List<FeedbackRow> = withContext(Dispatchers.IO) {
        val token = auth.ensureAccessToken()
        val req = Request.Builder()
            .url("$table?select=client_id,text,status,dev_reply&order=created_at.asc")
            .header("apikey", SupaConfig.anonKey)
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { resp ->
            val payload = resp.body?.string().orEmpty()
            require(resp.isSuccessful) { "feedback pull failed: ${resp.code} $payload" }
            json.decodeFromString<List<FeedbackRow>>(payload)
        }
    }

    /** Let the user mark a handled point resolved/reopened so the dev sees the evaluation. */
    suspend fun updateStatus(clientId: String, status: String) = withContext(Dispatchers.IO) {
        val token = auth.ensureAccessToken()
        val req = Request.Builder()
            .url("$table?client_id=eq.$clientId")
            .header("apikey", SupaConfig.anonKey)
            .header("Authorization", "Bearer $token")
            .header("Content-Type", "application/json")
            .header("Prefer", "return=minimal")
            .patch("""{"status":"$status"}""".toRequestBody(jsonType))
            .build()
        http.newCall(req).execute().use { resp ->
            require(resp.isSuccessful) { "status update failed: ${resp.code} ${resp.body?.string()}" }
        }
    }
}
