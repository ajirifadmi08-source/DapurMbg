"use client";

import * as React from "react";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";

type AttendanceLog = {
  id: string;
  kitchenId: string;
  employeeId: string;
  employeeNo?: string;
  employeeName?: string;
  shiftId?: string | null;
  eventType: "clock_in" | "clock_out";
  occurredAt: string;
  source: string;
  geoVerified: boolean;
  geoDistanceM?: number | null;
};

export default function AttendancePage() {
  const [kitchenId, setKitchenId] = React.useState("");
  const [employeeId, setEmployeeId] = React.useState("");
  const [latitude, setLatitude] = React.useState("");
  const [longitude, setLongitude] = React.useState("");
  const [status, setStatus] = React.useState("Siap." as string);
  const [items, setItems] = React.useState([] as AttendanceLog[]);
  const [loading, setLoading] = React.useState(false);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (kitchenId) qs.set("kitchenId", kitchenId);
      if (employeeId) qs.set("employeeId", employeeId);
      qs.set("limit", "200");
      const res = await apiFetch<{ items: AttendanceLog[] }>(`/hrms/attendance?${qs.toString()}`);
      setItems(res.items || []);
      setStatus("Log dimuat.");
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function send(type: "clock-in" | "clock-out") {
    setLoading(true);
    try {
      const lat = latitude.trim() ? Number(latitude) : undefined;
      const lon = longitude.trim() ? Number(longitude) : undefined;
      const body: any = {
        kitchenId,
        employeeId,
        eventType: type === "clock-in" ? "clock_in" : "clock_out",
        source: "mobile",
      };
      if (!kitchenId || !employeeId) throw new Error("kitchenId dan employeeId wajib diisi");
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        body.latitude = lat;
        body.longitude = lon;
      }
      const res = await apiFetch<AttendanceLog>(`/hrms/attendance`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setStatus(`Berhasil ${type.replace("-", " ")} (log #${res.id}).`);
      await load();
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Absensi (Geofencing)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
            <Input value={kitchenId} onChange={(e) => setKitchenId(e.target.value)} placeholder="kitchenId" />
            <Input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} placeholder="employeeId" />
            <Input value={latitude} onChange={(e) => setLatitude(e.target.value)} placeholder="latitude (opsional)" />
            <Input value={longitude} onChange={(e) => setLongitude(e.target.value)} placeholder="longitude (opsional)" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={loading} onClick={() => send("clock-in")}>
              Clock In
            </Button>
            <Button variant="default" disabled={loading} onClick={() => send("clock-out")}>
              Clock Out
            </Button>
            <Button variant="ghost" disabled={loading} onClick={load}>
              Refresh
            </Button>
            <div className="ml-auto text-sm text-black/60">{status}</div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Log Absensi</CardTitle>
        </CardHeader>
        <CardContent className="overflow-auto">
          <Table>
            <THead>
              <TR>
                <TH>ID</TH>
                <TH>Waktu</TH>
                <TH>Event</TH>
                <TH>Kitchen</TH>
                <TH>Employee</TH>
                <TH>Geo</TH>
              </TR>
            </THead>
            <tbody>
              {items.map((it) => (
                <TR key={it.id}>
                  <TD className="font-extrabold text-black/70">#{it.id}</TD>
                  <TD>{new Date(it.occurredAt).toLocaleString("id-ID")}</TD>
                  <TD>
                    <Badge variant={it.eventType === "clock_in" ? "success" : "danger"}>{it.eventType}</Badge>
                  </TD>
                  <TD className="text-black/60">{it.kitchenId}</TD>
                  <TD className="text-black/60">{it.employeeName || it.employeeNo || it.employeeId}</TD>
                  <TD>
                    {it.geoVerified ? (
                      <Badge variant="success">
                        OK{typeof it.geoDistanceM === "number" ? ` (${Math.round(it.geoDistanceM)}m)` : ""}
                      </Badge>
                    ) : (
                      <Badge variant="muted">
                        —
                        {typeof it.geoDistanceM === "number" ? ` (${Math.round(it.geoDistanceM)}m)` : ""}
                      </Badge>
                    )}
                  </TD>
                </TR>
              ))}
              {!items.length ? (
                <TR>
                  <TD colSpan={6} className="py-8 text-center text-black/50">
                    Belum ada data.
                  </TD>
                </TR>
              ) : null}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
