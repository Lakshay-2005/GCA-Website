"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Convert captured mono Float32 samples to bounded 16 kHz PCM WAV for Pulse. */
export function encodeWav(chunks: Float32Array[], inputRate: number): Blob {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const input = new Float32Array(length);
  let cursor = 0;
  for (const chunk of chunks) { input.set(chunk, cursor); cursor += chunk.length; }
  const size = Math.floor(length * 16000 / inputRate);
  const buffer = new ArrayBuffer(44 + size * 2); const view = new DataView(buffer);
  const write = (offset: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); };
  write(0, "RIFF"); view.setUint32(4, 36 + size * 2, true); write(8, "WAVE"); write(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, size * 2, true);
  // Average source samples in each output interval rather than simply dropping them.
  for (let i = 0; i < size; i++) {
    const start = Math.floor(i * inputRate / 16000), end = Math.min(length, Math.floor((i + 1) * inputRate / 16000));
    let sum = 0; for (let j = start; j < Math.max(start + 1, end); j++) sum += input[j] ?? 0;
    const value = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    view.setInt16(44 + i * 2, value < 0 ? value * 32768 : value * 32767, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export type VadDecision = "continue" | "end" | "nospeech";

/**
 * End-of-turn detector. The first moments after the mic opens (tap sound, the
 * browser's auto-gain settling) are used to learn the room's noise floor, not
 * counted as speech; otherwise a click plus 1.6 s of quiet ended the turn
 * before the elder had started talking.
 */
export function createVad(opts: { warmupMs?: number; minSpeechMs?: number; silenceMs?: number; noSpeechMs?: number } = {}) {
  const { warmupMs = 500, minSpeechMs = 400, silenceMs = 1200, noSpeechMs = 12000 } = opts;
  let elapsed = 0, floor = 0, floorSamples = 0, speechMs = 0, silentFor = 0;
  return {
    get speechMs() { return speechMs; },
    push(rms: number, chunkMs: number): VadDecision {
      elapsed += chunkMs;
      if (elapsed <= warmupMs) { floor = (floor * floorSamples + rms) / ++floorSamples; return "continue"; }
      // Speech must be clearly above the room; slowly track a changing room when quiet.
      const threshold = Math.max(0.02, Math.min(0.06, floor * 3));
      if (rms > threshold) { speechMs += chunkMs; silentFor = 0; }
      else { silentFor += chunkMs; floor = floor * 0.98 + Math.min(rms, threshold) * 0.02; }
      if (speechMs >= minSpeechMs && silentFor >= silenceMs) return "end";
      if (speechMs < minSpeechMs && elapsed >= noSpeechMs) return "nospeech";
      return "continue";
    },
  };
}

type Mic = { context: AudioContext; stream: MediaStream; node: AudioWorkletNode; gain: GainNode };
type Capture = { chunks: Float32Array[]; timer: ReturnType<typeof setTimeout>; onClip: (clip: Blob) => void; onNoSpeech: () => void; vad: ReturnType<typeof createVad> | null };

/**
 * Microphone + playback engine for talk mode.
 * - The mic stream stays open for the whole conversation (no re-opening delay
 *   between turns); `release()` closes it.
 * - Levels live in refs (0..1), read by the orb's animation loop, so audio
 *   frames never re-render React.
 * - Reply audio is queued sentence by sentence and scheduled gaplessly.
 */
export function useSageAudio() {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const micLevel = useRef(0);
  const mic = useRef<Mic | null>(null);
  const capture = useRef<Capture | null>(null);
  const opening = useRef<Promise<Mic> | null>(null);
  const playbackContext = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const sources = useRef<AudioBufferSourceNode[]>([]);
  const nextAt = useRef(0);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const playbackEpoch = useRef(0);
  const analyserData = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const ensurePlayback = useCallback(() => {
    if (!playbackContext.current) {
      const ctx = new AudioContext();
      const a = ctx.createAnalyser(); a.fftSize = 512; a.smoothingTimeConstant = 0.6; a.connect(ctx.destination);
      playbackContext.current = ctx; analyser.current = a; analyserData.current = new Uint8Array(new ArrayBuffer(a.fftSize));
    }
    return playbackContext.current;
  }, []);
  const unlockPlayback = useCallback(async () => { await ensurePlayback().resume(); }, [ensurePlayback]);

  /** Current output loudness 0..1 (for the orb while speaking). */
  const outputLevel = useCallback(() => {
    const a = analyser.current, d = analyserData.current; if (!a || !d || !sources.current.length) return 0;
    a.getByteTimeDomainData(d); let sum = 0; for (const v of d) { const x = (v - 128) / 128; sum += x * x; }
    return Math.min(1, Math.sqrt(sum / d.length) * 4);
  }, []);

  const stopPlayback = useCallback(() => {
    playbackEpoch.current++; chain.current = Promise.resolve();
    for (const s of sources.current) { s.onended = null; try { s.stop(); } catch { /* already stopped */ } s.disconnect(); }
    sources.current = []; nextAt.current = 0; setSpeaking(false);
  }, []);

  /** Queue one audio clip; clips play back to back in the order queued. */
  const enqueue = useCallback((blob: Blob) => {
    const epoch = playbackEpoch.current;
    const ctx = ensurePlayback();
    const decoded = blob.arrayBuffer().then(b => ctx.decodeAudioData(b)).catch(() => null);
    chain.current = chain.current.then(async () => {
      const buffer = await decoded;
      if (!buffer || epoch !== playbackEpoch.current) return;
      await ctx.resume().catch(() => {});
      const node = ctx.createBufferSource(); node.buffer = buffer; node.connect(analyser.current!);
      const at = Math.max(ctx.currentTime + 0.02, nextAt.current);
      node.start(at); nextAt.current = at + buffer.duration;
      sources.current.push(node); setSpeaking(true);
      node.onended = () => { sources.current = sources.current.filter(s => s !== node); if (!sources.current.length) setSpeaking(false); };
    });
  }, [ensurePlayback]);

  /** Resolve when everything queued so far has finished playing (or playback was stopped). */
  const whenDone = useCallback(() => {
    const epoch = playbackEpoch.current;
    return chain.current.then(() => new Promise<void>(resolve => {
      const check = () => { if (epoch !== playbackEpoch.current || !sources.current.length) resolve(); else setTimeout(check, 80); };
      check();
    }));
  }, []);

  /** Play one clip now (replacing anything playing) and call onEnded after it. */
  const play = useCallback(async (blob: Blob, onEnded?: () => void) => {
    stopPlayback(); enqueue(blob); await chain.current;
    void whenDone().then(() => onEnded?.());
  }, [enqueue, stopPlayback, whenDone]);

  const openMic = useCallback(async (): Promise<Mic> => {
    if (mic.current) return mic.current;
    opening.current ??= (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use the microphone. Please type instead.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const context = new AudioContext(); await context.resume();
      await context.audioWorklet.addModule("/sage-capture.js");
      const node = new AudioWorkletNode(context, "sage-capture");
      const gain = context.createGain(); gain.gain.value = 0;
      context.createMediaStreamSource(stream).connect(node); node.connect(gain); gain.connect(context.destination);
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const samples = event.data; let sum = 0; for (const s of samples) sum += s * s;
        const rms = Math.sqrt(sum / samples.length);
        const c = capture.current;
        micLevel.current = c ? Math.min(1, rms * 8) : 0;
        if (!c) return;
        c.chunks.push(samples);
        const decision = c.vad?.push(rms, samples.length / context.sampleRate * 1000);
        if (decision === "end") stopRef.current(true);
        else if (decision === "nospeech") { stopRef.current(false); c.onNoSpeech(); }
      };
      mic.current = { context, stream, node, gain };
      return mic.current;
    })().finally(() => { opening.current = null; });
    return opening.current;
  }, []);

  /** Finish the current utterance; the mic stays open for the next turn. */
  const stop = useCallback((send = true) => {
    const c = capture.current; capture.current = null; micLevel.current = 0; setListening(false);
    if (!c) return;
    clearTimeout(c.timer);
    if (send && c.chunks.length && mic.current) c.onClip(encodeWav(c.chunks, mic.current.context.sampleRate));
  }, []);
  const stopRef = useRef(stop); stopRef.current = stop;

  const start = useCallback(async (onClip: (clip: Blob) => void, onNoSpeech: () => void, autoStop = true) => {
    stop(false); stopPlayback();
    await openMic();
    capture.current = { chunks: [], onClip, onNoSpeech, vad: autoStop ? createVad() : null, timer: setTimeout(() => stopRef.current(true), 44000) };
    setListening(true);
  }, [openMic, stop, stopPlayback]);

  /** Close the microphone completely (end of conversation / leaving the page). */
  const release = useCallback(() => {
    stop(false);
    const m = mic.current; mic.current = null; if (!m) return;
    m.node.port.onmessage = null; m.node.disconnect(); m.gain.disconnect();
    m.stream.getTracks().forEach(t => t.stop()); void m.context.close();
  }, [stop]);

  useEffect(() => () => {
    release(); stopPlayback();
    if (playbackContext.current) void playbackContext.current.close();
    playbackContext.current = null;
  }, [release, stopPlayback]);

  return { listening, speaking, micLevel, outputLevel, start, stop, release, play, enqueue, whenDone, stopPlayback, unlockPlayback };
}
