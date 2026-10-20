import { useMemo } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import { jsonProblemAt, repairJsonProblem } from '../codeEditorHelpers';
import type { CodeDiagnostic } from '../types';

/**
 * The problems in the active buffer, derived rather than stored.
 *
 * Only JSON has a checker in this build — the parse is right there in the browser, and
 * it is the one thing the panel can report without a language server. Every other
 * language reports `checkable: false`, and the panel says there is no checker instead
 * of showing a tick that means nothing.
 */
export interface CodeDiagnosticsState {
  problems: CodeDiagnostic[];
  /** True when this file's language has a checker at all. */
  checkable: boolean;
  /** The active buffer's text, or `null` when nothing is open. */
  content: string | null;
  /** A deterministic repair for the first problem, when one exists. */
  repair: string | null;
}

export function useCodeDiagnostics(): CodeDiagnosticsState {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const content = buffer?.content ?? null;
  const isJson = buffer?.category === 'json';

  return useMemo(() => {
    if (content === null || !isJson) {
      return { problems: [], checkable: false, content, repair: null };
    }
    const problem = jsonProblemAt(content);
    return {
      problems: problem ? [problem] : [],
      checkable: true,
      content,
      repair: problem ? repairJsonProblem(content) : null,
    };
  }, [content, isJson]);
}

/** The problem count, for the header's Problems toggle. */
export function useProblemCount(): number {
  return useCodeDiagnostics().problems.length;
}
