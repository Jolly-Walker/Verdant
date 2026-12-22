'use client';

import { TEMPLATE_REGISTRY } from '@/hooks/useSequencer';
import type { TemplateId } from '@/types/sequencer';

interface TemplateSelectorProps {
  selectedTemplate: TemplateId | null;
  onSelect: (templateId: TemplateId) => void;
  filter?: TemplateId[];
}

export function TemplateSelector({ selectedTemplate, onSelect, filter }: TemplateSelectorProps) {
  const templates = Object.values(TEMPLATE_REGISTRY).filter(
    (t) => !filter?.includes(t.id as TemplateId),
  );

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
      {templates.map((template) => (
        <button
          type="button"
          key={template.id}
          className={`w-full text-left border rounded-xl p-6 cursor-pointer hover:border-lichen transition-all ${
            selectedTemplate === template.id
              ? 'border-lichen bg-floor-step/50'
              : 'border-floor-step bg-floor-wet hover:bg-floor-step/50'
          }`}
          onClick={() => onSelect(template.id)}
        >
          <h3
            className={`font-display font-bold text-lg mb-2 ${selectedTemplate === template.id ? 'text-lichen-soft' : 'text-lichen'}`}
          >
            {template.displayName}
          </h3>
          <p className="text-lichen-soft text-sm">{template.description}</p>
        </button>
      ))}
    </div>
  );
}
