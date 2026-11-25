"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useSageAudio } from "@/hooks/useSageAudio";
import { SageApi, type SagePreferences, type SageReply, type SageRoutine } from "@/lib/sage-api";

type Line = { role: "you" | "sage"; text: string };
const errorText = (e: unknown) => e instanceof Error ? e.message : "Please try again. You can also type.";
const conversationEvent = (active: boolean) => window.dispatchEvent(new CustomEvent("sage:conversation-active", { detail: active }));

export function SagePanel({ onChanged }: { onChanged: () => void }) {
  const [preferences, setPreferences] = useState<SagePreferences | null>(null);
  const [routines, setRoutines] = useState<SageRoutine[]>([]);
  const [messages, setMessages] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState<SageReply["pending"]>();
  const [busy, setBusy] = useState(false);
  const [startingMic, setStartingMic] = useState(false);
  const [status, setStatus] = useState("Start whenever you would like to talk.");
  const [error, setError] = useState("");
  const [autoStop, setAutoStop] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const session = useRef<string | null>(null);
  const sessionStart = useRef<Promise<string> | null>(null);
  const sessionGeneration = useRef(0);
  const operation = useRef(0);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const playbackAbort = useRef<AbortController | null>(null);
  const lastAudio = useRef<Blob | null>(null);
  const handsFreeRef = useRef(false);
  const beginMicRef = useRef<() => void>(() => {});
  const audio = useSageAudio();
  const hi = preferences?.language === "HI";

  const load = useCallback(async () => {
    const [p, r] = await Promise.all([SageApi.preferences(), SageApi.routines()]);
    if (mounted.current) { setPreferences(p.data); setRoutines(r.data); }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void load().catch(e => setError(errorText(e)));
    return () => {
      // This counter intentionally invalidates any pending asynchronous UI work.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      mounted.current = false; operation.current++; playbackAbort.current?.abort(); conversationEvent(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      sessionGeneration.current++;
      if (session.current) void SageApi.end(session.current).catch(() => {});
    };
  }, [load]);

  const getSession = useCallback(async () => {
    if (session.current) return session.current;
    if (!sessionStart.current) {
      const generation = sessionGeneration.current;
      sessionStart.current = SageApi.start().then(async ({ data }) => {
        if (!mounted.current || sessionGeneration.current !== generation) { await SageApi.end(data.id); throw new Error("Conversation ended. Start again when ready."); }
        session.current = data.id; return data.id;
      }).finally(() => { sessionStart.current = null; });
    }
    return sessionStart.current;
  }, []);

  async function finishReply(id: string, requestId: string, reply: SageReply, epoch: number) {
    if (!mounted.current || operation.current !== epoch) return;
    setPending(reply.pending); setMessages(m => [...(reply.resetContext ? [] : m.slice(-19)), { role: "sage", text: reply.text }]);
    if (reply.changed) { onChanged(); await load(); }
    playbackAbort.current = new AbortController();
    try {
      const blob = await SageApi.speech(id, requestId, playbackAbort.current.signal);
      if (!mounted.current || operation.current !== epoch) return;
      lastAudio.current = blob; setStatus(hi ? "सहायक बोल रहा है…" : "The assistant is speaking…");
      await audio.play(blob, () => {
        setStatus(hi ? "जब चाहें बोलें।" : "Speak whenever you are ready.");
        if (handsFreeRef.current && document.visibilityState === "visible") beginMicRef.current();
        else conversationEvent(false);
      });
    } catch (e) {
      if (!mounted.current || operation.current !== epoch) return;
      setError(`The response is saved above. ${errorText(e)}`); conversationEvent(false);
    }
  }

  async function sendText(text: string, epoch = ++operation.current) {
    if (inFlight.current) return;
    void audio.unlockPlayback().catch(() => {});
    inFlight.current = true; setBusy(true); setError(""); setPending(undefined); conversationEvent(true);
    setMessages(m => [...m.slice(-19), { role: "you", text }]);
    try {
      const id = await getSession(); const requestId = crypto.randomUUID();
      setStatus(hi ? "एक पल…" : "One moment…");
      const reply = (await SageApi.turn(id, requestId, text)).data;
      await finishReply(id, requestId, reply, epoch);
    } catch (e) {
      if (mounted.current && epoch === operation.current) { setError(errorText(e)); setStatus("Please check the screen before repeating an action."); conversationEvent(false); }
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }

  async function beginMic() {
    if (inFlight.current || startingMic) return;
    void audio.unlockPlayback().catch(() => {});
    const epoch = ++operation.current;
    setStartingMic(true); setError(""); audio.stopPlayback(); conversationEvent(true);
    try {
      await getSession();
      if (!mounted.current || epoch !== operation.current) return;
      await audio.start(clip => {
        if (!mounted.current || epoch !== operation.current || inFlight.current) return;
        inFlight.current = true; setBusy(true); setStatus(hi ? "आपकी बात समझ रही हूँ…" : "Recognising your words…");
        playbackAbort.current = new AbortController();
        void SageApi.transcribe(clip, playbackAbort.current.signal).then(text => {
          inFlight.current = false; setBusy(false);
          if (mounted.current && epoch === operation.current) return sendText(text, epoch);
        }).catch(e => {
          inFlight.current = false;
          if (mounted.current && epoch === operation.current) { setBusy(false); setError(errorText(e)); conversationEvent(false); }
        });
      }, () => { setStatus(hi ? "कोई बात नहीं। जब चाहें फिर शुरू करें।" : "No rush. Tap again whenever you are ready."); conversationEvent(false); }, autoStop);
      setStatus(hi ? "मैं सुन रही हूँ…" : "I'm listening…");
    } catch (e) { setError(errorText(e)); conversationEvent(false); }
    finally { if (mounted.current) setStartingMic(false); }
  }
  beginMicRef.current = () => { void beginMic(); };

  async function confirm(confirmed: boolean) {
    if (!pending || !session.current || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); conversationEvent(true);
    const epoch = ++operation.current; const requestId = crypto.randomUUID(); const id = session.current;
    try {
      audio.stop(false); audio.stopPlayback();
      const reply = (await SageApi.confirm(id, requestId, pending.id, confirmed)).data;
      await finishReply(id, requestId, reply, epoch);
    } catch (e) { setError(errorText(e)); conversationEvent(false); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }

  function stopAudio() {
    operation.current++; handsFreeRef.current = false; setHandsFree(false);
    audio.stop(false); audio.stopPlayback(); playbackAbort.current?.abort();
    setStartingMic(false); setStatus(hi ? "आवाज़ बंद है।" : "Audio stopped."); conversationEvent(false);
  }
  async function end() {
    stopAudio();
    sessionGeneration.current++;
    const id = session.current; session.current = null;
    if (id) await SageApi.end(id);
    setPending(undefined); setMessages([]); lastAudio.current = null;
  }
  async function savePreferences(next: SagePreferences) {
    await end();
    await SageApi.savePreferences(next); window.dispatchEvent(new Event("sage:preferences-updated")); await load(); setShowSettings(false);
  }

  return <div className="flex flex-col gap-5">
    <header><h1 className="text-elder-heading text-neutral-900">{hi ? "वॉइस असिस्टेंट" : "Voice Assistant"}</h1><p className="mt-2 text-body text-neutral-600">{hi ? "आपकी भाषा में बातचीत और रोज़मर्रा की मदद।" : "Conversation and everyday help, in your language."}</p></header>
    <Card>
      <p className="text-body text-neutral-600">{hi ? "यह एक AI सहायक है। आवाज़ केवल माइक चालू करने पर भेजी जाती है।" : "This is an AI assistant. Audio is sent only while you choose to use the microphone."}</p>
      {preferences?.configured === false && <p className="mt-3 text-body text-warning">Voice is not configured on this server yet. Your existing website controls remain available.</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button size="elder" disabled={busy || startingMic || !preferences?.configured} onClick={() => audio.listening ? audio.stop(true) : void beginMic()}>
          {startingMic ? "Opening microphone…" : audio.listening ? (hi ? "बात पूरी — भेजें" : "Finished — send") : audio.speaking ? (hi ? "रोकें और बोलें" : "Interrupt and speak") : (hi ? "बोलने के लिए दबाएँ" : "Tap to speak")}
        </Button>
        <Button variant="secondary" size="elder" onClick={stopAudio}>{hi ? "आवाज़ रोकें" : "Stop audio"}</Button>
        <Button variant="ghost" disabled={busy} onClick={() => void end().catch(e => setError(errorText(e)))}>{hi ? "बातचीत समाप्त करें" : "End & clear conversation"}</Button>
      </div>
      <p className="mt-4 text-elder-body" role="status" aria-live="polite">{status}</p>
      {audio.listening && <div className="mt-2 h-3 overflow-hidden rounded-pill bg-neutral-100" aria-label="Microphone level"><div className="h-full bg-primary transition-all" style={{ width: `${Math.max(4, audio.level * 100)}%` }} /></div>}
      <div className="mt-4 flex flex-col gap-3 text-body">
        <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={autoStop} onChange={e => setAutoStop(e.target.checked)} />{hi ? "बोलना खत्म होने पर अपने आप भेजें" : "Send after I finish speaking"}</label>
        <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={handsFree} onChange={e => { setHandsFree(e.target.checked); handsFreeRef.current = e.target.checked; }} />{hi ? "जवाब के बाद माइक दोबारा चालू करें, इसी बातचीत में" : "Keep the conversation going: listen again after each reply"}</label>
      </div>
      <p className="mt-3 text-caption text-neutral-500">Turn automatic sending off if you prefer longer pauses. Stop audio also turns continuous conversation off.</p>
    </Card>
    {error && <p role="alert" className="rounded-xl border border-emergency/30 p-4 text-body text-emergency">{error}</p>}
    <Card><form onSubmit={e => { e.preventDefault(); const text = typed.trim(); if (text && !busy) { setTyped(""); audio.stop(false); audio.stopPlayback(); void sendText(text); } }}>
      <label htmlFor="sage-text" className="text-body font-semibold">{hi ? "या लिखें" : "Or type"}</label>
      <textarea id="sage-text" rows={2} maxLength={1500} className="mt-2 w-full rounded-xl border border-neutral-300 bg-surface p-3 text-elder-body" value={typed} onChange={e => setTyped(e.target.value)} placeholder={hi ? "जैसे: कल शाम आठ बजे Anika को फोन करना याद दिलाना" : "e.g. Remind me tomorrow at 8 pm to call Anika"} />
      <Button className="mt-3" type="submit" disabled={busy || !typed.trim() || !preferences?.configured}>{hi ? "भेजें" : "Send"}</Button>
    </form></Card>
    <div className="space-y-3" aria-label="Conversation">
      {messages.map((line, index) => <Card key={index} className={line.role === "sage" ? "border-primary/20" : ""}><p className="text-caption font-bold text-primary">{line.role === "sage" ? (hi ? "सहायक" : "Assistant") : hi ? "आप" : "You"}</p><p className="mt-1 whitespace-pre-wrap text-elder-body text-neutral-900">{line.text}</p></Card>)}
    </div>
    {pending && <Card><p className="text-body font-semibold">{pending.label}</p><div className="mt-3 flex gap-3"><Button disabled={busy} onClick={() => void confirm(true)}>{hi ? "हाँ, करें" : "Yes, confirm"}</Button><Button variant="secondary" disabled={busy} onClick={() => void confirm(false)}>{hi ? "रद्द करें" : "Cancel"}</Button></div></Card>}
    {lastAudio.current && <Button variant="ghost" disabled={busy || audio.listening} onClick={() => { void audio.unlockPlayback(); if (lastAudio.current) void audio.play(lastAudio.current).catch(e => setError(errorText(e))); }}>{hi ? "आखिरी जवाब फिर सुनें" : "Replay last response"}</Button>}
    <Card><div className="flex items-center justify-between gap-3"><h2 className="text-card-heading">{hi ? "मेरी आवाज़ की सेटिंग" : "My voice preferences"}</h2><Button variant="secondary" disabled={busy} onClick={() => setShowSettings(v => !v)}>{showSettings ? "Close" : "Change"}</Button></div>
      {preferences && <p className="mt-2 text-body text-neutral-600">{preferences.language === "HI" ? "हिन्दी" : "English"} · {preferences.mode.replaceAll("_", " ").toLowerCase()} · {preferences.timezone}</p>}
      {showSettings && preferences && <PreferencesForm initial={preferences} onSave={savePreferences} onForget={async () => { await end(); await SageApi.clearMemory(); await load(); setShowSettings(false); }} />}
    </Card>
    {routines.length > 0 && <Card><h2 className="text-card-heading">{hi ? "दोहराए जाने वाले रिमाइंडर" : "Recurring reminders"}</h2><ul className="mt-3 space-y-3">{routines.map(r => <li className="flex items-center justify-between gap-3" key={r.id}><span className="text-body">{r.text} · {r.time} · {r.daysOfWeek.length ? r.daysOfWeek.map(d => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") : "Daily"}</span><Button variant="ghost" onClick={() => void SageApi.cancelRoutine(r.id).then(load).catch(e => setError(errorText(e)))}>Cancel</Button></li>)}</ul></Card>}
    <p className="text-body text-neutral-600">{hi ? "तुरंत मदद के लिए Help पेज पर जाएँ।" : "For urgent help, use your Help page."} <Link href="/elder/emergency" className="font-bold underline">{hi ? "Help खोलें" : "Open Help"}</Link></p>
  </div>;
}

function PreferencesForm({ initial, onSave, onForget }: { initial: SagePreferences; onSave: (p: SagePreferences) => Promise<void>; onForget: () => Promise<void> }) {
  const [p, setP] = useState(initial); const [saving, setSaving] = useState(false); const [error, setError] = useState("");
  const field = "rounded-xl border border-neutral-300 bg-surface p-3 text-body";
  return <form className="mt-4 flex flex-col gap-4" onSubmit={e => { e.preventDefault(); setSaving(true); setError(""); void onSave(p).catch(e => setError(errorText(e))).finally(() => setSaving(false)); }}>
    <label className="flex flex-col gap-2 text-body">Language<select className={field} value={p.language} onChange={e => setP({ ...p, language: e.target.value as SagePreferences["language"] })}><option value="EN">English</option><option value="HI">हिन्दी</option></select></label>
    <label className="flex flex-col gap-2 text-body">When should the assistant speak?<select className={field} value={p.mode} onChange={e => setP({ ...p, mode: e.target.value as SagePreferences["mode"] })}><option value="ON_DEMAND">Only when I ask</option><option value="SCHEDULED">Invite me for scheduled check-ins</option><option value="REMINDERS_ONLY">Reminders and practical assistance only</option></select></label>
    {p.mode === "SCHEDULED" && <label className="flex flex-col gap-2 text-body">Daily check-in time ({p.timezone})<input required type="time" className={field} value={p.checkInTimes[0] ?? ""} onChange={e => setP({ ...p, checkInTimes: [e.target.value] })} /></label>}
    <label className="flex flex-col gap-2 text-body">Speaking speed<input type="range" min="0.7" max="1.2" step="0.05" value={p.speechRate} onChange={e => setP({ ...p, speechRate: Number(e.target.value) })} /><span>{p.speechRate.toFixed(2)}×</span></label>
    <div className="grid grid-cols-2 gap-3"><label className="flex flex-col gap-2 text-body">Quiet from<input className={field} type="time" value={p.quietStart} onChange={e => setP({ ...p, quietStart: e.target.value })} /></label><label className="flex flex-col gap-2 text-body">Quiet until<input className={field} type="time" value={p.quietEnd} onChange={e => setP({ ...p, quietEnd: e.target.value })} /></label></div>
    <label className="flex items-center gap-3 text-body"><input className="h-5 w-5" type="checkbox" checked={p.memoryEnabled} onChange={e => setP({ ...p, memoryEnabled: e.target.checked })} />Remember interests only when I ask and confirm. Turning this off deletes saved companion memories.</label>
    <p className="text-caption text-neutral-500">Short conversation context is kept for up to 30 minutes and cleared when you end the conversation. Speech providers process what you say; their retention policies also apply.</p>
    {p.memories.length > 0 && <div className="text-body"><p className="font-semibold">What the assistant remembers</p><ul className="list-disc pl-5">{p.memories.map((m, i) => <li key={i}>{m}</li>)}</ul></div>}
    {error && <p role="alert" className="text-body text-emergency">{error}</p>}
    <div className="flex flex-wrap gap-3"><Button type="submit" isLoading={saving}>Save preferences</Button><Button type="button" variant="destructive" disabled={saving} onClick={() => { setSaving(true); void onForget().catch(e => setError(errorText(e))).finally(() => setSaving(false)); }}>Forget companion memories</Button></div>
  </form>;
}
