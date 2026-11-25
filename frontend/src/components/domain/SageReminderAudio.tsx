"use client";
import { useEffect, useRef, useState } from "react";
import { SageApi, type SagePreferences } from "@/lib/sage-api";
import { NotificationApi } from "@/lib/api/endpoints";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { useSageAudio } from "@/hooks/useSageAudio";
import { Button } from "@/components/ui/Button";
import type { AppNotification } from "@/types/api";

export function SageReminderAudio() {
  const [enabled, setEnabled] = useState(false);
  const [preferences, setPreferences] = useState<SagePreferences | null>(null);
  const [message, setMessage] = useState("");
  const queue = useRef<AppNotification[]>([]); const seen = useRef(new Set<string>());
  const enabledRef = useRef(false); const activeConversation = useRef(false); const playing = useRef(false);
  const enabledAt = useRef(Date.now()); const mounted = useRef(true); const epoch = useRef(0);
  const audio = useSageAudio();
  const stopPlayback = audio.stopPlayback;
  const playNext = useRef<() => void>(() => {});

  useEffect(() => {
    mounted.current = true;
    const refresh = () => { void SageApi.preferences().then(r => { if (mounted.current) setPreferences(r.data); }).catch(() => {}); };
    refresh();
    const conversation = (event: Event) => { activeConversation.current = Boolean((event as CustomEvent<boolean>).detail); if (activeConversation.current) { epoch.current++; stopPlayback(); playing.current = false; } else playNext.current(); };
    window.addEventListener("sage:conversation-active", conversation);
    window.addEventListener("sage:preferences-updated", refresh);
    // The counter is an asynchronous-work generation, not a DOM ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { mounted.current = false; epoch.current++; window.removeEventListener("sage:conversation-active", conversation); window.removeEventListener("sage:preferences-updated", refresh); };
  }, [stopPlayback]);

  function accept(note: AppNotification) {
    if (!enabledRef.current || seen.current.has(note.id) || !["VOICE_REMINDER", "MEDICATION_REMINDER"].includes(note.type)) return;
    const created = new Date(note.createdAt).getTime();
    if (created < enabledAt.current || Date.now() - created > 90000 || /late/i.test(note.title)) return;
    seen.current.add(note.id); if (seen.current.size > 500) seen.current.delete(seen.current.values().next().value!);
    queue.current = [...queue.current.slice(-4), note]; playNext.current();
  }
  useRealtimeEvent<AppNotification>("notification.created", accept);
  useEffect(() => {
    if (!enabled) return;
    const poll = () => { if (document.visibilityState === "visible") void NotificationApi.list({ page: 1, limit: 20 }).then(r => { for (const note of [...r.data].reverse()) accept(note); }).catch(() => {}); };
    const timer = setInterval(poll, 30000);
    return () => clearInterval(timer);
    // accept uses refs for enable/seen state; preferences are read by playNext.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  playNext.current = () => {
    if (!enabledRef.current || playing.current || activeConversation.current || document.visibilityState !== "visible" || !preferences) return;
    const time = new Date().toLocaleTimeString("en-GB", { timeZone: preferences.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const { quietStart: start, quietEnd: end } = preferences;
    if (start !== end && (start < end ? time >= start && time < end : time >= start || time < end)) { queue.current = []; return; }
    const note = queue.current.shift(); if (!note || Date.now() - new Date(note.createdAt).getTime() > 90000) return;
    const requestEpoch = epoch.current; playing.current = true;
    setMessage(note.body);
    void SageApi.notificationSpeech(note.id).then(blob => {
      if (!mounted.current || requestEpoch !== epoch.current || !enabledRef.current || activeConversation.current) { playing.current = false; return; }
      return audio.play(blob, () => { playing.current = false; playNext.current(); });
    }).catch(() => { playing.current = false; if (mounted.current) setMessage("A reminder is available in your notifications. Tap below to enable audio again if playback was blocked."); });
  };

  if (!preferences?.configured) return null;
  return <div className="mb-5 rounded-xl border border-neutral-200 bg-surface p-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-body">{enabled ? "Spoken reminders are on while this page is active." : "Would you like reminders spoken aloud while using the website?"}</p>
      <Button variant="secondary" size="sm" onClick={() => {
        const next = !enabled; setEnabled(next); enabledRef.current = next; epoch.current++;
        if (next) {
          enabledAt.current = Date.now();
          // A user gesture unlocks this page's audio. Paid audio is fetched only when a reminder is due.
          void audio.unlockPlayback().catch(() => setMessage("Audio could not start. Your reminders remain in Notifications."));
        } else { audio.stopPlayback(); queue.current = []; playing.current = false; }
      }}>{enabled ? "Turn off spoken reminders" : "Enable spoken reminders"}</Button>
    </div>
    {message && <p role="status" className="mt-2 text-body text-neutral-600">{message}</p>}
  </div>;
}
