import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { convertBlobToWav } from '../audioEncoding';
import { useAudioStore } from '@/stores/audioStore';

/**
 * STT audio input capture: file upload + microphone recording.
 * Recording state is intentionally local — only the recorder cares about it.
 */
export function useAudioRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const setAudioFile = useAudioStore((s) => s.setAudioFile);
  const setAudioDataUrl = useAudioStore((s) => s.setAudioDataUrl);
  const setErrorMessage = useAudioStore((s) => s.setErrorMessage);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const handleFileUpload = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setAudioFile(file);
      const reader = new FileReader();
      reader.onload = (event) => {
        setAudioDataUrl(event.target?.result as string);
      };
      reader.readAsDataURL(file);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [setAudioFile, setAudioDataUrl],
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
      };
      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start recording:', err);
      setErrorMessage('Microphone access denied');
    }
  }, [setAudioFile, setAudioDataUrl, setErrorMessage]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }, []);

  return { isRecording, fileInputRef, handleFileUpload, startRecording, stopRecording };
}
