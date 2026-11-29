import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';

/**
 * Unified avatar: image-first, gradient/initial fallback.
 * Consolidates the avatar markup previously duplicated in ChatBox,
 * ChatMessage and ChatInput's mention rows.
 */
export function Avatar({
  imageUrl,
  label,
  colorA,
  colorB,
  backgroundColor,
  size = 28,
  borderRadius = '50%',
  fontSize,
  color,
  className,
  title,
}: {
  imageUrl?: string | null;
  label?: ReactNode;
  colorA?: string;
  colorB?: string;
  backgroundColor?: string;
  size?: number;
  borderRadius?: string;
  fontSize?: number;
  color?: string;
  className?: string;
  title?: string;
}) {
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius,
    fontSize: fontSize ?? Math.max(9, Math.round(size * 0.36)),
    fontWeight: 700,
    color: color ?? 'var(--text-0)',
  };

  if (imageUrl) {
    style.background = 'transparent';
  } else if (backgroundColor) {
    style.background = backgroundColor;
  } else if (colorA && colorB) {
    style.background = `linear-gradient(135deg, ${colorA}, ${colorB})`;
  } else {
    style.background = 'var(--bg-3)';
  }

  return (
    <div
      className={cn('flex shrink-0 items-center justify-center overflow-hidden', className)}
      style={style}
      title={title}
    >
      {imageUrl ? (
        <img
          {...studioMediaProps(getStudioOrigin(), imageUrl)}
          alt=""
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        label
      )}
    </div>
  );
}
