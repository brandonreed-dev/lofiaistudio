import { existsSync, readFileSync, statSync } from 'fs';
import { extname, isAbsolute } from 'path';
import type { ChatFileReference } from '@lofiaistudio/shared';
import { getFileCategory } from './outputMimeTypes.js';
import { resolveInsideSource, storageSource } from './storageSources.js';

/** A reference that was actually read, or the reason it was not. */
export interface ResolvedFileReference {
  reference: ChatFileReference;
  status: 'read' | 'skipped';
  content?: string;
  reason?: string;
}

/**
 * The read budget for one chat turn.
 *
 * References are a convenience, not an upload: a folder of generated renders must not turn one
 * prompt into an unbounded read. Eight files and 128 KB each is enough for source notes and
 * small documents while keeping the prompt finite.
 */
export const MAX_FILE_REFERENCES = 8;
export const MAX_REFERENCE_BYTES = 128 * 1024;

function skipped(reference: ChatFileReference, reason: string): ResolvedFileReference {
  return { reference, status: 'skipped', reason };
}

/**
 * Read each referenced file from its Storage source.
 *
 * Paths go through `resolveInsideSource`, the same guard every storage route uses, so a reference
 * cannot escape its source root. Only text/JSON files are read; a binary reference is reported as
 * skipped rather than decoded into mojibake.
 */
export function resolveFileReferences(references: ChatFileReference[]): ResolvedFileReference[] {
  const seen = new Set<string>();
  const results: ResolvedFileReference[] = [];

  for (const reference of references) {
    if (results.length >= MAX_FILE_REFERENCES) break;
    const key = `${reference.sourceId}:${reference.relativePath}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (!reference.sourceId || !reference.relativePath || isAbsolute(reference.relativePath)) {
      results.push(skipped(reference, 'invalid path'));
      continue;
    }

    const source = storageSource(reference.sourceId);
    if (!source?.exists) {
      results.push(skipped(reference, 'source is not available'));
      continue;
    }

    const resolved = resolveInsideSource(reference.sourceId, reference.relativePath);
    if (!resolved) {
      results.push(skipped(reference, 'path escapes the source'));
      continue;
    }

    try {
      if (!existsSync(resolved.target) || !statSync(resolved.target).isFile()) {
        results.push(skipped(reference, 'file not found'));
        continue;
      }
      const size = statSync(resolved.target).size;
      if (size > MAX_REFERENCE_BYTES) {
        results.push(skipped(reference, `file is larger than ${MAX_REFERENCE_BYTES / 1024} KB`));
        continue;
      }
      const category = getFileCategory(extname(resolved.target));
      if (category !== 'text' && category !== 'json') {
        results.push(skipped(reference, 'not a text file'));
        continue;
      }
      results.push({ reference, status: 'read', content: readFileSync(resolved.target, 'utf8') });
    } catch {
      results.push(skipped(reference, 'could not be read'));
    }
  }

  return results;
}

/**
 * Render the resolved references as one system-prompt block.
 *
 * A skipped reference is named too: the model should know a path the user mentioned was not
 * available rather than silently answering as if it had read it.
 */
export function buildFileReferenceContext(references: ChatFileReference[]): string {
  if (references.length === 0) return '';
  const resolved = resolveFileReferences(references);
  if (resolved.length === 0) return '';

  const lines = [
    'The user referenced these project files by path without attaching them. Their contents are included below.',
    '',
  ];

  for (const entry of resolved) {
    const source = storageSource(entry.reference.sourceId);
    const label = source?.label ?? entry.reference.sourceId;
    lines.push(`<file path="${entry.reference.relativePath}" source="${label}">`);
    lines.push(entry.status === 'read' ? (entry.content ?? '') : `[not read: ${entry.reason ?? 'unavailable'}]`);
    lines.push('</file>', '');
  }

  return lines.join('\n').trim();
}
