import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { haptics } from "../../lib/haptics";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  role?: "tablist" | "group";
  size?: "sm" | "md";
  className?: string;
}

interface ThumbRect {
  left: number;
  width: number;
  ready: boolean;
}

/**
 * Reusable accessible segmented control with a compositor-only gliding glass thumb
 * (`translate3d`). Updates thumb `width` directly without animating width so rounded
 * corners stay razor-sharp, snaps silently on initial mount, and triggers `haptics.tap()`.
 */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  role = "group",
  size = "sm",
  className = "",
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasSnappedRef = useRef(false);
  const [thumb, setThumb] = useState<ThumbRect>({ left: 0, width: 0, ready: false });
  const [animateThumb, setAnimateThumb] = useState(false);

  const measure = useCallback(() => {
    const activeBtn = buttonRefs.current[value];
    if (!activeBtn) return;
    const nextLeft = activeBtn.offsetLeft;
    const nextWidth = activeBtn.offsetWidth;
    setThumb((prev) => {
      if (prev.ready && prev.left === nextLeft && prev.width === nextWidth) {
        return prev;
      }
      return { left: nextLeft, width: nextWidth, ready: nextWidth > 0 };
    });
    if (nextWidth > 0 && !hasSnappedRef.current) {
      hasSnappedRef.current = true;
    } else if (nextWidth > 0 && !animateThumb) {
      setAnimateThumb(true);
    }
  }, [value, animateThumb]);

  useLayoutEffect(() => {
    measure();
  }, [measure, options]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const isTablist = role === "tablist";
  const trackPadding = size === "md" ? "p-1" : "p-0.5";
  const buttonPadding = size === "md" ? "px-3.5 py-1.5" : "px-3 py-1.5";
  const thumbInset = size === "md" ? "top-1 bottom-1" : "top-0.5 bottom-0.5";

  const handleSelect = (nextValue: T) => {
    if (nextValue === value) return;
    haptics.tap();
    onChange(nextValue);
  };

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      className={`glass-segment-track relative inline-flex items-center rounded-full ${trackPadding} ${className}`}
    >
      {thumb.ready && (
        <span
          aria-hidden="true"
          data-testid="segmented-thumb"
          style={{
            width: `${thumb.width}px`,
            transform: `translate3d(${thumb.left}px, 0, 0)`,
          }}
          className={`glass-segment-active pointer-events-none absolute left-0 rounded-full ${thumbInset} ${
            animateThumb
              ? "transition-transform duration-[var(--dur-med)] ease-[var(--ease-emphasized)]"
              : "transition-none"
          }`}
        />
      )}

      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              buttonRefs.current[opt.value] = node;
            }}
            type="button"
            role={isTablist ? "tab" : undefined}
            aria-selected={isTablist ? active : undefined}
            aria-pressed={!isTablist ? active : undefined}
            onClick={() => handleSelect(opt.value)}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-full ${buttonPadding} text-xs font-medium transition-colors duration-[var(--dur-fast)] ${
              active
                ? thumb.ready
                  ? "text-ink"
                  : "glass-segment-active"
                : "text-muted hover:text-ink"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
}
