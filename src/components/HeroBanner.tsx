import React from 'react';
import { Heart, MessageCircle, ShoppingBag, ArrowDown } from 'lucide-react';
import { BeautyImage } from './BeautyImage';
import { StoreSettings } from '../types/store';

interface HeroBannerProps {
  onExploreClick: () => void;
  onOpenWhatsAppAdvice: () => void;
  settings?: StoreSettings;
}

export const HeroBanner: React.FC<HeroBannerProps> = ({
  onExploreClick,
  onOpenWhatsAppAdvice,
  settings,
}) => {
  const kicker = settings?.heroKicker || '✦ BIENVENIDA A TU LUGAR FELIZ';
  const rawTitle = settings?.heroTitle || 'Brilla a tu manera, nosotros ponemos la magia.';
  const subtitle =
    settings?.heroSubtitle ||
    'Maquillaje y cuidado personal elegido con amor para resaltar lo linda que eres. Arma tu bolsita a tu ritmo y pide fácil por WhatsApp.';
  const rawBadge = settings?.heroBadgeText;
  const isBadgeHidden = rawBadge?.trim() === '.';
  const badgeText = rawBadge !== undefined ? rawBadge.trim() : 'Hecho con amor para ti 💕';
  const rawButtonText = (settings?.heroButtonText || '').trim();
  const isDefaultCatalogCopy =
    !rawButtonText ||
    rawButtonText.includes('favoritos') ||
    rawButtonText === 'Explorar Catálogo' ||
    rawButtonText === 'Explorar Catálogo ✦';
  const buttonText = isDefaultCatalogCopy
    ? 'Ver catálogo de productos'
    : rawButtonText.replace(/\s*✦\s*$/, '').trim();
  const imageUrl =
    settings?.heroImageUrl || '/assets/aistudio/dulzara_hero_current.webp';

  // Render title with "ponemos la magia" styled naturally, cute & delicate
  const renderTitle = (title: string) => {
    const magicPhrase = 'ponemos la magia';
    const index = title.toLowerCase().indexOf(magicPhrase);
    if (index !== -1) {
      const before = title.substring(0, index);
      const match = title.substring(index, index + magicPhrase.length);
      const after = title.substring(index + magicPhrase.length);
      return (
        <>
          {before}
          <span className="relative inline-block text-[#A84B68] italic font-serif-brand font-normal">
            {match}
            {/* Subtle, dainty hand-drawn blush curve */}
            <svg
              aria-hidden="true"
              viewBox="0 0 220 10"
              fill="none"
              preserveAspectRatio="none"
              className="absolute -bottom-0.5 sm:-bottom-1 left-0 w-full h-1.5 sm:h-2 pointer-events-none overflow-visible"
            >
              <path
                d="M4 7.5C65 2.5 155 2.5 216 7"
                stroke="#E6C1CC"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            </svg>
          </span>
          {after}
        </>
      );
    }
    return title;
  };

  return (
    <div className="relative bg-gradient-to-b from-[#FCF8FA] via-[#FBF5F7]/80 to-[#FCF8FA] border-b border-[#DEC0CA]/40 overflow-hidden">
      {/* Decorative ambient watercolor blush spots */}
      <div
        className="absolute top-0 right-0 -mr-24 -mt-24 w-96 h-96 rounded-full bg-[#E6C1CC]/28 blur-3xl pointer-events-none"
        aria-hidden="true"
      />
      <div
        className="absolute bottom-0 left-0 -ml-20 -mb-20 w-80 h-80 rounded-full bg-[#F7ECEF]/80 blur-2xl pointer-events-none"
        aria-hidden="true"
      />

      {/* Subtle 4-pointed stars floating in background */}
      <span
        aria-hidden="true"
        className="select-none absolute top-6 left-[8%] text-[#A84B68]/20 text-2xl sm:text-3xl font-serif pointer-events-none animate-pulse"
      >
        ✦
      </span>
      <span
        aria-hidden="true"
        className="select-none absolute top-16 right-[10%] text-[#A84B68]/25 text-xl sm:text-2xl font-serif pointer-events-none"
      >
        ✦
      </span>
      <span
        aria-hidden="true"
        className="select-none absolute bottom-8 left-[45%] text-[#DEC0CA]/45 text-lg sm:text-xl font-serif pointer-events-none"
      >
        ✦
      </span>

      {/* Balanced vertical spacing for mobile, tablet, and all computer viewports */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 md:py-10 lg:py-12 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-7 md:gap-7 lg:gap-12 items-center">
          
          {/* Left Text Column */}
          <div className="md:col-span-6 lg:col-span-7 space-y-3.5 sm:space-y-4 lg:space-y-5">
            
            {/* Warm, unique & delicate welcome signature — soft petal aura fade, harmonious typography & twin pastel hearts */}
            <div className="relative inline-flex items-center gap-2 sm:gap-2.5 py-1.5 pl-3 pr-6 -ml-1 rounded-l-full bg-gradient-to-r from-[#F7ECEF] via-[#FBF5F7]/75 to-transparent select-none">
              {/* Dainty left raspberry sparkle */}
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center text-[#A84B68] text-xs sm:text-sm md:text-base font-serif leading-none shrink-0"
              >
                ✦
              </span>

              <span className="inline-flex flex-wrap items-baseline gap-x-1.5 text-[13.5px] sm:text-[15px] md:text-base lg:text-[17.5px] leading-snug">
                {kicker.toLowerCase().includes('lugar feliz') ? (
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="font-sans font-medium text-[#7A4E63] tracking-[0.01em]">
                      Bienvenida a
                    </span>
                    <span className="relative inline-block font-serif-brand italic font-semibold bg-gradient-to-r from-[#BC6480] via-[#A84B68] to-[#8F3B56] bg-clip-text text-transparent text-[15px] sm:text-[17px] md:text-[18.5px] lg:text-[20px]">
                      tu lugar feliz
                      {/* Delicate watercolor rose whisper curve */}
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 130 8"
                        fill="none"
                        preserveAspectRatio="none"
                        className="absolute -bottom-1 left-0 w-full h-1.5 pointer-events-none overflow-visible"
                      >
                        <path
                          d="M3 5.5C38 2 92 2 124 5"
                          stroke="#E6C1CC"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                        <circle cx="127" cy="4.8" r="1.3" fill="#A84B68" opacity="0.75" />
                      </svg>
                    </span>
                  </span>
                ) : (
                  <span className="font-serif-brand italic font-medium text-[#A84B68]">
                    {kicker.replace(/^✦\s*/, '').trim()}
                  </span>
                )}

                {/* Charming twin pastel hearts */}
                <span
                  aria-hidden="true"
                  className="inline-flex items-center self-center ml-0.5 shrink-0"
                >
                  <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-[17px] lg:h-[17px] text-[#A84B68] fill-[#E6C1CC] -rotate-6" />
                  <Heart className="w-2 h-2 sm:w-2.5 sm:h-2.5 text-[#A84B68]/80 fill-[#F7ECEF] -ml-0.5 -translate-y-1.5 rotate-12" />
                </span>
              </span>
            </div>

            {/* Main Title (H1) Playfair Display */}
            <h1 className="text-[28px] min-[390px]:text-[32px] sm:text-4xl md:text-[32px] lg:text-5xl xl:text-[54px] font-serif-brand font-semibold text-[#592B40] leading-[1.13] tracking-[-0.015em] text-balance">
              {renderTitle(rawTitle)}
            </h1>

            {/* Subtitle Plus Jakarta Sans */}
            <p className="text-[13.5px] sm:text-base md:text-[14.5px] lg:text-lg text-[#7A4E63] font-sans leading-[1.6] max-w-xl text-pretty">
              {subtitle}
            </p>

            {/* Balanced CTAs — velvet raspberry primary gradient & soft editorial secondary with WhatsApp semantic accent */}
            <div className="pt-1.5 sm:pt-2 flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={onExploreClick}
                className="btn-dulzara-primary group relative overflow-hidden min-h-[44px] sm:min-h-[48px] pl-4 pr-2.5 sm:pl-5 sm:pr-3 py-2 sm:py-2.5 rounded-full text-white font-semibold text-[13px] sm:text-sm tracking-[0.01em] animate-dulzara-cta-halo hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] inline-flex items-center justify-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {/* Periodic satin silk light sweep */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-dulzara-cta-sheen"
                />
                <ShoppingBag
                  className="relative w-4 h-4 text-white/95 shrink-0 animate-dulzara-bag-tilt"
                  aria-hidden="true"
                />
                <span className="relative leading-none">{buttonText}</span>
                <span
                  aria-hidden="true"
                  className="relative w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-white/18 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:translate-y-0.5"
                >
                  <ArrowDown className="w-3.5 h-3.5 stroke-[2.3] animate-dulzara-nudge" />
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenWhatsAppAdvice}
                className="btn-dulzara-secondary min-h-[44px] sm:min-h-[48px] px-4 sm:px-5 py-2 sm:py-2.5 font-medium text-xs sm:text-sm rounded-full inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-[#215B44] shrink-0" />
                <span className="leading-none">Asesoría por WhatsApp</span>
              </button>
            </div>
          </div>

          {/* Right Visual Column */}
          <div className="md:col-span-6 lg:col-span-5">
            <div className="relative mx-auto max-w-md sm:max-w-none">
              
              {/* Main Visual Frame */}
              <div className="relative rounded-2xl sm:rounded-3xl overflow-hidden shadow-md sm:shadow-lg border-2 border-[#FFFDFB] ring-1 ring-[#DEC0CA]/45 bg-[#FFFDFB] group">
                <BeautyImage
                  src={imageUrl}
                  alt="Dulzara Belleza y Cuidado Personal"
                  priority={true}
                  sizePreset="hero"
                  width={960}
                  height={536}
                  className="w-full h-48 sm:h-72 md:h-[320px] lg:h-[390px] xl:h-[410px]"
                  imgClassName="object-center transition-transform duration-700 ease-out group-hover:scale-[1.02]"
                />

                {/* Única etiqueta flotante delicada y limpia en una esquina con icono de corazón */}
                {!isBadgeHidden && (
                  <div
                    className={`absolute bottom-2.5 left-2.5 sm:bottom-3.5 sm:left-3.5 lg:bottom-4 lg:left-4 bg-[#FFFDFB]/95 backdrop-blur-md rounded-full ${
                      badgeText ? 'px-3 sm:px-3.5 lg:px-4 py-1.5 sm:py-1.5 lg:py-2 gap-1.5 sm:gap-2' : 'p-2 sm:p-2.5'
                    } border border-[#DEC0CA]/60 shadow-md flex items-center text-[11px] sm:text-xs font-semibold text-[#592B40] max-w-[calc(100%-20px)]`}
                  >
                    <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#A84B68] fill-[#A84B68] shrink-0" />
                    {badgeText ? <span className="truncate leading-none">{badgeText}</span> : null}
                  </div>
                )}
              </div>

              {/* Sutil destello de 4 puntas de marca cerca a la foto */}
              <div
                aria-hidden="true"
                className="hidden sm:flex absolute -top-2.5 right-2 md:-top-3 md:-right-2.5 lg:-top-3 lg:-right-3 w-8 h-8 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/60 items-center justify-center text-[#A84B68] text-base font-serif shadow-xs z-10"
              >
                ✦
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
