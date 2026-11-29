import { useState, useRef } from "react";

/**
 * Speech-to-text hook for voice dictation.
 * Uses native speech recognition APIs.
 */

export interface SpeechToTextResult {
  isAvailable: boolean;
  isListening: boolean;
  transcript: string;
  error: string | null;
  startListening: () => Promise<void>;
  stopListening: () => void;
  resetTranscript: () => void;
}

export function useSpeechToText(): SpeechToTextResult {
  // Web Speech API where available; on native `window` is undefined so the
  // hook resolves to isAvailable=false with no recognition instance.
  return useWebSpeechRecognition();
}

function useWebSpeechRecognition(): SpeechToTextResult {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const recognition = typeof window !== "undefined"
    ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    : null;

  const isAvailable = !!recognition;

  const startListening = async () => {
    if (!recognition) {
      setError("Speech recognition not supported in this browser");
      return;
    }

    try {
      const reco = new recognition();
      reco.continuous = true;
      reco.interimResults = true;
      reco.lang = "en-US";

      reco.onresult = (event: any) => {
        let interimTranscript = "";
        let finalTranscript = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0];
          if (t.isFinal) {
            finalTranscript += t.transcript;
          } else {
            interimTranscript += t.transcript;
          }
        }

        setTranscript(finalTranscript || interimTranscript);
      };

      reco.onerror = (event: any) => {
        setError(event.error);
        setIsListening(false);
      };

      reco.onend = () => {
        setIsListening(false);
      };

      reco.start();
      recognitionRef.current = reco;
      setIsListening(true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start speech recognition");
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const resetTranscript = () => {
    setTranscript("");
    setError(null);
  };

  return {
    isAvailable,
    isListening,
    transcript,
    error,
    startListening,
    stopListening,
    resetTranscript,
  };
}
