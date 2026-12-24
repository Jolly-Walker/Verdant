'use client';

import { TEMPLATE_REGISTRY } from '@/lib/sequencer/templates';
import type { TemplateId } from '@/types/sequencer';

interface TemplateSelectorProps {
  selectedTemplate: TemplateId | null;
  onSelect: (templateId: TemplateId) => void;
}

const STARTED_FROM_A_POSITION: TemplateId = 'exitPendle';
const templates = Object.values(TEMPLATE_REGISTRY).filter((t) => t.id !== STARTED_FROM_A_POSITION);

export const templateRowId = (id: TemplateId) => `template-${id}`;

export function TemplateSelector({ selectedTemplate, onSelect }: TemplateSelectorProps) {
  return (
    <ul className="space-y-1.5">
      {templates.map(({ id, displayName, description }) => (
        <li key={id} id={templateRowId(id)}>
          <button
            type="button"
            aria-pressed={selectedTemplate === id}
            onClick={() => onSelect(id)}
            className={`w-full rounded-2xl px-4 py-4 text-left transition-colors ${
              selectedTemplate === id ? 'bg-floor-wet' : 'hover:bg-floor-wet/40'
            }`}
          >
            <span className="block font-display text-[22px] font-bold leading-snug">
              {displayName}
            </span>
            <span className="mt-0.5 block text-base text-lichen-soft">{description}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
