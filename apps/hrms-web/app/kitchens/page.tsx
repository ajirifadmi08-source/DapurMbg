"use client";

import * as React from "react";
import { apiFetch } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";

type Kitchen = {
  id: string;
  code: string;
  name: string;
  address?: string | null;
  isActive: boolean;
};

export default function KitchensPage() {
  const [status, setStatus] = React.useState("Siap.");
  const [loading, setLoading] = React.useState(false);

  const [q, setQ] = React.useState("");
  const [items, setItems] = React.useState<Kitchen[]>([]);

  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [address, setAddress] = React.useState("");

  async function load() {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set("q", q.trim());
    qs.set("limit", "500");
    const res = await apiFetch<{ items: any[] }>(`/hrms/kitchens?${qs.toString()}`);
    setItems(
      (res.items || []).map((k: any) => ({
        id: k.id,
        code: k.code,
        name: k.name,
        address: k.address ?? null,
        isActive: Boolean(k.isActive),
      })),
    );
  }

  async function create() {
    setLoading(true);
    try {
      if (!code.trim()) throw new Error("code wajib diisi");
      if (!name.trim()) throw new Error("name wajib diisi");
      await apiFetch("/hrms/kitchens", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          address: address.trim() || undefined,
        }),
      });
      setCode("");
      setName("");
      setAddress("");
      setStatus("Dapur dibuat.");
      await load();
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function toggleActive(k: Kitchen) {
    setLoading(true);
    try {
      await apiFetch(`/hrms/kitchens/${encodeURIComponent(k.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !k.isActive }),
      });
      setStatus("Status dapur diperbarui.");
      await load();
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    setLoading(true);
    load()
      .then(() => setStatus("Data dimuat."))
      .catch((e) => setStatus(e?.message || String(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari dapur (kode/nama)..." />
        <Button
          variant="ghost"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            load()
              .then(() => setStatus("Daftar dapur diperbarui."))
              .catch((e) => setStatus(e?.message || String(e)))
              .finally(() => setLoading(false));
          }}
        >
          Cari
        </Button>
        <div className="ml-auto text-sm text-black/60">{status}</div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[420px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Tambah Dapur</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (contoh: MAIN)" />
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama Dapur" />
            <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Alamat (opsional)" />
            <Button variant="primary" disabled={loading} onClick={create}>
              Simpan
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Daftar Dapur</CardTitle>
          </CardHeader>
          <CardContent className="overflow-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Dapur</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Aksi</TH>
                </TR>
              </THead>
              <tbody>
                {items.map((k) => (
                  <TR key={k.id}>
                    <TD>
                      <div className="font-extrabold text-black/70">
                        {k.name} <span className="text-black/40">({k.code})</span>
                      </div>
                      <div className="text-xs text-black/50">{k.address || "-"}</div>
                    </TD>
                    <TD>
                      <Badge variant={k.isActive ? "success" : "muted"}>{k.isActive ? "aktif" : "nonaktif"}</Badge>
                    </TD>
                    <TD className="text-right">
                      <Button variant="ghost" disabled={loading} onClick={() => toggleActive(k)}>
                        {k.isActive ? "Nonaktifkan" : "Aktifkan"}
                      </Button>
                    </TD>
                  </TR>
                ))}
                {!items.length ? (
                  <TR>
                    <TD colSpan={3} className="py-8 text-center text-black/50">
                      Belum ada data.
                    </TD>
                  </TR>
                ) : null}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

