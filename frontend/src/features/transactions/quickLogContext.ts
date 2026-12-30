import { createContext, useContext } from "react";

import type { QuickLogMode } from "./QuickLogDrawer";

export interface QuickLogOpenOptions {
  initialGoalId?: number | null;
  initialType?: QuickLogMode;
}

export interface QuickLogContextValue {
  openQuickLog: (options?: QuickLogOpenOptions) => void;
}

export const QuickLogContext = createContext<QuickLogContextValue>({
  openQuickLog: () => {},
});

export function useQuickLog(): QuickLogContextValue {
  return useContext(QuickLogContext);
}
