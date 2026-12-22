'use client';

import { TEMPLATE_REGISTRY } from '@/hooks/useSequencer';
import type { TemplateId } from '@/types/sequencer';

interface TemplateSelectorProps {
  selectedTemplate: TemplateId | null;
  onSelect: (templateId: TemplateId) => void;
  filter?: TemplateId[];
  /** The ground it stands on. The chosen one is pressed a shade darker. */
  on?: 'fern' | 'wet';
}

/** Names a template's row for a `MossPath`. */
export const templateRowId = (id: TemplateId) => `template-${id}`;

export function TemplateSelector({
  selectedTemplate,
  onSelect,
  filter,
  on = 'fern',
}: TemplateSelectorProps) {
  const templates = Object.values(TEMPLATE_REGISTRY).filter((t) => !filter?.includes(t.id));
  const [chosen, hover] =
    on === 'fern'
      ? ['bg-floor-wet', 'hover:bg-floor-wet/40']
      : ['bg-floor-bank', 'hover:bg-floor-bank/40'];

  return (
    <ul className="space-y-1.5">
      {templates.map(({ id, displayName, description }) => (
        <li key={id} id={templateRowId(id)}>
          <button
            type="button"
            aria-pressed={selectedTemplate === id}
            onClick={() => onSelect(id)}
            className={`w-full rounded-2xl px-4 text-left transition-colors ${
              on === 'fern' ? 'py-4' : 'py-3'
            } ${selectedTemplate === id ? chosen : hover}`}
          >
            <span
              className={`block font-display font-bold leading-snug ${on === 'fern' ? 'text-[22px]' : 'text-lg'}`}
            >
              {displayName}
            </span>
            <span className="mt-0.5 block text-base text-lichen-soft">{description}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
