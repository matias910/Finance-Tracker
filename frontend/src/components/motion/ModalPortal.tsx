import type { ReactNode } from "react";
import { createPortal } from "react-dom";

interface ModalPortalProps {
  children: ReactNode;
}

/**
 * Renders full-screen fixed overlays directly into `document.body` so backdrops
 * always cover the full viewport (header + FAB included) and dialogs center
 * reliably regardless of page scroll height or ancestor transforms.
 */
export function ModalPortal({ children }: ModalPortalProps) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
