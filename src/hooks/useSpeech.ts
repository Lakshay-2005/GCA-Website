"use client";

import { useCallback, useRef, useState } from "react";
import type { VoiceLanguage } from "@/types/api";

const LANGUAGE_TAG: Record<VoiceLanguage, string> = { EN: "en-US", HI: "hi-IN" };

/**
 * Thin wrapper over the browser's built-in Web Speech API for speech-to-text
 * input and text-to-speech output (docs/15 §6, §15). This is a UI-layer
 * concern only — intent classification and all business logic happen on the
 * backend through the pluggable VoiceProvider interface, so this hook can be
 * swapped for a different capture mechanism without touching the backend.
 */
export function useSpeechRecognition(language: VoiceLanguage) {
  const [isListening, setIsListening] = useState(false);
  const [isSupported] = useState(
    () => typeof window !== "undefined" && Boolean((window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition),
  );
  const recognitionRef = useRef<unknown>(null);

  const listen = useCallback(
    (onResult: (text: string) => void, onError: () => void) => {
      if (!isSupported) {
        onError();
        return;
      }
      const SpeechRecognitionCtor =
        (window as unknown as { SpeechRecognition?: new () => any }).SpeechRecognition ??
        (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
      if (!SpeechRecognitionCtor) {
        onError();
        return;
      }

      const recognition = new SpeechRecognitionCtor();
      recognition.lang = LANGUAGE_TAG[language];
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: any) => {
        const text = event.results?.[0]?.[0]?.transcript ?? "";
        onResult(text);
      };
      recognition.onerror = () => onError();
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    },
    [isSupported, language],
  );

  const stop = useCallback(() => {
    (recognitionRef.current as { stop?: () => void } | null)?.stop?.();
    setIsListening(false);
  }, []);

  return { isSupported, isListening, listen, stop };
}

export function useSpeechSynthesis() {
  const speak = useCallback((text: string, language: VoiceLanguage) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = LANGUAGE_TAG[language];
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, []);

  return { speak };
}
