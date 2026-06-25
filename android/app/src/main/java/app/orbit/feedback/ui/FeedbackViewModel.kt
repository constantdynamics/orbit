package app.orbit.feedback.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import app.orbit.feedback.data.FeedbackRepository
import app.orbit.feedback.model.FeedbackItem
import app.orbit.feedback.model.FeedbackStatus
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class UiState(
    val items: List<FeedbackItem> = emptyList(),
    val sending: Boolean = false,
    val message: String? = null,
)

class FeedbackViewModel(private val repo: FeedbackRepository) : ViewModel() {

    private val _ui = MutableStateFlow(UiState(items = repo.items.value))
    val ui: StateFlow<UiState> = _ui.asStateFlow()

    init {
        // mirror repo items into the UI state
        viewModelScope.launch {
            repo.items.collect { items -> _ui.value = _ui.value.copy(items = items) }
        }
        // initial load + poll every 30s (blueprint §2, step 5)
        viewModelScope.launch {
            while (isActive) {
                runCatching { repo.refresh() }
                delay(30_000)
            }
        }
    }

    fun submit(raw: String) {
        if (raw.isBlank()) return
        viewModelScope.launch {
            _ui.value = _ui.value.copy(sending = true, message = null)
            val added = runCatching { repo.submit(raw) }.getOrElse { -1 }
            _ui.value = _ui.value.copy(
                sending = false,
                message = when {
                    added < 0 -> "Verzenden mislukt — opgeslagen, we proberen het later opnieuw."
                    added == 0 -> "Geen punten herkend."
                    added == 1 -> "1 punt verstuurd."
                    else -> "$added punten verstuurd."
                },
            )
        }
    }

    fun setStatus(item: FeedbackItem, status: FeedbackStatus) {
        viewModelScope.launch { runCatching { repo.setStatus(item.clientId, status) } }
    }

    fun clearMessage() { _ui.value = _ui.value.copy(message = null) }

    class Factory(private val repo: FeedbackRepository) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = FeedbackViewModel(repo) as T
    }
}
