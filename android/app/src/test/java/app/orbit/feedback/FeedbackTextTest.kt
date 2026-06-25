package app.orbit.feedback

import app.orbit.feedback.core.FeedbackText
import app.orbit.feedback.core.Ids
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedbackTextTest {

    @Test fun blankInputYieldsNothing() {
        assertEquals(emptyList<String>(), FeedbackText.toPoints("   \n  "))
    }

    @Test fun splitsOnSentencesAndNewlines() {
        val points = FeedbackText.toPoints("De timer stopt te vroeg. De knop is te klein\nDonkere modus graag")
        assertEquals(
            listOf("De timer stopt te vroeg", "De knop is te klein", "Donkere modus graag"),
            points,
        )
    }

    @Test fun dedupesCaseInsensitivelyKeepingOrder() {
        val points = FeedbackText.toPoints("Donkere modus\ndonkere modus\nMeer kleuren")
        assertEquals(listOf("Donkere modus", "Meer kleuren"), points)
    }

    @Test fun stripsBulletMarkers() {
        val points = FeedbackText.toPoints("- eerste punt\n* tweede punt\n• derde punt")
        assertEquals(listOf("eerste punt", "tweede punt", "derde punt"), points)
    }

    @Test fun idsAreNamespacedAndStable() {
        assertEquals("fb-abc", Ids.feedbackId("abc"))
        assertTrue(Ids.diagnosticsId("abc").startsWith("crash-"))
    }
}
