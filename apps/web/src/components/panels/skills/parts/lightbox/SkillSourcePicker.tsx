import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { SKILL_TEMPLATES } from '../../skillCatalog';
import type { SkillTemplateId } from '../../types';

/**
 * The new-skill chooser.
 *
 * Four starting points, because four different things are possible: describe one and let the local
 * model draft it, wrap an HTTP endpoint, import a ComfyUI node class, or start blank. Each lands in
 * the same editor, so a template is a starting point rather than a committed record.
 *
 * "Describe it" works without a text model too — the name, category and inputs are then derived from
 * the sentence — and the button says which of the two will happen rather than implying a model is
 * involved when it is not.
 */
export function SkillSourcePicker({
  onPick,
  onDescribe,
  describing,
  canUseModel,
}: {
  onPick: (template: Exclude<SkillTemplateId, 'describe'>) => void;
  onDescribe: (description: string) => void;
  describing: boolean;
  canUseModel: boolean;
}) {
  const [description, setDescription] = useState('');
  const [describing_, setDescribing] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {SKILL_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            onClick={() => (template.id === 'describe' ? setDescribing(true) : onPick(template.id))}
            className="cursor-pointer rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-2)]"
          >
            <div className="text-[13.5px] font-semibold">{template.name}</div>
            <div className="mt-0.5 text-[12px] text-[var(--text-2)]">{template.summary}</div>
          </button>
        ))}
      </div>

      {describing_ && (
        <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3.5">
          <label className="text-[13px] font-semibold" htmlFor="skill-describe">
            What should this skill do?
          </label>
          <Textarea
            id="skill-describe"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Check whether a domain is free, using https://api.example.com/{domain}"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={describing}
              onClick={() => onDescribe(description)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:opacity-50 [&>svg]:h-4 [&>svg]:w-4"
            >
              <Sparkles />
              {canUseModel ? 'Draft with the local model' : 'Draft from the description'}
            </button>
            <span className="text-[12px] text-[var(--text-2)]">
              {canUseModel
                ? 'The draft is a starting point — review every field before saving.'
                : 'No text model is selected, so the definition is derived from your words.'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
