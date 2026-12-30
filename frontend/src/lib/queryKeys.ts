import type { QueryClient } from "@tanstack/react-query";

export const queryKeys = {
  me: ["auth", "me"] as const,
  dashboard: (params: Record<string, unknown>) => ["dashboard", params] as const,
  dashboardAll: ["dashboard"] as const,
  health: ["health"] as const,
  fx: ["fx", "current"] as const,
  accounts: ["accounts"] as const,
  transactions: (params: Record<string, unknown>) => ["transactions", params] as const,
  transactionsAll: ["transactions"] as const,
  scheduled: ["scheduled"] as const,
  categories: ["transactions", "categories"] as const,
  categoryCaps: ["category-caps"] as const,
  goals: ["goals"] as const,
  settings: ["settings"] as const,
  sheetsStatus: ["integrations", "sheets-status"] as const,
};

export function invalidateFinanceData(queryClient: QueryClient): Promise<void[]> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll }),
    queryClient.invalidateQueries({ queryKey: queryKeys.health }),
    queryClient.invalidateQueries({ queryKey: queryKeys.fx }),
    queryClient.invalidateQueries({ queryKey: queryKeys.accounts }),
    queryClient.invalidateQueries({ queryKey: queryKeys.transactionsAll }),
    queryClient.invalidateQueries({ queryKey: queryKeys.scheduled }),
    queryClient.invalidateQueries({ queryKey: queryKeys.categories }),
    queryClient.invalidateQueries({ queryKey: queryKeys.categoryCaps }),
    queryClient.invalidateQueries({ queryKey: queryKeys.goals }),
    queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
  ]);
}
