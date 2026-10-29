import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { VectorCollectionDraft, VectorEmbeddingModel, VectorMetric } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useStorageStore } from '@/stores';
import { VECTOR_CHUNK_DEFAULTS, VECTOR_METRIC_META, VECTOR_METRIC_ORDER } from '../../storageCatalog';

const BUTTON =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Build a new collection.
 *
 * The model picker lists **only what the server says can embed** — derived from which adapters
 * implement the capability — so the form cannot offer a choice that would fail on the first run.
 * With no such model installed the dialog says so instead of showing an empty select.
 *
 * Source and folder default to what the panel is currently browsing, because "index this folder"
 * is the question the tab is answering.
 */
export function VectorCreateDialog({
  open,
  onOpenChange,
  models,
  defaultSourceId,
  defaultPath,
  onCreate,
  pending,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: VectorEmbeddingModel[];
  defaultSourceId: string;
  defaultPath: string;
  onCreate: (draft: VectorCollectionDraft) => void;
  pending: boolean;
  error: string | null;
}) {
  const sources = useStorageStore((state) => state.sources);
  const [name, setName] = useState('');
  const [sourceId, setSourceId] = useState(defaultSourceId);
  const [path, setPath] = useState(defaultPath);
  const [modelKey, setModelKey] = useState('');
  const [metric, setMetric] = useState<VectorMetric>('cosine');
  const [chunkChars, setChunkChars] = useState(String(VECTOR_CHUNK_DEFAULTS.chunkChars));
  const [chunkOverlap, setChunkOverlap] = useState(String(VECTOR_CHUNK_DEFAULTS.chunkOverlap));

  // Derived rather than frozen at mount: the model list arrives after the first render, and a
  // selection captured from an empty list would leave the form permanently unsubmittable.
  const effectiveKey = modelKey || (models[0] ? `${models[0].runtime}|${models[0].modelId}` : '');
  const chosen = models.find((model) => `${model.runtime}|${model.modelId}` === effectiveKey);
  const chunkValue = Number(chunkChars);
  const overlapValue = Number(chunkOverlap);
  const chunkProblem =
    !Number.isFinite(chunkValue) || chunkValue < 200 || chunkValue > 4000
      ? 'Chunk size must be between 200 and 4000 characters.'
      : !Number.isFinite(overlapValue) || overlapValue < 0 || overlapValue >= chunkValue
        ? 'Overlap must be smaller than the chunk size.'
        : null;
  const canCreate = Boolean(name.trim() && chosen && !chunkProblem);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[min(520px,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-c)] px-4 py-3">
            <Dialog.Title className="text-sm font-semibold text-[var(--text-0)]">New vector index</Dialog.Title>
            <Dialog.Description className="sr-only">
              Choose the folder, the embedding model and the chunking for a new collection.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button
                type="button"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
                aria-label="Close"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex flex-col gap-3 p-4">
            <Field label="Name">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Studio documentation"
                autoFocus
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Source">
                <Select value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
                  {sources.map((source) => (
                    <option key={source.id} value={source.id} disabled={!source.exists}>
                      {source.label}
                      {source.exists ? '' : ' (not written yet)'}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Folder" hint="Relative to the source root; empty is the root itself.">
                <Input value={path} onChange={(event) => setPath(event.target.value)} placeholder="docs" />
              </Field>
            </div>

            <Field label="Embedding model">
              {models.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] p-3 text-[12px] text-[var(--text-2)]">
                  No installed runtime can produce embeddings. Start Ollama (or an OpenAI-compatible server such as LM
                  Studio) and install an embedding model, then reopen this dialog.
                </p>
              ) : (
                <Select value={effectiveKey} onChange={(event) => setModelKey(event.target.value)}>
                  {models.map((model) => (
                    <option key={`${model.runtime}|${model.modelId}`} value={`${model.runtime}|${model.modelId}`}>
                      {model.name} · {model.runtime}
                    </option>
                  ))}
                </Select>
              )}
              {models.length > 0 && (
                <p className="mt-1.5 text-[11.5px] text-[var(--text-2)]">
                  Models trained for retrieval score best. A chat model on llama.cpp will produce a vector, but a
                  sentence encoder — or the built-in <code>transformers.js</code> encoders in{' '}
                  <code>models/embeddings</code> — gives usable results.
                </p>
              )}
            </Field>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Metric">
                <Select value={metric} onChange={(event) => setMetric(event.target.value as VectorMetric)}>
                  {VECTOR_METRIC_ORDER.map((entry) => (
                    <option key={entry} value={entry}>
                      {VECTOR_METRIC_META[entry].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Chunk (chars)">
                <Input
                  type="number"
                  value={chunkChars}
                  min={200}
                  max={4000}
                  onChange={(event) => setChunkChars(event.target.value)}
                />
              </Field>
              <Field label="Overlap">
                <Input
                  type="number"
                  value={chunkOverlap}
                  min={0}
                  onChange={(event) => setChunkOverlap(event.target.value)}
                />
              </Field>
            </div>

            <p className="text-[11.5px] leading-relaxed text-[var(--text-3)]">
              Only text and JSON files are indexed, one embedding per chunk. The dimension is discovered from the first
              embedding the model returns, and the metric is stored with the collection — a search reports its score in
              that metric.
            </p>

            {chunkProblem && <p className="text-[12px] text-[var(--red)]">{chunkProblem}</p>}
            {error && <p className="text-[12px] text-[var(--red)]">{error}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <Dialog.Close asChild>
                <button type="button" className={BUTTON}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!canCreate || pending}
                onClick={() => {
                  if (!chosen) return;
                  onCreate({
                    name: name.trim(),
                    sourceId,
                    path,
                    modelId: chosen.modelId,
                    runtime: chosen.runtime,
                    metric,
                    chunkChars: chunkValue,
                    chunkOverlap: overlapValue,
                  });
                }}
              >
                {pending ? 'Creating…' : 'Create collection'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
