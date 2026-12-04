"use client";
// Voice input: Web Speech API in browsers that have it (Chrome, Edge,
// Samsung Internet), Android's recognizer through the native bridge in the APK.
import { useCallback, useEffect, useRef, useState } from "react";
import { isNative, native } from "@/native/bridge";

type Rec = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function recognizer(): (new () => Rec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function voiceAvailable(): boolean {
  return isNative() || !!recognizer();
}

/** `listen()` resolves with the spoken text (or null). `interim` shows live text on the web. */
export function useVoice(prompt = "Wat moet er gebeuren?") {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Rec | null>(null);

  useEffect(() => () => recRef.current?.abort(), []);

  const listen = useCallback(async (): Promise<string | null> => {
    setError(null);
    if (isNative()) {
      setListening(true);
      try {
        return await native.listen(prompt);
      } finally {
        setListening(false);
      }
    }
    const R = recognizer();
    if (!R) {
      setError("Inspreken werkt niet in deze browser.");
      return null;
    }
    return new Promise<string | null>((resolve) => {
      const rec = new R();
      recRef.current = rec;
      rec.lang = "nl-NL";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      let final = "";
      rec.onresult = (e) => {
        let text = "";
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i];
          text += r[0].transcript;
          if (r.isFinal) final = text;
        }
        setInterim(text);
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("Geef Orbit toegang tot de microfoon om in te spreken.");
        else if (e.error !== "no-speech" && e.error !== "aborted") setError("Inspreken lukte niet. Probeer het nog eens.");
      };
      rec.onend = () => {
        setListening(false);
        setInterim("");
        recRef.current = null;
        resolve(final.trim() || null);
      };
      setListening(true);
      try {
        rec.start();
      } catch {
        setListening(false);
        resolve(null);
      }
    });
  }, [prompt]);

  const stop = useCallback(() => recRef.current?.stop(), []);
  return { listen, stop, listening, interim, error, available: voiceAvailable() };
}
