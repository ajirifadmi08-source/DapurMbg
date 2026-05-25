"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function AppShell({ children }: any) {
  const pathname = usePathname();
  const router = useRouter();
  const [tenant, setTenant] = React.useState("");
  const [hasToken, setHasToken] = React.useState(false);
  const [authReady, setAuthReady] = React.useState(false);

  React.useEffect(() => {
    const storedTenant = localStorage.getItem("tenant") || localStorage.getItem("tenantId") || "";
    const hostname = typeof window !== "undefined" ? window.location.hostname : "";
    const inferredTenant =
      hostname && hostname !== "localhost" && hostname.includes(".") ? hostname.split(".")[0] : "demo";
    setTenant(storedTenant || inferredTenant);
    setHasToken(Boolean(localStorage.getItem("token") || localStorage.getItem("authToken")));
    setAuthReady(true);
  }, []);

  React.useEffect(() => {
    if (!authReady) return;
    const storedTenant = localStorage.getItem("tenant") || localStorage.getItem("tenantId") || "";
    if (storedTenant && storedTenant !== tenant) setTenant(storedTenant);
    setHasToken(Boolean(localStorage.getItem("token") || localStorage.getItem("authToken")));
  }, [authReady, pathname, tenant]);

  React.useEffect(() => {
    localStorage.setItem("tenant", tenant || "");
    localStorage.setItem("tenantId", tenant || "");
  }, [tenant]);

  React.useEffect(() => {
    if (pathname === "/login") return;
    if (!authReady) return;
    if (!hasToken) router.replace("/login");
  }, [authReady, hasToken, pathname, router]);

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("authToken");
    setHasToken(false);
    router.replace("/login");
  }

  const nav = [
    { href: "/", label: "Ringkasan" },
    { href: "/employees", label: "Karyawan" },
    { href: "/kitchens", label: "Dapur" },
    { href: "/org", label: "Struktur" },
    { href: "/attendance", label: "Absensi" },
    { href: "/payroll", label: "Payroll" },
  ];

  return (
    <div className="min-h-screen">
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-4 p-4 md:grid-cols-[260px_1fr]">
        <aside className="rounded-[14px] border border-black/10 bg-white/70 shadow-soft backdrop-blur">
          <div className="flex items-center gap-3 p-4">
            <div className="h-9 w-9 rounded-[12px] border border-black/10 bg-gradient-to-br from-primary/20 to-magenta/20" />
            <div className="leading-tight">
              <div className="text-sm font-extrabold tracking-tight">MBG HRMS</div>
              <div className="text-xs text-black/50">Attendance & Payroll</div>
            </div>
          </div>
          <div className="px-4 pb-4">
            <div className="mb-2 text-xs font-extrabold text-black/50">Tenant</div>
            <Input
              value={tenant}
              onChange={(e) => setTenant(e.target.value)}
              placeholder="x-tenant-id"
            />
            <div className="mt-2 text-xs text-black/50">
              API Base:{" "}
              <Badge variant="muted">
                {process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3000"}
              </Badge>
            </div>
            <div className="mt-3 flex gap-2">
              {!hasToken ? (
                <Button variant="default" className="w-full" onClick={() => router.push("/login")}>
                  Login
                </Button>
              ) : (
                <Button variant="ghost" className="w-full" onClick={logout}>
                  Logout
                </Button>
              )}
            </div>
          </div>
          <nav className="px-2 pb-3">
            {nav.map((n) => {
              const active = pathname === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={cn(
                    "mb-1 flex items-center justify-between rounded-[12px] border px-3 py-2 text-sm font-semibold transition",
                    "border-transparent hover:bg-white/70",
                    active &&
                      "border-primary/20 bg-white/70 text-primary shadow-[0_10px_24px_rgba(200,30,30,.10)]",
                  )}
                >
                  <span>{n.label}</span>
                  <span className="text-black/40">›</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
