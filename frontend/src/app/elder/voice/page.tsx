"use client";

import { useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import { useSpeechRecognition, useSpeechSynthesis } from "@/hooks/useSpeech";
import { VoiceApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import type { VoiceLanguage } from "@/types/api";

type VoiceUiState = "IDLE" | "LISTENING" | "PROCESSING" | "RESPONDING" | "ERROR";

/**
 * docs/13 §12, docs/15 — bilingual (EN/HI) Push-to-Talk voice assistant.
 * Speech capture/synthesis run in the browser; every intent is routed through
 * the same authenticated backend services as the rest of the application.
 */
export default function ElderVoicePage() {
  const [language, setLanguage] = useState<VoiceLanguage>("EN");
  const [state, setState] = useState<VoiceUiState>("IDLE");
  const [transcript, setTranscript] = useState("");
  const [response, setResponse] = useState("");
  const [manualText, setManualText] = useState("");

  const { isSupported, isListening, listen, stop } = useSpeechRecognition(language);
  const { speak } = useSpeechSynthesis();

  async function handleUtterance(text: string) {
    setTranscript(text);
    setState("PROCESSING");
    try {
      const { data } = await VoiceApi.process({ text, language });
      setResponse(data.response);
      setState("RESPONDING");
      speak(data.response, language);
    } catch (err) {
      setResponse(err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.");
      setState("ERROR");
    }
  }

  function handlePressToTalk() {
    if (isListening) {
      stop();
      return;
    }
    setState("LISTENING");
    setTranscript("");
    setResponse("");
    listen(
      (text) => void handleUtterance(text),
      () => setState("ERROR"),
    );
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-6 text-center">
      <h1 className="text-elder-heading text-neutral-900">Voice Assistant</h1>

      <div className="inline-flex rounded-pill border border-neutral-200 bg-white p-1 shadow-xs">
        <button
          onClick={() => setLanguage("EN")}
          className={cn(
            "min-h-touch rounded-pill px-5 text-secondary font-semibold transition-colors",
            language === "EN" ? "bg-primary text-white" : "text-neutral-500",
          )}
        >
          English
        </button>
        <button
          onClick={() => setLanguage("HI")}
          className={cn(
            "min-h-touch rounded-pill px-5 text-secondary font-semibold transition-colors",
            language === "HI" ? "bg-primary text-white" : "text-neutral-500",
          )}
        >
          हिन्दी
        </button>
      </div>

      {isSupported ? (
        <div className="relative flex h-40 w-40 items-center justify-center">
          {isListening && <span className="absolute inset-0 animate-ping rounded-pill bg-emergency/25" aria-hidden="true" />}
          <button
            onClick={handlePressToTalk}
            aria-label={isListening ? "Stop listening" : "Tap to speak"}
            className={cn(
              "relative flex h-32 w-32 items-center justify-center rounded-pill shadow-modal transition-all active:scale-95",
              isListening ? "bg-emergency text-white" : "bg-primary text-white",
            )}
          >
            {isListening ? <Square className="h-9 w-9" strokeWidth={2} fill="currentColor" aria-hidden="true" /> : <Mic className="h-11 w-11" strokeWidth={2} aria-hidden="true" />}
          </button>
        </div>
      ) : (
        <Card className="w-full">
          <p className="text-secondary text-neutral-600">Voice input is not supported in this browser. Type your question instead.</p>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (manualText.trim()) void handleUtterance(manualText.trim());
            }}
          >
            <Input label="Your message" className="flex-1" value={manualText} onChange={(e) => setManualText(e.target.value)} />
            <Button type="submit" variant="primary" className="self-end">
              Send
            </Button>
          </form>
        </Card>
      )}

      <p className="text-elder-body font-medium text-neutral-600">
        {state === "IDLE" && "Tap to speak"}
        {state === "LISTENING" && "I'm listening…"}
        {state === "PROCESSING" && "One moment…"}
        {(state === "RESPONDING" || state === "ERROR") && "Tap the microphone to ask again"}
      </p>

      {transcript && (
        <Card className="w-full text-left">
          <p className="text-caption font-semibold uppercase tracking-wide text-neutral-400">You said</p>
          <p className="mt-1 text-body text-neutral-800">{transcript}</p>
        </Card>
      )}

      {response && (
        <Card className="w-full text-left">
          <p className="flex items-center gap-1.5 text-caption font-semibold uppercase tracking-wide text-primary">
            <Volume2 className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
            Assistant
          </p>
          <p className="mt-1 text-elder-body text-neutral-900">{response}</p>
        </Card>
      )}
    </div>
  );
}
