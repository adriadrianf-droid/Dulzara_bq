import React from 'react';
import type { AeoComparisonTable, AeoFaqItem } from '../utils/seoAeoContent';

interface AeoFaqSectionProps {
  id?: string;
  title?: string;
  subtitle?: string;
  faqs: AeoFaqItem[];
  comparisonTable?: AeoComparisonTable | null;
  className?: string;
  openFirstByDefault?: boolean;
}

export const AeoFaqSection: React.FC<AeoFaqSectionProps> = ({
  id,
  title = 'Preguntas frecuentes sobre Dulzara',
  subtitle = 'Respuestas claras sobre nuestros productos originales, entregas en Barranquilla y asesoría de tonos.',
  faqs,
  comparisonTable = null,
  className = '',
}) => {
  const hasFaqs = Array.isArray(faqs) && faqs.length > 0;
  const hasTable = Boolean(comparisonTable && comparisonTable.rows.length > 0);
  if (!hasFaqs && !hasTable) return null;

  return (
    <section
      id={id}
      aria-label={title}
      className={`max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-7 sm:py-10 space-y-6 scroll-mt-24 ${className}`}
    >
      {/* Optional Dynamic HTML Comparison Table */}
      {hasTable && comparisonTable && (
        <div
          id={comparisonTable.id}
          className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/50 p-5 sm:p-7 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.14)] space-y-4 scroll-mt-24"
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

      {/* Visible Semantic AEO Q&A Blocks (H2 conversational 8+ word questions + direct 2-sentence answers) */}
      {hasFaqs && (
        <div className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/50 p-5 sm:p-7 lg:p-8 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.14)]">
          <div className="max-w-2xl space-y-1.5 mb-5 sm:mb-6">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#A84B68]">
              <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/60 rounded-full" />
              <span>Guía Rápida Dulzara</span>
              <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
            </div>
            <p className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40] leading-tight">
              {title}
            </p>
            {subtitle && (
              <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 pt-4 border-t border-[#DEC0CA]/40">
            {faqs.map((faq) => (
              <article
                key={faq.question}
                className="rounded-2xl bg-[#FCF8FA]/80 border border-[#DEC0CA]/45 p-4 sm:p-5 space-y-2"
              >
                <h2 className="text-sm sm:text-[15px] font-serif-brand font-semibold text-[#592B40] leading-snug">
                  {faq.question}
                </h2>
                <p className="text-xs sm:text-[13px] text-[#7A4E63] leading-relaxed">
                  {faq.answer}
                </p>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
