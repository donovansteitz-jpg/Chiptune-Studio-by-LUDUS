import { useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setBaseUrl } from "@workspace/api-client-react";
import { Route, Switch, Router as WouterRouter, useLocation } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Header } from "@/components/site-shell";
import HomePage from "@/pages/home";
import StorePage from "@/pages/store";
import KaiOSPage from "@/pages/kaios";
import ChipTuningPage from "@/pages/chip-tuning";
import NotFound from "@/pages/not-found";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

// The catalog API can live on another host (for example Render) while the
// storefront is served from a static host. An empty value keeps same-origin.
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
setBaseUrl(apiBaseUrl ? apiBaseUrl.replace(/\/$/, "") : null);

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location]);
  return null;
}

function Routes() {
  return (
    <>
      <Header />
      <ScrollToTop />
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/store" component={StorePage} />
          <Route path="/kaios" component={KaiOSPage} />
          <Route path="/chip-tuning" component={ChipTuningPage} />
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
    </>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Routes />
        </TooltipProvider>
      </QueryClientProvider>
      <Toaster />
    </WouterRouter>
  );
}

export default App;
