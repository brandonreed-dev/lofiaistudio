export type AudioPanelTab = 'generator' | 'history' | 'templates' | 'prompts' | 'tags';

/**
 * History filter over the two result kinds — the redesign's All / Speech /
 * Spoken control. Applied by `filterAndSortAudioHistory` so the rule is pure;
 * the History tab owns the *selection* (it is its only consumer).
 */
export type HistoryKindFilter = 'all' | 'stt' | 'tts';
