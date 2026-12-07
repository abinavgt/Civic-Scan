import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bot,
  Check,
  ChevronRight,
  FileText,
  MapPin,
  Mic,
  RotateCcw,
  SearchCheck,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { askCivicBot, getCivicBotTtsUrl, transcribeCivicBotAudio } from '../api';
import type {
  AppTab,
  CivicBotTurn,
  CivicStepKey,
  ReportCaseProgress,
} from '../types';

interface CivicBotWidgetProps {
  activeTab: AppTab;
  onNavigateTab: (tab: AppTab) => void;
  caseProgress: ReportCaseProgress;
  focusedStep: CivicStepKey | null;
  onFocusStep: (step: CivicStepKey) => void;
  onClearFocusedStep: () => void;
  externalStepPrompt: { step: CivicStepKey; nonce: number } | null;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  suggestedTab?: AppTab | null;
  suggestedStep?: CivicStepKey | null;
}

interface QuickTopic {
  id: string;
  label: string;
  question: string;
}

const TOPIC_ICONS: Record<string, typeof FileText> = {
  'fill-case': FileText,
  'check-evidence': SearchCheck,
  'photo-privacy': ShieldCheck,
  'gps-duplicates': MapPin,
  'officer-triage': Award,
};

const INITIAL_GREETING_ITEM: ChatItem = {
  id: 'civic-greeting',
  role: 'assistant',
  text: 'How can I help you?',
  suggestedTab: 'report',
  suggestedStep: 'photo',
};

const QUICK_TOPICS: QuickTopic[] = [
  {
    id: 'fill-case',
    label: 'How to fill the case',
    question: 'How do I fill and submit a new case step by step?',
  },
  {
    id: 'check-evidence',
    label: 'Where to check evidence',
    question: 'Where can I check submitted evidence, photos, and repair proof?',
  },
  {
    id: 'photo-privacy',
    label: 'Photo rules & EXIF privacy',
    question: 'What photo upload rules and EXIF privacy protections apply?',
  },
  {
    id: 'gps-duplicates',
    label: 'GPS & 100m duplicates',
    question: 'How do GPS pinning, IP location, and 100m duplicate checks work?',
  },
  {
    id: 'officer-triage',
    label: 'Officer triage & accountability',
    question: 'How do Officer Triage verification, reopening, and Accountability metrics work?',
  },
];

const STEP_LABELS: { key: CivicStepKey; num: number; shortLabel: string; guideTip: string }[] = [
  {
    key: 'photo',
    num: 1,
    shortLabel: 'Photo',
    guideTip: 'Step 1: Upload a clear JPEG, PNG, or WebP civic issue photo beside the §1 mark.',
  },
  {
    key: 'location',
    num: 2,
    shortLabel: 'Location',
    guideTip: 'Step 2: Click Use Current GPS or tap the India map and enter a nearby landmark.',
  },
  {
    key: 'voice',
    num: 3,
    shortLabel: 'Voice',
    guideTip: 'Step 3: Record a voice note or tap a language sample, then click Verify & Prepare Brief.',
  },
  {
    key: 'confirm',
    num: 4,
    shortLabel: 'Confirm',
    guideTip: 'Step 4: Click Verify & Prepare Brief, check confirm in §3, and publish your report.',
  },
];

const TAB_LABELS: Record<AppTab, string> = {
  report: 'Go to §1 Report Issue',
  feed: 'Open §2 Public Feed & Map',
  dashboard: 'Open §3 Accountability',
  triage: 'Open §4 Officer Triage',
};

interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript?: string }>>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function trimToThreeLines(text: string, maxChars = 135): string {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const cut = cleaned.slice(0, maxChars - 3).replace(/\s+\S*$/, '').replace(/[,;:\-]+$/, '');
  return `${cut || cleaned.slice(0, maxChars - 3)}...`;
}

function localFallbackAnswer(question: string, progress: ReportCaseProgress): {
  reply: string;
  suggestedTab: AppTab | null;
  suggestedStep: CivicStepKey | null;
} {
  const q = question.toLowerCase();
  const nextStep: CivicStepKey = !progress.hasPhoto
    ? 'photo'
    : !progress.hasLocation
      ? 'location'
      : !progress.hasVoiceOrNote
        ? 'voice'
        : 'confirm';

  if (q.includes('evidence') || q.includes('check') || q.includes('proof')) {
    return {
      reply:
        'Open §2 Public Feed & Map and click Details on any report to inspect photos, notes, and status history.',
      suggestedTab: 'feed',
      suggestedStep: null,
    };
  }
  if (q.includes('officer') || q.includes('triage') || q.includes('accountability')) {
    return {
      reply:
        '§4 Officer Triage uses key-locked sessions with Before-vs-After checks; §3 Accountability tracks separated metrics.',
      suggestedTab: 'triage',
      suggestedStep: null,
    };
  }
  if (q.includes('photo') || q.includes('exif') || q.includes('privacy')) {
    return {
      reply:
        'Step 1 accepts JPEG, PNG, or WebP up to 8MB, strips EXIF GPS, and blocks selfies, emojis, or unrelated scenes.',
      suggestedTab: 'report',
      suggestedStep: 'photo',
    };
  }
  if (q.includes('gps') || q.includes('location') || q.includes('duplicate')) {
    return {
      reply:
        'Click Use Current GPS for a red IP pin or click the map, then add a landmark. Duplicates within 100m are flagged.',
      suggestedTab: 'report',
      suggestedStep: 'location',
    };
  }
  return {
    reply:
      'Step 1: upload photo, Step 2: pin GPS location, Step 3: add voice/note, then verify brief and confirm to publish.',
    suggestedTab: 'report',
    suggestedStep: nextStep,
  };
}

export function CivicBotWidget({
  activeTab,
  onNavigateTab,
  caseProgress,
  focusedStep,
  onFocusStep,
  onClearFocusedStep,
  externalStepPrompt,
}: CivicBotWidgetProps) {
  const [open, setOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [recordingFallback, setRecordingFallback] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([INITIAL_GREETING_ITEM]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speechRecUnsupportedRef = useRef(false);
  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const speechDelayTimerRef = useRef<number | null>(null);
  const speechWatchdogRef = useRef<number | null>(null);

  const stopSpeaking = useCallback(() => {
    if (speechDelayTimerRef.current !== null) {
      window.clearTimeout(speechDelayTimerRef.current);
      speechDelayTimerRef.current = null;
    }
    if (speechWatchdogRef.current !== null) {
      window.clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser TTS cancellation errors
      }
    }
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
      } catch {
        // Ignore audio reset errors
      }
    }
    activeUtteranceRef.current = null;
    setIsSpeaking(false);
  }, []);

  const playServerTts = useCallback((text: string) => {
    if (typeof window === 'undefined') return;
    try {
      if (!ttsAudioRef.current) {
        ttsAudioRef.current = new Audio();
      }
      const audio = ttsAudioRef.current;
      audio.onplay = () => {
        if (mountedRef.current) setIsSpeaking(true);
      };
      audio.onended = () => {
        if (mountedRef.current) setIsSpeaking(false);
      };
      audio.onerror = () => {
        if (mountedRef.current) setIsSpeaking(false);
      };
      audio.src = getCivicBotTtsUrl(text);
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (mountedRef.current) setIsSpeaking(false);
        });
      }
    } catch {
      if (mountedRef.current) setIsSpeaking(false);
    }
  }, []);

  const speakText = useCallback(
    (rawText: string, force = false) => {
      const text = trimToThreeLines(rawText, 240);
      if (!text || (!force && !voiceEnabled)) return;
      stopSpeaking();

      const hasSynth = typeof window !== 'undefined' && 'speechSynthesis' in window;
      const voices = hasSynth ? window.speechSynthesis.getVoices?.() ?? [] : [];

      if (!hasSynth || voices.length === 0) {
        playServerTts(text);
        return;
      }

      const startSynth = () => {
        if (!mountedRef.current) return;
        try {
          window.speechSynthesis.resume?.();
          const utterance = new SpeechSynthesisUtterance(text);
          const currentVoices = window.speechSynthesis.getVoices?.() ?? voices;
          const preferred =
            currentVoices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
            currentVoices.find((v) => v.lang.toLowerCase().startsWith('en'));
          if (preferred) utterance.voice = preferred;
          utterance.rate = 1.02;
          utterance.pitch = 1.0;

          let started = false;
          activeUtteranceRef.current = utterance;

          utterance.onstart = () => {
            started = true;
            if (speechWatchdogRef.current !== null) {
              window.clearTimeout(speechWatchdogRef.current);
              speechWatchdogRef.current = null;
            }
            if (mountedRef.current) setIsSpeaking(true);
          };
          utterance.onend = () => {
            if (speechWatchdogRef.current !== null) {
              window.clearTimeout(speechWatchdogRef.current);
              speechWatchdogRef.current = null;
            }
            activeUtteranceRef.current = null;
            if (mountedRef.current) setIsSpeaking(false);
          };
          utterance.onerror = () => {
            if (speechWatchdogRef.current !== null) {
              window.clearTimeout(speechWatchdogRef.current);
              speechWatchdogRef.current = null;
            }
            activeUtteranceRef.current = null;
            if (!started && mountedRef.current) {
              playServerTts(text);
            } else if (mountedRef.current) {
              setIsSpeaking(false);
            }
          };

          window.speechSynthesis.speak(utterance);

          speechWatchdogRef.current = window.setTimeout(() => {
            if (!started && mountedRef.current) {
              try {
                window.speechSynthesis.cancel();
              } catch {
                // ignore
              }
              activeUtteranceRef.current = null;
              playServerTts(text);
            }
          }, 450);
        } catch {
          playServerTts(text);
        }
      };

      // Chrome/Edge drops new utterances if speak() runs on the exact same tick as cancel()
      speechDelayTimerRef.current = window.setTimeout(startSynth, 55);
    },
    [playServerTts, stopSpeaking, voiceEnabled],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopSpeaking();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (fallbackRecorderRef.current && fallbackRecorderRef.current.state !== 'inactive') {
        fallbackRecorderRef.current.stop();
      }
    };
  }, [stopSpeaking]);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, sending]);

  useEffect(() => {
    if (!externalStepPrompt) return;
    const stepMeta = STEP_LABELS.find((s) => s.key === externalStepPrompt.step);
    if (!stepMeta) return;
    setOpen(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `step-${externalStepPrompt.step}-${externalStepPrompt.nonce}`,
        role: 'assistant',
        text: stepMeta.guideTip,
        suggestedTab: 'report',
        suggestedStep: stepMeta.key,
      },
    ]);
    speakText(stepMeta.guideTip);
  }, [externalStepPrompt, speakText]);

  const activeAutoStep: CivicStepKey = !caseProgress.hasPhoto
    ? 'photo'
    : !caseProgress.hasLocation
      ? 'location'
      : !caseProgress.hasVoiceOrNote && !caseProgress.hasBrief
        ? 'voice'
        : 'confirm';

  const highlightedStepKey: CivicStepKey = focusedStep ?? activeAutoStep;

  const handleLauncherClick = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      speakText('How can I help you?');
    } else {
      stopSpeaking();
    }
  };

  const handleNewChat = () => {
    stopSpeaking();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
    }
    if (fallbackRecorderRef.current && fallbackRecorderRef.current.state !== 'inactive') {
      fallbackRecorderRef.current.stop();
      setRecordingFallback(false);
    }
    setInput('');
    setVoiceStatus(null);
    setSending(false);
    onClearFocusedStep();
    setMessages([{ ...INITIAL_GREETING_ITEM, id: `civic-greeting-${Date.now()}` }]);
    speakText('How can I help you?');
  };

  const submitQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    setVoiceStatus(null);
    const userItem: ChatItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: question,
    };
    const historyTurns: CivicBotTurn[] = messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userItem]);
    setInput('');
    setSending(true);

    try {
      const res = await askCivicBot({
        message: question,
        activeTab,
        caseProgress,
        history: historyTurns,
      });
      const conciseReply = trimToThreeLines(res.reply);
      const replyItem: ChatItem = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        text: conciseReply,
        suggestedTab: res.suggested_tab,
        suggestedStep: res.suggested_step,
      };
      setMessages((prev) => [...prev, replyItem]);
      speakText(conciseReply);
    } catch {
      const fb = localFallbackAnswer(question, caseProgress);
      const conciseReply = trimToThreeLines(fb.reply);
      const replyItem: ChatItem = {
        id: `bot-fb-${Date.now()}`,
        role: 'assistant',
        text: conciseReply,
        suggestedTab: fb.suggestedTab,
        suggestedStep: fb.suggestedStep,
      };
      setMessages((prev) => [...prev, replyItem]);
      speakText(conciseReply);
    } finally {
      if (mountedRef.current) setSending(false);
    }
  };

  const handleStepPillClick = (stepKey: CivicStepKey) => {
    onNavigateTab('report');
    window.setTimeout(() => onFocusStep(stepKey), 80);
    const stepMeta = STEP_LABELS.find((s) => s.key === stepKey);
    if (stepMeta) {
      setMessages((prev) => [
        ...prev,
        {
          id: `guide-${stepKey}-${Date.now()}`,
          role: 'assistant',
          text: stepMeta.guideTip,
          suggestedTab: 'report',
          suggestedStep: stepKey,
        },
      ]);
      speakText(stepMeta.guideTip);
    }
  };

  const startAudioFallbackRecording = async () => {
    setVoiceStatus(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceStatus('Microphone is unavailable here. Type your question or pick a topic.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      fallbackChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) fallbackChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecordingFallback(false);
        const blob = new Blob(fallbackChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size === 0) return;
        setVoiceStatus('Transcribing your question...');
        try {
          const text = await transcribeCivicBotAudio(blob);
          setVoiceStatus(null);
          if (text) {
            await submitQuestion(text);
          } else {
            setVoiceStatus('Could not hear speech clearly. Try again or type.');
          }
        } catch (err) {
          setVoiceStatus(err instanceof Error ? err.message : 'Voice transcription failed.');
        }
      };
      fallbackRecorderRef.current = recorder;
      setRecordingFallback(true);
      setVoiceStatus('Recording... speak your question, then click Stop.');
      recorder.start();
    } catch {
      setRecordingFallback(false);
      setVoiceStatus('Microphone blocked. Allow mic access or tap any topic.');
    }
  };

  const handleVoiceQuestionClick = () => {
    stopSpeaking();
    setVoiceStatus(null);

    if (recordingFallback && fallbackRecorderRef.current) {
      fallbackRecorderRef.current.stop();
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const RecognitionCtor = speechRecUnsupportedRef.current ? null : getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      void startAudioFallbackRecording();
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || '';
        setListening(false);
        setVoiceStatus(null);
        if (transcript) {
          void submitQuestion(transcript);
        }
      };
      recognition.onerror = (ev) => {
        setListening(false);
        if (ev.error === 'not-allowed') {
          setVoiceStatus('Microphone blocked. Allow mic permission or tap any topic.');
        } else {
          // Chromium/webview SpeechRecognition fails with network/service-not-allowed -> use Groq Whisper
          speechRecUnsupportedRef.current = true;
          void startAudioFallbackRecording();
        }
      };
      recognition.onend = () => {
        if (mountedRef.current) setListening(false);
      };
      recognitionRef.current = recognition;
      setListening(true);
      setVoiceStatus('Listening... speak your question.');
      recognition.start();
    } catch {
      setListening(false);
      speechRecUnsupportedRef.current = true;
      void startAudioFallbackRecording();
    }
  };

  const stepDoneMap: Record<CivicStepKey, boolean> = {
    photo: caseProgress.hasPhoto,
    location: caseProgress.hasLocation,
    voice: caseProgress.hasVoiceOrNote,
    confirm: caseProgress.submitted || caseProgress.hasBrief,
  };

  const activeStepNumber =
    STEP_LABELS.find((s) => s.key === highlightedStepKey)?.num ?? 1;

  return (
    <div
      id="civic-assistant-dock"
      className="fixed bottom-4 right-4 z-[1050] flex flex-col items-end gap-2.5 sm:bottom-6 sm:right-6"
    >
      {open && (
        <section
          aria-label="Civic AI Assistant"
          className="flex max-h-[82vh] w-[calc(100vw-2rem)] max-w-[395px] flex-col border-[3px] border-[#151515] bg-[#F5F2EA] text-[#151515] shadow-[6px_6px_0px_#151515]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b-[2px] border-[#151515] bg-[#151515] px-3 py-2.5 text-[#EFEADF]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center border border-[#EFEADF] bg-[#D7261E] text-[#EFEADF]">
                <Bot className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="font-mono text-xs font-bold uppercase tracking-[0.14em] truncate">
                  Civic &middot; Voice Guide
                </div>
                <div className="font-mono text-[10px] text-[#EFEADF]/75">
                  {isSpeaking ? 'Speaking response...' : 'Interactive guide'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                id="civic-new-chat-btn"
                type="button"
                onClick={handleNewChat}
                title="Clear chat and start fresh"
                className="inline-flex items-center gap-1 border border-[#EFEADF]/60 bg-transparent px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#EFEADF] hover:border-[#EFEADF] hover:bg-[#EFEADF] hover:text-[#151515]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !voiceEnabled;
                  setVoiceEnabled(next);
                  if (!next) stopSpeaking();
                }}
                aria-label={voiceEnabled ? 'Mute Civic voice' : 'Enable Civic voice'}
                title={voiceEnabled ? 'Voice enabled (click to mute)' : 'Voice muted (click to enable)'}
                className={`inline-flex items-center gap-1 border px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] transition ${
                  voiceEnabled
                    ? 'border-[#EFEADF] bg-[#EFEADF] text-[#151515]'
                    : 'border-[#EFEADF]/50 bg-transparent text-[#EFEADF]'
                }`}
              >
                {voiceEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                <span>{voiceEnabled ? 'Voice' : 'Muted'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  stopSpeaking();
                }}
                aria-label="Close Civic assistant"
                className="border border-[#EFEADF]/60 p-1 text-[#EFEADF] hover:bg-[#D7261E] hover:border-[#D7261E]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Live Step Marks Follower */}
          <div className="border-b border-[#151515] bg-[#EFEADF] px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4A463F]">
              <span>Case Step Marks (Click any step)</span>
              <span className="text-[#D7261E]">Step {activeStepNumber}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {STEP_LABELS.map((step) => {
                const done = stepDoneMap[step.key];
                const isSelectedRed = focusedStep
                  ? focusedStep === step.key
                  : !done && activeAutoStep === step.key;
                return (
                  <button
                    key={step.key}
                    id={`civic-strip-${step.key}`}
                    type="button"
                    data-civic-pill-active={isSelectedRed ? 'true' : 'false'}
                    onClick={() => handleStepPillClick(step.key)}
                    className={`flex items-center justify-center gap-1 border px-1.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] transition ${
                      isSelectedRed
                        ? 'border-[#D7261E] bg-[#D7261E] text-[#EFEADF]'
                        : done
                          ? 'border-[#151515] bg-[#151515] text-[#EFEADF]'
                          : 'border-[#151515]/40 bg-[#F5F2EA] text-[#151515] hover:border-[#D7261E]'
                    }`}
                  >
                    {done && !isSelectedRed ? (
                      <Check className="h-2.5 w-2.5 shrink-0" />
                    ) : (
                      <span>{step.num}.</span>
                    )}
                    <span className="truncate">{step.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conversation History */}
          <div
            ref={scrollRef}
            className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3"
            style={{ maxHeight: '240px' }}
          >
            {messages.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col ${
                  item.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[92%] border px-3 py-2 text-xs leading-snug ${
                    item.role === 'user'
                      ? 'border-[#151515] bg-[#151515] font-mono text-[#EFEADF]'
                      : 'border-[#151515] bg-[#EFEADF] font-body text-[#151515]'
                  }`}
                >
                  {item.role === 'assistant' && (
                    <div className="mb-1 flex items-center justify-between gap-2 border-b border-[#151515]/15 pb-1">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#D7261E]">
                        Civic
                      </span>
                      <button
                        type="button"
                        onClick={() => speakText(item.text, true)}
                        className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-[#4A463F] hover:text-[#D7261E]"
                        title="Read aloud"
                      >
                        <Volume2 className="h-3 w-3" />
                        Listen
                      </button>
                    </div>
                  )}
                  <p className={item.role === 'assistant' ? 'line-clamp-3' : undefined} title={item.text}>
                    {item.text}
                  </p>

                  {item.role === 'assistant' && (item.suggestedStep || item.suggestedTab) && (
                    <div className="mt-2 flex flex-wrap gap-1.5 pt-1">
                      {item.suggestedStep && (
                        <button
                          type="button"
                          onClick={() => {
                            onNavigateTab('report');
                            window.setTimeout(() => onFocusStep(item.suggestedStep!), 80);
                          }}
                          className="inline-flex items-center gap-1 border border-[#D7261E] bg-[#D7261E] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#EFEADF] hover:bg-[#151515] hover:border-[#151515]"
                        >
                          Show Step Mark <ChevronRight className="h-3 w-3" />
                        </button>
                      )}
                      {item.suggestedTab && item.suggestedTab !== activeTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab(item.suggestedTab!)}
                          className="inline-flex items-center gap-1 border border-[#151515] bg-[#F5F2EA] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#151515] hover:bg-[#151515] hover:text-[#EFEADF]"
                        >
                          {TAB_LABELS[item.suggestedTab]} <ChevronRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {sending && (
              <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#4A463F]">
                Civic is thinking...
              </div>
            )}
          </div>

          {/* 5 Project Quick Topics */}
          <div className="border-t border-[#151515] bg-[#EFEADF] px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4A463F]">
              <span>Ask Civic (5 Project Topics)</span>
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="text-[#D7261E] underline hover:text-[#151515]"
                >
                  Clear Chat
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TOPICS.map((topic) => {
                const TopicIcon = TOPIC_ICONS[topic.id] || FileText;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    disabled={sending}
                    onClick={() => void submitQuestion(topic.question)}
                    className="np-symbol-tile py-1 px-2 text-[10px]"
                  >
                    <TopicIcon className="np-symbol-icon h-3 w-3 shrink-0" />
                    <span>{topic.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Voice Status + Input Row */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(input);
            }}
            className="border-t border-[#151515] bg-[#F5F2EA] p-2.5"
          >
            {voiceStatus && (
              <div className="mb-2 border border-[#D7261E] bg-[#EFEADF] px-2 py-1 font-mono text-[10px] text-[#D7261E]">
                {voiceStatus}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleVoiceQuestionClick}
                title={
                  listening || recordingFallback
                    ? 'Stop voice question'
                    : 'Ask Civic by voice'
                }
                aria-label={
                  listening || recordingFallback
                    ? 'Stop voice input'
                    : 'Ask Civic using voice'
                }
                className={`inline-flex shrink-0 items-center justify-center gap-1 border px-2.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] transition ${
                  listening || recordingFallback
                    ? 'border-[#D7261E] bg-[#D7261E] text-[#EFEADF]'
                    : 'border-[#151515] bg-[#EFEADF] text-[#151515] hover:bg-[#151515] hover:text-[#EFEADF]'
                }`}
              >
                {listening || recordingFallback ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    <span>Speak</span>
                  </>
                )}
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Civic anything..."
                aria-label="Ask Civic a question"
                className="np-input min-w-0 flex-1 px-2.5 py-1.5 text-xs"
              />
              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  title="Stop speaking"
                  className="border border-[#D7261E] bg-[#EFEADF] px-2 py-2 font-mono text-[10px] font-bold uppercase text-[#D7261E]"
                >
                  Stop
                </button>
              )}
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send question to Civic"
                className="np-btn np-btn-active shrink-0 px-2.5 py-2"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Sticky Right-Corner Launcher Button */}
      <button
        id="civic-bot-launcher"
        type="button"
        onClick={handleLauncherClick}
        aria-expanded={open}
        aria-label="Open Civic AI assistant"
        className={`flex items-center gap-2.5 border-[2px] border-[#151515] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-[0.14em] shadow-[4px_4px_0px_#151515] transition hover:-translate-y-0.5 ${
          open
            ? 'bg-[#D7261E] text-[#EFEADF]'
            : 'bg-[#151515] text-[#EFEADF] hover:bg-[#D7261E]'
        }`}
      >
        <span className="relative flex h-6 w-6 items-center justify-center border border-[#EFEADF]/70 bg-[#EFEADF] text-[#151515]">
          <Bot className="h-3.5 w-3.5" />
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-[#151515] bg-[#D7261E]"
          />
        </span>
        <span className="flex flex-col items-start leading-tight">
          <span>Civic</span>
          <span className="text-[9px] font-normal tracking-[0.12em] text-[#EFEADF]/80">
            {open ? 'How can I help you?' : `Ask & Step Guide · #${activeStepNumber}`}
          </span>
        </span>
      </button>
    </div>
  );
}
