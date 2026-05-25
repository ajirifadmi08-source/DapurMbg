"use client";

import * as React from "react";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";

type PayrollRun = {
  id: string;
  kitchenId?: string | null;
  periodStart: string;
  periodEnd: string;
  status: string;
};

type PayrollItem = {
  id: string;
  employeeId: string;
  employeeNo?: string;
  employeeName?: string;
  shiftCount: number;
  overtimeMinutes: number;
  grossPay: number | string;
  netPay: number | string;
};

export default function PayrollPage() {
  const [kitchenId, setKitchenId] = React.useState("");
  const [periodStart, setPeriodStart] = React.useState("");
  const [periodEnd, setPeriodEnd] = React.useState("");
  const [status, setStatus] = React.useState("Siap.");
  const [runs, setRuns] = React.useState<PayrollRun[]>([]);
  const [selectedRunId, setSelectedRunId] = React.useState<string>("");
  const [items, setItems] = React.useState<PayrollItem[]>([]);
  const [loading, setLoading] = React.useState(false);

  async function loadRuns() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (kitchenId) qs.set("kitchenId", kitchenId);
      qs.set("limit", "50");
      const res = await apiFetch<{ items: PayrollRun[] }>(`/hrms/payroll/runs?${qs.toString()}`);
      setRuns(res.items || []);
      setStatus("Payroll runs dimuat.");
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function createRun() {
    setLoading(true);
    try {
      if (!periodStart || !periodEnd) throw new Error("periodStart dan periodEnd wajib diisi");
      const body: any = { periodStart, periodEnd };
      if (kitchenId) body.kitchenId = kitchenId;
      const run = await apiFetch<PayrollRun>("/hrms/payroll/runs", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setStatus(`Payroll run dibuat (#${run.id}).`);
      await loadRuns();
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function processRun(runId: string) {
    setLoading(true);
    try {
      await apiFetch<{ ok: true }>(`/hrms/payroll/runs/${encodeURIComponent(runId)}/process`, {
        method: "POST",
      });
      setStatus("Payroll diproses (batch).");
      await loadRuns();
      if (selectedRunId === runId) await loadItems(runId);
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function loadItems(runId: string) {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: PayrollItem[] }>(`/hrms/payroll/runs/${encodeURIComponent(runId)}/items?limit=500`);
      setItems(res.items || []);
      setSelectedRunId(runId);
      setStatus("Item payroll dimuat.");
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    loadRuns().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Payroll</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            <Input value={kitchenId} onChange={(e) => setKitchenId(e.target.value)} placeholder="kitchenId (opsional)" />
            <Input value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} placeholder="periodStart (YYYY-MM-DD)" />
            <Input value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} placeholder="periodEnd (YYYY-MM-DD)" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={loading} onClick={createRun}>
              Buat Run
            </Button>
            <Button variant="ghost" disabled={loading} onClick={loadRuns}>
              Refresh
            </Button>
            <div className="ml-auto text-sm text-black/60">{status}</div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Payroll Runs</CardTitle>
          </CardHeader>
          <CardContent className="overflow-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Periode</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Aksi</TH>
                </TR>
              </THead>
              <tbody>
                {runs.map((r) => (
                  <TR key={r.id}>
                    <TD>
                      <div className="font-extrabold text-black/70">
                        {r.periodStart} → {r.periodEnd}
                      </div>
                      <div className="text-xs text-black/50">ID: {r.id}</div>
                    </TD>
                    <TD>
                      <Badge
                        variant={
                          r.status === "completed"
                            ? "success"
                            : r.status === "failed"
                              ? "danger"
                              : "muted"
                        }
                      >
                        {r.status}
                      </Badge>
                    </TD>
                    <TD className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" disabled={loading} onClick={() => loadItems(r.id)}>
                          Lihat
                        </Button>
                        <Button variant="default" disabled={loading} onClick={() => processRun(r.id)}>
                          Proses
                        </Button>
                      </div>
                    </TD>
                  </TR>
                ))}
                {!runs.length ? (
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

        <Card>
          <CardHeader>
            <CardTitle>Payroll Items {selectedRunId ? <span className="text-black/40">({selectedRunId})</span> : null}</CardTitle>
          </CardHeader>
          <CardContent className="overflow-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Employee</TH>
                  <TH>Shift</TH>
                  <TH>Overtime</TH>
                  <TH className="text-right">Net</TH>
                </TR>
              </THead>
              <tbody>
                {items.map((it) => (
                  <TR key={it.id}>
                    <TD className="text-black/70">
                      <div className="font-extrabold text-black/70">{it.employeeName || it.employeeNo || it.employeeId}</div>
                      <div className="text-xs text-black/50">{it.employeeNo ? `No: ${it.employeeNo}` : `ID: ${it.employeeId}`}</div>
                    </TD>
                    <TD>{it.shiftCount}</TD>
                    <TD>{it.overtimeMinutes} menit</TD>
                    <TD className="text-right font-extrabold text-black/70">{it.netPay}</TD>
                  </TR>
                ))}
                {!items.length ? (
                  <TR>
                    <TD colSpan={4} className="py-8 text-center text-black/50">
                      Pilih run untuk melihat item.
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
