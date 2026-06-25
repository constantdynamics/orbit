package app.orbit.feedback.core

/**
 * Pure, dependency-free text helpers (blueprint §2, "on-device fallback").
 *
 * Turns a loose, free-form note into clean, concrete points without any network
 * or AI: splits on line breaks and sentence boundaries, trims, drops empties and
 * de-duplicates case-insensitively while preserving order. Lives in this pure
 * layer so it can be unit-tested in the sandbox (no Android dependencies).
 */
object FeedbackText {

    private val SENTENCE_SPLIT = Regex("(?<=[.!?])\\s+|\\r?\\n+")

    /** Split [raw] into deduplicated, trimmed points. Returns an empty list for blank input. */
    fun toPoints(raw: String): List<String> {
        if (raw.isBlank()) return emptyList()
        val seen = HashSet<String>()
        val out = ArrayList<String>()
        for (part in raw.split(SENTENCE_SPLIT)) {
            val point = part.trim()
                .trim('-', '*', '•', ' ', '\t')   // strip bullet markers
                .trimEnd('.', '!', '?', ' ')       // drop trailing sentence punctuation
                .trim()
            if (point.isEmpty()) continue
            val key = point.lowercase()
            if (seen.add(key)) out.add(point)
        }
        return out
    }
}
