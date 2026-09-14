export type TextPanelTab = 'chat' | 'group' | 'history';

/** Local (browser-only) prompt template. */
export interface PromptTemplate {
  id: string;
  name: string;
  content: string;
  variables: string[];
}
