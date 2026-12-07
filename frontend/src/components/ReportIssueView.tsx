import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Construction,
  Copy,
  Cpu,
  Crosshair,
  Droplets,
  ExternalLink,
  Loader2,
  MapPin,
  Mic,
  RotateCcw,
  ShieldAlert,
  ShieldOff,
  Sparkles,
  Square,
  Trash2,
  Waves,
  Zap,
} from 'lucide-react';
import { ApiError, analyzeEvidence, createComplaint, getClientIp, validateImage } from '../api';
import {
  CATEGORY_LABELS,
  LANGUAGE_LABELS,
  type AnalyzeResponse,
  type Category,
  type CivicStepKey,
  type ImageValidationResult,
  type ReportCaseProgress,
  type Ticket,
} from '../types';
import { SampleBadge, SeverityBadge } from './Badges';
import { LeafletMap } from './LeafletMap';
import { isPointInIndia } from '../utils/indiaGeo';

const INVALID_CIVIC_IMAGE_MSG =
  "This photo doesn't show a civic issue. Please upload a clear photo of the problem, such as garbage, drainage, a fallen tree, a damaged pole or a cracked road.";

type SampleLang = 'kn' | 'hi' | 'ta' | 'en';

const SAMPLE_LANGUAGES: { code: SampleLang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ta', label: 'Tamil' },
  { code: 'kn', label: 'Kannada' },
];

const CATEGORY_SAMPLE_NOTES: Record<string, Record<SampleLang, string>> = {
  POTHOLE: {
    kn: 'ರಸ್ತೆಯಲ್ಲಿ ದೊಡ್ಡ ಗುಂಡಿ ಇದೆ, ವಾಹನಗಳಿಗೆ ತೊಂದರೆಯಾಗುತ್ತಿದೆ',
    hi: 'सड़क पर बड़ा गड्ढा है और पानी भर गया है',
    ta: 'சாலையில் பெரிய பள்ளம் உள்ளது, உடனே சரி செய்யவும்',
    en: 'Deep pothole near main junction causing traffic slowdown',
  },
  GARBAGE: {
    kn: 'ರಸ್ತೆ ಬದಿಯಲ್ಲಿ ಕಸದ ರಾಶಿ ತುಂಬಿ ದುರ್ವಾಸನೆ ಬರುತ್ತಿದೆ',
    hi: 'सड़क किनारे कचरे का ढेर जमा है और बदबू आ रही है',
    ta: 'சாலையோரம் குப்பை குவிந்து சுகாதாரக் கேடு ஏற்பட்டுள்ளது',
    en: 'Overflowing roadside garbage pile needing urgent clearance',
  },
  WATER_LEAK: {
    kn: 'ಕುಡಿಯುವ ನೀರಿನ ಪೈಪ್ ಒಡೆದು ರಸ್ತೆಗೆ ನೀರು ಹರಿಯುತ್ತಿದೆ',
    hi: 'पानी की पाइपलाइन फट गई है और सड़क पर पानी बह रहा है',
    ta: 'குடிநீர் குழாய் உடைந்து சாலையில் தண்ணீர் வீணாகிறது',
    en: 'Burst water pipe leaking clean water onto the street',
  },
  STREETLIGHT: {
    kn: 'ಬೀದಿ ದೀಪಗಳು ಕಾರ್ಯನಿರ್ವಹಿಸುತ್ತಿಲ್ಲ, ರಾತ್ರಿ ಕತ್ತಲೆಯಾಗಿದೆ',
    hi: 'स्ट्रीट लाइट खराब है और रात में सड़क पर अंधेरा रहता है',
    ta: 'தெருவிளக்கு எரியாததால் இரவில் சாலையில் இருட்டாக உள்ளது',
    en: 'Broken streetlights leaving the pedestrian stretch dark at night',
  },
  DRAINAGE: {
    kn: 'ಚರಂಡಿ ಕಟ್ಟಿಕೊಂಡು ರಸ್ತೆಯಲ್ಲಿ ಕೊಳಚೆ ನೀರು ನಿಂತಿದೆ',
    hi: 'नाली जाम होने से सड़क पर गंदा पानी भर गया है',
    ta: 'வடிகால் அடைப்பால் சாலையில் கழிவுநீர் தேங்கியுள்ளது',
    en: 'Blocked stormwater drain causing sewage/waterlogging on the road',
  },
  OTHER_CIVIC: {
    kn: 'ಮರದ ಕೊಂಬೆ ಮತ್ತು ಒಡೆದ ಕಾಂಕ್ರೀಟ್ ಪಾದಚಾರಿ ಮಾರ್ಗವನ್ನು ತಡೆದಿದೆ',
    hi: 'टूटी हुई कंक्रीट स्लैब और गिरी हुई पेड़ की टहनी फुटपाथ को रोक रही है',
    ta: 'விழுந்த மரக்கிளை மற்றும் உடைந்த கான்கிரீட் நடைபாதையை மறித்துள்ளது',
    en: 'Fallen tree branch and broken concrete slab blocking pedestrian footpath',
  },
  DEFAULT: {
    kn: 'ಸಾರ್ವಜನಿಕ ಸ್ಥಳದಲ್ಲಿ ನಾಗರಿಕ ಸಮಸ್ಯೆ ಕಂಡುಬಂದಿದೆ, ದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ',
    hi: 'सार्वजनिक स्थान पर नागरिक समस्या है, कृपया शीघ्र जांच करें',
    ta: 'பொது இடத்தில் குடிமைப் பிரச்சனை உள்ளது, விரைந்து சரி செய்யவும்',
    en: 'Civic infrastructure issue observed at this public location, please inspect',
  },
};

const LANGUAGE_NAMES: Record<string, string> = {
  kn: 'Kannada',
  hi: 'Hindi',
  ta: 'Tamil',
  en: 'English',
  other: 'Other',
};

const MAX_RECORDING_SECONDS = 30;
const PREFERRED_AUDIO_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
];

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.min(MAX_RECORDING_SECONDS, seconds));
  return `0:${String(s).padStart(2, '0')}`;
}

const HINT_CATEGORIES: Category[] = [
  'POTHOLE',
  'GARBAGE',
  'WATER_LEAK',
  'STREETLIGHT',
  'DRAINAGE',
  'OTHER_CIVIC',
];

interface CivicStepMarkProps {
  id: string;
  stepNumber: 1 | 2 | 3 | 4;
  title: string;
  done: boolean;
  active: boolean;
  focused?: boolean;
  onClick?: () => void;
}

function CivicStepMark({ id, stepNumber, title, done, active, focused = false, onClick }: CivicStepMarkProps) {
  const isRed = focused || (!done && active);
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      data-civic-step-state={isRed ? 'active' : done ? 'done' : 'queued'}
      title={done ? `Civic Mark: Step ${stepNumber} complete` : `Civic Guide: Step ${stepNumber} — ${title}`}
      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition ${
        isRed
          ? 'border-[#D7261E] bg-[#D7261E] text-[#EFEADF] shadow-[2px_2px_0px_#151515]'
          : done
            ? 'border-[#151515] bg-[#151515] text-[#EFEADF]'
            : 'border-[#4A463F]/60 bg-[#EFEADF] text-[#4A463F]'
      }`}
    >
      {done && !focused ? (
        <Check className="h-3 w-3 shrink-0" />
      ) : (
        <span
          className={`inline-block h-2 w-2 shrink-0 rounded-full ${
            isRed ? 'animate-pulse bg-[#EFEADF]' : 'bg-[#D7261E]/70'
          }`}
        />
      )}
      <span>
        Civic #{stepNumber}: {focused ? `${title} (Selected)` : done ? 'Done' : active ? `${title} (Next)` : title}
      </span>
    </button>
  );
}

interface ReportIssueViewProps {
  onSubmitted: (ticket: Ticket) => void;
  onNavigateFeed: () => void;
  onProgressChange?: (progress: ReportCaseProgress) => void;
  highlightedStep?: CivicStepKey | null;
  onAskCivicStep?: (step: CivicStepKey) => void;
}

export function ReportIssueView({
  onSubmitted,
  onNavigateFeed,
  onProgressChange,
  highlightedStep,
  onAskCivicStep,
}: ReportIssueViewProps) {
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [citizenText, setCitizenText] = useState('');
  const [categoryHint, setCategoryHint] = useState<string>('');
  const [activeSampleCategory, setActiveSampleCategory] = useState<Category | ''>('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [locationSource, setLocationSource] = useState<'GPS' | 'MAP_PIN' | 'SAMPLE_PRESET' | null>(
    null,
  );
  const [readableAddress, setReadableAddress] = useState('');
  const [sampleLocationLabel, setSampleLocationLabel] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsIp, setGpsIp] = useState<string | null>(null);

  const [validatingImage, setValidatingImage] = useState(false);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [imageValidation, setImageValidation] = useState<ImageValidationResult | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalyzeResponse | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [receipt, setReceipt] = useState<Ticket | null>(null);
  const [copied, setCopied] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const analyzingRef = useRef(false);
  const submittingRef = useRef(false);
  const previewUrlRef = useRef<string | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const validationSeqRef = useRef(0);

  const replaceAudioUrl = (nextUrl: string | null) => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    audioUrlRef.current = nextUrl;
    setAudioUrl(nextUrl);
  };

  const replacePhotoPreview = (nextUrl: string | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    setPhotoPreview(nextUrl);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, []);

  const startRecording = async () => {
    setMicError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Voice recording is not supported in this browser. You can type your note instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? PREFERRED_AUDIO_MIMES.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const mime = recorder.mimeType || supportedMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        if (blob.size > 0) {
          setAudioBlob(blob);
          replaceAudioUrl(URL.createObjectURL(blob));
        }
        setIsRecording(false);
      };
      mediaRecorderRef.current = recorder;
      setAudioBlob(null);
      replaceAudioUrl(null);
      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start();
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => {
          const next = s + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
              mediaRecorderRef.current.stop();
            }
            return MAX_RECORDING_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      setIsRecording(false);
      setMicError(
        err instanceof Error
          ? `Microphone unavailable (${err.message}). Type your note below instead.`
          : 'Microphone permission denied. Type your note below instead.',
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const clearAudio = () => {
    setAudioBlob(null);
    replaceAudioUrl(null);
    setRecordingSeconds(0);
    setMicError(null);
  };

  const resetPhoto = () => {
    validationSeqRef.current += 1;
    setValidatingImage(false);
    setPhotoFile(null);
    replacePhotoPreview(null);
    setImageValidation(null);
    setImageError(null);
    setAnalysisResult(null);
    setConfirmed(false);
    setActiveSampleCategory('');
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const validateAndAcceptPhoto = async (file: File): Promise<boolean> => {
    const seq = ++validationSeqRef.current;
    setError(null);
    setImageError(null);
    setImageValidation(null);
    setAnalysisResult(null);
    setConfirmed(false);
    setReceipt(null);
    setPhotoFile(null);
    replacePhotoPreview(null);
    setValidatingImage(true);

    try {
      const res = await validateImage(file);
      if (seq !== validationSeqRef.current) return false;
      if (!res.is_civic_issue || res.confidence < 0.55 || !res.category || res.category === 'NOT_CIVIC') {
        setPhotoFile(null);
        replacePhotoPreview(null);
        setImageValidation(null);
        setActiveSampleCategory('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        setImageError(INVALID_CIVIC_IMAGE_MSG);
        return false;
      }
      setPhotoFile(file);
      replacePhotoPreview(URL.createObjectURL(file));
      setImageValidation(res);
      return true;
    } catch (err) {
      if (seq !== validationSeqRef.current) return false;
      setPhotoFile(null);
      replacePhotoPreview(null);
      setImageValidation(null);
      setActiveSampleCategory('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      const retryReason =
        err instanceof ApiError && err.message
          ? err.status === 400
            ? err.message
            : `${err.message} Please retry uploading your photo.`
          : 'Image verification check failed or timed out. Please retry uploading your photo.';
      setImageError(retryReason);
      return false;
    } finally {
      if (seq === validationSeqRef.current) {
        setValidatingImage(false);
      }
    }
  };

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setActiveSampleCategory('');
    if (!file) {
      resetPhoto();
      return;
    }
    void validateAndAcceptPhoto(file);
  };

  const loadSampleFieldCase = async (sample: {
    url: string;
    filename: string;
    note: string;
    category?: Category | '';
    lat?: number;
    lng?: number;
    address?: string;
    sampleLabel?: string;
  }) => {
    setError(null);
    setImageError(null);
    setAnalysisResult(null);
    setConfirmed(false);
    setReceipt(null);
    try {
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error('Failed to load sample image');
      const blob = await res.blob();
      const file = new File([blob], sample.filename, { type: blob.type || 'image/jpeg' });
      setCitizenText(sample.note);
      setActiveSampleCategory(sample.category || '');
      if (sample.lat !== undefined && sample.lng !== undefined) {
        setLat(sample.lat);
        setLng(sample.lng);
        setLocationSource('SAMPLE_PRESET');
        setSampleLocationLabel(sample.sampleLabel || null);
        setGpsStatus(null);
        setGpsIp(null);
      }
      if (sample.address) setReadableAddress(sample.address);
      await validateAndAcceptPhoto(file);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not load sample photo. Please retry.');
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation not supported by this browser.');
      return;
    }
    setGpsStatus('Acquiring GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        setLat(nextLat);
        setLng(nextLng);
        setLocationSource('GPS');
        setSampleLocationLabel(null);
        setGpsIp('Resolving...');
        setGpsStatus(`GPS locked (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`);
        void getClientIp()
          .then((ip) => {
            setGpsIp(ip);
            setGpsStatus(
              `GPS locked (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)}) · IP: ${ip}`,
            );
          })
          .catch(() => {
            setGpsIp('127.0.0.1');
          });
      },
      (err) => {
        setGpsStatus(`GPS error: ${err.message}. Click the map to drop a pin instead.`);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleMapPick = (pickedLat: number, pickedLng: number) => {
    setLat(pickedLat);
    setLng(pickedLng);
    setLocationSource('MAP_PIN');
    setSampleLocationLabel(null);
    setGpsStatus(null);
    setGpsIp(null);
  };

  const buildAnalyzeFormData = (activePhoto: File, activeLat: number, activeLng: number): FormData => {
    const formData = new FormData();
    formData.append('photo', activePhoto);
    if (audioBlob) {
      const ext = audioBlob.type.includes('mp4')
        ? 'm4a'
        : audioBlob.type.includes('ogg')
          ? 'ogg'
          : audioBlob.type.includes('wav')
            ? 'wav'
            : 'webm';
      formData.append('audio', audioBlob, `voice-note.${ext}`);
    }
    if (citizenText.trim()) formData.append('citizen_text', citizenText.trim());
    if (categoryHint) formData.append('category_hint', categoryHint);
    formData.append('lat', String(activeLat));
    formData.append('lng', String(activeLng));
    if (readableAddress.trim()) formData.append('readable_address', readableAddress.trim());
    return formData;
  };

  const isSubmittableAnalysis = (res: AnalyzeResponse): boolean =>
    Boolean(
      res.analysis.can_submit &&
        res.analysis.is_civic_issue &&
        res.analysis.image_quality_ok &&
        res.analysis.confidence >= 0.55 &&
        res.analysis.review_status !== 'NOT_CIVIC' &&
        res.analysis.review_status !== 'RETAKE_PHOTO' &&
        res.analysis.review_status !== 'MANUAL_REVIEW',
    );

  const handleAnalyze = async () => {
    if (analyzingRef.current) return;
    if (!photoFile) {
      setError('Please upload or capture a photo first.');
      return;
    }
    if (lat === null || lng === null || !locationSource) {
      setError('Please acquire GPS or click on the map to pin the issue location.');
      return;
    }
    analyzingRef.current = true;
    setError(null);
    setAnalyzing(true);
    setAnalysisResult(null);
    setConfirmed(false);
    try {
      const res = await analyzeEvidence(buildAnalyzeFormData(photoFile, lat, lng));
      if (!isSubmittableAnalysis(res)) {
        resetPhoto();
        setImageError(INVALID_CIVIC_IMAGE_MSG);
        return;
      }
      setAnalysisResult(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Please retry.`
          : 'Verification failed or timed out. Please retry.',
      );
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const handleSubmit = async () => {
    if (submittingRef.current || !analysisResult || !confirmed) return;
    if (lat === null || lng === null || !locationSource) {
      setError('Please select a location via GPS or map pin before submitting.');
      return;
    }
    if (!readableAddress.trim()) {
      setError('Please provide a human-readable landmark or street address.');
      return;
    }
    submittingRef.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        confirmed: true,
        lat,
        lng,
        location_source: locationSource,
        readable_address: readableAddress.trim(),
      };
      let ticket: Ticket;
      try {
        ticket = await createComplaint({
          session_id: analysisResult.session_id,
          ...payload,
        });
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 410) && photoFile) {
          // Transparently refresh an expired/missing analysis session using the current photo & location
          const refreshed = await analyzeEvidence(buildAnalyzeFormData(photoFile, lat, lng));
          if (!isSubmittableAnalysis(refreshed)) {
            resetPhoto();
            setImageError(INVALID_CIVIC_IMAGE_MSG);
            return;
          }
          setAnalysisResult(refreshed);
          ticket = await createComplaint({
            session_id: refreshed.session_id,
            ...payload,
          });
        } else {
          throw err;
        }
      }
      setReceipt(ticket);
      onSubmitted(ticket);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        setAnalysisResult(null);
        setConfirmed(false);
        setError('Analysis session expired — please click Verify & Prepare Brief again.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to submit complaint.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const copyTicketId = async (ticketId: string) => {
    await navigator.clipboard.writeText(ticketId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const analysis = analysisResult?.analysis;
  const blockedRetakeOrNotCivic =
    analysis && (analysis.review_status === 'RETAKE_PHOTO' || analysis.review_status === 'NOT_CIVIC');
  const blockedManualReview = analysis && analysis.review_status === 'MANUAL_REVIEW';
  const canProceedSubmit =
    analysis &&
    analysis.can_submit &&
    (analysis.review_status === 'OK' || analysis.review_status === 'CONFIRM');

  const hasSelectedLocation = lat !== null && lng !== null && locationSource !== null;
  const hasVoiceOrNote = Boolean(audioBlob || citizenText.trim());
  const outsideIndiaBounds =
    lat !== null &&
    lng !== null &&
    !isPointInIndia(lat, lng);
  const step1Ready = Boolean(photoFile && !validatingImage && !imageError);
  const step2Ready = Boolean(hasSelectedLocation && readableAddress.trim());
  const step3Ready = Boolean(analysis);

  const civicActiveStep: CivicStepKey = !step1Ready
    ? 'photo'
    : !hasSelectedLocation
      ? 'location'
      : !hasVoiceOrNote && !analysis
        ? 'voice'
        : 'confirm';

  useEffect(() => {
    onProgressChange?.({
      hasPhoto: step1Ready,
      hasLocation: hasSelectedLocation,
      hasVoiceOrNote,
      hasBrief: Boolean(analysisResult?.analysis),
      submitted: Boolean(receipt),
    });
  }, [step1Ready, hasSelectedLocation, hasVoiceOrNote, analysisResult, receipt, onProgressChange]);

  useEffect(() => {
    if (!highlightedStep || receipt) return;
    const targetId =
      highlightedStep === 'confirm'
        ? analysisResult
          ? 'civic-step-confirm-section'
          : 'civic-step-verify-wrap'
        : {
            photo: 'civic-step-photo-section',
            location: 'civic-step-location-section',
            voice: 'civic-step-voice-section',
          }[highlightedStep];
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedStep, analysisResult, receipt]);

  if (receipt) {
    return (
      <div className="np-panel mx-auto max-w-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#151515] pb-4">
          <div className="flex items-center gap-4">
            <span className="np-avatar h-11 w-11 text-base">CS</span>
            <div>
              <div className="font-mono-label text-[#D7261E]">OFFICIAL DISPATCH RECEIPT</div>
              <h2 className="font-headline mt-1 text-2xl uppercase text-[#151515]">
                Report Recorded
              </h2>
              <p className="font-body text-sm text-[#4A463F]">
                Submission recorded in CivicScan public ledger.
              </p>
            </div>
          </div>
          <SampleBadge isSample={receipt.is_sample} />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border border-[#151515] bg-[#EFEADF] p-4">
          <div>
            <div className="font-mono-label text-[#4A463F]">Ticket ID</div>
            <div className="mt-1 font-mono text-xl font-bold tracking-wider text-[#151515]">
              {receipt.ticket_id}
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyTicketId(receipt.ticket_id)}
            className="np-btn"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#D7261E]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy ID'}
          </button>
        </div>

        <dl className="mt-5 grid grid-cols-1 border-t border-b border-[#151515] sm:grid-cols-2 sm:divide-x sm:divide-[#151515]">
          <div className="border-b border-[#151515] p-3.5">
            <dt className="font-mono-label text-[#4A463F]">Category &amp; Severity</dt>
            <dd className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs font-semibold text-[#151515]">
              <span>{CATEGORY_LABELS[receipt.category]}</span>
              <SeverityBadge severity={receipt.severity} />
            </dd>
          </div>
          <div className="border-b border-[#151515] p-3.5">
            <dt className="font-mono-label text-[#4A463F]">Department &amp; Ward</dt>
            <dd className="mt-1.5 font-mono text-xs font-semibold text-[#151515]">
              {receipt.department} &bull; Ward: {receipt.ward}
            </dd>
          </div>
          <div className="p-3.5 sm:col-span-2">
            <dt className="font-mono-label text-[#4A463F]">
              Location ({receipt.location_source})
            </dt>
            <dd className="mt-1.5 font-mono text-xs font-semibold text-[#151515]">
              {receipt.readable_address} ({receipt.lat.toFixed(5)}, {receipt.lng.toFixed(5)})
            </dd>
          </div>
        </dl>

        {receipt.duplicate_flag && (
          <div className="mt-4 border border-[#D7261E] bg-[#EFEADF] p-3.5">
            <div className="np-annotation">
              Possible duplicate of {receipt.possible_duplicate_ids.join(', ')} — recorded
              separately for transparency, never merged!
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={onNavigateFeed} className="np-btn np-btn-active">
            <ExternalLink className="h-3.5 w-3.5" />
            View in Public Feed
          </button>
          <button
            type="button"
            onClick={() => {
              setReceipt(null);
              resetPhoto();
              clearAudio();
              setCitizenText('');
              setCategoryHint('');
            }}
            className="np-btn"
          >
            Report Another Issue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* §1–§3 Numbered Filing Steps (interactive jump) */}
      <ol className="grid grid-cols-1 border-t-[3px] border-b-[3px] border-[#151515] bg-[#F5F2EA] sm:grid-cols-3 sm:divide-x sm:divide-[#151515]">
        <li
          className={`border-b border-[#151515] sm:border-b-0 ${
            step1Ready ? 'bg-[#151515] text-[#EFEADF]' : 'text-[#151515]'
          }`}
        >
          <button
            type="button"
            onClick={() => onAskCivicStep?.('photo')}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#D7261E] hover:text-[#EFEADF]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`font-mono text-xs font-bold tracking-[0.15em] ${
                  step1Ready ? 'text-[#EFEADF]' : 'text-[#D7261E]'
                }`}
              >
                §1
              </span>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] truncate">
                Evidence Photo
              </span>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.15em]">
              {step1Ready ? 'READY' : 'PENDING'}
            </span>
          </button>
        </li>
        <li
          className={`border-b border-[#151515] sm:border-b-0 ${
            step2Ready ? 'bg-[#151515] text-[#EFEADF]' : 'text-[#151515]'
          }`}
        >
          <button
            type="button"
            onClick={() => onAskCivicStep?.('location')}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#D7261E] hover:text-[#EFEADF]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`font-mono text-xs font-bold tracking-[0.15em] ${
                  step2Ready ? 'text-[#EFEADF]' : 'text-[#D7261E]'
                }`}
              >
                §2
              </span>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] truncate">
                Geo-Pin Location
              </span>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.15em]">
              {step2Ready ? 'READY' : 'PENDING'}
            </span>
          </button>
        </li>
        <li
          className={`${
            step3Ready ? 'bg-[#151515] text-[#EFEADF]' : 'text-[#151515]'
          }`}
        >
          <button
            type="button"
            onClick={() => onAskCivicStep?.('confirm')}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#D7261E] hover:text-[#EFEADF]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`font-mono text-xs font-bold tracking-[0.15em] ${
                  step3Ready ? 'text-[#EFEADF]' : 'text-[#D7261E]'
                }`}
              >
                §3
              </span>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] truncate">
                Authentic &amp; Confirm
              </span>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.15em]">
              {step3Ready ? 'READY' : 'PENDING'}
            </span>
          </button>
        </li>
      </ol>

      {/* Full-Width Newspaper Intake Sheet */}
      <div className="border-t-[3px] border-b-[3px] border-l border-r border-[#151515] bg-[#F5F2EA] p-5 sm:p-6 space-y-6">
        {/* (a) Photo Evidence */}
        <section
          id="civic-step-photo-section"
          className={
            highlightedStep === 'photo'
              ? 'border-2 border-[#D7261E] bg-[#D7261E]/[0.05] p-3 transition'
              : 'transition'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#151515] pb-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-headline text-xl uppercase text-[#151515]">
                §1. Upload Photo Evidence
              </h3>
              <CivicStepMark
                id="civic-mark-photo"
                stepNumber={1}
                title="Upload Photo"
                done={step1Ready}
                active={civicActiveStep === 'photo'}
                focused={highlightedStep === 'photo'}
                onClick={() => onAskCivicStep?.('photo')}
              />
            </div>
            <span className="font-mono-label text-[#4A463F]">JPEG / PNG / WebP &le; 8MB</span>
          </div>

          {validatingImage ? (
            <div className="mt-3 flex flex-col items-center justify-center border border-dashed border-[#151515] bg-[#EFEADF] px-4 py-7 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#D7261E]" />
              <span className="mt-2 font-mono text-xs font-semibold uppercase tracking-[0.15em] text-[#151515]">
                Verifying photo with Groq Vision...
              </span>
              <span className="mt-1 font-mono text-[11px] text-[#4A463F]">
                Checking for a real urban civic issue before accepting upload
              </span>
            </div>
          ) : !photoPreview ? (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingPhoto(true);
              }}
              onDragLeave={() => setIsDraggingPhoto(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingPhoto(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void validateAndAcceptPhoto(dropped);
              }}
              className={`mt-3 flex cursor-pointer flex-col items-center justify-center border border-dashed px-4 py-7 text-center transition ${
                isDraggingPhoto
                  ? 'border-2 border-[#D7261E] bg-[#151515] text-[#EFEADF]'
                  : 'border-[#151515] bg-[#EFEADF] hover:bg-[#151515] hover:text-[#EFEADF]'
              }`}
            >
              <Camera className="h-6 w-6" />
              <span className="mt-2 font-mono text-xs font-semibold uppercase tracking-[0.15em]">
                {isDraggingPhoto
                  ? 'Drop urban issue photo to verify'
                  : 'Tap, drag & drop, or choose urban issue photo'}
              </span>
              <span className="mt-1 font-mono text-[11px] opacity-80">
                Accepted: drainage, fallen tree, pollution, garbage, electric poles, cracked roads &amp; hazards (emojis &amp; unrelated photos are rejected)
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handlePhotoChange}
                className="hidden"
              />
            </label>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="border border-[#151515] bg-[#EFEADF] p-1">
                <img
                  src={photoPreview}
                  alt="Uploaded civic issue preview"
                  className="max-h-64 w-full object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#4A463F]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="truncate">{photoFile?.name}</span>
                  {imageValidation && (
                    <span className="inline-flex items-center gap-1 border border-[#151515] bg-[#151515] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#EFEADF]">
                      <CheckCircle2 className="h-3 w-3" />
                      Verified: {imageValidation.category || 'CIVIC'} ({Math.round(imageValidation.confidence * 100)}%)
                    </span>
                  )}
                </div>
                <button type="button" onClick={resetPhoto} className="np-btn py-1 px-2.5">
                  <RotateCcw className="h-3 w-3" />
                  Change Photo
                </button>
              </div>
            </div>
          )}

          {imageError && (
            <div
              role="alert"
              className="mt-3 border-2 border-[#D7261E] bg-[#EFEADF] p-3 font-mono text-xs font-semibold text-[#D7261E]"
            >
              {imageError}
            </div>
          )}

          {/* Sample Field Cases Strip */}
          <div className="mt-4 border-t border-b border-[#151515] bg-[#EFEADF] px-3 py-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-label text-[#4A463F]">Sample Field Cases</span>
              <span className="np-annotation">One-click test dispatches!</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/pothole-before.jpg',
                    filename: 'pothole-before.jpg',
                    note: 'Deep waterlogged cracked road pothole near DN Nagar Metro slowing two-wheeler traffic',
                    category: 'POTHOLE',
                    lat: 19.1364,
                    lng: 72.8296,
                    address: 'Link Road near DN Nagar Metro, Andheri West, Mumbai',
                    sampleLabel: 'Sample preset location — Andheri West, Mumbai',
                  })
                }
                className="np-symbol-tile py-1 px-2.5 text-[10px]"
              >
                <Construction className="np-symbol-icon h-3 w-3" />
                <span>Road Pothole</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/garbage-pile.jpg',
                    filename: 'garbage-pile.jpg',
                    note: 'सड़क किनारे कचरे का ढेर जमा है — Overflowing roadside garbage pile near Karol Bagh market',
                    category: 'GARBAGE',
                    lat: 28.6519,
                    lng: 77.1909,
                    address: 'Ajmal Khan Road, Karol Bagh, New Delhi',
                    sampleLabel: 'Sample preset location — Karol Bagh, New Delhi',
                  })
                }
                className="np-symbol-tile py-1 px-2.5 text-[10px]"
              >
                <Trash2 className="np-symbol-icon h-3 w-3" />
                <span>Waste Overflow</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/water-leak.jpg',
                    filename: 'water-leak.jpg',
                    note: 'Burst municipal water pipe flooding pavement near Hitech City Main Road',
                    category: 'WATER_LEAK',
                    lat: 17.4483,
                    lng: 78.3915,
                    address: 'Hitech City Main Road, Madhapur, Hyderabad',
                    sampleLabel: 'Sample preset location — Madhapur, Hyderabad',
                  })
                }
                className="np-symbol-tile py-1 px-2.5 text-[10px]"
              >
                <Droplets className="np-symbol-icon h-3 w-3" />
                <span>Water Leak</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/streetlight-outage.jpg',
                    filename: 'streetlight-outage.jpg',
                    note: 'Broken electric pole and dark streetlight leaving pedestrian stretch unsafe at night',
                    category: 'STREETLIGHT',
                    lat: 26.8549,
                    lng: 75.8243,
                    address: 'JLN Marg Service Lane, Malviya Nagar, Jaipur',
                    sampleLabel: 'Sample preset location — Malviya Nagar, Jaipur',
                  })
                }
                className="np-symbol-tile py-1 px-2.5 text-[10px]"
              >
                <Zap className="np-symbol-icon h-3 w-3" />
                <span>Electric Pole / Light</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/drainage-waterlogging.jpg',
                    filename: 'drainage-waterlogging.jpg',
                    note: 'Clogged stormwater drain overflowing onto Sector V Ring Road service lane',
                    category: 'DRAINAGE',
                    lat: 22.5867,
                    lng: 88.4171,
                    address: 'Sector V Ring Road, Salt Lake, Kolkata',
                    sampleLabel: 'Sample preset location — Salt Lake, Kolkata',
                  })
                }
                className="np-symbol-tile py-1 px-2.5 text-[10px]"
              >
                <Waves className="np-symbol-icon h-3 w-3" />
                <span>Drainage</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/other-hazard.jpg',
                    filename: 'other-hazard.jpg',
                    note: 'Fallen tree branch and broken concrete slab blocking footpath near NH Bypass Junction',
                    category: 'OTHER_CIVIC',
                    lat: 10.0261,
                    lng: 76.3125,
                    address: 'NH Bypass Junction, Edappally, Kochi',
                    sampleLabel: 'Sample preset location — Edappally, Kochi',
                  })
                }
                className="np-symbol-tile py-1 px-2.5 text-[10px]"
              >
                <AlertTriangle className="np-symbol-icon h-3 w-3" />
                <span>Fallen Tree / Hazard</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void loadSampleFieldCase({
                    url: '/samples/non-civic-fan.jpg',
                    filename: 'non-civic-fan.jpg',
                    note: 'Testing non-civic filter',
                    lat: 21.1458,
                    lng: 79.0882,
                    address: 'Sample Indoor Test Location, India',
                    sampleLabel: 'Sample preset location — India Test',
                  })
                }
                className="np-symbol-tile border-[#D7261E] py-1 px-2.5 text-[10px] text-[#D7261E] hover:bg-[#D7261E] hover:text-[#EFEADF]"
              >
                <ShieldOff className="np-symbol-icon h-3 w-3" />
                <span>Non-Civic Filter</span>
              </button>
            </div>
          </div>
        </section>

        {/* (b) Geo-Pin Location */}
        <section
          id="civic-step-location-section"
          className={`border-t border-[#151515] pt-5 transition ${
            highlightedStep === 'location'
              ? 'border-2 border-[#D7261E] bg-[#D7261E]/[0.05] p-3'
              : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#151515] pb-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-headline text-xl uppercase text-[#151515]">
                §2. Pin Issue Location
              </h3>
              <CivicStepMark
                id="civic-mark-location"
                stepNumber={2}
                title="Pin Location"
                done={hasSelectedLocation}
                active={civicActiveStep === 'location'}
                focused={highlightedStep === 'location'}
                onClick={() => onAskCivicStep?.('location')}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] ${
                  locationSource
                    ? 'border-[#151515] bg-[#151515] text-[#EFEADF]'
                    : 'border-[#D7261E] text-[#D7261E]'
                }`}
              >
                {locationSource ? `SOURCE: ${locationSource}` : 'LOCATION UNSELECTED'}
              </span>
              <button type="button" onClick={handleUseGps} className="np-btn">
                <Crosshair className="h-3.5 w-3.5" />
                Use Current GPS
              </button>
            </div>
          </div>

          <p className="font-mono-card mt-2 text-xs text-[#4A463F]">
            {hasSelectedLocation
              ? `Selected pin (${locationSource}): ${lat!.toFixed(5)}, ${lng!.toFixed(5)}`
              : 'No pin selected yet. Acquire GPS or click anywhere on the India map to set the exact issue location.'}
          </p>
          {sampleLocationLabel && (
            <p className="mt-1 font-mono text-xs font-semibold text-[#D7261E]">
              {sampleLocationLabel}
            </p>
          )}
          {outsideIndiaBounds && (
            <div className="mt-2 border border-[#D7261E] bg-[#EFEADF] px-3 py-2 font-mono text-xs text-[#D7261E]">
              Coordinates are outside India. You may still submit if this is a valid nearby civic report.
            </div>
          )}
          {gpsStatus && (
            <p className="mt-1.5 font-mono text-xs font-semibold text-[#151515]">{gpsStatus}</p>
          )}

          <div className="mt-3 border border-[#151515]">
            <LeafletMap
              mode="picker"
              pickedLat={lat}
              pickedLng={lng}
              locationSource={locationSource}
              gpsIp={gpsIp}
              onPickLocation={handleMapPick}
              heightClass="h-96"
            />
          </div>

          <div className="mt-3">
            <label className="font-mono-label block text-[#4A463F]">
              Landmark / Street Address
            </label>
            <div className="relative mt-1.5">
              <MapPin className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#4A463F]" />
              <input
                type="text"
                value={readableAddress}
                onChange={(e) => setReadableAddress(e.target.value)}
                placeholder="e.g. Link Road near DN Nagar Metro, Andheri West, Mumbai"
                className="np-input py-2 pl-9 pr-3"
              />
            </div>
          </div>
        </section>

        {/* (c) Citizen Note + Voice-to-Triage */}
        <section
          id="civic-step-voice-section"
          className={`border-t border-[#151515] pt-5 transition ${
            highlightedStep === 'voice'
              ? 'border-2 border-[#D7261E] bg-[#D7261E]/[0.05] p-3'
              : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="font-mono-label text-[#151515]">
                Citizen Note (Optional, Any Language)
              </label>
              <CivicStepMark
                id="civic-mark-voice"
                stepNumber={3}
                title="Voice / Sample"
                done={hasVoiceOrNote}
                active={civicActiveStep === 'voice'}
                focused={highlightedStep === 'voice'}
                onClick={() => onAskCivicStep?.('voice')}
              />
            </div>
            {!isRecording ? (
              <button type="button" onClick={startRecording} className="np-btn">
                <Mic className="h-3.5 w-3.5" />
                Record Voice Note
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="np-btn np-btn-red bg-[#D7261E] text-[#EFEADF]"
              >
                <Square className="h-3 w-3 fill-current" />
                Recording {formatTimer(recordingSeconds)} / 0:{MAX_RECORDING_SECONDS} &bull; Stop
              </button>
            )}
          </div>

          {audioBlob && !isRecording && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border border-[#151515] bg-[#EFEADF] px-3 py-2 font-mono text-xs text-[#151515]">
              <span className="inline-flex items-center gap-1.5">
                <Mic className="h-3.5 w-3.5 text-[#D7261E]" />
                Voice note attached ({recordingSeconds}s)
              </span>
              {audioUrl && (
                <audio
                  controls
                  src={audioUrl}
                  aria-label="Recorded voice note playback"
                  className="h-9 min-w-[200px] flex-1 max-w-sm"
                />
              )}
              <button type="button" onClick={clearAudio} className="np-btn np-btn-red py-1 px-2">
                <Trash2 className="h-3 w-3" />
                Remove / Re-record
              </button>
            </div>
          )}

          {micError && (
            <div className="mt-2 border border-[#D7261E] bg-[#EFEADF] px-3 py-2 font-mono text-xs text-[#D7261E]">
              {micError}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {SAMPLE_LANGUAGES.map((s) => (
              <button
                key={s.code}
                type="button"
                onClick={() => {
                  const key = categoryHint || activeSampleCategory || 'DEFAULT';
                  const notes = CATEGORY_SAMPLE_NOTES[key] || CATEGORY_SAMPLE_NOTES.DEFAULT;
                  setCitizenText(notes[s.code]);
                }}
                className="np-chip"
              >
                {s.label} Sample
              </button>
            ))}
          </div>

          <textarea
            rows={2}
            value={citizenText}
            onChange={(e) => setCitizenText(e.target.value)}
            placeholder="Describe the issue in (English, Hindi, Tamil, Kannada)"
            className="np-input mt-2.5 px-3 py-2"
          />

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
            <div>
              <label className="font-mono-label block text-[#4A463F]">
                Category Hint (Optional)
              </label>
              <select
                value={categoryHint}
                onChange={(e) => setCategoryHint(e.target.value)}
                className="np-input mt-1.5 px-3 py-2"
              >
                <option value="">Auto classify</option>
                {HINT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>

            <div
              id="civic-step-verify-wrap"
              className={
                highlightedStep === 'confirm' && !analysis
                  ? 'border-2 border-[#D7261E] bg-[#D7261E]/[0.05] p-2 space-y-2'
                  : 'space-y-2'
              }
            >
              {highlightedStep === 'confirm' && !analysis && (
                <CivicStepMark
                  id="civic-mark-confirm"
                  stepNumber={4}
                  title="Verify & Confirm"
                  done={false}
                  active={civicActiveStep === 'confirm'}
                  focused={true}
                  onClick={() => onAskCivicStep?.('confirm')}
                />
              )}
              <button
                id="civic-step-verify-btn"
                type="button"
                onClick={handleAnalyze}
                disabled={analyzing || validatingImage || !photoFile || !hasSelectedLocation}
                className={`np-btn w-full py-2.5 ${
                  highlightedStep === 'confirm' && !analysis
                    ? 'border-[#D7261E] bg-[#D7261E] text-[#EFEADF]'
                    : 'np-btn-active'
                }`}
              >
                {analyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {audioBlob ? 'Analyzing Photo & Voice...' : 'Analyzing Photo...'}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Verify &amp; Prepare Brief
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-3 border border-[#D7261E] bg-[#EFEADF] p-3 font-mono text-xs font-semibold text-[#D7261E]">
              ERR // {error}
            </div>
          )}
        </section>

        {/* §3. Authentic & Confirm (Shown after analysis completes) */}
        {analysis && (
          <section
            id="civic-step-confirm-section"
            className={`space-y-4 border-t-[3px] border-[#151515] pt-5 transition ${
              highlightedStep === 'confirm'
                ? 'border-2 border-[#D7261E] bg-[#D7261E]/[0.05] p-3'
                : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#151515] pb-2">
              <div>
                <div className="font-mono-label text-[#D7261E]">STRUCTURED CIVIC BRIEF</div>
                <h3 className="font-headline mt-1 text-xl uppercase text-[#151515]">
                  §3. Authentic &amp; Confirm
                </h3>
              </div>
              <CivicStepMark
                id="civic-mark-confirm"
                stepNumber={4}
                title="Confirm & Publish"
                done={Boolean(receipt)}
                active={civicActiveStep === 'confirm'}
                focused={highlightedStep === 'confirm'}
                onClick={() => onAskCivicStep?.('confirm')}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 border border-[#151515] bg-[#EFEADF] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] text-[#151515]">
                <Cpu className="h-3 w-3" />
                {analysis.model_used || 'verified'}
              </span>
              {analysis.decision_gated && (
                <span className="border border-[#151515] bg-[#151515] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#EFEADF]">
                  URBAN GATE VERIFIED
                </span>
              )}
              <span className="border border-[#4A463F] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] text-[#4A463F]">
                {LANGUAGE_LABELS[analysis.detected_language]}
              </span>
            </div>

            {analysis.voice_transcript && (
              <div className="border border-[#151515] bg-[#EFEADF] p-3">
                <div className="flex items-center gap-1.5 font-mono-label text-[#D7261E]">
                  <Mic className="h-3.5 w-3.5" />
                  Voice Transcript ({LANGUAGE_NAMES[analysis.detected_language] || analysis.detected_language})
                </div>
                <p className="font-subheadline mt-1.5 text-sm text-[#151515]">
                  &ldquo;{analysis.voice_transcript}&rdquo;
                </p>
              </div>
            )}

            <div className="space-y-3 border-t-[3px] border-b-[3px] border-[#151515] bg-[#EFEADF] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-headline text-lg uppercase text-[#151515]">
                  {CATEGORY_LABELS[analysis.category]}
                </span>
                <SeverityBadge severity={analysis.severity} />
              </div>
              <div className="font-mono text-xs text-[#4A463F]">
                Suggested Dept:{' '}
                <strong className="text-[#151515]">{analysis.department}</strong>
              </div>
              <p className="font-body text-sm text-[#151515]">{analysis.summary_en}</p>

              {analysis.severity_reason && (
                <div className="pt-1">
                  <span className="np-annotation">
                    Severity note: {analysis.severity_reason}
                  </span>
                </div>
              )}

              <div className="border-t border-[#151515] pt-2.5">
                <div className="flex justify-between font-mono text-[11px] uppercase tracking-[0.15em]">
                  <span className="text-[#4A463F]">Verification Confidence</span>
                  <span className="font-bold text-[#151515]">
                    {Math.round(analysis.confidence * 100)}%
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full border border-[#151515] bg-[#F5F2EA]">
                  <div
                    className={`h-full ${
                      analysis.confidence >= 0.55 ? 'bg-[#151515]' : 'bg-[#D7261E]'
                    }`}
                    style={{ width: `${Math.round(analysis.confidence * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            {blockedRetakeOrNotCivic && (
              <div className="border-2 border-[#D7261E] bg-[#EFEADF] p-4">
                <div className="flex items-center gap-2 font-mono-label text-[#D7261E]">
                  <AlertOctagon className="h-4 w-4" />
                  Query Not Accepted ({analysis.review_status})
                </div>
                <p className="font-body mt-1.5 text-xs text-[#151515]">
                  {analysis.retake_reason ||
                    'Only urban civic issue photos (drainage, fallen tree, pollution, garbage, electric poles, cracked roads, or hazard disasters) are accepted. Emojis and unrelated photos are not accepted.'}
                </p>
                <button
                  type="button"
                  onClick={resetPhoto}
                  className="np-btn np-btn-red mt-3"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Upload Another Photo
                </button>
              </div>
            )}

            {blockedManualReview && (
              <div className="border-2 border-[#D7261E] bg-[#EFEADF] p-4">
                <div className="flex items-center gap-2 font-mono-label text-[#D7261E]">
                  <ShieldAlert className="h-4 w-4" />
                  Low Confidence &mdash; Auto-Submit Blocked
                </div>
                <p className="font-body mt-1.5 text-xs text-[#151515]">
                  Confidence is below 55%. Please upload a clearer, closer photo of the urban civic issue.
                </p>
                <button
                  type="button"
                  onClick={resetPhoto}
                  className="np-btn np-btn-red mt-3"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Upload Another Photo
                </button>
              </div>
            )}

            {canProceedSubmit &&
              (() => {
                const nearbyDups = analysisResult.nearby_duplicates?.length
                  ? analysisResult.nearby_duplicates
                  : analysisResult.duplicates_preview;
                const primaryDupId =
                  analysisResult.possible_duplicate_of || nearbyDups[0]?.ticket_id || null;
                return (
                  <div className="space-y-3">
                    {nearbyDups.length > 0 && (
                      <div className="border border-[#D7261E] bg-[#EFEADF] p-3">
                        <div className="font-mono-label text-[#D7261E]">
                          Possible Duplicate of {primaryDupId} ({nearbyDups.length}{' '}
                          match{nearbyDups.length > 1 ? 'es' : ''} within 100m, 7 days)
                        </div>
                        <p className="font-body mt-1 text-xs text-[#151515]">
                          CivicScan will still record your report separately for public
                          transparency.
                        </p>
                        <ul className="mt-2 divide-y divide-[#151515] border-t border-[#151515] font-mono text-[11px] text-[#151515]">
                          {nearbyDups.map((d, idx) => (
                            <li key={d.ticket_id} className="py-1">
                              §{idx + 1} <strong>{d.ticket_id}</strong> &bull; {d.distance_m}m
                              away &bull; {d.status}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <label className="flex cursor-pointer items-start gap-2.5 border border-[#151515] bg-[#EFEADF] p-3 font-mono text-xs text-[#151515]">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(e) => setConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#D7261E]"
                      />
                      <span>I confirm this civic issue and location are accurate</span>
                    </label>

                    <button
                      id="confirm-publish-report-btn"
                      type="button"
                      onClick={handleSubmit}
                      disabled={!confirmed || submitting}
                      className="np-btn np-btn-active w-full py-3"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Recording Report...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm &amp; Publish Report
                        </>
                      )}
                    </button>
                  </div>
                );
              })()}

            {analysisResult.pipeline_trace && (
              <div className="border border-[#151515] bg-[#EFEADF]">
                <button
                  type="button"
                  onClick={() => setTraceOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left font-mono text-[11px] text-[#151515] hover:bg-[#151515] hover:text-[#EFEADF]"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Zap className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {analysisResult.pipeline_trace.total_latency_ms.toLocaleString()}ms &middot;{' '}
                      {analysisResult.pipeline_trace.stage1_gate_model} &rarr;{' '}
                      {analysisResult.pipeline_trace.stage2_triage_model} &middot; EXIF{' '}
                      {analysisResult.pipeline_trace.exif_stripped ? 'STRIPPED' : 'RAW'}
                    </span>
                  </span>
                  {traceOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>
                {traceOpen && (
                  <div className="space-y-1.5 border-t border-[#151515] bg-[#F5F2EA] px-3.5 py-3 font-mono text-[11px] leading-relaxed text-[#151515]">
                    <div className="font-mono-label text-[#D7261E]">
                      Verification Trace
                    </div>
                    <div>
                      <span className="text-[#4A463F]">Privacy:</span> EXIF GPS Metadata Stripped{' '}
                      {analysisResult.pipeline_trace.exif_stripped ? 'YES' : 'NO'}
                    </div>
                    <div>
                      <span className="text-[#4A463F]">Stage 1 Gate:</span>{' '}
                      {analysisResult.pipeline_trace.stage1_gate_model} [
                      {analysisResult.pipeline_trace.stage1_status || 'UNAVAILABLE'}] &rarr;{' '}
                      {analysisResult.pipeline_trace.stage1_verdict} (
                      {analysisResult.pipeline_trace.stage1_latency_ms} ms)
                    </div>
                    <div>
                      <span className="text-[#4A463F]">Stage 2 Multimodal:</span>{' '}
                      {analysisResult.pipeline_trace.stage2_triage_model} [
                      {analysisResult.pipeline_trace.modalities_used
                        .map((m) => m.charAt(0).toUpperCase() + m.slice(1))
                        .join(' + ')}
                      ] ({analysisResult.pipeline_trace.stage2_latency_ms} ms)
                    </div>
                    <div>
                      <span className="text-[#4A463F]">Department Routing:</span> Deterministic
                      Python mapping
                    </div>
                    <div>
                      <span className="text-[#4A463F]">Spatial Engine:</span>{' '}
                      {analysisResult.pipeline_trace.spatial_dedup_checked
                        ? `100m / 7-day radius checked -> ${analysisResult.pipeline_trace.nearby_duplicates_found} nearby matches`
                        : 'Skipped (unsubmittable or no coordinates)'}
                    </div>
                    <div className="border-t border-[#151515] pt-1.5 font-bold text-[#D7261E]">
                      Total Latency: {analysisResult.pipeline_trace.total_latency_ms} ms
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
