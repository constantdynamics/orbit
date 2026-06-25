package app.orbit.feedback.data

import android.content.Context
import app.orbit.feedback.core.FeedbackText
import app.orbit.feedback.core.Ids
import app.orbit.feedback.model.FeedbackInsert
import app.orbit.feedback.model.FeedbackItem
import app.orbit.feedback.model.FeedbackStatus
import app.orbit.feedback.model.toFeedbackStatus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Offline-first feedback store + cloud sync (blueprint §2). Local cache mirrors the
 * server so the list shows instantly; pushes are idempotent and polling merges the
 * dev's status/reply back in (including server-only crash tickets).
 */
class FeedbackRepository(
    context: Context,
    private val client: FeedbackClient,
    private val appVersion: String,
) {
    private val prefs = context.getSharedPreferences("orbit_feedback_cache", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private val _items = MutableStateFlow(loadCache())
    val items: StateFlow<List<FeedbackItem>> = _items.asStateFlow()

    /** Turn a free-form note into points and queue+push them. Returns how many points were added. */
    suspend fun submit(raw: String): Int {
        val points = FeedbackText.toPoints(raw)
        if (points.isEmpty()) return 0
        val newItems = points.map { FeedbackItem(clientId = Ids.feedbackId(), text = it, sentToDev = false) }
        update(_items.value + newItems)
        val newIds = newItems.map { it.clientId }.toHashSet()
        runCatching {
            client.push(newItems.map { FeedbackInsert(it.clientId, it.text, appVersion) })
        }.onSuccess {
            update(_items.value.map { if (it.clientId in newIds) it.copy(sentToDev = true) else it })
            refresh()
        }
        return points.size
    }

    /** Poll the cloud and merge status/reply + server-only tickets into the local list. */
    suspend fun refresh() {
        val rows = client.pullAll()
        val byId = _items.value.associateBy { it.clientId }.toMutableMap()
        for (row in rows) {
            val existing = byId[row.clientId]
            val serverOnly = existing == null && row.clientId.startsWith("crash-")
            byId[row.clientId] = (existing ?: FeedbackItem(row.clientId, row.text)).copy(
                text = row.text,
                status = row.status.toFeedbackStatus(),
                devReply = row.devReply,
                sentToDev = true,
                serverOnly = existing?.serverOnly ?: serverOnly,
            )
        }
        // Resolved/done points sink to the bottom, like the blueprint's local store.
        val merged = byId.values.sortedBy { it.status == FeedbackStatus.resolved || it.status == FeedbackStatus.done }
        update(merged)
    }

    suspend fun setStatus(clientId: String, status: FeedbackStatus) {
        client.updateStatus(clientId, status.name)
        update(_items.value.map { if (it.clientId == clientId) it.copy(status = status) else it })
        runCatching { refresh() }
    }

    private fun update(list: List<FeedbackItem>) {
        _items.value = list
        saveCache(list)
    }

    // --- local cache (best-effort) ---

    @Serializable
    private data class Cached(
        @SerialName("c") val clientId: String,
        @SerialName("t") val text: String,
        @SerialName("s") val status: String = "new",
        @SerialName("r") val devReply: String? = null,
        @SerialName("d") val sentToDev: Boolean = false,
        @SerialName("o") val serverOnly: Boolean = false,
    )

    private fun saveCache(list: List<FeedbackItem>) {
        runCatching {
            val payload = json.encodeToString(
                list.map { Cached(it.clientId, it.text, it.status.name, it.devReply, it.sentToDev, it.serverOnly) },
            )
            prefs.edit().putString("items", payload).apply()
        }
    }

    private fun loadCache(): List<FeedbackItem> = runCatching {
        val payload = prefs.getString("items", null) ?: return emptyList()
        json.decodeFromString<List<Cached>>(payload).map {
            FeedbackItem(it.clientId, it.text, it.status.toFeedbackStatus(), it.devReply, it.sentToDev, it.serverOnly)
        }
    }.getOrDefault(emptyList())
}
