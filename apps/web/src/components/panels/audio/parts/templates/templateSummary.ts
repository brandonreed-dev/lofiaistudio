import type { AudioMode, SavedAudioConfig } from '@/stores/audioStore';

/** Templates belonging to one direction — STT templates in STT mode, and so on. */
export function audioTemplatesForMode(
  configs: SavedAudioConfig[],
  mode: AudioMode,
): SavedAudioConfig[] {
  return configs.filter((config) => config.mode === mode);
}

/** Compact one-line summary of a saved template's key settings. */
export function describeAudioTemplate(config: SavedAudioConfig): string {
  const parts: string[] = [config.mode === 'stt' ? 'Speech to Text' : 'Text to Speech'];
  if (config.mode === 'stt') {
    parts.push(
      config.params.language && config.params.language !== 'auto'
        ? `language ${config.params.language}`
        : 'auto language',
    );
    if (config.params.translate) parts.push('translate');
  } else {
    if (config.params.speed) parts.push(`speed ${config.params.speed}x`);
    if (config.params.pitch) parts.push(`pitch ${config.params.pitch}x`);
    if (config.params.outputFormat) parts.push(config.params.outputFormat.toUpperCase());
  }
  return parts.join(' · ');
}
