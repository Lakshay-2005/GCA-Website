"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Check, Keyboard, Mic, Settings, Square, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { useSageAudio } from "@/hooks/useSageAudio";
import { SageApi, type SagePreferences, type SageReply, type SageRoutine, type SageStreamEvent } from "@/lib/sage-api";
import { Illustration } from "@/components/brand/Illustration";

type Line = { id: number; role: "you" | "assistant"; text: string };
type Phase = "idle" | "listening" | "thinking" | "speaking";
const errorText = (e: unknown) => e instanceof Error ? e.message : "Please try again.";
const conversationEvent = (active: boolean) => window.dispatchEvent(new CustomEvent("sage:conversation-active", { detail: active }));
const audioBlob = (b64: string) => new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: "audio/mpeg" });
const NO_SPEECH = /no speech/i;
let lineId = 0;

const T = {
  EN: {
    title: "Voice Assistant", greeting: "Hello! How can I help you today?", sub: "Tap the microphone and talk to me, just like a phone call.",
    tap: "Tap to talk", listening: "Listening…", thinking: "Thinking…", speaking: "Speaking… tap to interrupt",
    done: "Done", end: "End", you: "You", assistant: "Assistant", type: "Type a message", send: "Send",
    yes: "Yes", no: "No", settings: "Settings", close: "Close", notReady: "The voice assistant is not switched on yet.",
    help: "Need help fast?", openHelp: "Open Help",
    chips: ["How is my heart rate?", "When is my next medicine?", "Remind me to drink water at 5 pm", "I'd like to chat"],
  },
  HI: {
    title: "वॉइस असिस्टेंट", greeting: "नमस्ते! आज मैं आपकी क्या मदद करूँ?", sub: "माइक दबाइए और मुझसे बात कीजिए, बिल्कुल फ़ोन की तरह।",
    tap: "बात करने के लिए दबाएँ", listening: "सुन रही हूँ…", thinking: "सोच रही हूँ…", speaking: "बोल रही हूँ… रोकने के लिए दबाएँ",
    done: "हो गया", end: "बंद करें", you: "आप", assistant: "असिस्टेंट", type: "संदेश लिखें", send: "भेजें",
    yes: "हाँ", no: "नहीं", settings: "सेटिंग", close: "बंद करें", notReady: "वॉइस असिस्टेंट अभी चालू नहीं है।",
    help: "तुरंत मदद चाहिए?", openHelp: "मदद खोलें",
    chips: ["मेरी धड़कन कैसी है?", "मेरी अगली दवा कब है?", "शाम 5 बजे पानी पीने की याद दिलाना", "मुझे बात करनी है"],
  },
} as const;

/**
 * Talk mode, like a phone call: one tap starts it, each turn is sent when the
 * elder pauses (or taps Done), the reply streams back (words first, then voice
 * sentence by sentence) and the mic listens again until End.
 */
export function SagePanel({ onChanged }: { onChanged: () => void }) {
  const [preferences, setPreferences] = useState<SagePreferences | null>(null);
  const [routines, setRoutines] = useState<SageRoutine[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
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
  const bottom = useRef<HTMLDivElement>(null);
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
    const hidden = () => { if (document.visibilityState === "hidden") stopRef.current(); };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      // These refs deliberately invalidate any work still in flight on unmount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      mounted.current = false; operation.current++; talkingRef.current = false; abort.current?.abort(); conversationEvent(false);
      if (session.current) void SageApi.end(session.current).catch(() => {});
    };
  }, [load]);
  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); }, [lines, phase, pending]);

  async function getSession() {
    if (session.current) return session.current;
    session.current = (await SageApi.start()).data.id;
    return session.current;
  }
  const addLine = (role: Line["role"], text: string) => { const id = ++lineId; setLines(l => [...l.slice(-19), { id, role, text }]); return id; };
  const setLine = (id: number, text: string) => setLines(l => l.map(x => x.id === id ? { ...x, text } : x));
  const dropLine = (id: number) => setLines(l => l.filter(x => x.id !== id));
  function setTalk(on: boolean) { talkingRef.current = on; setTalking(on); conversationEvent(on); }

  /** Send one turn (recording or typed text) and play the streamed reply. */
  async function runTurn(input: Blob | string, epoch: number) {
    setPhase("thinking"); setError(""); setPending(undefined);
    const mine = addLine("you", typeof input === "string" ? input : "…");
    abort.current = new AbortController();
    let gotAudio = false;
    const ok = (e: SageStreamEvent) => {
      if (!mounted.current || epoch !== operation.current) return;
      if (e.type === "transcript") { setLine(mine, e.text); misses.current = 0; }
      else if (e.type === "reply") {
        addLine("assistant", e.reply.text); setPending(e.reply.pending);
        if (e.reply.resetContext) setLines(l => l.slice(-2));
        if (e.reply.changed) { onChanged(); void load(); }
      } else if (e.type === "audio") { audio.enqueue(audioBlob(e.audio)); if (!gotAudio) { gotAudio = true; setPhase("speaking"); } }
      else if (e.type === "error") throw new Error(e.message);
    };
    try {
      await SageApi.stream(await getSession(), crypto.randomUUID(), input, ok, abort.current.signal);
      if (gotAudio) await audio.whenDone();
      if (!mounted.current || epoch !== operation.current) return;
      setPhase("idle");
      if (talkingRef.current && document.visibilityState === "visible") setTimeout(() => { if (epoch === operation.current) listenRef.current(); }, 200);
    } catch (e) {
      if (!mounted.current || epoch !== operation.current) return;
      if (typeof input !== "string" && NO_SPEECH.test(errorText(e))) {
        dropLine(mine);
        // Didn't catch it: listen once more, then stop so the mic is never left on.
        if (talkingRef.current && ++misses.current < 2) { listenRef.current(); return; }
      }
      misses.current = 0; endTalk(); setError(errorText(e));
    }
  }

  async function listen() {
    if (!preferences?.configured) return;
    const epoch = ++operation.current;
    setError("");
    try {
      void getSession().catch(() => {});
      await audio.start(clip => { if (mounted.current && epoch === operation.current) void runTurn(clip, epoch); },
        () => { if (epoch === operation.current) endTalk(); });
      if (mounted.current && epoch === operation.current) setPhase("listening");
    } catch (e) {
      if (!mounted.current || epoch !== operation.current) return;
      endTalk(); setError(e instanceof DOMException && e.name === "NotAllowedError" ? (lang === "HI" ? "माइक की अनुमति दें, फिर दोबारा दबाएँ।" : "Please allow the microphone, then tap again.") : errorText(e));
    }
  }
  listenRef.current = () => { void listen(); };

  function endTalk() {
    operation.current++; setTalk(false); abort.current?.abort();
    audio.release(); audio.stopPlayback(); setPhase("idle");
  }
  const stopRef = useRef(endTalk); stopRef.current = endTalk;

  function orbPress() {
    navigator.vibrate?.(10);
    void audio.unlockPlayback().catch(() => {});
    if (phase === "listening") audio.stop(true);
    else if (phase === "speaking") { abort.current?.abort(); audio.stopPlayback(); setTalk(true); listenRef.current(); }
    else if (phase === "idle") { misses.current = 0; setTalk(true); listenRef.current(); }
  }

  function sendTyped(text: string) {
    void audio.unlockPlayback().catch(() => {});
    audio.stop(false); audio.stopPlayback(); abort.current?.abort();
    void runTurn(text, ++operation.current);
  }

  async function confirm(confirmed: boolean) {
    if (!pending || !session.current) return;
    const epoch = ++operation.current; const actionId = pending.id;
    audio.stop(false); audio.stopPlayback(); abort.current?.abort();
    setPending(undefined); setPhase("thinking"); setError("");
    try {
      const { data } = await SageApi.confirm(session.current, crypto.randomUUID(), actionId, confirmed);
      if (!mounted.current || epoch !== operation.current) return;
      addLine("assistant", data.text);
      if (data.changed) { onChanged(); void load(); }
      if (data.audio) { setPhase("speaking"); audio.enqueue(audioBlob(data.audio)); await audio.whenDone(); }
      if (!mounted.current || epoch !== operation.current) return;
      setPhase("idle"); if (talkingRef.current) listenRef.current();
    } catch (e) { if (mounted.current && epoch === operation.current) { setPhase("idle"); setError(errorText(e)); } }
  }

  async function savePreferences(next: SagePreferences) {
    endTalk();
    if (session.current) { const id = session.current; session.current = null; await SageApi.end(id).catch(() => {}); }
    setLines([]); setPending(undefined);
    await SageApi.savePreferences(next); window.dispatchEvent(new Event("sage:preferences-updated")); await load();
  }

  const status = phase === "listening" ? t.listening : phase === "thinking" ? t.thinking : phase === "speaking" ? t.speaking : t.tap;
  const configured = preferences?.configured !== false;

  return <div className="flex min-h-[calc(100dvh-12rem)] flex-col gap-4">
    {/* Header: title, language, settings */}
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-elder-heading text-neutral-900">{t.title}</h1>
      <div className="flex items-center gap-2">
        {preferences && <div className="relative flex rounded-pill bg-neutral-100 p-1" role="group" aria-label="Language">
          <span aria-hidden className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-pill bg-surface shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: lang === "HI" ? "translateX(100%)" : "none" }} />
          {(["EN", "HI"] as const).map(l => <button key={l} type="button" aria-pressed={l === lang} disabled={phase === "thinking"}
            onClick={() => l !== lang && void savePreferences({ ...preferences, language: l }).catch(e => setError(errorText(e)))}
            className={cn("relative min-h-11 min-w-[5.5rem] rounded-pill px-3 text-body font-semibold transition-colors", l === lang ? "text-neutral-900" : "text-neutral-500")}>{l === "EN" ? "English" : "हिन्दी"}</button>)}
        </div>}
        <button type="button" aria-label={t.settings} onClick={() => setShowSettings(v => !v)} className="flex h-11 w-11 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100"><Settings className="h-6 w-6" /></button>
      </div>
    </div>

    {showSettings && preferences && <Card className="va-bubble">
      <div className="flex items-center justify-between"><h2 className="text-card-heading">{t.settings}</h2><Button variant="ghost" onClick={() => setShowSettings(false)}>{t.close}</Button></div>
      <PreferencesForm initial={preferences} onSave={async p => { await savePreferences(p); setShowSettings(false); }} onForget={async () => { await SageApi.clearMemory(); await load(); }} />
      {routines.length > 0 && <div className="mt-6"><h3 className="text-body font-semibold">Repeating reminders</h3><ul className="mt-2 space-y-2">{routines.map(r => <li className="flex items-center justify-between gap-3" key={r.id}><span className="text-body">{r.text} · {r.time} · {r.daysOfWeek.length ? r.daysOfWeek.map(d => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") : "Every day"}</span><Button variant="ghost" onClick={() => void SageApi.cancelRoutine(r.id).then(load).catch(e => setError(errorText(e)))}>Cancel</Button></li>)}</ul></div>}
    </Card>}

    {/* Conversation */}
    <div className="flex flex-1 flex-col gap-3" aria-label="Conversation" aria-live="polite">
      {lines.length === 0 ? <div className="va-bubble flex flex-1 flex-col items-center justify-center gap-5 py-6 text-center">
        <span className="leaf-frame flex h-32 w-40 items-center justify-center bg-info-light"><Illustration name="voice-bubble" priority size={160} className="h-24 w-24" /></span>
        <p className="text-elder-display text-neutral-900">{t.greeting}</p>
        <p className="max-w-md text-elder-body text-neutral-600">{configured ? t.sub : t.notReady}</p>
        {configured && <div className="flex flex-wrap justify-center gap-2">{t.chips.map(c => <button key={c} type="button" onClick={() => sendTyped(c)} disabled={!preferences || phase === "thinking"}
          className="min-h-12 rounded-pill border border-neutral-300 bg-surface px-4 text-body text-neutral-800 transition-[background-color,transform] duration-150 hover:bg-neutral-100 active:scale-[0.97]">{c}</button>)}</div>}
      </div> : lines.map(line => <div key={line.id} className={cn("va-bubble max-w-[88%] rounded-3xl px-5 py-3 sm:max-w-[75%]",
        line.role === "you" ? "self-end rounded-br-lg bg-primary text-white" : "self-start rounded-bl-lg bg-neutral-100 text-neutral-900")}>
        <p className="sr-only">{line.role === "you" ? t.you : t.assistant}</p>
        {line.text === "…" ? <Dots light /> : <p className="whitespace-pre-wrap text-elder-body">{line.text}</p>}
      </div>)}
      {phase === "thinking" && lines.at(-1)?.role === "you" && lines.at(-1)?.text !== "…" && <div className="va-bubble self-start rounded-3xl rounded-bl-lg bg-neutral-100 px-5 py-4"><Dots /></div>}
      {pending && <div className="va-bubble self-stretch rounded-3xl border-2 border-primary bg-surface p-5">
        <p className="text-elder-body font-semibold text-neutral-900">{pending.label}</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button size="elder" onClick={() => void confirm(true)}>{t.yes}</Button>
          <Button size="elder" variant="secondary" onClick={() => void confirm(false)}>{t.no}</Button>
        </div>
      </div>}
      {error && <p role="alert" className="va-bubble self-stretch rounded-2xl bg-emergency-light p-4 text-elder-body text-emergency">{error}</p>}
      <div ref={bottom} />
    </div>

    {/* Dock: status, orb, actions */}
    {configured && <div className="glass sticky bottom-[calc(env(safe-area-inset-bottom)+88px)] z-30 -mx-2 flex flex-col items-center gap-3 rounded-[2rem] px-4 pb-4 pt-3 lg:bottom-4">
      <p className="text-elder-body font-semibold text-neutral-700" role="status">{status}</p>
      <div className="flex w-full items-center justify-center gap-4">
        <SideButton show={talking || phase !== "idle"} label={t.end} onClick={endTalk}><X className="h-7 w-7" /></SideButton>
        <VoiceOrb phase={phase} disabled={!preferences} label={status} onPress={orbPress} micLevel={audio.micLevel} outputLevel={audio.outputLevel} />
        {phase === "listening"
          ? <SideButton show primary label={t.done} onClick={() => audio.stop(true)}><Check className="h-7 w-7" /></SideButton>
          : <SideButton show={phase === "idle"} label={t.type} onClick={() => setTyping(v => !v)}><Keyboard className="h-7 w-7" /></SideButton>}
      </div>
      {typing && phase === "idle" && <form className="va-bubble flex w-full items-center gap-2" onSubmit={e => { e.preventDefault(); const text = typed.trim(); if (text) { setTyped(""); sendTyped(text); } }}>
        <label htmlFor="assistant-text" className="sr-only">{t.type}</label>
        <input id="assistant-text" maxLength={1500} autoFocus className="min-h-14 flex-1 rounded-pill border border-neutral-300 bg-surface px-5 text-elder-body" value={typed} onChange={e => setTyped(e.target.value)} placeholder={t.type} />
        <button type="submit" aria-label={t.send} disabled={!typed.trim()} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-[opacity,transform] duration-150 active:scale-95 disabled:opacity-40"><ArrowUp className="h-7 w-7" /></button>
      </form>}
    </div>}

    <p className="text-center text-body text-neutral-600">{t.help} <Link href="/elder/emergency" className="font-bold text-emergency underline">{t.openHelp}</Link></p>
  </div>;
}

function Dots({ light }: { light?: boolean }) {
  return <span className="flex h-7 items-center gap-1.5" aria-label="…">
    {[0, 1, 2].map(i => <span key={i} className={cn("va-dot h-2.5 w-2.5 rounded-full", light ? "bg-white" : "bg-neutral-500")} style={{ animationDelay: `${i * 150}ms` }} />)}
  </span>;
}

function SideButton({ show, primary, label, onClick, children }: { show: boolean; primary?: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return <div className="flex w-20 flex-col items-center gap-1">
    <button type="button" aria-label={label} onClick={onClick} tabIndex={show ? 0 : -1} aria-hidden={!show}
      className={cn("flex h-16 w-16 items-center justify-center rounded-full transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95",
        primary ? "bg-success text-white" : "bg-neutral-100 text-neutral-800", show ? "opacity-100" : "pointer-events-none scale-90 opacity-0")}>{children}</button>
    <span className={cn("text-caption font-semibold text-neutral-600 transition-opacity duration-200", show ? "opacity-100" : "opacity-0")}>{label}</span>
  </div>;
}

/**
 * The orb. Its scale follows the live mic or speaker level through a
 * requestAnimationFrame loop that writes transform directly (no React renders).
 * Colour layers cross-fade with opacity; thinking spins a conic gradient.
 */
function VoiceOrb({ phase, disabled, label, onPress, micLevel, outputLevel }: { phase: Phase; disabled: boolean; label: string; onPress: () => void; micLevel: React.MutableRefObject<number>; outputLevel: () => number }) {
  const core = useRef<HTMLSpanElement>(null);
  const halo = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0, smooth = 0;
    const tick = () => {
      const target = phase === "listening" ? micLevel.current : phase === "speaking" ? outputLevel() : 0;
      smooth += (target - smooth) * (target > smooth ? 0.35 : 0.12); // fast attack, gentle release
      if (core.current) core.current.style.transform = `scale(${1 + smooth * 0.18})`;
      if (halo.current) { halo.current.style.transform = `scale(${1.05 + smooth * 0.5})`; halo.current.style.opacity = String(0.25 + smooth * 0.6); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, micLevel, outputLevel]);

  const layer = (on: boolean) => cn("absolute inset-0 rounded-full transition-opacity duration-300", on ? "opacity-100" : "opacity-0");
  return <button type="button" onClick={onPress} disabled={disabled || phase === "thinking"} aria-label={label}
    className="relative h-32 w-32 shrink-0 rounded-full outline-none focus-visible:ring-4 focus-visible:ring-primary/40 disabled:cursor-default sm:h-36 sm:w-36">
    <span ref={halo} aria-hidden className={cn("absolute inset-0 rounded-full blur-xl transition-colors duration-300",
      phase === "listening" ? "bg-info/60" : phase === "speaking" ? "bg-success/60" : "bg-primary/40")} />
    <span ref={core} aria-hidden className={cn("absolute inset-0 overflow-hidden rounded-full shadow-xl", phase === "idle" && "va-breathe")}>
      <span className={layer(phase === "idle")} style={{ background: "radial-gradient(circle at 30% 25%, rgb(var(--primary) / 0.75), rgb(var(--primary)))" }} />
      <span className={layer(phase === "listening")} style={{ background: "radial-gradient(circle at 30% 25%, rgb(var(--info) / 0.7), rgb(var(--info)))" }} />
      <span className={layer(phase === "speaking")} style={{ background: "radial-gradient(circle at 30% 25%, rgb(var(--success) / 0.7), rgb(var(--success)))" }} />
      <span className={cn(layer(phase === "thinking"), "va-spin")} style={{ background: "conic-gradient(from 0deg, rgb(var(--primary)), rgb(var(--success)), rgb(var(--primary) / 0.6), rgb(var(--primary)))" }} />
    </span>
    <span aria-hidden className="relative flex h-full w-full items-center justify-center text-white">
      {phase === "speaking" ? <Square className="h-12 w-12 fill-white" /> : phase === "thinking" ? <Dots light /> : <Mic className="h-14 w-14" />}
    </span>
  </button>;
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
