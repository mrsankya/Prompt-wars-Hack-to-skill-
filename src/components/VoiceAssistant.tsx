import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Volume2, Mic, MicOff, Square } from 'lucide-react';

interface VoiceAssistantProps {
  textToSpeak?: string;
  onSpeechResult?: (transcript: string) => void;
  className?: string;
  autoPlay?: boolean;
}

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

export function useTextToSpeech() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSupported, setIsSupported] = useState(false);

  useEffect(() => {
    const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    setIsSupported(supported);
    return () => {
      if (supported) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speak = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;

    window.speechSynthesis.cancel();

    const cleanText = text
      .replace(/[*_#$`~]/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\\/g, '');

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.lang = 'en-US';

    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    window.speechSynthesis.speak(utterance);
  }, []);

  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
  }, []);

  return { speak, stop, isSpeaking, isSupported };
}

export function useSpeechToText(onResult: (text: string) => void) {
  const [isListening, setIsListening] = useState(false);
  const [isSupported, setIsSupported] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onResultRef = useRef(onResult);

  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as WindowWithSpeechRecognition;
    const SpeechRecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    setIsSupported(true);
    const recog = new SpeechRecognitionCtor();
    recog.continuous = false;
    recog.interimResults = true;
    recog.lang = 'en-US';

    recog.onstart = () => setIsListening(true);
    recog.onend = () => setIsListening(false);
    recog.onerror = () => setIsListening(false);

    recog.onresult = (event: SpeechRecognitionEventLike) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (event.results[0]?.isFinal) {
        onResultRef.current(transcript);
      }
    };

    recognitionRef.current = recog;

    return () => {
      try {
        recog.abort();
      } catch {
        // Ignore cleanup errors when recognition is idle
      }
      recognitionRef.current = null;
    };
  }, []);

  const startListening = useCallback(() => {
    if (recognitionRef.current && !isListening) {
      try {
        recognitionRef.current.start();
      } catch (e) {
        if (import.meta.env.DEV) {
          console.error('Speech recognition start failed', e);
        }
      }
    }
  }, [isListening]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        if (import.meta.env.DEV) {
          console.error('Speech recognition stop failed', e);
        }
      }
    }
  }, [isListening]);

  return { startListening, stopListening, isListening, isSupported };
}

export default function VoiceAssistant({
  textToSpeak,
  onSpeechResult,
  className = '',
  autoPlay = false,
}: VoiceAssistantProps) {
  const { speak, stop, isSpeaking, isSupported: ttsSupported } = useTextToSpeech();
  const { startListening, stopListening, isListening, isSupported: sttSupported } = useSpeechToText(
    (transcript) => {
      if (onSpeechResult) onSpeechResult(transcript);
    }
  );

  useEffect(() => {
    if (autoPlay && textToSpeak) {
      speak(textToSpeak);
    }
    return () => {
      stop();
    };
  }, [autoPlay, textToSpeak, speak, stop]);

  const statusAnnouncement = isListening
    ? 'Listening for voice input'
    : isSpeaking
      ? 'Reading aloud'
      : '';

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span role="status" aria-live="polite" className="sr-only">
        {statusAnnouncement}
      </span>

      {/* Text To Speech Trigger */}
      {textToSpeak && ttsSupported && (
        <button
          type="button"
          aria-pressed={isSpeaking}
          onClick={() => {
            if (isSpeaking) {
              stop();
            } else {
              speak(textToSpeak);
            }
          }}
          title={isSpeaking ? 'Stop Voice Audio' : 'Listen to Explanation'}
          className={`p-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
            isSpeaking
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse'
              : 'bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600/20 border border-indigo-500/30'
          }`}
        >
          {isSpeaking ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Stop Voice</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Read Aloud</span>
            </>
          )}
        </button>
      )}

      {/* Speech To Text Trigger */}
      {onSpeechResult && sttSupported && (
        <button
          type="button"
          aria-pressed={isListening}
          onClick={() => {
            if (isListening) {
              stopListening();
            } else {
              startListening();
            }
          }}
          title={isListening ? 'Listening... Click to stop' : 'Speak to AI Tutor'}
          className={`p-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
            isListening
              ? 'bg-rose-600 text-white border border-rose-500 animate-ping'
              : 'bg-purple-600/10 text-purple-400 hover:bg-purple-600/20 border border-purple-500/30'
          }`}
        >
          {isListening ? (
            <>
              <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Listening...</span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Voice Dictation</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
