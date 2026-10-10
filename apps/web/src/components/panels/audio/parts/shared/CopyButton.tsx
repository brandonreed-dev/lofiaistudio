import { useCallback, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CopyButtonProps {
  text: string;
  /** Result id the copy feedback is keyed to. */
  id: string;
  /** 'icon' renders an icon-only button; 'button' renders the labeled toolbar variant. */
  variant?: 'icon' | 'button';
}

/** Copy-to-clipboard button that owns its own transient "copied" feedback state. */
export function CopyButton({ text, id, variant = 'icon' }: CopyButtonProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCopy = useCallback(() => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopiedId(null), 2000);
  }, [text, id]);

  const copied = copiedId === id;
  const icon = copied ? <Check size={14} className="text-[var(--green)]" /> : <Copy size={14} />;

  if (variant === 'button') {
    return (
      <button
        className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
        onClick={(e) => {
          e.stopPropagation();
          handleCopy();
        }}
      >
        {icon} Copy
      </button>
    );
  }

  return (
    <button
      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors"
      onClick={(e) => {
        e.stopPropagation();
        handleCopy();
      }}
    >
      {icon}
    </button>
  );
}
