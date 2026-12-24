'use client';

import { motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { DemoNotice } from '@/components/layout/DemoNotice';
import { MossGround, MossPath } from '@/components/moss/MossGround';
import { PositionsProvider } from '@/components/positions/PositionsProvider';
import { TemplateParamsForm } from '@/components/sequence/TemplateParamsForm';
import { TemplateSelector, templateRowId } from '@/components/sequence/TemplateSelector';
import { Clearing } from '@/components/ui/Clearing';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useSequencer } from '@/hooks/useSequencer';
import { useTemplateParams } from '@/hooks/useTemplateParams';
import { TEMPLATE_REGISTRY } from '@/lib/sequencer/templates';
import { validateTemplateParams } from '@/lib/validation/templateParams';
import type { TemplateId } from '@/types/sequencer';

const SETUP = 'sequence-setup-clearing';

function SequenceTemplatePicker() {
  const still = useReducedMotion() ?? false;
  const isStacked = useMediaQuery('(max-width: 1279px)');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { createPlan } = useSequencer();
  const { values, setValue, hydrate, buildParams, loan, vaults } = useTemplateParams();
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateId | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldErrors = selectedTemplate
    ? validateTemplateParams(selectedTemplate, values, loan, vaults)
    : {};

  // Hydrate from the deep link (position cards link here with pre-filled params).
  useEffect(() => {
    const raw: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      raw[key] = value;
    });

    // Cast to the named TemplateId union: an own key of TEMPLATE_REGISTRY is one.
    const template = Object.hasOwn(TEMPLATE_REGISTRY, raw.template ?? '')
      ? (raw.template as TemplateId)
      : null;
    if (template) setSelectedTemplate(template);
    hydrate(raw, template);
  }, [searchParams, hydrate]);

  const handleSubmit = async () => {
    if (!selectedTemplate) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const plan = await createPlan(selectedTemplate, buildParams(selectedTemplate));
      if (plan) {
        router.push(`/sequence/${plan.id}`);
      }
    } catch (err) {
      console.error(err);
      // createPlan rethrows the server's message — surface it instead of a
      // native alert(), which reads as phishing inside a wallet app.
      setError(err instanceof Error ? err.message : 'Failed to create plan');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isPendleWithoutPosition = selectedTemplate === 'exitPendle' && !values.ptAddress;

  return (
    <main className="flex min-h-[calc(100dvh-80px)] flex-col xl:flex-row">
      <Clearing
        tone="fern"
        bleed="top left"
        flush
        className="px-1 pb-10 pt-3 sm:px-6 xl:w-[600px] xl:shrink-0 xl:self-start xl:pr-0"
      >
        <h1 className="px-4 font-display text-4xl font-black leading-tight md:text-5xl">
          Choose a sequence
        </h1>
        <div className="mt-6">
          <TemplateSelector
            selectedTemplate={selectedTemplate}
            onSelect={(templateId) => {
              setSelectedTemplate(templateId);
              setError(null);
              // Below the list the form can open out of sight.
              if (isStacked) {
                requestAnimationFrame(() =>
                  document
                    .getElementById(SETUP)
                    ?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' }),
                );
              }
            }}
          />
        </div>
        <DemoNotice className="px-4 pt-6" />
      </Clearing>

      {selectedTemplate && (
        <div className="flex flex-1 flex-col pb-12 pt-14 xl:pb-[72px] xl:pl-[92px] xl:pt-0">
          <Clearing
            id={SETUP}
            bleed={isStacked ? 'left right' : 'top right'}
            bank={isStacked ? { top: 120 } : { 'bottom right': 150 }}
            flush
            className="flex-1 px-5 pb-14 pt-9 sm:px-10 xl:px-14"
          >
            <motion.section
              key={selectedTemplate}
              initial={still ? false : { opacity: 0, x: -40 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: 'spring', stiffness: 170, damping: 24, delay: 0.08 }}
              aria-labelledby="sequence-setup"
              className="max-w-[640px]"
            >
              <h2 id="sequence-setup" className="font-display text-[28px] font-bold leading-tight">
                Set up this sequence
              </h2>
              {isPendleWithoutPosition ? (
                <p className="mt-4 text-[17px]">
                  Please use the Exit button from your{' '}
                  <Link href="/dashboard" className="link">
                    Pendle position
                  </Link>
                  .
                </p>
              ) : (
                <>
                  <div className="mt-6">
                    <TemplateParamsForm
                      templateId={selectedTemplate}
                      values={values}
                      errors={fieldErrors}
                      loan={loan}
                      vaults={vaults}
                      setValue={setValue}
                    />
                  </div>
                  {error && (
                    <div className="mt-6">
                      <WarningBanner message={error} variant="error" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={isSubmitting || Object.keys(fieldErrors).length > 0}
                    className="btn btn-primary btn-lg mt-8 w-full sm:w-auto"
                  >
                    {isSubmitting ? 'Creating plan' : 'Create Sequence Plan'}
                  </button>
                </>
              )}
            </motion.section>
          </Clearing>
        </div>
      )}
      {selectedTemplate && !isStacked && (
        <MossPath from={templateRowId(selectedTemplate)} to={SETUP} />
      )}
    </main>
  );
}

export default function SequencePage() {
  return (
    <MossGround edges={{ bottom: 90, 'bottom right': 440 }} className="min-h-dvh">
      <AppHeader />
      {/* useSearchParams() needs a Suspense boundary or the whole route
            deopts to client-side rendering and `next build` fails. */}
      <Suspense fallback={null}>
        <PositionsProvider>
          <SequenceTemplatePicker />
        </PositionsProvider>
      </Suspense>
    </MossGround>
  );
}
