import { useState } from 'react';
import type { BrandProfile, PublicBioData } from '@brand-studio/shared';

const KNOWN_LOCAL_LOGOS: Record<string, string> = {
  futurevision: '/logos/futurevision.png',
  nerdit: '/logos/nerdit.png',
};

export function resolveBrandLogoUrl(brand: Pick<BrandProfile | PublicBioData, 'id' | 'slug' | 'logoLightUrl'>): string | undefined {
  if (brand.logoLightUrl) return brand.logoLightUrl;
  return KNOWN_LOCAL_LOGOS[brand.id] ?? KNOWN_LOCAL_LOGOS[brand.slug];
}

export function BrandAvatar({
  brand,
  size = 'md',
}: {
  brand: Pick<BrandProfile | PublicBioData, 'id' | 'slug' | 'name' | 'logoLightUrl'> & {
    primaryColor?: string;
    creative?: { primaryColor: string };
  };
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgError, setImgError] = useState(false);
  const logoUrl = resolveBrandLogoUrl(brand);
  const bgColor = brand.creative?.primaryColor ?? brand.primaryColor ?? '#0f172a';
  const dim =
    size === 'sm' ? 'h-7 w-7 rounded-lg text-[11px]' : size === 'lg' ? 'h-14 w-14 rounded-2xl text-lg' : 'h-10 w-10 rounded-xl text-sm';

  if (logoUrl && !imgError) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-stone-200 bg-white p-1 shadow-2xs ${dim}`}
      >
        <img
          src={logoUrl}
          alt={`${brand.name} logo`}
          onError={() => setImgError(true)}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-black text-white shadow-2xs ${dim}`}
      style={{ backgroundColor: bgColor }}
      aria-hidden="true"
    >
      {brand.name.slice(0, 2).toUpperCase()}
    </span>
  );
}
