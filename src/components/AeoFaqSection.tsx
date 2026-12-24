import React, { useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { AeoComparisonTable, AeoFaqItem } from '../utils/seoAeoContent';

interface AeoFaqSectionProps {
  id?: string;
  title?: string;
  subtitle?: string;
  faqs: AeoFaqItem[];
  comparisonTable?: AeoComparisonTable | null;
  className?: string;
  /** Whether the outer FAQ drawer starts expanded (defaults to false for clean storefront pacing) */
  defaultExpanded?: boolean;
  /** Whether the first individual question starts open when the drawer is expanded */
  openFirstByDefault?: boolean;
}

/**
 * Interactive Boutique FAQ Section (SEO/AEO/GEO-Safe).
 *
 * Visual UX:
 * - Collapsed by default into a refined Dulzara trigger card so catalog & storefront views stay clean.
 * - Smooth two-level interaction: expand the FAQ drawer, then toggle individual questions cleanly.
 *
 * SEO/AEO/GEO Guarantee:
 * - Every `<h2>` question and `<p>` answer remains ALWAYS mounted in the initial DOM
 *   using CSS Grid height transitions (`grid-rows-[0fr]` <-> `grid-rows-[1fr]` + `overflow-hidden`),
 *   with zero conditional unmounting when toggling sections or items.
 */
export const AeoFaqSection: React.FC<AeoFaqSectionProps> = ({
  id,
  title = 'Preguntas frecuentes sobre Dulzara',
  subtitle = 'Respuestas claras sobre nuestros productos originales, entregas en Barranquilla y asesoría de tonos.',
  faqs,
  comparisonTable = null,
  className = '',
  defaultExpanded = false,
  openFirstByDefault = false,
}) => {
  const [isSectionOpen, setIsSectionOpen] = useState<boolean>(defaultExpanded);
  const [openQuestionIndex, setOpenQuestionIndex] = useState<number | null>(
    openFirstByDefault ? 0 : null
  );
  const baseId = useId();
  const panelId = `${baseId}-faq-panel`;

  // Auto-expand cleanly if user jumps directly to this section via hash anchor (e.g. #preguntas-clave)
  useEffect(() => {
    if (typeof window === 'undefined' || !id) return;
    const syncFromHash = () => {
      if (window.location.hash === `#${id}`) {
        setIsSectionOpen(true);
      }
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [id]);

  const hasFaqs = Array.isArray(faqs) && faqs.length > 0;
  const hasTable = Boolean(comparisonTable && comparisonTable.rows.length > 0);
  if (!hasFaqs && !hasTable) return null;

  const questionCountLabel = `${faqs.length} ${faqs.length === 1 ? 'pregunta' : 'preguntas'}`;

  const handleToggleQuestion = (idx: number) => {
    setOpenQuestionIndex((prev) => (prev === idx ? null : idx));
  };

  return (
    <section
      id={id}
      aria-label={title}
      className={`max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-6 sm:py-9 space-y-6 scroll-mt-24 ${className}`}
    >
      {/* Optional Dynamic HTML Comparison Table (always visible for editorial & hub clarity) */}
      {hasTable && comparisonTable && (
        <div
          id={comparisonTable.id}
          className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/55 p-5 sm:p-7 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.14)] space-y-4 scroll-mt-24"
        >
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#A84B68]">
              <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/60 rounded-full" />
              <span>Comparativa Dulzara</span>
              <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
            </div>
            <h2 className="text-lg sm:text-xl font-serif-brand font-semibold text-[#592B40] leading-tight">
              {comparisonTable.title}
            </h2>
            {comparisonTable.caption && (
              <p className="text-xs text-[#7A4E63] leading-relaxed">
                {comparisonTable.caption}
              </p>
            )}
          </div>

          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full text-left border-collapse min-w-[540px]">
              <thead>
                <tr className="bg-[#FBF5F7] border-y border-[#DEC0CA]/55">
                  {comparisonTable.headers.map((header) => (
                    <th
                      key={header}
                      scope="col"
                      className="py-2.5 px-3 text-[11px] sm:text-xs font-semibold uppercase tracking-wide text-[#592B40]"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEC0CA]/35 text-xs sm:text-[13px] text-[#592B40]">
                {comparisonTable.rows.map((row, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-[#FCF8FA]/70 transition-colors">
                    {row.map((cell, cellIdx) => (
                      <td
                        key={cellIdx}
                        className={`py-2.5 px-3 align-top leading-relaxed ${
                          cellIdx === 0 ? 'font-semibold text-[#592B40]' : 'text-[#7A4E63]'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Interactive Boutique FAQ Container — All H2 Questions & P Answers Permanently Mounted in DOM */}
      {hasFaqs && (
        <div
          className={`rounded-3xl bg-[#FFFDFB] border transition-colors duration-200 p-4 sm:p-6 lg:p-7 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.14)] ${
            isSectionOpen ? 'border-[#DEC0CA]/75' : 'border-[#DEC0CA]/55 hover:border-[#A84B68]/45'
          }`}
        >
          {/* Compact Boutique Trigger Header */}
          <button
            type="button"
            onClick={() => setIsSectionOpen((prev) => !prev)}
            aria-expanded={isSectionOpen}
            aria-controls={panelId}
            className="w-full min-h-[52px] flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A84B68]/40 focus-visible:ring-offset-2 rounded-2xl"
          >
            <div className="space-y-1 min-w-0">
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#A84B68]">
                <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/60 rounded-full" />
                <span>Guía Rápida Dulzara</span>
                <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
              </div>
              <p className="text-lg sm:text-xl font-serif-brand font-semibold text-[#592B40] group-hover:text-[#A84B68] transition-colors leading-tight">
                {title}
              </p>
              <p className="text-xs sm:text-[13px] text-[#7A4E63] leading-relaxed">
                {subtitle ? `${subtitle} · ` : ''}
                <span className="font-medium text-[#592B40] tabular-nums">
                  {questionCountLabel}
                </span>
              </p>
            </div>

            <span
              className={`self-start sm:self-center shrink-0 inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-full border text-xs font-semibold leading-none transition-all duration-200 ${
                isSectionOpen
                  ? 'bg-[#A84B68] text-white border-[#A84B68] shadow-xs'
                  : 'bg-[#FBF5F7] text-[#A84B68] border-[#DEC0CA]/70 group-hover:bg-[#F7ECEF] group-hover:border-[#A84B68]/65'
              }`}
            >
              <span>{isSectionOpen ? 'Ocultar preguntas' : 'Ver preguntas'}</span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 transition-transform duration-300 ease-out ${
                  isSectionOpen ? 'rotate-180' : 'rotate-0'
                }`}
                aria-hidden="true"
              />
            </span>
          </button>

          {/* Outer Smooth Grid Collapse (ALWAYS mounted in DOM — zero conditional unmounting) */}
          <div
            id={panelId}
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
              isSectionOpen
                ? 'grid-rows-[1fr] opacity-100'
                : 'grid-rows-[0fr] opacity-0 pointer-events-none'
            }`}
          >
            <div className="overflow-hidden">
              <div className="pt-4 mt-4 sm:pt-5 sm:mt-5 border-t border-[#DEC0CA]/40 space-y-2.5">
                {faqs.map((faq, idx) => {
                  const isItemOpen = openQuestionIndex === idx;
                  const answerId = `${baseId}-faq-answer-${idx}`;

                  return (
                    <article
                      key={faq.question}
                      className={`rounded-2xl border transition-all duration-200 ${
                        isItemOpen
                          ? 'bg-[#FFFDFB] border-[#A84B68]/50 shadow-[0_6px_18px_-14px_rgba(168,75,104,0.28)]'
                          : 'bg-[#FCF8FA]/80 border-[#DEC0CA]/45 hover:border-[#A84B68]/35'
                      }`}
                    >
                      <h2 className="m-0">
                        <button
                          type="button"
                          onClick={() => handleToggleQuestion(idx)}
                          aria-expanded={isItemOpen}
                          aria-controls={answerId}
                          tabIndex={isSectionOpen ? 0 : -1}
                          className="w-full min-h-[48px] px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A84B68]/40 rounded-2xl"
                        >
                          <span
                            className={`text-sm sm:text-[15px] font-serif-brand font-semibold leading-snug transition-colors ${
                              isItemOpen ? 'text-[#A84B68]' : 'text-[#592B40]'
                            }`}
                          >
                            {faq.question}
                          </span>
                          <span
                            className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 transition-all duration-200 ${
                              isItemOpen
                                ? 'bg-[#F7ECEF] border-[#A84B68]/45 text-[#A84B68]'
                                : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63]'
                            }`}
                            aria-hidden="true"
                          >
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${
                                isItemOpen ? 'rotate-180' : 'rotate-0'
                              }`}
                            />
                          </span>
                        </button>
                      </h2>

                      {/* Individual Answer Smooth Grid Collapse (ALWAYS mounted in DOM) */}
                      <div
                        id={answerId}
                        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                          isItemOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <p className="px-4 pb-4 sm:px-5 sm:pb-4.5 pt-0.5 text-xs sm:text-[13px] text-[#7A4E63] leading-relaxed">
                            {faq.answer}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
