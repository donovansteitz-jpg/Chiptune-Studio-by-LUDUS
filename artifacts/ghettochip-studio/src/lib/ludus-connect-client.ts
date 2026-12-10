export interface BackendEntitlement {
  id: string;
  buyerKey: string;
  itemId: string;
  suite: string;
  paymentIntentId: string;
  status: string;
}

export interface CreateIntentResponse {
  clientSecret: string;
  paymentIntentId: string;
  stripeAccountId: string;
  publishableKey: string;
}

export function getConnectApiBase(): string {
  const envUrl = import.meta.env.VITE_CONNECT_API_URL as string | undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim().replace(/\/$/, "");
  if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
    return "http://localhost:4242";
  }
  return "";
}

function authHeaders(demoUserId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (demoUserId) {
    headers["x-demo-user-id"] = demoUserId;
  }
  return headers;
}

export async function fetchServerEntitlements(demoUserId?: string): Promise<BackendEntitlement[]> {
  const base = getConnectApiBase();
  if (!base) return [];
  try {
    const res = await fetch(`${base}/api/payments/entitlements`, {
      headers: authHeaders(demoUserId),
      credentials: "include",
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.entitlements) ? data.entitlements : [];
  } catch {
    return [];
  }
}

export async function createDirectChargeIntent(
  itemId: string,
  demoUserId?: string
): Promise<CreateIntentResponse> {
  const base = getConnectApiBase();
  if (!base) {
    throw new Error("Connect backend URL (VITE_CONNECT_API_URL) is not configured.");
  }
  const res = await fetch(`${base}/api/payments/create-intent`, {
    method: "POST",
    headers: authHeaders(demoUserId),
    credentials: "include",
    body: JSON.stringify({ itemId }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Unable to create direct charge PaymentIntent.");
  }
  return data as CreateIntentResponse;
}

export async function createEmbeddedAccountSession(params: {
  email: string;
  displayName: string;
  country?: string;
  demoUserId?: string;
}): Promise<{ clientSecret: string; publishableKey: string; stripeAccountId: string }> {
  const base = getConnectApiBase();
  if (!base) {
    throw new Error("Connect backend URL (VITE_CONNECT_API_URL) is not configured.");
  }

  const acctRes = await fetch(`${base}/api/connect/accounts`, {
    method: "POST",
    headers: authHeaders(params.demoUserId),
    credentials: "include",
    body: JSON.stringify({
      email: params.email,
      displayName: params.displayName,
      country: params.country || "US",
    }),
  });
  const acctData = await acctRes.json();
  if (!acctRes.ok) {
    throw new Error(acctData.error || "Failed to create v2 seller account.");
  }

  const sessRes = await fetch(`${base}/api/connect/account-sessions`, {
    method: "POST",
    headers: authHeaders(params.demoUserId),
    credentials: "include",
    body: JSON.stringify({}),
  });
  const sessData = await sessRes.json();
  if (!sessRes.ok) {
    throw new Error(sessData.error || "Failed to create embedded Account Session.");
  }

  return {
    clientSecret: sessData.clientSecret,
    publishableKey: sessData.publishableKey,
    stripeAccountId: acctData.seller.stripeAccountId,
  };
}
