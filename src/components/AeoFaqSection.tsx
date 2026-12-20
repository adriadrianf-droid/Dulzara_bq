import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { AeoFaqItem } from '../utils/seoAeoContent';

interface AeoFaqSectionProps {
  title?: string;
  subtitle?: string;
  faqs: AeoFaqItem[];
  className?: string;
  openFirstByDefault?: boolean;
}

export const AeoFaqSection: React.FC<AeoFaqSectionProps> = ({
  title = 'Preguntas frecuentes',
  subtitle = 'Respuestas claras sobre nuestros productos originales, entregas en Barranquilla y asesoría de tonos.',
  faqs,
  className = '',
  openFirstByDefault = false,
}) => {
  if (!Array.isArray(faqs) || faqs.length === 0) return null;

  return (
    <section
      aria-label={title}
      className={`max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-7 sm:py-10 ${className}`}
    >
      <div className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/50 p-5 sm:p-7 lg:p-8 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.14)]">
        <div className="max-w-2xl space-y-1.5 mb-5 sm:mb-6">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#A84B68]">
            <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/60 rounded-full" />
            <span>Guía Rápida Dulzara</span>
            <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40] leading-tight">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>

        <div className="divide-y divide-[#DEC0CA]/40 border-t border-[#DEC0CA]/40">
          {faqs.map((faq, idx) => (
            <details
              key={faq.question}
              open={openFirstByDefault && idx === 0 ? true : undefined}
              className="group py-3.5 sm:py-4"
            >
              <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-4 cursor-pointer text-left text-xs sm:text-sm font-semibold text-[#592B40] hover:text-[#A84B68] transition-colors">
                <span className="leading-snug">{faq.question}</span>
                <span
                  aria-hidden="true"
                  className="w-7 h-7 rounded-full bg-[#FBF5F7] border border-[#DEC0CA]/55 flex items-center justify-center shrink-0 text-[#A84B68] transition-transform duration-200 group-open:rotate-180 group-open:bg-[#F7ECEF]"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </summary>
              <p className="pt-2.5 pr-8 text-xs sm:text-[13px] text-[#7A4E63] leading-relaxed max-w-3xl">
                {faq.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
};
