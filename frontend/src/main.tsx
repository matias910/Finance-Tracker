import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";

import { App } from "./App";
import { AppSettingsProvider } from "./lib/appSettings";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      // Allow GET queries to execute when offline so the Service Worker
      // can serve last-synced read-only responses from Cache Storage.
      networkMode: "always",
    },
    mutations: {
      // Strictly require network connectivity for all mutations (ADR-001 #10).
      networkMode: "online",
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppSettingsProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </AppSettingsProvider>
  </StrictMode>,
);
