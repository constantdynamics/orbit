package app.orbit.feedback.data

import app.orbit.feedback.BuildConfig

/** Backend endpoints. URL + anon key are baked in at build time (see app/build.gradle.kts). */
object SupaConfig {
    val baseUrl: String = BuildConfig.SUPABASE_URL.trimEnd('/')
    val anonKey: String = BuildConfig.SUPABASE_ANON_KEY

    const val INSTANT_ACCOUNT = "/functions/v1/instant-account"
    const val TOKEN_REFRESH = "/auth/v1/token?grant_type=refresh_token"
    const val REST = "/rest/v1"
    const val FEEDBACK_TABLE = "orbit_feedback"
}
