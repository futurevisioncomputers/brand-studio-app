import type { SocialConnectionSummary, SocialPlatform } from '@brand-studio/shared';

export const PLATFORM_DISPLAY_META: Record<
  SocialPlatform,
  { label: string; badgeClass: string; iconBgClass: string }
> = {
  instagram: {
    label: 'Instagram',
    badgeClass: 'border-pink-200 bg-pink-50 text-pink-900',
    iconBgClass: 'text-pink-600',
  },
  facebook: {
    label: 'Facebook',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-900',
    iconBgClass: 'text-blue-600',
  },
  youtube: {
    label: 'YouTube',
    badgeClass: 'border-red-200 bg-red-50 text-red-900',
    iconBgClass: 'text-red-600',
  },
  linkedin: {
    label: 'LinkedIn',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-900',
    iconBgClass: 'text-sky-700',
  },
  pinterest: {
    label: 'Pinterest',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-900',
    iconBgClass: 'text-rose-600',
  },
  google_business: {
    label: 'Google Business',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    iconBgClass: 'text-emerald-700',
  },
  threads: {
    label: 'Threads',
    badgeClass: 'border-neutral-300 bg-neutral-100 text-neutral-900',
    iconBgClass: 'text-neutral-900',
  },
  bluesky: {
    label: 'Bluesky',
    badgeClass: 'border-sky-300 bg-sky-50 text-sky-900',
    iconBgClass: 'text-sky-500',
  },
};

/** Renders recognizable brand vector icons for each supported social platform. */
export function SocialPlatformIcon({
  platform,
  className = 'h-3.5 w-3.5 shrink-0',
}: {
  platform: SocialPlatform;
  className?: string;
}) {
  switch (platform) {
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.4H8v3h2.6V21h2.9Z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2 12a28 28 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28 28 0 0 0 22 12a28 28 0 0 0-.4-4.8ZM10 15.2V8.8L15.6 12 10 15.2Z" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M6.5 8.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4ZM4.8 10h3.4v9.5H4.8V10Zm5.5 0h3.2v1.3h.1c.5-.9 1.6-1.6 3.2-1.6 3.4 0 4 2.2 4 5.1v4.7h-3.4v-4.2c0-1 0-2.3-1.4-2.3s-1.6 1.1-1.6 2.2v4.3h-3.4V10Z" />
        </svg>
      );
    case 'pinterest':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2a10 10 0 0 0-3.6 19.3c0-.8 0-1.8.2-2.7l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.4 1.8-2.4.9 0 1.3.6 1.3 1.4 0 .9-.6 2.1-.9 3.3-.2 1 .5 1.8 1.5 1.8 1.8 0 3-2.3 3-5 0-2.1-1.4-3.6-3.9-3.6-2.8 0-4.6 2.1-4.6 4.4 0 .8.2 1.4.6 1.8.2.2.2.3.1.5l-.2.8c0 .2-.2.3-.4.2-1.3-.5-1.9-2-1.9-3.6 0-2.7 2.3-5.9 6.8-5.9 3.6 0 6 2.6 6 5.4 0 3.7-2.1 6.5-5.1 6.5-1 0-2-.5-2.3-1.2l-.6 2.5c-.2.9-.8 2-1.2 2.7A10 10 0 1 0 12 2Z" />
        </svg>
      );
    case 'google_business':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <path d="M3 9l1.5-5h15L21 9" />
          <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
          <path d="M5 12v8h14v-8" />
        </svg>
      );
    case 'threads':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <path d="M19 12a7 7 0 1 0-3 5.7" />
          <path d="M15 11.5c0-2-1.2-3.5-3.2-3.5s-3.3 1.4-3.3 3.5c0 2 1.4 3.5 3.4 3.5 1.9 0 3.1-1.3 3.1-3.5 0 2.7 1.3 4 2.7 4 1.3 0 2.3-1.1 2.3-3.5" />
        </svg>
      );
    case 'bluesky':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 10.8c-1.1-2.2-4-6-6.9-7.4C3.3 2.5 2 3.1 2 5.4c0 1.9.7 5.1 1.5 6.3 1.1 1.7 3 2.3 4.9 2.1-2.3.4-4.2 1.6-2.4 4.5 1.8 2.9 4.5 1.4 6-1.4 1.5 2.8 4.2 4.3 6 1.4 1.8-2.9-.1-4.1-2.4-4.5 1.9.2 3.8-.4 4.9-2.1.8-1.2 1.5-4.4 1.5-6.3 0-2.3-1.3-2.9-3.1-2-2.9 1.4-5.8 5.2-6.9 7.4Z" />
        </svg>
      );
  }
}

/** Shows crisp social platform pills plus connected account handle/page for each target destination. */
export function TargetPlatformRow({
  platforms,
  connections = [],
}: {
  platforms: readonly SocialPlatform[];
  connections?: readonly SocialConnectionSummary[];
}) {
  if (platforms.length === 0) {
    return <span className="text-[11px] font-semibold text-amber-700">No social platforms selected</span>;
  }

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {platforms.map((platform) => {
        const meta = PLATFORM_DISPLAY_META[platform];
        const conn = connections.find((c) => c.platform === platform);
        const destLabel = conn?.connected ? conn.accountLabel || conn.accountId || 'Connected' : 'Not connected';
        return (
          <span
            key={platform}
            title={`${meta.label}: ${destLabel}`}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${meta.badgeClass}`}
          >
            <SocialPlatformIcon platform={platform} className={`h-3.5 w-3.5 shrink-0 ${meta.iconBgClass}`} />
            <span>{meta.label}</span>
            <span className={`font-semibold ${conn?.connected ? 'opacity-80' : 'text-rose-700'}`}>
              · {destLabel}
            </span>
          </span>
        );
      })}
    </div>
  );
}
