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


export function useSageAudio() {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const sequence = useRef(0);
  const current = useRef<{ context: AudioContext; stream: MediaStream; node: AudioWorkletNode; gain: GainNode; chunks: Float32Array[]; timer: ReturnType<typeof setTimeout>; onClip: (clip: Blob) => void } | null>(null);
  const playbackContext = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const playbackEpoch = useRef(0);

  const unlockPlayback = useCallback(async () => {
    playbackContext.current ??= new AudioContext();
    await playbackContext.current.resume();
  }, []);

  const stopPlayback = useCallback(() => {
    playbackEpoch.current++;
    if (source.current) { source.current.onended = null; try { source.current.stop(); } catch { /* Already stopped. */ } source.current.disconnect(); source.current = null; }
    setSpeaking(false);
  }, []);

  const stop = useCallback((send = true) => {
    sequence.current++;
    const c = current.current; current.current = null;
    setListening(false); setLevel(0);
    if (!c) return;
    clearTimeout(c.timer); c.node.port.onmessage = null; c.node.disconnect(); c.gain.disconnect();
    c.stream.getTracks().forEach(t => t.stop()); void c.context.close();
    if (send && c.chunks.length) c.onClip(encodeWav(c.chunks, c.context.sampleRate));
  }, []);

  const start = useCallback(async (onClip: (clip: Blob) => void, onNoSpeech: () => void, autoStop = true) => {
    stop(false); stopPlayback();
    const epoch = sequence.current;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access needs HTTPS and a supported browser.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (sequence.current !== epoch) { stream.getTracks().forEach(t => t.stop()); return; }
      context = new AudioContext(); await context.resume();
      await context.audioWorklet.addModule("/sage-capture.js");
      if (sequence.current !== epoch) { stream.getTracks().forEach(t => t.stop()); await context.close(); return; }
      const node = new AudioWorkletNode(context, "sage-capture");
      const source = context.createMediaStreamSource(stream); const gain = context.createGain(); gain.gain.value = 0;
      source.connect(node); node.connect(gain); gain.connect(context.destination);
      const startedAt = performance.now(); let lastSpeechAt = startedAt; let speechMs = 0;
      const timer = setTimeout(() => stop(true), 44000);
      current.current = { context, stream, node, gain, chunks: [], timer, onClip };
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const c = current.current; if (!c || sequence.current !== epoch) return;
        const samples = event.data; c.chunks.push(samples);
        let sum = 0; for (const s of samples) sum += s * s;
        const rms = Math.sqrt(sum / samples.length); setLevel(Math.min(1, rms * 8));
        const now = performance.now();
        if (rms > 0.009) { speechMs += samples.length / c.context.sampleRate * 1000; lastSpeechAt = now; }
        if (autoStop && speechMs > 180 && now - lastSpeechAt > 1600) stop(true);
        else if (autoStop && speechMs < 180 && now - startedAt > 12000) { stop(false); onNoSpeech(); }
      };
      setListening(true);
    } catch (error) {
      stream?.getTracks().forEach(t => t.stop()); if (context && context.state !== "closed") await context.close();
      if (sequence.current === epoch) throw error;
    }
  }, [stop, stopPlayback]);

  const play = useCallback(async (blob: Blob, onEnded?: () => void) => {
    stop(false); stopPlayback();
    const epoch = playbackEpoch.current;
    await unlockPlayback();
    const context = playbackContext.current!;
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    if (epoch !== playbackEpoch.current) return;
    const node = context.createBufferSource(); node.buffer = decoded; node.connect(context.destination); source.current = node;
    node.onended = () => { stopPlayback(); onEnded?.(); };
    node.start(); setSpeaking(true);
  }, [stop, stopPlayback, unlockPlayback]);

  useEffect(() => () => { stop(false); stopPlayback(); if (playbackContext.current) void playbackContext.current.close(); playbackContext.current = null; }, [stop, stopPlayback]);
  return { listening, speaking, level, start, stop, play, stopPlayback, unlockPlayback };
}
