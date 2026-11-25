"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Mic, Settings, Square, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { useSageAudio } from "@/hooks/useSageAudio";
import { SageApi, type SagePreferences, type SageReply, type SageRoutine } from "@/lib/sage-api";

type Line = { role: "you" | "assistant"; text: string };
type Phase = "idle" | "opening" | "listening" | "thinking" | "speaking";
const errorText = (e: unknown) => e instanceof Error ? e.message : "Please try again.";
const conversationEvent = (active: boolean) => window.dispatchEvent(new CustomEvent("sage:conversation-active", { detail: active }));
const audioBlob = (b64: string) => new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: "audio/mpeg" });

const T = {
  EN: {
    title: "Voice Assistant", tap: "Tap to talk", listening: "I'm listening…", thinking: "Thinking…", speaking: "Speaking…", opening: "Starting…",
    hintIdle: "Tap the button and speak. I'll answer out loud.", hintListening: "Speak now. I'll reply when you pause.",
    done: "Done", stop: "Stop", end: "End conversation", you: "You", assistant: "Assistant", typeInstead: "Type instead", send: "Send",
    placeholder: "Type your message", yes: "Yes", no: "No", settings: "Settings", close: "Close", again: "Tap to talk again.",
    notReady: "The voice assistant is not switched on yet.", help: "Need help fast?", openHelp: "Open Help",
  },
  HI: {
    title: "वॉइस असिस्टेंट", tap: "बात करने के लिए दबाएँ", listening: "मैं सुन रही हूँ…", thinking: "सोच रही हूँ…", speaking: "बोल रही हूँ…", opening: "शुरू हो रहा है…",
    hintIdle: "बटन दबाएँ और बोलें। मैं बोलकर जवाब दूँगी।", hintListening: "अब बोलिए। आप रुकेंगे तो मैं जवाब दूँगी।",
    done: "हो गया", stop: "रोकें", end: "बातचीत बंद करें", you: "आप", assistant: "असिस्टेंट", typeInstead: "लिखकर पूछें", send: "भेजें",
    placeholder: "अपना संदेश लिखें", yes: "हाँ", no: "नहीं", settings: "सेटिंग", close: "बंद करें", again: "फिर से बात करने के लिए दबाएँ।",
    notReady: "वॉइस असिस्टेंट अभी चालू नहीं है।", help: "तुरंत मदद चाहिए?", openHelp: "मदद खोलें",
  },
} as const;

/**
 * Talk mode: one tap starts a conversation. Each turn is sent when the elder
 * pauses (or taps Done), answered aloud, and the mic reopens by itself until
 * they tap End. One request per spoken turn keeps the reply quick.
 */
export function SagePanel({ onChanged }: { onChanged: () => void }) {
  const [preferences, setPreferences] = useState<SagePreferences | null>(null);
  const [routines, setRoutines] = useState<SageRoutine[]>([]);
  const [messages, setMessages] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [showTyping, setShowTyping] = useState(false);
  const [pending, setPending] = useState<SageReply["pending"]>();
  const [phase, setPhase] = useState<Phase>("idle");
  const [talking, setTalking] = useState(false);
  const [error, setError] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const session = useRef<string | null>(null);
  const operation = useRef(0);
  const talkingRef = useRef(false);
  const misses = useRef(0);
  const mounted = useRef(true);
  const abort = useRef<AbortController | null>(null);
  const listenRef = useRef<() => void>(() => {});
  const audio = useSageAudio();
  const lang = preferences?.language ?? "EN";
  const t = T[lang];

  const load = useCallback(async () => {
    const [p, r] = await Promise.all([SageApi.preferences(), SageApi.routines()]);
    if (mounted.current) { setPreferences(p.data); setRoutines(r.data); }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void load().catch(e => setError(errorText(e)));
    return () => {
      // These refs deliberately invalidate any work still in flight on unmount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      mounted.current = false; operation.current++; talkingRef.current = false; abort.current?.abort(); conversationEvent(false);
      if (session.current) void SageApi.end(session.current).catch(() => {});
    };
  }, [load]);

  async function getSession() {
    if (session.current) return session.current;
    session.current = (await SageApi.start()).data.id;
    return session.current;
  }

  function setTalk(on: boolean) { talkingRef.current = on; setTalking(on); conversationEvent(on); }

  /** Show and speak a reply, then listen again while talk mode is on. */
  async function present(reply: SageReply, audioB64: string | null | undefined, epoch: number) {
    if (!mounted.current || operation.current !== epoch) return;
    setPending(reply.pending);
    setMessages(m => [...(reply.resetContext ? [] : m.slice(-11)), { role: "assistant", text: reply.text }]);
    if (reply.changed) { onChanged(); void load(); }
    const next = () => { if (!mounted.current || operation.current !== epoch) return; setPhase("idle"); if (talkingRef.current && document.visibilityState === "visible") listenRef.current(); };
    if (!audioB64) { next(); return; }
    setPhase("speaking");
    try { await audio.play(audioBlob(audioB64), next); } catch { next(); }
  }

  async function listen() {
    if (!preferences?.configured) return;
    const epoch = ++operation.current;
    setError(""); setPhase("opening");
    try {
      const id = await getSession();
      if (!mounted.current || epoch !== operation.current) return;
      await audio.start(clip => {
        if (!mounted.current || epoch !== operation.current) return;
        setPhase("thinking");
        abort.current = new AbortController();
        void SageApi.voiceTurn(id, crypto.randomUUID(), clip, abort.current.signal).then(r => {
          if (!mounted.current || epoch !== operation.current) return;
          misses.current = 0;
          setMessages(m => [...m.slice(-11), { role: "you", text: r.transcript }]);
          return present(r.reply, r.audio, epoch);
        }).catch(e => {
          if (!mounted.current || epoch !== operation.current) return;
          // Didn't catch it: quietly listen once more, then stop so the mic is never stuck on.
          if (talkingRef.current && ++misses.current < 2) { listenRef.current(); return; }
          misses.current = 0; setTalk(false); setPhase("idle"); setError(errorText(e));
        });
      }, () => { if (epoch === operation.current) { setTalk(false); setPhase("idle"); } });
      if (mounted.current && epoch === operation.current) setPhase("listening");
    } catch (e) {
      if (!mounted.current || epoch !== operation.current) return;
      setTalk(false); setPhase("idle"); setError(errorText(e));
    }
  }
  listenRef.current = () => { void listen(); };

  function startTalking() {
    void audio.unlockPlayback().catch(() => {});
    misses.current = 0; setTalk(true); void listen();
  }

  function stopAll() {
    operation.current++; setTalk(false); abort.current?.abort();
    audio.stop(false); audio.stopPlayback(); setPhase("idle");
  }

  async function sendTyped(text: string) {
    stopAll();
    const epoch = ++operation.current;
    void audio.unlockPlayback().catch(() => {});
    setError(""); setPending(undefined); setPhase("thinking");
    setMessages(m => [...m.slice(-11), { role: "you", text }]);
    try {
      const id = await getSession(); const requestId = crypto.randomUUID();
      const { data } = await SageApi.turn(id, requestId, text, true);
      await present(data, data.audio, epoch);
    } catch (e) { if (mounted.current && epoch === operation.current) { setPhase("idle"); setError(errorText(e)); } }
  }

  async function confirm(confirmed: boolean) {
    if (!pending || !session.current) return;
    const keepTalking = talkingRef.current;
    operation.current++; audio.stop(false); audio.stopPlayback(); abort.current?.abort();
    talkingRef.current = keepTalking;
    const epoch = ++operation.current; const id = session.current; const actionId = pending.id;
    setPending(undefined); setPhase("thinking"); setError("");
    try {
      const { data } = await SageApi.confirm(id, crypto.randomUUID(), actionId, confirmed);
      await present(data, data.audio, epoch);
    } catch (e) { if (mounted.current && epoch === operation.current) { setPhase("idle"); setError(errorText(e)); } }
  }

  async function savePreferences(next: SagePreferences) {
    stopAll();
    if (session.current) { const id = session.current; session.current = null; await SageApi.end(id).catch(() => {}); }
    setMessages([]); setPending(undefined);
    await SageApi.savePreferences(next); window.dispatchEvent(new Event("sage:preferences-updated")); await load();
  }

  const orbPress = () => {
    if (phase === "listening") audio.stop(true);
    else if (phase === "speaking") { audio.stopPlayback(); setPhase("idle"); if (talkingRef.current) listenRef.current(); }
    else if (phase === "idle") startTalking();
  };
  const label = phase === "listening" ? t.listening : phase === "thinking" ? t.thinking : phase === "speaking" ? t.speaking : phase === "opening" ? t.opening : t.tap;
  const ring = phase === "listening" ? 1 + Math.min(0.35, audio.level * 0.6) : 1;

  return <div className="flex flex-col gap-5">
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-elder-heading text-neutral-900">{t.title}</h1>
      <div className="flex items-center gap-2">
        {preferences && <div className="flex overflow-hidden rounded-pill border border-neutral-300" role="group" aria-label="Language">
          {(["EN", "HI"] as const).map(l => <button key={l} type="button" disabled={phase !== "idle"} onClick={() => l !== lang && void savePreferences({ ...preferences, language: l }).catch(e => setError(errorText(e)))}
            className={cn("min-h-11 px-4 text-body font-semibold", l === lang ? "bg-primary text-white" : "bg-surface text-neutral-700")}>{l === "EN" ? "English" : "हिन्दी"}</button>)}
        </div>}
        <button type="button" aria-label={t.settings} onClick={() => setShowSettings(v => !v)} className="flex h-11 w-11 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100"><Settings className="h-6 w-6" /></button>
      </div>
    </div>

    <Card className="flex flex-col items-center gap-5 py-8 text-center">
      {preferences?.configured === false ? <p className="text-elder-body text-warning">{t.notReady}</p> : <>
        <button type="button" onClick={orbPress} disabled={!preferences || phase === "thinking" || phase === "opening"} aria-label={label}
          style={{ transform: `scale(${ring})` }}
          className={cn("flex h-40 w-40 items-center justify-center rounded-full text-white shadow-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 sm:h-52 sm:w-52",
            phase === "listening" ? "bg-emergency" : phase === "speaking" ? "bg-success" : "bg-primary",
            (phase === "thinking" || phase === "opening") && "animate-pulse opacity-80")}>
          {phase === "speaking" ? <Square className="h-16 w-16" /> : <Mic className="h-20 w-20 sm:h-24 sm:w-24" />}
        </button>
        <p className="text-elder-heading text-neutral-900" role="status" aria-live="polite">{label}</p>
        <p className="text-elder-body text-neutral-600">{phase === "listening" ? t.hintListening : phase === "idle" && !talking && messages.length ? t.again : phase === "idle" ? t.hintIdle : " "}</p>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          {phase === "listening" && <Button size="elder" fullWidth onClick={() => audio.stop(true)}><Check className="mr-2 h-6 w-6" />{t.done}</Button>}
          {phase === "speaking" && <Button size="elder" variant="secondary" fullWidth onClick={() => { audio.stopPlayback(); setPhase("idle"); if (talkingRef.current) listenRef.current(); }}><Square className="mr-2 h-5 w-5" />{t.stop}</Button>}
          {(talking || phase !== "idle") && <Button size="elder" variant="secondary" fullWidth onClick={stopAll}><X className="mr-2 h-6 w-6" />{t.end}</Button>}
        </div>
      </>}
    </Card>

    {pending && <Card className="border-2 border-primary">
      <p className="text-elder-body font-semibold text-neutral-900">{pending.label}</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button size="elder" onClick={() => void confirm(true)}>{t.yes}</Button>
        <Button size="elder" variant="secondary" onClick={() => void confirm(false)}>{t.no}</Button>
      </div>
    </Card>}

    {error && <p role="alert" className="rounded-xl border border-emergency/30 bg-surface p-4 text-elder-body text-emergency">{error}</p>}

    {messages.length > 0 && <div className="flex flex-col gap-3" aria-label="Conversation">
      {messages.map((line, i) => <div key={i} className={cn("max-w-[85%] rounded-2xl px-4 py-3", line.role === "you" ? "self-end bg-primary text-white" : "self-start bg-neutral-100 text-neutral-900")}>
        <p className={cn("text-caption font-bold", line.role === "you" ? "text-white/80" : "text-primary")}>{line.role === "you" ? t.you : t.assistant}</p>
        <p className="whitespace-pre-wrap text-elder-body">{line.text}</p>
      </div>)}
    </div>}

    {showTyping ? <form className="flex flex-col gap-3 sm:flex-row" onSubmit={e => { e.preventDefault(); const text = typed.trim(); if (text && phase !== "thinking") { setTyped(""); void sendTyped(text); } }}>
      <label htmlFor="assistant-text" className="sr-only">{t.typeInstead}</label>
      <input id="assistant-text" maxLength={1500} autoFocus className="min-h-14 flex-1 rounded-xl border border-neutral-300 bg-surface px-4 text-elder-body" value={typed} onChange={e => setTyped(e.target.value)} placeholder={t.placeholder} />
      <Button size="elder" type="submit" disabled={!typed.trim() || phase === "thinking" || !preferences?.configured}>{t.send}</Button>
    </form> : <button type="button" className="self-center text-elder-body font-semibold text-primary underline" onClick={() => setShowTyping(true)}>{t.typeInstead}</button>}

    {showSettings && preferences && <Card>
      <div className="flex items-center justify-between"><h2 className="text-card-heading">{t.settings}</h2><Button variant="ghost" onClick={() => setShowSettings(false)}>{t.close}</Button></div>
      <PreferencesForm initial={preferences} onSave={async p => { await savePreferences(p); setShowSettings(false); }} onForget={async () => { await SageApi.clearMemory(); await load(); }} />
      {routines.length > 0 && <div className="mt-6"><h3 className="text-body font-semibold">Repeating reminders</h3><ul className="mt-2 space-y-2">{routines.map(r => <li className="flex items-center justify-between gap-3" key={r.id}><span className="text-body">{r.text} · {r.time} · {r.daysOfWeek.length ? r.daysOfWeek.map(d => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") : "Every day"}</span><Button variant="ghost" onClick={() => void SageApi.cancelRoutine(r.id).then(load).catch(e => setError(errorText(e)))}>Cancel</Button></li>)}</ul></div>}
    </Card>}

    <p className="text-center text-body text-neutral-600">{t.help} <Link href="/elder/emergency" className="font-bold text-emergency underline">{t.openHelp}</Link></p>
  </div>;
}

function PreferencesForm({ initial, onSave, onForget }: { initial: SagePreferences; onSave: (p: SagePreferences) => Promise<void>; onForget: () => Promise<void> }) {
  const [p, setP] = useState(initial); const [saving, setSaving] = useState(false); const [error, setError] = useState("");
  const field = "min-h-12 rounded-xl border border-neutral-300 bg-surface p-3 text-body";
  return <form className="mt-4 flex flex-col gap-4" onSubmit={e => { e.preventDefault(); setSaving(true); setError(""); void onSave(p).catch(e => setError(errorText(e))).finally(() => setSaving(false)); }}>
    <label className="flex flex-col gap-2 text-body">Speaking speed<input type="range" min="0.7" max="1.2" step="0.05" value={p.speechRate} onChange={e => setP({ ...p, speechRate: Number(e.target.value) })} /><span>{p.speechRate < 0.85 ? "Slow" : p.speechRate > 1.05 ? "Fast" : "Normal"}</span></label>
    <label className="flex flex-col gap-2 text-body">Daily check-in<select className={field} value={p.mode} onChange={e => setP({ ...p, mode: e.target.value as SagePreferences["mode"] })}><option value="ON_DEMAND">Only when I ask</option><option value="SCHEDULED">Invite me to talk every day</option><option value="REMINDERS_ONLY">Reminders only</option></select></label>
    {p.mode === "SCHEDULED" && <label className="flex flex-col gap-2 text-body">Time<input required type="time" className={field} value={p.checkInTimes[0] ?? ""} onChange={e => setP({ ...p, checkInTimes: [e.target.value] })} /></label>}
    <div className="grid grid-cols-2 gap-3"><label className="flex flex-col gap-2 text-body">Quiet from<input className={field} type="time" value={p.quietStart} onChange={e => setP({ ...p, quietStart: e.target.value })} /></label><label className="flex flex-col gap-2 text-body">Quiet until<input className={field} type="time" value={p.quietEnd} onChange={e => setP({ ...p, quietEnd: e.target.value })} /></label></div>
    <label className="flex items-center gap-3 text-body"><input className="h-6 w-6" type="checkbox" checked={p.memoryEnabled} onChange={e => setP({ ...p, memoryEnabled: e.target.checked })} />Remember things I ask it to remember</label>
    {p.memories.length > 0 && <div className="text-body"><p className="font-semibold">Remembered</p><ul className="list-disc pl-5">{p.memories.map((m, i) => <li key={i}>{m}</li>)}</ul><Button className="mt-2" type="button" variant="ghost" disabled={saving} onClick={() => { setSaving(true); void onForget().catch(e => setError(errorText(e))).finally(() => setSaving(false)); }}>Forget all</Button></div>}
    {error && <p role="alert" className="text-body text-emergency">{error}</p>}
    <Button size="elder" type="submit" isLoading={saving}>Save</Button>
  </form>;
}
