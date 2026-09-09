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
  const icon = copied ? <Check size={12} style={{ color: 'var(--green)' }} /> : <Copy size={12} />;

  if (variant === 'button') {
    return (
      <button className="orch-btn xs" onClick={(e) => { e.stopPropagation(); handleCopy(); }}>
        {icon} Copy
      </button>
    );
  }

  return (
    <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); handleCopy(); }}>
      {icon}
    </button>
  );
}
