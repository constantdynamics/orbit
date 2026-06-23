package app.orbit.feedback.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.orbit.feedback.BuildConfig
import app.orbit.feedback.model.FeedbackItem
import app.orbit.feedback.model.FeedbackStatus

private fun FeedbackStatus.label(): String = when (this) {
    FeedbackStatus.new -> "Nieuw"
    FeedbackStatus.in_progress -> "We pakken dit op"
    FeedbackStatus.resolved -> "Opgelost"
    FeedbackStatus.done -> "Klaar"
    FeedbackStatus.reopened -> "Heropend"
    FeedbackStatus.unknown -> "—"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedbackScreen(vm: FeedbackViewModel) {
    val state by vm.ui.collectAsState()
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()

    LaunchedEffect(state.message) {
        state.message?.let {
            snackbar.showSnackbar(it)
            vm.clearMessage()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(title = {
                Column {
                    Text("Orbit Feedback", fontWeight = FontWeight.SemiBold)
                    Text(
                        "v${BuildConfig.VERSION_NAME}",
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
            })
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            InputCard(sending = state.sending, onSend = vm::submit)

            if (state.items.isEmpty()) {
                Text(
                    "Nog geen feedback. Schrijf hierboven wat beter kan — wij pakken het op " +
                        "en je ziet hier wat ermee gebeurt.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(state.items, key = { it.clientId }) { item ->
                        FeedbackCard(
                            item = item,
                            onResolved = { vm.setStatus(item, FeedbackStatus.resolved) },
                            onReopen = { vm.setStatus(item, FeedbackStatus.reopened) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun InputCard(sending: Boolean, onSend: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    Card {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Wat kan beter?", style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.fillMaxWidth(),
                minLines = 3,
                placeholder = { Text("Typ losjes je feedback. Meerdere punten mag — we splitsen ze.") },
            )
            Button(
                onClick = { onSend(text); text = "" },
                enabled = !sending && text.isNotBlank(),
                modifier = Modifier.align(Alignment.End),
            ) {
                Text(if (sending) "Versturen…" else "Versturen")
            }
        }
    }
}

@Composable
private fun FeedbackCard(item: FeedbackItem, onResolved: () -> Unit, onReopen: () -> Unit) {
    Card(colors = CardDefaults.cardColors()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(item.text, style = MaterialTheme.typography.bodyLarge)
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                StatusChip(item.status)
                if (item.serverOnly) Text("automatisch gevonden", style = MaterialTheme.typography.labelSmall)
            }
            item.devReply?.takeIf { it.isNotBlank() }?.let { reply ->
                Surface(
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        reply,
                        Modifier.padding(10.dp),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            val canResolve = item.status == FeedbackStatus.in_progress ||
                item.status == FeedbackStatus.done
            val canReopen = item.status == FeedbackStatus.resolved ||
                item.status == FeedbackStatus.done
            if (canResolve || canReopen) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (canResolve) TextButton(onClick = onResolved) { Text("Opgelost") }
                    if (canReopen) TextButton(onClick = onReopen) { Text("Heropenen") }
                }
            }
        }
    }
}

@Composable
private fun StatusChip(status: FeedbackStatus) {
    Surface(color = MaterialTheme.colorScheme.primaryContainer) {
        Text(
            status.label(),
            Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            style = MaterialTheme.typography.labelMedium,
        )
    }
}
