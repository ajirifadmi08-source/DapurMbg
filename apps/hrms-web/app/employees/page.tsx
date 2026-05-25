"use client";

import * as React from "react";
import { apiFetch } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";

type Kitchen = { id: string; code: string; name: string; isActive: boolean };

type EmployeeListItem = {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  roleCode?: string | null;
  primaryKitchenId?: string | null;
  primaryKitchenName?: string | null;
  primaryOrgNodeId?: string | null;
  positionTitle?: string | null;
};

type EmployeeDetail = EmployeeListItem & {
  hireDate?: string | null;
  status?: string | null;
  nik?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
  isActive?: boolean | null;
  certificationCount?: number;
  expiredCertificationCount?: number;
};

type Certification = {
  id: string;
  employeeId: string;
  name: string;
  issuer?: string | null;
  certificateNo?: string | null;
  issuedDate?: string | null;
  expiryDate?: string | null;
  status?: string;
  isActive?: boolean;
};

type Assignment = {
  id: string;
  employeeId: string;
  kitchenId: string;
  kitchenName: string;
  orgNodeId?: string | null;
  orgNodeTitle?: string | null;
  positionTitle?: string | null;
  isPrimary: boolean;
  startDate?: string | null;
  endDate?: string | null;
};

type OrgNode = { id: string; title: string; parentId?: string | null };

function roleTitle(roleCode: string) {
  if (roleCode === "koki") return "Koki";
  if (roleCode === "asisten_koki") return "Asisten Koki";
  if (roleCode === "kurir") return "Kurir/Pengantar";
  if (roleCode === "helper") return "Helper";
  return "Staf";
}

export default function EmployeesPage() {
  const [status, setStatus] = React.useState("Siap.");
  const [loading, setLoading] = React.useState(false);

  const [kitchens, setKitchens] = React.useState<Kitchen[]>([]);
  const [employees, setEmployees] = React.useState<EmployeeListItem[]>([]);
  const [q, setQ] = React.useState("");

  const [newEmployeeNo, setNewEmployeeNo] = React.useState("");
  const [newName, setNewName] = React.useState("");
  const [newPhone, setNewPhone] = React.useState("");
  const [newEmail, setNewEmail] = React.useState("");
  const [newRoleCode, setNewRoleCode] = React.useState("koki");
  const [newKitchenId, setNewKitchenId] = React.useState("");

  const [selectedId, setSelectedId] = React.useState<string>("");
  const [detail, setDetail] = React.useState<EmployeeDetail | null>(null);
  const [certs, setCerts] = React.useState<Certification[]>([]);
  const [assignments, setAssignments] = React.useState<Assignment[]>([]);

  const [certName, setCertName] = React.useState("");
  const [certIssuer, setCertIssuer] = React.useState("");
  const [certExpiryDate, setCertExpiryDate] = React.useState("");

  const [asgKitchenId, setAsgKitchenId] = React.useState("");
  const [asgOrgNodeId, setAsgOrgNodeId] = React.useState("");
  const [asgPositionTitle, setAsgPositionTitle] = React.useState("");
  const [asgIsPrimary, setAsgIsPrimary] = React.useState(true);
  const [orgNodes, setOrgNodes] = React.useState<OrgNode[]>([]);

  async function loadKitchens() {
    const res = await apiFetch<{ items: any[] }>("/hrms/kitchens?isActive=true&limit=500");
    setKitchens(
      (res.items || []).map((k: any) => ({
        id: k.id,
        code: k.code,
        name: k.name,
        isActive: Boolean(k.isActive),
      })),
    );
  }

  async function loadEmployees() {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set("q", q.trim());
    qs.set("limit", "200");
    const res = await apiFetch<{ items: EmployeeListItem[] }>(`/hrms/employees?${qs.toString()}`);
    setEmployees(res.items || []);
  }

  async function loadEmployeeDetail(employeeId: string) {
    const d = await apiFetch<EmployeeDetail>(`/hrms/employees/${encodeURIComponent(employeeId)}`);
    setDetail(d);
    setSelectedId(employeeId);

    const [c, a] = await Promise.all([
      apiFetch<{ items: Certification[] }>(`/hrms/employees/${encodeURIComponent(employeeId)}/certifications?activeOnly=true&limit=500`),
      apiFetch<{ items: Assignment[] }>(`/hrms/assignments?employeeId=${encodeURIComponent(employeeId)}&limit=200`),
    ]);
    setCerts(c.items || []);
    setAssignments(a.items || []);
  }

  async function createEmployee() {
    setLoading(true);
    try {
      if (!newEmployeeNo.trim()) throw new Error("employeeNo wajib diisi");
      if (!newName.trim()) throw new Error("name wajib diisi");

      const emp = await apiFetch<{ id: string }>("/hrms/employees", {
        method: "POST",
        body: JSON.stringify({
          employeeNo: newEmployeeNo.trim(),
          name: newName.trim(),
          phone: newPhone.trim() || undefined,
          email: newEmail.trim() || undefined,
        }),
      });

      await apiFetch(`/hrms/employees/${encodeURIComponent(emp.id)}/profile`, {
        method: "PUT",
        body: JSON.stringify({
          roleCode: newRoleCode,
          isActive: true,
        }),
      });

      if (newKitchenId) {
        await apiFetch("/hrms/assignments", {
          method: "POST",
          body: JSON.stringify({
            employeeId: emp.id,
            kitchenId: newKitchenId,
            positionTitle: roleTitle(newRoleCode),
            isPrimary: true,
          }),
        });
      }

      setNewEmployeeNo("");
      setNewName("");
      setNewPhone("");
      setNewEmail("");
      setNewKitchenId("");
      setStatus("Karyawan dibuat.");
      await loadEmployees();
      await loadEmployeeDetail(emp.id);
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function addCertification() {
    if (!selectedId) return;
    setLoading(true);
    try {
      if (!certName.trim()) throw new Error("Nama sertifikasi wajib diisi");
      await apiFetch(`/hrms/employees/${encodeURIComponent(selectedId)}/certifications`, {
        method: "POST",
        body: JSON.stringify({
          name: certName.trim(),
          issuer: certIssuer.trim() || undefined,
          expiryDate: certExpiryDate.trim() || undefined,
        }),
      });
      setCertName("");
      setCertIssuer("");
      setCertExpiryDate("");
      setStatus("Sertifikasi ditambahkan.");
      await loadEmployeeDetail(selectedId);
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function endAssignment(assignmentId: string) {
    setLoading(true);
    try {
      await apiFetch(`/hrms/assignments/${encodeURIComponent(assignmentId)}/end`, { method: "POST" });
      setStatus("Penugasan diakhiri.");
      if (selectedId) await loadEmployeeDetail(selectedId);
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function loadOrgNodes(kitchenId: string) {
    if (!kitchenId) {
      setOrgNodes([]);
      return;
    }
    const res = await apiFetch<{ items: OrgNode[] }>(`/hrms/kitchens/${encodeURIComponent(kitchenId)}/org-nodes?includeInactive=false`);
    setOrgNodes(res.items || []);
  }

  async function addAssignment() {
    if (!selectedId) return;
    setLoading(true);
    try {
      if (!asgKitchenId) throw new Error("Dapur wajib dipilih");
      if (!asgPositionTitle.trim()) throw new Error("Jabatan/posisi wajib diisi");
      await apiFetch("/hrms/assignments", {
        method: "POST",
        body: JSON.stringify({
          employeeId: selectedId,
          kitchenId: asgKitchenId,
          orgNodeId: asgOrgNodeId || undefined,
          positionTitle: asgPositionTitle.trim(),
          isPrimary: asgIsPrimary,
        }),
      });
      setStatus("Penugasan ditambahkan.");
      setAsgOrgNodeId("");
      setAsgPositionTitle("");
      if (selectedId) await loadEmployeeDetail(selectedId);
    } catch (e: any) {
      setStatus(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    setLoading(true);
    Promise.all([loadKitchens(), loadEmployees()])
      .then(() => setStatus("Data dimuat."))
      .catch((e) => setStatus(e?.message || String(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / nomor / email..." />
        <Button
          variant="ghost"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            loadEmployees()
              .then(() => setStatus("Daftar karyawan diperbarui."))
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
            <CardTitle>Tambah Karyawan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input value={newEmployeeNo} onChange={(e) => setNewEmployeeNo(e.target.value)} placeholder="employeeNo" />
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nama" />
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="No HP (opsional)" />
              <Input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Email (opsional)" />
            </div>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <select
                className="h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70"
                value={newRoleCode}
                onChange={(e) => setNewRoleCode(e.target.value)}
              >
                <option value="koki">Koki</option>
                <option value="asisten_koki">Asisten Koki</option>
                <option value="kurir">Kurir/Pengantar</option>
                <option value="helper">Helper</option>
                <option value="staf">Staf</option>
              </select>
              <select
                className="h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70"
                value={newKitchenId}
                onChange={(e) => setNewKitchenId(e.target.value)}
              >
                <option value="">Dapur (opsional)</option>
                {kitchens.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} ({k.code})
                  </option>
                ))}
              </select>
            </div>

            <Button variant="primary" disabled={loading} onClick={createEmployee}>
              Simpan
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Daftar Karyawan</CardTitle>
          </CardHeader>
          <CardContent className="overflow-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Nama</TH>
                  <TH>Dapur</TH>
                  <TH>Role</TH>
                </TR>
              </THead>
              <tbody>
                {employees.map((e) => (
                  <TR
                    key={e.id}
                    className={selectedId === e.id ? "bg-white/80" : ""}
                    onClick={() => {
                      setLoading(true);
                      loadEmployeeDetail(e.id)
                        .then(() => setStatus("Detail dimuat."))
                        .catch((err) => setStatus(err?.message || String(err)))
                        .finally(() => setLoading(false));
                    }}
                  >
                    <TD>
                      <div className="font-extrabold text-black/70">{e.name}</div>
                      <div className="text-xs text-black/50">{e.employeeNo}</div>
                    </TD>
                    <TD className="text-sm text-black/60">{e.primaryKitchenName || "-"}</TD>
                    <TD className="text-sm text-black/60">{e.roleCode || "-"}</TD>
                  </TR>
                ))}
                {!employees.length ? (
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profil</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!detail ? (
              <div className="text-sm text-black/50">Pilih karyawan untuk melihat detail.</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-sm font-extrabold text-black/70">{detail.name}</div>
                  <Badge variant="muted">{detail.employeeNo}</Badge>
                  {typeof detail.certificationCount === "number" ? (
                    <Badge variant={detail.expiredCertificationCount ? "danger" : "success"}>
                      Sertifikat: {detail.certificationCount}
                    </Badge>
                  ) : null}
                </div>
                <div className="text-sm text-black/60">
                  Dapur utama: {detail.primaryKitchenName || "-"} • Posisi: {detail.positionTitle || "-"}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <div className="text-sm text-black/60">Role: {detail.roleCode || "-"}</div>
                  <div className="text-sm text-black/60">HP: {detail.phone || "-"}</div>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <div className="text-sm text-black/60">Email: {detail.email || "-"}</div>
                  <div className="text-sm text-black/60">NIK: {detail.nik || "-"}</div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sertifikasi</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!selectedId ? (
              <div className="text-sm text-black/50">Pilih karyawan dulu.</div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <Input value={certName} onChange={(e) => setCertName(e.target.value)} placeholder="Nama sertifikat" />
                  <Input value={certIssuer} onChange={(e) => setCertIssuer(e.target.value)} placeholder="Penerbit (opsional)" />
                  <Input
                    value={certExpiryDate}
                    onChange={(e) => setCertExpiryDate(e.target.value)}
                    placeholder="Berlaku s/d (YYYY-MM-DD)"
                  />
                </div>
                <Button variant="primary" disabled={loading} onClick={addCertification}>
                  Tambah Sertifikasi
                </Button>
                <div className="overflow-auto">
                  <Table>
                    <THead>
                      <TR>
                        <TH>Sertifikat</TH>
                        <TH>Status</TH>
                        <TH className="text-right">Aksi</TH>
                      </TR>
                    </THead>
                    <tbody>
                      {certs.map((c) => (
                        <TR key={c.id}>
                          <TD>
                            <div className="font-extrabold text-black/70">{c.name}</div>
                            <div className="text-xs text-black/50">{c.issuer || "-"}</div>
                          </TD>
                          <TD>
                            <Badge
                              variant={c.status === "expired" ? "danger" : c.status === "inactive" ? "muted" : "success"}
                            >
                              {c.status || "-"}
                            </Badge>
                          </TD>
                          <TD className="text-right">
                            <Button
                              variant="ghost"
                              disabled={loading}
                              onClick={() => {
                                setLoading(true);
                                apiFetch(`/hrms/certifications/${encodeURIComponent(c.id)}`, { method: "DELETE" })
                                  .then(() => setStatus("Sertifikasi dinonaktifkan."))
                                  .then(() => (selectedId ? loadEmployeeDetail(selectedId) : Promise.resolve()))
                                  .catch((e) => setStatus(e?.message || String(e)))
                                  .finally(() => setLoading(false));
                              }}
                            >
                              Nonaktifkan
                            </Button>
                          </TD>
                        </TR>
                      ))}
                      {!certs.length ? (
                        <TR>
                          <TD colSpan={3} className="py-6 text-center text-black/50">
                            Belum ada sertifikasi.
                          </TD>
                        </TR>
                      ) : null}
                    </tbody>
                  </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Riwayat Jabatan & Mutasi (Assignments)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {!selectedId ? (
            <div className="text-sm text-black/50">Pilih karyawan dulu.</div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                <select
                  className="h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70"
                  value={asgKitchenId}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAsgKitchenId(v);
                    setAsgOrgNodeId("");
                    loadOrgNodes(v).catch(() => {});
                  }}
                >
                  <option value="">Pilih dapur</option>
                  {kitchens.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.code})
                    </option>
                  ))}
                </select>
                <select
                  className="h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70"
                  value={asgOrgNodeId}
                  onChange={(e) => setAsgOrgNodeId(e.target.value)}
                  disabled={!asgKitchenId}
                >
                  <option value="">Struktur (opsional)</option>
                  {orgNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </select>
                <Input value={asgPositionTitle} onChange={(e) => setAsgPositionTitle(e.target.value)} placeholder="Jabatan/posisi" />
                <label className="flex h-9 items-center gap-2 rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm text-black/70">
                  <input
                    type="checkbox"
                    checked={asgIsPrimary}
                    onChange={(e) => setAsgIsPrimary(e.target.checked)}
                  />
                  Utama
                </label>
              </div>
              <Button variant="primary" disabled={loading} onClick={addAssignment}>
                Tambah Assignment
              </Button>

              <div className="overflow-auto">
                <Table>
                  <THead>
                    <TR>
                      <TH>Dapur</TH>
                      <TH>Posisi</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Aksi</TH>
                    </TR>
                  </THead>
                  <tbody>
                    {assignments.map((a) => (
                      <TR key={a.id}>
                        <TD>
                          <div className="font-extrabold text-black/70">{a.kitchenName}</div>
                          <div className="text-xs text-black/50">{a.orgNodeTitle || "-"}</div>
                        </TD>
                        <TD className="text-sm text-black/60">
                          {a.positionTitle || "-"} {a.isPrimary ? <Badge variant="success">utama</Badge> : null}
                        </TD>
                        <TD className="text-sm text-black/60">{a.endDate ? `Selesai (${a.endDate})` : "Aktif"}</TD>
                        <TD className="text-right">
                          {!a.endDate ? (
                            <Button variant="ghost" disabled={loading} onClick={() => endAssignment(a.id)}>
                              Akhiri
                            </Button>
                          ) : (
                            <span className="text-xs text-black/40">-</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                    {!assignments.length ? (
                      <TR>
                        <TD colSpan={4} className="py-6 text-center text-black/50">
                          Belum ada assignment.
                        </TD>
                      </TR>
                    ) : null}
                  </tbody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

