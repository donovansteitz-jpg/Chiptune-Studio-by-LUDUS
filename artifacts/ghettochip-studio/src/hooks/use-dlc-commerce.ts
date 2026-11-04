import { useRef } from "react";
import { useAuth } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  getGetDlcCatalogQueryKey,
  getGetDlcEntitlementsQueryKey,
  getGetDlcOverviewQueryKey,
  getHealthCheckQueryKey,
  useCreateDlcCheckout,
  useGetDlcCatalog,
  useGetDlcEntitlements,
  useGetDlcOverview,
  useHealthCheck,
} from "@workspace/api-client-react";

export function useDlcCommerce() {
  const { isSignedIn } = useAuth();
  const [, setLocation] = useLocation();
  const client = useQueryClient();
  const catalog = useGetDlcCatalog({ query: { queryKey: getGetDlcCatalogQueryKey() } });
  const entitlements = useGetDlcEntitlements({
    query: { queryKey: getGetDlcEntitlementsQueryKey(), enabled: Boolean(isSignedIn) },
  });
  const overview = useGetDlcOverview({
    query: { queryKey: getGetDlcOverviewQueryKey(), enabled: Boolean(isSignedIn) },
  });
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey() } });
  const checkout = useCreateDlcCheckout();
  const checkoutRef = useRef(checkout.mutate);
  checkoutRef.current = checkout.mutate;

  const restore = async () => {
    if (!isSignedIn) {
      setLocation("/sign-in");
      return;
    }
    await Promise.all([entitlements.refetch(), overview.refetch()]);
  };

  const startCheckout = (productType: "system" | "sound_pack", productId: string) => {
    if (!isSignedIn) {
      setLocation("/sign-in");
      return;
    }
    checkoutRef.current(
      { data: { productType, productId } },
      {
        onSuccess: (session) => {
          if (session?.url) window.location.assign(session.url);
        },
        onError: () => {
          void client.invalidateQueries({ queryKey: getGetDlcCatalogQueryKey() });
        },
      },
    );
  };

  return { catalog, entitlements, overview, health, checkout, isSignedIn, restore, startCheckout };
}

