import type { ReactNode } from "react";

import { useAnimatedPresence, type AnimatedPresenceOptions } from "./useAnimatedPresence";

interface CollapsibleProps {
  open: boolean;
  children: ReactNode;
  className?: string;
  durationMs?: number;
  presenceOptions?: AnimatedPresenceOptions;
}

/**
 * GPU-friendly height + opacity accordion powered by CSS Grid (`0fr` <-> `1fr`).
 * Uses `useAnimatedPresence` so collapsed content unmounts after exit (no hidden focus traps).
 * Adds slight inner padding compensated by negative margin so input focus rings are never clipped.
 */
export function Collapsible({
  open,
  children,
  className = "",
  durationMs = 220,
  presenceOptions,
}: CollapsibleProps) {
  const { mounted, state } = useAnimatedPresence(open, durationMs, presenceOptions);

  if (!mounted) return null;

  const expanded = state === "open";

  return (
    <div
      data-state={state}
      aria-hidden={!expanded}
      className={`grid transition-[grid-template-rows,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
        expanded ? "grid-rows-[1fr] opacity-100" : "pointer-events-none grid-rows-[0fr] opacity-0"
      } ${className}`}
    >
      <div className="min-h-0 overflow-hidden p-1 -m-1">{children}</div>
    </div>
  );
}
