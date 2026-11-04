import { useEffect, useRef, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Route, Switch, Router as WouterRouter, useLocation } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Header, PaymentNotice } from "@/components/site-shell";
import HomePage from "@/pages/home";
import StorePage from "@/pages/store";
import KaiOSPage from "@/pages/kaios";
import NotFound from "@/pages/not-found";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
if (!clerkPubKey) throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in the frontend environment.");

function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#d84227",
    colorForeground: "#222b3a",
    colorMutedForeground: "#727681",
    colorDanger: "#b9342c",
    colorBackground: "#fbf8f0",
    colorInput: "#fffdf7",
    colorInputForeground: "#222b3a",
    colorNeutral: "#222b3a",
    fontFamily: "'Space Grotesk', sans-serif",
    borderRadius: "0.45rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[#fbf8f0] rounded-xl w-[440px] max-w-full overflow-hidden border border-[#d7cec0]",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-[#222b3a] font-bold",
    headerSubtitle: "text-[#727681]",
    socialButtonsBlockButtonText: "text-[#222b3a] font-medium",
    formFieldLabel: "text-[#222b3a] font-medium",
    footerActionLink: "text-[#c7442c] font-semibold",
    footerActionText: "text-[#727681]",
    dividerText: "text-[#727681]",
    identityPreviewEditButton: "text-[#c7442c]",
    formFieldSuccessText: "text-[#426c57]",
    alertText: "text-[#9b3029]",
    logoBox: "rounded-lg",
    logoImage: "h-10 w-10",
    socialButtonsBlockButton: "border-[#d7cec0] bg-[#fffdf7] hover:bg-[#f1eadc]",
    formButtonPrimary: "bg-[#c7442c] hover:bg-[#a93623] text-white",
    formFieldInput: "border-[#d7cec0] bg-[#fffdf7] text-[#222b3a]",
    footerAction: "text-[#727681]",
    dividerLine: "bg-[#d7cec0]",
    alert: "bg-[#f8e4de] border-[#ecc3b7]",
    otpCodeFieldInput: "border-[#d7cec0] bg-[#fffdf7] text-[#222b3a]",
    formFieldRow: "text-[#222b3a]",
    main: "text-[#222b3a]",
  },
};

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function AuthRoute({ mode }: { mode: "sign-in" | "sign-up" }) {
  return (
    <main className="page-grid grain min-h-[100dvh] bg-[#f1eee5] px-4 py-12">
      <div className="mx-auto mb-8 flex max-w-5xl items-center justify-between">
        <a href={basePath || "/"} className="flex items-center gap-3 text-[#222b3a]">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-[#c7442c] font-mono text-sm font-bold text-[#fff8e8]">GC</span>
          <span className="font-bold tracking-tight">GHETTOCHIP <span className="font-mono text-xs font-normal text-[#76736e]">STUDIO</span></span>
        </a>
        <span className="mono text-[10px] uppercase tracking-[.18em] text-[#79766f]">A little noise goes a long way</span>
      </div>
      <div className="mx-auto max-w-5xl rounded-2xl border border-[#d7cec0] bg-[#fbf8f0] p-5 shadow-[0_18px_55px_rgba(42,38,31,.08)] sm:p-10">
        <div className="grid items-center gap-12 lg:grid-cols-[1fr_auto]">
          <div className="hidden max-w-md lg:block">
            <p className="mono text-xs uppercase tracking-[.2em] text-[#c7442c]">YOUR SOUND, YOUR CIRCUIT</p>
            <h1 className="mt-5 text-5xl font-bold leading-[.98] tracking-[-.06em] text-[#222b3a]">Back to the<br />beat machine.</h1>
            <p className="mt-5 leading-7 text-[#666a70]">Save your collection, keep your sound packs close, and pick up where the loop left off.</p>
            <div className="mt-8 flex items-center gap-3 border-t border-[#e0d8ca] pt-5">
              <span className="h-2 w-2 rounded-full bg-[#4b795d]" />
              <span className="mono text-[10px] uppercase tracking-widest text-[#77766f]">SNES SPC700 + S-DSP included</span>
            </div>
          </div>
          {mode === "sign-in" ? (
            <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
          ) : (
            <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
          )}
        </div>
      </div>
    </main>
  );
}

function Routes() {
  const [location, setLocation] = useLocation();
  const { isLoaded } = useAuth();
  return (
    <>
      <PaymentNotice />
      {location !== "/sign-in" && location !== "/sign-up" && !location.startsWith("/sign-in/") && !location.startsWith("/sign-up/") && <Header />}
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/store" component={StorePage} />
          <Route path="/kaios" component={KaiOSPage} />
          <Route path="/sign-in/*?" component={() => <AuthRoute mode="sign-in" />} />
          <Route path="/sign-up/*?" component={() => <AuthRoute mode="sign-up" />} />
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
      {!isLoaded && null}
    </>
  );
}

function ClerkCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const id = user?.id ?? null;
      if (previous.current !== undefined && previous.current !== id) client.clear();
      previous.current = id;
    });
    return unsubscribe;
  }, [addListener, client]);
  return null;
}

function RoutedApp() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Welcome back", subtitle: "Sign in to get back to your sound." } },
        signUp: { start: { title: "Make some noise", subtitle: "Create your Ghettochip Studio account." } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkCacheInvalidator />
        <TooltipProvider><Routes /></TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <RoutedApp />
      <Toaster />
    </WouterRouter>
  );
}

export default App;
