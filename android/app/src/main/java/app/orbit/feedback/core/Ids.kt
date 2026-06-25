package app.orbit.feedback.core

import java.util.UUID

/**
 * Stable per-item identifiers used as `client_id` for idempotent upserts
 * (blueprint §2/§3: unique(user_id, client_id) makes re-uploads safe).
 */
object Ids {
    /** A fresh feedback client id, e.g. "fb-3f9c...". [uuid] is injectable for tests. */
    fun feedbackId(uuid: String = UUID.randomUUID().toString()): String = "fb-$uuid"

    /** A fresh diagnostics client id, e.g. "crash-3f9c..." (server-only crash tickets use "crash-"). */
    fun diagnosticsId(uuid: String = UUID.randomUUID().toString()): String = "crash-$uuid"
}
