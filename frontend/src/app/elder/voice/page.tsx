"use client";

import { useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import { useSpeechRecognition, useSpeechSynthesis } from "@/hooks/useSpeech";
import { VoiceApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { cn, formatDateTime } from "@/lib/utils";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { ReminderApi } from "@/lib/api/endpoints";
import { useToast } from "@/components/ui/Toast";
import type { Reminder, VoiceLanguage } from "@/types/api";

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
  const [reminderKey, setReminderKey] = useState(0);
  const { elderId } = useOwnElderId();

  const { isSupported, isListening, listen, stop } = useSpeechRecognition(language);
  const { speak } = useSpeechSynthesis();

  async function handleUtterance(text: string) {
    setTranscript(text);
    setState("PROCESSING");
    try {
      const { data } = await VoiceApi.process({ text, language });
      setResponse(data.response);
      if (data.intent === "SET_REMINDER") setReminderKey((k) => k + 1);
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

      <div className="inline-flex rounded-pill border border-neutral-200 bg-surface p-1 shadow-xs">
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
        <p className="text-secondary text-neutral-600">Voice input is not supported in this browser. Type your question below instead.</p>
      )}

      <Card className="w-full text-left">
        <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (manualText.trim()) void handleUtterance(manualText.trim());
            }}
          >
            <Input
              label="Or type your question"
              placeholder={language === "HI" ? "उदाहरण: मेरा ऑक्सीजन स्तर" : "e.g. remind me at 5 pm to call Anika"}
              className="flex-1"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
            />
            <Button type="submit" variant="primary" size="lg" className="sm:self-end" disabled={!manualText.trim() || state === "PROCESSING"}>
              Send
            </Button>
          </form>
      </Card>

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

      {elderId && <RemindersCard elderId={elderId} refreshKey={reminderKey} />}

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

/**
 * Typed reminder form + list. Reminders are saved by the backend and delivered
 * as in-app notifications when due; the list shows what is actually stored.
 */
function RemindersCard({ elderId, refreshKey }: { elderId: string; refreshKey: number }) {
  const { data, reload } = useFetch<Reminder[]>(() => ReminderApi.list(elderId), [elderId, refreshKey]);
  const [text, setText] = useState("");
  const [when, setWhen] = useState("");
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !when) return;
    setSaving(true);
    try {
      await ReminderApi.create(elderId, { text: text.trim(), dueAt: new Date(when).toISOString() });
      setText("");
      setWhen("");
      showToast("Reminder saved.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not save the reminder.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function cancel(id: string) {
    try {
      await ReminderApi.cancel(id);
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not cancel.", "error");
    }
  }

  const pending = (data ?? []).filter((r) => r.status === "PENDING");

  return (
    <Card className="w-full text-left">
      <h2 className="text-card-heading text-neutral-900">My reminders</h2>
      <form onSubmit={save} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <Input label="Remind me to" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
        <Input label="When" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        <Button type="submit" isLoading={saving} disabled={!text.trim() || !when}>
          Save
        </Button>
      </form>
      {pending.length === 0 ? (
        <p className="mt-3 text-secondary text-neutral-500">No upcoming reminders.</p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100">
          {pending.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="text-body text-neutral-900">{r.text}</p>
                <p className="text-caption text-neutral-500">
                  {formatDateTime(r.dueAt)}
                  {r.source === "VOICE" && " · created by voice"}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void cancel(r.id)} aria-label={`Cancel reminder: ${r.text}`}>
                Cancel
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
