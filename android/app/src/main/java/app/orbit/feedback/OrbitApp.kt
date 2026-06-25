package app.orbit.feedback

import android.app.Application
import app.orbit.feedback.data.AuthClient
import app.orbit.feedback.data.FeedbackClient
import app.orbit.feedback.data.FeedbackRepository
import app.orbit.feedback.data.SessionStore
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/** Tiny manual DI container — keeps dependencies few, per the blueprint's ethos. */
class OrbitApp : Application() {

    val http: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    private val session by lazy { SessionStore(this) }
    private val auth by lazy { AuthClient(http, session) }
    private val feedbackClient by lazy { FeedbackClient(http, auth) }

    val feedbackRepository: FeedbackRepository by lazy {
        FeedbackRepository(this, feedbackClient, BuildConfig.VERSION_NAME)
    }
}
