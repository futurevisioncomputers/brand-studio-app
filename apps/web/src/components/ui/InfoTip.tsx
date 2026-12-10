import { useEffect, useRef, useState } from 'react';
import { Info, X } from 'lucide-react';
import { HELP_TEXT, type HelpId } from '../../help/helpText';

const HELP_STORAGE_KEY = 'brand-studio:show-help-icons';

export function readShowHelpIconsPref(): boolean {
  try {
    const raw = window.localStorage.getItem(HELP_STORAGE_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function writeShowHelpIconsPref(value: boolean): void {
  try {
    window.localStorage.setItem(HELP_STORAGE_KEY, value ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

/**
 * Plain-English (i) help popover.
 * - Desktop: hover after 300ms opens preview; click pins open; Esc / outside click closes.
 * - Phone (<1024px): tap opens a clean bottom sheet.
 * - Screen readers hear: "What is <title>?".
 */
export function InfoTip({
  helpId,
  label,
  visible = true,
  className = '',
}: {
  helpId: HelpId;
  label?: string;
  visible?: boolean;
  className?: string;
}) {
  const entry = HELP_TEXT[helpId];
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);

  const open = pinned || hovered;

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    }
    function onPointerDown(e: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPinned(false);
        setHovered(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  const accessibleName = `What is ${label || entry.title}?`;

  function handleMouseEnter() {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHovered(true);
    }, 300);
  }

  function handleMouseLeave() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHovered(false);
  }

  return (
    <span
      ref={rootRef}
      className={`relative inline-flex items-center align-middle ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        type="button"
        aria-label={accessibleName}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((v) => !v);
        }}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-stone-100 hover:text-teal-700 focus-visible:outline-2 focus-visible:outline-teal-700"
      >
        <Info className="h-4 w-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={entry.title}
          className="studio-animate-in fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-stone-200 bg-white p-6 pb-8 text-left text-sm shadow-2xl lg:absolute lg:inset-auto lg:left-1/2 lg:top-full lg:mt-1.5 lg:w-72 lg:-translate-x-1/2 lg:rounded-2xl lg:border lg:p-4 lg:text-xs lg:shadow-xl"
        >
          <div className="mb-2 flex items-start justify-between gap-2 lg:mb-1.5">
            <p className="text-base font-extrabold text-slate-900 lg:text-sm">{entry.title}</p>
            <button
              type="button"
              aria-label="Close help"
              onClick={() => {
                setPinned(false);
                setHovered(false);
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-stone-100 hover:text-slate-700 lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
            {pinned && (
              <button
                type="button"
                aria-label="Close help"
                onClick={() => {
                  setPinned(false);
                  setHovered(false);
                }}
                className="hidden rounded-lg p-1 text-slate-400 hover:bg-stone-100 hover:text-slate-700 lg:inline-flex"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <HelpBody entry={entry} />
        </div>
      )}
    </span>
  );
}

function HelpBody({ entry }: { entry: (typeof HELP_TEXT)[HelpId] }) {
  return (
    <div className="space-y-1.5 text-slate-600 leading-relaxed">
      <p>
        <strong className="text-slate-900">What:</strong> {entry.what}
      </p>
      <p>
        <strong className="text-slate-900">When:</strong> {entry.when}
      </p>
      {'placeholder' in entry && entry.placeholder && (
        <p className="rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px] text-slate-700 border border-stone-200/80">
          <strong className="text-slate-900">What to enter:</strong> {entry.placeholder}
        </p>
      )}
      {'next' in entry && entry.next && (
        <p>
          <strong className="text-slate-900">Next:</strong> {entry.next}
        </p>
      )}
      {'undo' in entry && entry.undo && (
        <p>
          <strong className="text-slate-900">Undo:</strong> {entry.undo}
        </p>
      )}
    </div>
  );
}
