"use client";

import * as React from "react";
import { apiFetch } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";

type Kitchen = { id: string; code: string; name: string };

type OrgNode = {
  id: string;
  code?: string | null;
  title: string;
  parentId?: string | null;
  sortOrder?: number | null;
  isActive?: boolean;
  members?: any[];
};

export default function OrgPage() {
  const [status, setStatus] = React.useState("Siap.");
  const [loading, setLoading] = React.useState(false);

  const [kitchens, setKitchens] = React.useState<Kitchen[]>([]);
  const [kitchenId, setKitchenId] = React.useState("");

  const [nodes, setNodes] = React.useState<OrgNode[]>([]);
  const [membersWithoutNode, setMembersWithoutNode] = React.useState<any[]>([]);

  const [title, setTitle] = React.useState("");
  const [code, setCode] = React.useState("");
  const [parentId, setParentId] = React.useState("");

  async function loadKitchens() {
    const res = await apiFetch<{ items: any[] }>("/hrms/kitchens?isActive=true&limit=500");
    setKitchens((res.items || []).map((k: any) => ({ id: k.id, code: k.code, name: k.name })));
  }

  async function loadChart(selectedKitchenId: string) {
    if (!selectedKitchenId) {
      setNodes([]);
      setMembersWithoutNode([]);
      return;
    }
    const res = await apiFetch<{ nodes: OrgNode[]; membersWithoutNode: any[] }>(
      `/hrms/kitchens/${encodeURIComponent(selectedKitchenId)}/org-chart`,
    );
    setNodes(res.nodes || []);
    setMembersWithoutNode(res.membersWithoutNode || []);
  }

  async function createNode() {
    setLoading(true);
    try {
      if (!kitchenId) throw new Error("Dapur wajib dipilih");
      if (!title.trim()) throw new Error("Judul node wajib diisi");
      await apiFetch(`/hrms/kitchens/${encodeURIComponent(kitchenId)}/org-nodes`, {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          code: code.trim() || undefined,
          parentId: parentId || undefined,
          isActive: true,
        }),
      });
      setTitle("");
      setCode("");
      setParentId("");
      setStatus("Node dibuat.");
      await loadChart(kitchenId);
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    setLoading(true);
    loadKitchens()
      .then(() => setStatus("Data dimuat."))
      .catch((e) => setStatus(e?.message || String(e)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70 md:max-w-[420px]"
          value={kitchenId}
          onChange={(e) => {
            const v = e.target.value;
            setKitchenId(v);
            setLoading(true);
            loadChart(v)
              .then(() => setStatus("Struktur dimuat."))
              .catch((err) => setStatus(err?.message || String(err)))
              .finally(() => setLoading(false));
          }}
        >
          <option value="">Pilih dapur...</option>
          {kitchens.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name} ({k.code})
            </option>
          ))}
        </select>
        <Button variant="ghost" disabled={loading || !kitchenId} onClick={() => loadChart(kitchenId)}>
          Refresh
        </Button>
        <div className="ml-auto text-sm text-black/60">{status}</div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[420px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Tambah Node Struktur</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Judul (contoh: Kepala Dapur)" />
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (opsional)" />
            <select
              className="h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              disabled={!kitchenId}
            >
              <option value="">Parent (opsional)</option>
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>
            <Button variant="primary" disabled={loading || !kitchenId} onClick={createNode}>
              Simpan
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Struktur Organisasi per Dapur</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 overflow-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Node</TH>
                  <TH>Parent</TH>
                  <TH className="text-right">Anggota</TH>
                </TR>
              </THead>
              <tbody>
                {nodes.map((n) => {
                  const parentTitle = n.parentId ? nodes.find((x) => x.id === n.parentId)?.title : null;
                  const count = (n.members || []).length;
                  return (
                    <TR key={n.id}>
                      <TD>
                        <div className="font-extrabold text-black/70">{n.title}</div>
                        <div className="text-xs text-black/50">{n.code || "-"}</div>
                      </TD>
                      <TD className="text-sm text-black/60">{parentTitle || "-"}</TD>
                      <TD className="text-right">
                        <Badge variant={count ? "success" : "muted"}>{count}</Badge>
                      </TD>
                    </TR>
                  );
                })}
                {!nodes.length ? (
                  <TR>
                    <TD colSpan={3} className="py-8 text-center text-black/50">
                      Pilih dapur untuk melihat struktur.
                    </TD>
                  </TR>
                ) : null}
              </tbody>
            </Table>

            {membersWithoutNode.length ? (
              <div className="rounded-[14px] border border-black/10 bg-white/70 p-3">
                <div className="mb-2 text-xs font-extrabold text-black/50">Anggota tanpa node struktur</div>
                <div className="flex flex-wrap gap-2">
                  {membersWithoutNode.map((m: any) => (
                    <Badge key={m.employeeId} variant="muted">
                      {m.employeeName}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

