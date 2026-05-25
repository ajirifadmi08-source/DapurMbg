export function getApiBase() {
  return process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3000";
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getApiBase();
  const tenantId =
    typeof window !== "undefined"
      ? localStorage.getItem("tenant") || localStorage.getItem("tenantId") || ""
      : "";
  const tokenRaw =
    typeof window !== "undefined"
      ? localStorage.getItem("token") || localStorage.getItem("authToken") || ""
      : "";
  const headers = new Headers(init?.headers);
  if (tenantId) headers.set("x-tenant-id", tenantId);
  if (tokenRaw) headers.set("authorization", /^Bearer\s+/i.test(tokenRaw) ? tokenRaw : `Bearer ${tokenRaw}`);
  headers.set("content-type", "application/json");

  const res = await fetch(base + path, { ...init, headers });
  const text = await res.text().catch(() => "");
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = data && typeof data === "object" && "error" in data ? String((data as any).error) : res.statusText;
    throw new Error(msg || "Request failed");
  }
  return data as T;
}
