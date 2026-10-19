import { Input } from '@/components/ui/input';

interface OllamaPullRowProps {
  value: string;
  pulling: boolean;
  onChange: (value: string) => void;
  onPull: () => void;
}

/**
 * The Ollama registry row.
 *
 * A pull is the one download source Studio does not transfer itself — Ollama
 * fetches it — so the caption says who owns the result.
 */
export function OllamaPullRow({ value, pulling, onChange, onPull }: OllamaPullRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-2 text-xs text-[var(--text-3)]">
      <span className="font-semibold text-[var(--text-2)]">Ollama registry</span>
      <Input
        className="w-[180px]"
        aria-label="Ollama model tag"
        placeholder="e.g. llama3.2:1b"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && onPull()}
      />
      <button
        type="button"
        className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50"
        onClick={onPull}
        disabled={pulling || !value.trim()}
      >
        {pulling ? 'Pulling…' : 'Pull'}
      </button>
      <span>Managed by Ollama and needs the Ollama runtime.</span>
    </div>
  );
}
