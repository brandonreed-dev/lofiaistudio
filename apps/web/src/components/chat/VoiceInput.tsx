import { useRef, useState, useCallback, useEffect } from 'react';
import { Mic, MicOff, Loader2 } from 'lucide-react';
import { convertBlobToWav } from '../panels/audio/audioEncoding';
import { transcribeAudio } from '@/lib/services/audioService';

interface VoiceInputProps {
  onTranscription: (text: string) => void;
  disabled?: boolean;
  sttModelId?: string | null;
}

export function VoiceInput({ onTranscription, disabled, sttModelId }: VoiceInputProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  const startRecording = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4',
      });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        // Stop all tracks
        stream.getTracks().forEach(track => track.stop());

        const blob = new Blob(chunksRef.current, { type: mediaRecorder.mimeType });
        setIsProcessing(true);

        try {
          // Convert to WAV for compatibility with the Qwen3 ASR service
          const wavFile = await convertBlobToWav(blob);

          // Read the WAV file as a base64 data URL
          const reader = new FileReader();
          const audioDataUrl = await new Promise<string>((resolve, reject) => {
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(new Error('Failed to read audio file'));
            reader.readAsDataURL(wavFile);
          });

          // Send to the STT service (JSON + base64) via lib/services/audioService
          const result = await transcribeAudio({
            modelId: sttModelId,
            audioDataUrl,
            params: { language: 'auto', translate: false },
          });
          onTranscription(result.text);
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : 'Unknown error during transcription';
          console.error('STT failed:', errorMsg);
          setError(errorMsg);
        } finally {
          setIsProcessing(false);
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Microphone access denied';
      console.error('Microphone access denied:', errorMsg);
      setError(errorMsg);
    }
  }, [onTranscription, sttModelId]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  return (
    <div className="flex items-center gap-1">
      <button
        className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors ${isRecording ? 'animate-[pulse-red_1.5s_infinite] border-[var(--red)] bg-[rgba(239,68,68,0.1)] text-[var(--red)]' : 'border-[var(--border-c)] bg-[var(--bg-2)] text-[var(--text-2)] hover:border-[var(--accent)] hover:bg-[var(--bg-3)] hover:text-[var(--accent)]'}`}
        onClick={isRecording ? stopRecording : startRecording}
        disabled={disabled || isProcessing}
        title={isRecording ? 'Stop recording' : 'Start voice input'}
      >
        {isProcessing ? (
          <Loader2 size={16} className="spin" />
        ) : isRecording ? (
          <MicOff size={16} />
        ) : (
          <Mic size={16} />
        )}
      </button>
      {error && (
        <span className="max-w-[200px] truncate text-[11px] text-[var(--red,#e74c3c)]">
          {error}
        </span>
      )}
    </div>
  );
}