"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export default function LoginPage() {
  const router = useRouter();
  const [tenant, setTenant] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [status, setStatus] = React.useState("Silakan login.");
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    const storedTenant = localStorage.getItem("tenant") || localStorage.getItem("tenantId") || "";
    const hostname = window.location.hostname || "";
    const inferredTenant =
      hostname && hostname !== "localhost" && hostname.includes(".") ? hostname.split(".")[0] : "demo";
    setTenant(storedTenant || inferredTenant);
    const token = localStorage.getItem("token") || localStorage.getItem("authToken");
    if (token) router.replace("/");
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (!tenant.trim()) throw new Error("Tenant wajib diisi");
      if (!email.trim()) throw new Error("Email wajib diisi");
      if (!password) throw new Error("Password wajib diisi");

      localStorage.setItem("tenant", tenant.trim());
      localStorage.setItem("tenantId", tenant.trim());

      const res = await apiFetch<{ token: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });

      localStorage.setItem("token", res.token);
      localStorage.setItem("authToken", res.token);
      setStatus("Login berhasil.");
      router.replace("/");
    } catch (err: any) {
      setStatus(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-[520px]">
      <Card>
        <CardHeader>
          <CardTitle>Login</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="space-y-3" onSubmit={onSubmit}>
            <Input value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="Tenant (contoh: demo)" />
            <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
            <Input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              placeholder="Password"
            />
            <div className="flex gap-2">
              <Button variant="primary" type="submit" disabled={loading}>
                Login
              </Button>
              <Button
                variant="ghost"
                type="button"
                disabled={loading}
                onClick={() => {
                  localStorage.removeItem("token");
                  localStorage.removeItem("authToken");
                  setStatus("Token dihapus.");
                }}
              >
                Reset Token
              </Button>
            </div>
          </form>
          <div className="text-sm text-black/60">{status}</div>
        </CardContent>
      </Card>
    </div>
  );
}

