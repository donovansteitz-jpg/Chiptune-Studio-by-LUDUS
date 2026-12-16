import {
  getGetDlcCatalogQueryKey,
  getHealthCheckQueryKey,
  useGetDlcCatalog,
  useHealthCheck,
} from "@workspace/api-client-react";

/**
 * Reads the public catalog. Every system and pack is included, so there is no
 * sign-in, no checkout and no entitlement check.
 */
export function useDlcCatalog() {
  const catalog = useGetDlcCatalog({ query: { queryKey: getGetDlcCatalogQueryKey() } });
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey() } });
  return { catalog, health };
}
