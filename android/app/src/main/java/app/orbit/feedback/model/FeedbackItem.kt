package app.orbit.feedback.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Status as tracked server-side (blueprint §2). */
enum class FeedbackStatus { new, in_progress, resolved, done, reopened, unknown }

fun String?.toFeedbackStatus(): FeedbackStatus =
    runCatching { FeedbackStatus.valueOf(this ?: "new") }.getOrDefault(FeedbackStatus.unknown)

/** A single feedback point shown in the app and synced to the cloud. */
data class FeedbackItem(
    val clientId: String,
    val text: String,
    val status: FeedbackStatus = FeedbackStatus.new,
    val devReply: String? = null,
    val sentToDev: Boolean = false,
    /** Server-only tickets (e.g. auto-filed crash tickets, client_id starting with "crash-"). */
    val serverOnly: Boolean = false,
)

/** Row payload for inserting into orbit_feedback (user_id is defaulted server-side). */
@Serializable
data class FeedbackInsert(
    @SerialName("client_id") val clientId: String,
    val text: String,
    @SerialName("app_version") val appVersion: String,
    val status: String = "new",
)

/** Row shape read back from orbit_feedback. */
@Serializable
data class FeedbackRow(
    @SerialName("client_id") val clientId: String,
    val text: String,
    val status: String? = null,
    @SerialName("dev_reply") val devReply: String? = null,
)
