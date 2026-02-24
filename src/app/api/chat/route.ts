import { NextRequest, NextResponse } from "next/server";

// AI Chat API route (#46)
// Supports: OpenAI, Anthropic, or falls back to local responses
// Set OPENAI_API_KEY or ANTHROPIC_API_KEY in .env.local to enable

const SYSTEM_PROMPT = `Je bent Orbit, een persoonlijke productiviteitsassistent in het Nederlands.
Je helpt gebruikers met:
- Planning en tijdmanagement
- Gewoontes opbouwen en volhouden
- Motivatie en energie
- Taken organiseren
- Focus en productiviteit

Je bent vriendelijk, kort en praktisch. Geef concrete suggesties.
Als iemand een taak noemt, help ze dan om het in actie om te zetten.
Gebruik maximaal 2-3 zinnen per antwoord tenzij meer detail gevraagd wordt.`;

export async function POST(req: NextRequest) {
  const { message, history } = await req.json();

  // Try Anthropic API first
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const messages = (history || []).slice(-10).map((m: { role: string; content: string }) => ({
        role: m.role === "user" ? "user" : "assistant",
        content: m.content,
      }));
      messages.push({ role: "user", content: message });

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-5-20250929",
          max_tokens: 300,
          system: SYSTEM_PROMPT,
          messages,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.content?.[0]?.text || "Ik begrijp je. Hoe kan ik helpen?";
        return NextResponse.json({ text, provider: "anthropic" });
      }
    } catch {}
  }

  // Try OpenAI API
  if (process.env.OPENAI_API_KEY) {
    try {
      const messages = [
        { role: "system", content: SYSTEM_PROMPT },
        ...(history || []).slice(-10).map((m: { role: string; content: string }) => ({
          role: m.role === "user" ? "user" : "assistant",
          content: m.content,
        })),
        { role: "user", content: message },
      ];

      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages,
          max_tokens: 300,
          temperature: 0.7,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content || "Ik begrijp je. Hoe kan ik helpen?";
        return NextResponse.json({ text, provider: "openai" });
      }
    } catch {}
  }

  // No API key configured - return signal to use local fallback
  return NextResponse.json({ text: null, provider: "local" });
}
