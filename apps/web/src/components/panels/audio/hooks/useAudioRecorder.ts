import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { convertBlobToWav } from '../audioEncoding';
import { useAudioStore } from '@/stores/audioStore';

/** Bars in the live recording meter — the redesign's meter width. */
const LEVEL_BARS = 64;
/** How often the meter samples the microphone. */
const METER_INTERVAL_MS = 120;
/** Analyser window; `getByteTimeDomainData` needs exactly `fftSize` bytes. */
const FFT_SIZE = 256;

/**
 * Root-mean-square level of one analyser frame, scaled so normal speech fills
 * the meter instead of hugging the bottom.
 *
 * Pure and exported so the meter's maths is testable without a microphone:
 * analyser samples arrive as unsigned bytes centred on 128.
 */
export function levelFromWaveform(frame: Uint8Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (const sample of frame) {
    const centred = (sample - 128) / 128;
    sum += centred * centred;
  }
  return Math.min(1, Math.sqrt(sum / frame.length) * 3);
}

/**
 * STT audio input capture: file upload + microphone recording.
 *
 * Recording state is intentionally local — only the recorder cares about it —
 * but it also reports `elapsedSeconds` and a rolling `levels` array so the card
 * can show a timer and a live meter. Both are real measurements: the timer is
 * wall-clock from the moment recording started, and the levels come from an
 * `AnalyserNode` on the same `MediaStream`. The meter is best-effort — a browser
 * without Web Audio still records, it simply has no level data.
 */
export function useAudioRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const setAudioFile = useAudioStore((s) => s.setAudioFile);
  const setAudioDataUrl = useAudioStore((s) => s.setAudioDataUrl);
  const setErrorMessage = useAudioStore((s) => s.setErrorMessage);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const meterRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const startedAtRef = useRef(0);
  const levelsRef = useRef<number[]>([]);

  /** Tears down the meter's interval, analyser and audio context. */
  const stopMeter = useCallback(() => {
    if (meterRef.current !== null) {
      clearInterval(meterRef.current);
      meterRef.current = null;
    }
    const context = audioContextRef.current;
    if (context) void context.close().catch(() => undefined);
    audioContextRef.current = null;
  }, []);

  // Navigating away mid-recording must not leave a timer running or the
  // microphone open.
  useEffect(
    () => () => {
      stopMeter();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [stopMeter],
  );

  /** Starts the wall-clock timer and the microphone meter. */
  const startMeter = useCallback((stream: MediaStream) => {
    levelsRef.current = [];
    setLevels([]);
    setElapsedSeconds(0);
    startedAtRef.current = Date.now();

    let analyser: AnalyserNode | null = null;
    // `getByteTimeDomainData` is typed for a non-shared `ArrayBuffer`, which is
    // what `new Uint8Array(n)` allocates — the DOM signature is narrower than
    // `Uint8Array` itself.
    let frame: Uint8Array<ArrayBuffer> | null = null;
    try {
      if (typeof AudioContext !== 'undefined') {
        const context = new AudioContext();
        audioContextRef.current = context;
        analyser = context.createAnalyser();
        analyser.fftSize = FFT_SIZE;
        context.createMediaStreamSource(stream).connect(analyser);
        frame = new Uint8Array(analyser.fftSize);
      }
    } catch {
      // No Web Audio here: recording continues, the meter stays empty.
      analyser = null;
    }

    meterRef.current = setInterval(() => {
      setElapsedSeconds((Date.now() - startedAtRef.current) / 1000);
      if (!analyser || !frame) return;
      analyser.getByteTimeDomainData(frame);
      levelsRef.current = [...levelsRef.current, levelFromWaveform(frame)].slice(-LEVEL_BARS);
      setLevels(levelsRef.current);
    }, METER_INTERVAL_MS);
  }, []);

  /** Loads a file as the STT input — shared by the picker and drag-and-drop. */
  const loadFile = useCallback(
    (file: File) => {
      setAudioFile(file);
      const reader = new FileReader();
      reader.onload = (event) => {
        setAudioDataUrl(event.target?.result as string);
      };
      reader.readAsDataURL(file);
    },
    [setAudioFile, setAudioDataUrl],
  );

  const handleFileUpload = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      loadFile(file);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [loadFile],
  );

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mediaRecorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        try {
          const file = await convertBlobToWav(blob);
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
          setAudioFile(file);
          setAudioDataUrl(dataUrl);
        } catch (err) {
          console.error('Audio conversion failed:', err);
          setErrorMessage('Audio conversion failed');
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };
      mediaRecorder.start();
      streamRef.current = stream;
      setIsRecording(true);
      startMeter(stream);
    } catch (err) {
      console.error('Failed to start recording:', err);
      setErrorMessage('Microphone access denied');
    }
  }, [setAudioFile, setAudioDataUrl, setErrorMessage, startMeter]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
    stopMeter();
  }, [stopMeter]);

  return {
    isRecording,
    elapsedSeconds,
    levels,
    fileInputRef,
    loadFile,
    handleFileUpload,
    startRecording,
    stopRecording,
  };
}
