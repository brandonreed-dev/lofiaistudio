import { useMemo } from 'react';
import type { Project } from '@lofiaistudio/shared';
import { projectNodeColor } from '../projectCatalog';
import { projectPreviewLayout } from '../projectGraphHelpers';

/**
 * The gallery card's thumbnail: a tiny picture of the project's own graph.
 *
 * Drawn from `projectPreviewLayout`, so the thumbnail is real rather than the
 * mock's synthetic layout, and each dot takes its node category's colour.
 */
export function ProjectPreview({ project }: { project: Project }) {
  const layout = useMemo(() => projectPreviewLayout(project), [project]);

  return (
    <div
      aria-hidden
      className="h-[78px] shrink-0 border-b border-[var(--border-c)] bg-[var(--bg-2)] [background-image:radial-gradient(var(--border-c)_1px,transparent_1px)] [background-size:14px_14px]"
    >
      <svg width="100%" height="78" viewBox="0 0 310 78" focusable="false">
        {layout.segments.map((segment, index) => (
          <line
            key={`edge-${index}`}
            x1={segment.x1}
            y1={segment.y1}
            x2={segment.x2}
            y2={segment.y2}
            stroke="var(--border-strong)"
            strokeWidth={1.5}
          />
        ))}
        {layout.points.map((point, index) => (
          <rect
            key={`node-${index}`}
            x={point.x - 9}
            y={point.y - 7}
            width={18}
            height={14}
            rx={4}
            fill={projectNodeColor(point.type)}
          />
        ))}
        {layout.empty && (
          <text x={155} y={43} textAnchor="middle" fill="var(--text-3)" fontSize={12}>
            Empty canvas
          </text>
        )}
      </svg>
    </div>
  );
}
