import type { AdapterRegistry } from '../adapters/index.js';
import type { VectorSearchHit } from '@lofiaistudio/shared';
import { queryCollection } from './vectors/vectorIndexer.js';
import { getCollection } from './vectors/vectorRepository.js';

/** How much retrieval one turn may add. A knowledge answer should not crowd out the conversation. */
export const MAX_RAG_COLLECTIONS = 3;
export const RAG_TOP_K = 5;
export const MAX_RAG_CHARS = 6000;

export interface RagHit {
  collectionName: string;
  hit: VectorSearchHit;
}

/**
 * Render retrieved chunks as one system-prompt block.
 *
 * The excerpt is labelled with its collection and file so the model can cite where an answer came
 * from, and the whole block is capped — a large collection must not turn a question into a 50k-token
 * prompt.
 */
export function formatRagContext(hits: RagHit[]): string {
  if (hits.length === 0) return '';

  const lines = [
    'The user enabled retrieval over indexed collections. Relevant excerpts are below; use them when they answer the question and say when they do not.',
    '',
  ];
  let used = 0;
  let included = 0;

  for (const { collectionName, hit } of hits) {
    const excerpt = hit.text.trim();
    if (!excerpt) continue;
    const block = `<excerpt collection="${collectionName}" path="${hit.relativePath}">\n${excerpt}\n</excerpt>`;
    if (used + block.length > MAX_RAG_CHARS) break;
    lines.push(block, '');
    used += block.length;
    included += 1;
  }

  const omitted = hits.filter(({ hit }) => hit.text.trim()).length - included;
  if (omitted > 0) lines.push(`[${omitted} more excerpts omitted for length]`);

  return used === 0 ? '' : lines.join('\n').trim();
}

/**
 * Retrieve the top chunks from each selected collection.
 *
 * A collection that is missing, empty or fails to embed contributes nothing rather than failing the
 * turn — retrieval is an enhancement, and the user can still get an answer without it.
 */
export async function buildRagContext(
  adapterRegistry: AdapterRegistry,
  collectionIds: string[],
  query: string,
): Promise<string> {
  const trimmed = query.trim();
  if (!trimmed || collectionIds.length === 0) return '';

  const unique = [...new Set(collectionIds)].slice(0, MAX_RAG_COLLECTIONS);
  const results = await Promise.all(
    unique.map(async (id) => {
      const collection = getCollection(id);
      if (!collection || collection.chunks === 0) return [] as RagHit[];
      try {
        const result = await queryCollection({ adapterRegistry }, id, trimmed, RAG_TOP_K);
        return result.hits.map((hit) => ({ collectionName: collection.name, hit }));
      } catch {
        return [] as RagHit[];
      }
    }),
  );

  const seen = new Set<string>();
  const hits = results.flat().filter(({ hit }) => {
    const key = `${hit.sourceId}:${hit.relativePath}:${hit.chunkIndex}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return formatRagContext(hits);
}
