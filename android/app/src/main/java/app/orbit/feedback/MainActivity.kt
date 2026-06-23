package app.orbit.feedback

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.viewmodel.compose.viewModel
import app.orbit.feedback.ui.FeedbackScreen
import app.orbit.feedback.ui.FeedbackViewModel
import app.orbit.feedback.ui.OrbitTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val repo = (application as OrbitApp).feedbackRepository
        setContent {
            OrbitTheme {
                val vm: FeedbackViewModel = viewModel(factory = FeedbackViewModel.Factory(repo))
                FeedbackScreen(vm)
            }
        }
    }
}
