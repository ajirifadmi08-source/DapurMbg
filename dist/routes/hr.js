import { z } from "zod";
import crypto from "node:crypto";
import { withClient, withTenantClient } from "../db/pool.js";
import { requireRoles } from "../rbac/authorize.js";
import { redisPublishJson, redisTrySetDedupKey } from "../infra/redis.js";
import { sendEmail } from "../infra/mailer.js";
const CreateDepartmentBody = z.object({
    name: z.string().min(2).max(120),
});
const CreatePositionBody = z.object({
    name: z.string().min(2).max(120),
});
const CreateEmployeeBody = z.object({
    employeeNo: z.string().min(1).max(50),
    name: z.string().min(2).max(200),
    nik: z.string().min(8).max(32).optional(),
    phone: z.string().min(6).max(30).optional(),
    email: z.string().email().optional(),
    address: z.string().min(3).max(500).optional(),
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    departmentId: z.string().uuid().optional(),
    positionId: z.string().uuid().optional(),
});
const AttendanceType = z.enum(["checkin", "checkout"]);
const CreateAttendanceBody = z.object({
    employeeId: z.string().uuid(),
    occurredAt: z.string().datetime(),
    type: AttendanceType,
    source: z.string().min(1).max(50).optional(),
});
const ContractType = z.enum(["monthly", "daily", "contract"]);
const CreateContractBody = z.object({
    employeeId: z.string().uuid(),
    type: ContractType.optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    salaryBase: z.coerce.number().finite().nonnegative(),
    allowances: z.record(z.string(), z.any()).optional(),
});
const CreatePayrollRunBody = z.object({
    period: z.string().regex(/^\d{4}-\d{2}$/),
});
export async function hrRoutes(app) {
    app.get("/departments", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select id, name, created_at
        from departments
        where tenant_id = $1
        order by name asc
        `, [tenantId]);
            return { items: res.rows };
        });
    });
    app.post("/departments", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateDepartmentBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into departments (tenant_id, name)
        values ($1, $2)
        returning id, name, created_at
        `, [tenantId, body.name.trim()]);
            return res.rows[0];
        });
    });
    app.get("/positions", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select id, name, created_at
        from positions
        where tenant_id = $1
        order by name asc
        `, [tenantId]);
            return { items: res.rows };
        });
    });
    app.post("/positions", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreatePositionBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into positions (tenant_id, name)
        values ($1, $2)
        returning id, name, created_at
        `, [tenantId, body.name.trim()]);
            return res.rows[0];
        });
    });
    app.post("/employees", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateEmployeeBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into employees (
          tenant_id,
          employee_no,
          name,
          nik,
          phone,
          email,
          address,
          hire_date,
          department_id,
          position_id
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        returning
          id,
          employee_no as "employeeNo",
          name,
          nik,
          phone,
          email,
          address,
          hire_date as "hireDate",
          department_id as "departmentId",
          position_id as "positionId",
          created_at as "createdAt"
        `, [
                tenantId,
                body.employeeNo.trim(),
                body.name.trim(),
                body.nik ?? null,
                body.phone ?? null,
                body.email?.toLowerCase() ?? null,
                body.address ?? null,
                body.hireDate ?? null,
                body.departmentId ?? null,
                body.positionId ?? null,
            ]);
            return res.rows[0];
        });
    });
    app.get("/employees", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const limit = z.coerce.number().int().min(1).max(200).optional().parse(req.query?.limit ?? 50);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          e.id,
          e.employee_no as "employeeNo",
          e.name,
          e.nik,
          e.phone,
          e.email,
          e.hire_date as "hireDate",
          e.department_id as "departmentId",
          d.name as "departmentName",
          e.position_id as "positionId",
          p.name as "positionName",
          e.status,
          e.created_at as "createdAt"
        from employees e
        left join departments d on d.id = e.department_id
        left join positions p on p.id = e.position_id
        where e.tenant_id = $1
        order by e.created_at desc
        limit $2
        `, [tenantId, limit]);
            return { items: res.rows };
        });
    });
    app.post("/attendance", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateAttendanceBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into attendance_events (
          tenant_id,
          employee_id,
          occurred_at,
          type,
          source
        )
        values ($1,$2,$3,$4,$5)
        returning id, employee_id as "employeeId", occurred_at as "occurredAt", type, source, created_at as "createdAt"
        `, [tenantId, body.employeeId, body.occurredAt, body.type, body.source ?? null]);
            return res.rows[0];
        });
    });
    app.get("/attendance", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            employeeId: z.string().uuid().optional(),
            from: z.string().datetime().optional(),
            to: z.string().datetime().optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const limit = query.limit ?? 100;
            const values = [tenantId];
            const where = ["a.tenant_id = $1"];
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`a.employee_id = $${values.length}`);
            }
            if (query.from) {
                values.push(query.from);
                where.push(`a.occurred_at >= $${values.length}`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`a.occurred_at <= $${values.length}`);
            }
            values.push(limit);
            const res = await client.query(`
        select
          a.id,
          a.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          a.occurred_at as "occurredAt",
          a.type,
          a.source,
          a.created_at as "createdAt"
        from attendance_events a
        join employees e on e.id = a.employee_id
        where ${where.join(" and ")}
        order by a.occurred_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/contracts", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateContractBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into employment_contracts (
          tenant_id,
          employee_id,
          type,
          start_date,
          end_date,
          salary_base,
          allowances
        )
        values ($1,$2,$3,$4,$5,$6,$7)
        returning
          id,
          employee_id as "employeeId",
          type,
          start_date as "startDate",
          end_date as "endDate",
          salary_base as "salaryBase",
          allowances,
          created_at as "createdAt"
        `, [
                tenantId,
                body.employeeId,
                body.type ?? "monthly",
                body.startDate,
                body.endDate ?? null,
                body.salaryBase,
                body.allowances ?? null,
            ]);
            return res.rows[0];
        });
    });
    app.get("/contracts", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            employeeId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["c.tenant_id = $1"];
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`c.employee_id = $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          c.id,
          c.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          c.type,
          c.start_date as "startDate",
          c.end_date as "endDate",
          c.salary_base as "salaryBase",
          c.allowances,
          c.created_at as "createdAt"
        from employment_contracts c
        join employees e on e.id = c.employee_id
        where ${where.join(" and ")}
        order by c.start_date desc, c.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/payroll-runs", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreatePayrollRunBody.parse(req.body);
        const periodStart = `${body.period}-01`;
        const periodEnd = `${body.period}-31`;
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const runRes = await client.query(`
          insert into payroll_runs (tenant_id, period, status)
          values ($1,$2,'draft')
          on conflict (tenant_id, period)
          do update set status = payroll_runs.status
          returning id
          `, [tenantId, body.period]);
                const payrollRunId = runRes.rows[0].id;
                await client.query(`
          insert into payroll_items (
            tenant_id,
            payroll_run_id,
            employee_id,
            base_salary,
            additions,
            deductions,
            net_pay
          )
          select
            $1 as tenant_id,
            $2 as payroll_run_id,
            e.id as employee_id,
            coalesce(c.salary_base, 0) as base_salary,
            0 as additions,
            0 as deductions,
            coalesce(c.salary_base, 0) as net_pay
          from employees e
          left join lateral (
            select c.salary_base
            from employment_contracts c
            where
              c.tenant_id = $1
              and c.employee_id = e.id
              and c.start_date <= $3::date
              and (c.end_date is null or c.end_date >= $4::date)
            order by c.start_date desc
            limit 1
          ) c on true
          where e.tenant_id = $1 and e.status = 'active'
          on conflict (tenant_id, payroll_run_id, employee_id)
          do update set
            base_salary = excluded.base_salary,
            additions = excluded.additions,
            deductions = excluded.deductions,
            net_pay = excluded.net_pay
          `, [tenantId, payrollRunId, periodEnd, periodStart]);
                const processedRes = await client.query(`
          update payroll_runs
          set status = 'processed', processed_at = now()
          where tenant_id = $1 and id = $2
          returning id, period, status, processed_at as "processedAt", created_at as "createdAt"
          `, [tenantId, payrollRunId]);
                await client.query("commit");
                return processedRes.rows[0];
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/payroll-runs", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            period: z.string().regex(/^\d{4}-\d{2}$/).optional(),
            limit: z.coerce.number().int().min(1).max(200).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["r.tenant_id = $1"];
            if (query.period) {
                values.push(query.period);
                where.push(`r.period = $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          r.id,
          r.period,
          r.status,
          r.processed_at as "processedAt",
          r.created_at as "createdAt"
        from payroll_runs r
        where ${where.join(" and ")}
        order by r.period desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.get("/payroll-runs/:id/items", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          pi.id,
          pi.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          pi.base_salary as "baseSalary",
          pi.additions,
          pi.deductions,
          pi.net_pay as "netPay",
          pi.created_at as "createdAt"
        from payroll_items pi
        join employees e on e.id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        order by e.name asc
        `, [tenantId, payrollRunId]);
            return { items: res.rows };
        });
    });
}
const CreateHrmsKitchenBody = z.object({
    code: z.string().min(2).max(50),
    name: z.string().min(2).max(200),
    address: z.string().min(3).max(500).optional(),
    latitude: z.coerce.number().finite().optional(),
    longitude: z.coerce.number().finite().optional(),
    geofenceRadiusM: z.coerce.number().int().min(10).max(5000).optional(),
    timezone: z.string().min(3).max(64).optional(),
    isActive: z.coerce.boolean().optional(),
});
const CreateHrmsAssignmentBody = z.object({
    employeeId: z.string().uuid(),
    kitchenId: z.string().uuid(),
    orgNodeId: z.string().uuid().optional(),
    positionTitle: z.string().min(2).max(120).optional(),
    isPrimary: z.coerce.boolean().optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const HrmsRoleCode = z.enum(["koki", "asisten_koki", "kurir", "helper", "staf"]);
const UpsertHrmsEmployeeProfileBody = z.object({
    roleCode: HrmsRoleCode.optional(),
    nik: z.string().min(8).max(32).optional(),
    address: z.string().min(3).max(500).optional(),
    emergencyContactName: z.string().min(2).max(200).optional(),
    emergencyContactPhone: z.string().min(6).max(30).optional(),
    notes: z.string().max(2000).optional(),
    isActive: z.coerce.boolean().optional(),
});
const CreateHrmsEmployeeCertificationBody = z.object({
    name: z.string().min(2).max(200),
    issuer: z.string().min(2).max(200).optional(),
    certificateNo: z.string().min(1).max(120).optional(),
    issuedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    fileUrl: z.string().max(1000).optional(),
    notes: z.string().max(2000).optional(),
    isActive: z.coerce.boolean().optional(),
});
const PatchHrmsEmployeeCertificationBody = CreateHrmsEmployeeCertificationBody.partial();
const CreateHrmsOrgNodeBody = z.object({
    code: z.string().min(1).max(60).optional(),
    title: z.string().min(2).max(200),
    parentId: z.string().uuid().optional(),
    sortOrder: z.coerce.number().int().min(-10000).max(10000).optional(),
    isActive: z.coerce.boolean().optional(),
});
const HrmsAttendanceEventType = z.enum(["clock_in", "clock_out"]);
const CreateHrmsAttendanceBody = z.object({
    kitchenId: z.string().uuid(),
    employeeId: z.string().uuid(),
    shiftId: z.string().uuid().optional(),
    occurredAt: z.string().datetime().optional(),
    eventType: HrmsAttendanceEventType,
    source: z.enum(["mobile", "biometric", "import"]).optional(),
    deviceId: z.string().min(1).max(80).optional(),
    latitude: z.coerce.number().finite().optional(),
    longitude: z.coerce.number().finite().optional(),
    accuracyM: z.coerce.number().finite().optional(),
});
const CreateHrmsKitchenShiftBody = z.object({
    kitchenId: z.string().uuid(),
    name: z.string().min(2).max(120),
    startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    breakMinutes: z.coerce.number().int().min(0).max(600).optional(),
    graceMinutes: z.coerce.number().int().min(0).max(240).optional(),
    isActive: z.coerce.boolean().optional(),
});
const PatchHrmsKitchenShiftBody = CreateHrmsKitchenShiftBody.partial().omit({ kitchenId: true });
const CreateHrmsBiometricDeviceBody = z.object({
    kitchenId: z.string().uuid(),
    code: z.string().min(2).max(60),
    name: z.string().min(2).max(120),
    vendor: z.string().min(2).max(120).optional(),
});
const BiometricIngestBody = z.object({
    events: z
        .array(z.object({
        employeeId: z.string().uuid().optional(),
        employeeNo: z.string().min(1).max(50).optional(),
        occurredAt: z.string().datetime().optional(),
        eventType: HrmsAttendanceEventType,
    }))
        .min(1)
        .max(5000),
});
function sha256Hex(input) {
    return crypto.createHash("sha256").update(String(input || ""), "utf8").digest("hex");
}
function timeToMinutes(t) {
    const m = String(t || "").match(/^(\d{2}):(\d{2})/);
    if (!m)
        return 0;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    return hh * 60 + mm;
}
function isMinuteInWindow(minute, startMin, endMin) {
    if (startMin <= endMin)
        return minute >= startMin && minute <= endMin;
    return minute >= startMin || minute <= endMin;
}
function localMinuteOfDay(isoTs, timeZone) {
    const dt = new Date(isoTs);
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: timeZone || "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).formatToParts(dt);
    const hh = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const mm = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return hh * 60 + mm;
}
const HrmsPayrollRunBody = z.object({
    kitchenId: z.string().uuid(),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const CandidateRole = z.enum(["kru", "koki"]);
const CandidateStatus = z.enum([
    "applied",
    "screening",
    "interview",
    "offered",
    "hired",
    "rejected",
]);
const CreateHrmsCandidateBody = z.object({
    fullName: z.string().min(2).max(200),
    phone: z.string().min(6).max(30).optional(),
    email: z.string().email().optional(),
    role: CandidateRole,
    desiredKitchenId: z.string().uuid().optional(),
    status: CandidateStatus.optional(),
    notes: z.string().max(1000).optional(),
});
const ApproveHrmsCandidateBody = z.object({
    employeeNo: z.string().min(1).max(50),
    employeeName: z.string().min(2).max(200).optional(),
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    kitchenId: z.string().uuid().optional(),
    departmentId: z.string().uuid().optional(),
    positionId: z.string().uuid().optional(),
    npwp: z.string().min(5).max(40).optional(),
    bpjsKesehatanNo: z.string().min(5).max(40).optional(),
    bpjsKetenagakerjaanNo: z.string().min(5).max(40).optional(),
    ptkpStatus: z
        .enum(["TK0", "TK1", "TK2", "TK3", "K0", "K1", "K2", "K3"])
        .optional(),
    createOnboardingDefaults: z.coerce.boolean().optional(),
});
const CreateHrmsOnboardingItemBody = z.object({
    employeeId: z.string().uuid(),
    code: z.string().min(1).max(60),
    label: z.string().min(2).max(200),
    status: z.enum(["pending", "done", "na"]).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    note: z.string().max(1000).optional(),
});
const PatchHrmsOnboardingItemBody = z.object({
    status: z.enum(["pending", "done", "na"]).optional(),
    note: z.string().max(1000).optional(),
});
const UpsertHrmsStatutoryProfileBody = z.object({
    employeeId: z.string().uuid(),
    npwp: z.string().max(40).optional(),
    bpjsKesehatanNo: z.string().max(40).optional(),
    bpjsKetenagakerjaanNo: z.string().max(40).optional(),
    ptkpStatus: z.enum(["TK0", "TK1", "TK2", "TK3", "K0", "K1", "K2", "K3"]).optional(),
    pph21RatePct: z.coerce.number().finite().min(0).max(60).optional(),
    bpjsKesEmployeePct: z.coerce.number().finite().min(0).max(10).optional(),
    bpjsKesEmployerPct: z.coerce.number().finite().min(0).max(10).optional(),
    bpjsTkEmployeePct: z.coerce.number().finite().min(0).max(10).optional(),
    bpjsTkEmployerPct: z.coerce.number().finite().min(0).max(10).optional(),
    isActive: z.coerce.boolean().optional(),
});
const UpsertHrmsPayrollConfigBody = z.object({
    kitchenId: z.string().uuid(),
    perShift: z.coerce.number().finite().nonnegative().optional(),
    foodIncentive: z.coerce.number().finite().nonnegative().optional(),
    overtimePerHour: z.coerce.number().finite().nonnegative().optional(),
    defaultShiftMinutes: z.coerce.number().int().min(60).max(1440).optional(),
    currency: z.string().min(3).max(8).optional(),
    pph21Method: z.enum(["ter", "manual_rate"]).optional(),
    pph21Scheme: z.enum(["netto", "bruto"]).optional(),
    applyBpjsCaps: z.coerce.boolean().optional(),
});
const UpsertHrmsEmployeePayrollProfileBody = z.object({
    employeeId: z.string().uuid(),
    baseSalaryMonthly: z.coerce.number().finite().nonnegative().optional(),
    fixedAllowance: z.coerce.number().finite().nonnegative().optional(),
    fixedDeduction: z.coerce.number().finite().nonnegative().optional(),
    perShift: z.coerce.number().finite().nonnegative().optional(),
    foodIncentivePerShift: z.coerce.number().finite().nonnegative().optional(),
    overtimePerHour: z.coerce.number().finite().nonnegative().optional(),
    currency: z.string().min(3).max(8).optional(),
    isActive: z.coerce.boolean().optional(),
});
const UpsertHrmsBpjsConfigBody = z.object({
    kesEmployeePct: z.coerce.number().finite().min(0).max(20).optional(),
    kesEmployerPct: z.coerce.number().finite().min(0).max(20).optional(),
    kesWageCap: z.coerce.number().finite().min(0).optional(),
    tkJhtEmployeePct: z.coerce.number().finite().min(0).max(20).optional(),
    tkJhtEmployerPct: z.coerce.number().finite().min(0).max(20).optional(),
    tkJpEmployeePct: z.coerce.number().finite().min(0).max(20).optional(),
    tkJpEmployerPct: z.coerce.number().finite().min(0).max(20).optional(),
    tkJpWageCap: z.coerce.number().finite().min(0).optional(),
    tkJkkEmployerPct: z.coerce.number().finite().min(0).max(10).optional(),
    tkJkmEmployerPct: z.coerce.number().finite().min(0).max(10).optional(),
    isActive: z.coerce.boolean().optional(),
});
const CreatePayslipLinksBody = z.object({
    expiresDays: z.coerce.number().int().min(1).max(365).optional(),
});
const EmailPayrollSlipsBody = z.object({
    expiresDays: z.coerce.number().int().min(1).max(365).optional(),
});
function distanceMeters(lat1, lon1, lat2, lon2) {
    const earthRadius = 6371000;
    const rad = (deg) => (deg * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const lat1R = rad(lat1);
    const lat2R = rad(lat2);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(lat1R) * Math.cos(lat2R);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return earthRadius * c;
}
function ptkpMonthlyFromStatus(status) {
    const s = String(status || "TK0").toUpperCase().trim();
    if (s === "TK1")
        return 4875000;
    if (s === "TK2")
        return 5250000;
    if (s === "TK3")
        return 5625000;
    if (s === "K0")
        return 4875000;
    if (s === "K1")
        return 5250000;
    if (s === "K2")
        return 5625000;
    if (s === "K3")
        return 6000000;
    return 4500000;
}
const fmtIdr = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
});
function escapeHtml(s) {
    return String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}
function num(v) {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
}
function buildPayslipHtml(data) {
    const allowanceObj = data.allowances && typeof data.allowances === "object" ? data.allowances : {};
    const deductionObj = data.deductions && typeof data.deductions === "object" ? data.deductions : {};
    const rowsAllowanceAll = [
        ["Gaji Pokok (pro-rate)", num(allowanceObj.base_salary)],
        ["Gaji Shift", num(allowanceObj.shift_pay)],
        ["Insentif Food Handler", num(allowanceObj.food_handler_incentive)],
        ["Lembur", num(allowanceObj.overtime_pay)],
        ["Tunjangan", num(allowanceObj.fixed_allowance)],
    ];
    const rowsAllowance = rowsAllowanceAll.filter((r) => r[1] !== 0);
    const rowsDeductionAll = [
        ["BPJS (Employee)", num(deductionObj.bpjs_employee_total ?? deductionObj.bpjs_employee)],
        ["PPH21", num(deductionObj.pph21)],
        ["Potongan", num(deductionObj.fixed_deduction)],
    ];
    const rowsDeduction = rowsDeductionAll.filter((r) => r[1] !== 0);
    const sumAllowance = rowsAllowance.reduce((a, [, v]) => a + v, 0);
    const sumDeduction = rowsDeduction.reduce((a, [, v]) => a + v, 0);
    const title = `Slip Gaji • ${data.periodStart} → ${data.periodEnd}`;
    return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root{--bg:#f3f4f6;--panel:#fff;--text:#111827;--muted:#6b7280;--line:#e5e7eb;--primary:#2563eb;}
      *{box-sizing:border-box;}
      body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial;background:var(--bg);color:var(--text);}
      .wrap{max-width:860px;margin:20px auto;padding:0 14px;}
      .card{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:hidden;}
      .head{padding:16px 16px 10px;border-bottom:1px solid #f3f4f6;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;}
      .head h1{margin:0;font-size:18px;font-weight:900;letter-spacing:-0.02em;}
      .sub{color:var(--muted);font-size:12px;margin-top:4px;}
      .btn{height:32px;border:1px solid var(--line);border-radius:10px;padding:0 12px;background:#fff;cursor:pointer;font-size:12px;font-weight:900;}
      .btn.primary{background:var(--primary);border-color:var(--primary);color:#fff;}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:16px;}
      .box{border:1px solid var(--line);border-radius:12px;padding:12px;}
      .k{color:var(--muted);font-size:12px;font-weight:800;}
      .v{font-weight:900;margin-top:6px;}
      table{width:100%;border-collapse:collapse;font-size:12px;}
      th,td{padding:10px 12px;border-bottom:1px solid #f3f4f6;text-align:left;}
      th{color:var(--muted);font-weight:900;}
      td.r,th.r{text-align:right;}
      .foot{padding:16px;display:flex;justify-content:flex-end;border-top:1px solid #f3f4f6;}
      @media print {
        body{background:#fff;}
        .wrap{max-width:none;margin:0;padding:0;}
        .card{border:none;border-radius:0;}
        .btn{display:none;}
      }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="card">
        <div class="head">
          <div>
            <h1>${escapeHtml(data.companyName)} • Slip Gaji</h1>
            <div class="sub">${escapeHtml(data.kitchenName)} • Periode ${escapeHtml(data.periodStart)} → ${escapeHtml(data.periodEnd)}</div>
            <div class="sub">Karyawan: <b>${escapeHtml(data.employeeName)}</b>${data.employeeNo ? ` • No: ${escapeHtml(data.employeeNo)}` : ""}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn" onclick="window.print()">Cetak / Save PDF</button>
            <button class="btn primary" onclick="window.close()">Tutup</button>
          </div>
        </div>

        <div class="grid">
          <div class="box">
            <div class="k">Ringkasan</div>
            <div class="v">${escapeHtml(fmtIdr.format(data.netPay))}</div>
            <div class="sub">Net pay</div>
          </div>
          <div class="box">
            <div class="k">Kinerja</div>
            <div class="v">${escapeHtml(String(data.shiftCount))} shift</div>
            <div class="sub">${escapeHtml(String(data.overtimeMinutes))} menit lembur</div>
          </div>
        </div>

        <div style="padding:0 16px 16px;">
          <div class="box" style="padding:0;">
            <table>
              <thead>
                <tr>
                  <th>Komponen</th>
                  <th class="r">Nominal</th>
                </tr>
              </thead>
              <tbody>
                <tr><td colspan="2" style="font-weight:900;background:#fafafa;">Pendapatan</td></tr>
                ${rowsAllowance
        .map(([label, v]) => `<tr><td>${escapeHtml(label)}</td><td class="r" style="font-weight:900">${escapeHtml(fmtIdr.format(v))}</td></tr>`)
        .join("")}
                <tr><td style="font-weight:900;">Total Pendapatan</td><td class="r" style="font-weight:900">${escapeHtml(fmtIdr.format(sumAllowance || data.grossPay))}</td></tr>

                <tr><td colspan="2" style="font-weight:900;background:#fafafa;">Potongan</td></tr>
                ${rowsDeduction
        .map(([label, v]) => `<tr><td>${escapeHtml(label)}</td><td class="r" style="font-weight:900">${escapeHtml(fmtIdr.format(v))}</td></tr>`)
        .join("")}
                <tr><td style="font-weight:900;">Total Potongan</td><td class="r" style="font-weight:900">${escapeHtml(fmtIdr.format(sumDeduction))}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="foot">
          <div style="text-align:right">
            <div class="k">Net Pay</div>
            <div class="v" style="font-size:18px">${escapeHtml(fmtIdr.format(data.netPay))}</div>
          </div>
        </div>
      </div>
      <div class="sub" style="margin-top:10px;">Slip ini dihasilkan otomatis oleh sistem.</div>
    </div>
  </body>
</html>`;
}
export async function hrmsRoutes(app) {
    app.get("/shifts", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            kitchenId: z.string().uuid().optional(),
            activeOnly: z.coerce.boolean().optional(),
            limit: z.coerce.number().int().min(1).max(1000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["s.tenant_id = $1"];
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`s.kitchen_id = $${values.length}`);
            }
            if (query.activeOnly)
                where.push(`s.is_active = true`);
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          s.id,
          s.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          s.name,
          s.start_time::text as "startTime",
          s.end_time::text as "endTime",
          s.break_minutes as "breakMinutes",
          s.grace_minutes as "graceMinutes",
          s.is_active as "isActive",
          s.created_at as "createdAt",
          s.updated_at as "updatedAt"
        from hrms_kitchen_shifts s
        join hrms_kitchens k on k.id = s.kitchen_id
        where ${where.join(" and ")}
        order by k.name asc, s.name asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/shifts", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsKitchenShiftBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from hrms_kitchens where tenant_id = $1 and id = $2 and is_active = true`, [tenantId, body.kitchenId]);
            if (!exists.rows[0])
                throw app.httpErrors.notFound("kitchen not found");
            const res = await client.query(`
        insert into hrms_kitchen_shifts (
          tenant_id,
          kitchen_id,
          name,
          start_time,
          end_time,
          break_minutes,
          grace_minutes,
          is_active
        )
        values ($1,$2,$3,$4::time,$5::time,$6,$7,$8)
        on conflict (tenant_id, kitchen_id, name)
        do update set
          start_time = excluded.start_time,
          end_time = excluded.end_time,
          break_minutes = excluded.break_minutes,
          grace_minutes = excluded.grace_minutes,
          is_active = excluded.is_active,
          updated_at = now()
        returning
          id,
          kitchen_id as "kitchenId",
          name,
          start_time::text as "startTime",
          end_time::text as "endTime",
          break_minutes as "breakMinutes",
          grace_minutes as "graceMinutes",
          is_active as "isActive",
          created_at as "createdAt",
          updated_at as "updatedAt"
        `, [
                tenantId,
                body.kitchenId,
                body.name.trim(),
                body.startTime,
                body.endTime,
                body.breakMinutes ?? 0,
                body.graceMinutes ?? 0,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.patch("/shifts/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = PatchHrmsKitchenShiftBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_kitchen_shifts
        set
          name = coalesce($3, name),
          start_time = coalesce($4::time, start_time),
          end_time = coalesce($5::time, end_time),
          break_minutes = coalesce($6::int, break_minutes),
          grace_minutes = coalesce($7::int, grace_minutes),
          is_active = coalesce($8::boolean, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning
          id,
          kitchen_id as "kitchenId",
          name,
          start_time::text as "startTime",
          end_time::text as "endTime",
          break_minutes as "breakMinutes",
          grace_minutes as "graceMinutes",
          is_active as "isActive",
          updated_at as "updatedAt"
        `, [
                tenantId,
                id,
                typeof body.name === "string" ? body.name.trim() : null,
                typeof body.startTime === "string" ? body.startTime : null,
                typeof body.endTime === "string" ? body.endTime : null,
                typeof body.breakMinutes === "number" ? body.breakMinutes : null,
                typeof body.graceMinutes === "number" ? body.graceMinutes : null,
                typeof body.isActive === "boolean" ? body.isActive : null,
            ]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("shift not found");
            return res.rows[0];
        });
    });
    app.delete("/shifts/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_kitchen_shifts
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("shift not found");
            return { ok: true };
        });
    });
    app.get("/biometric-devices", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          d.id,
          d.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          d.code,
          d.name,
          d.vendor,
          d.is_active as "isActive",
          d.created_at as "createdAt",
          d.updated_at as "updatedAt"
        from hrms_biometric_devices d
        join hrms_kitchens k on k.id = d.kitchen_id
        where d.tenant_id = $1
        order by d.created_at desc
        `, [tenantId]);
            return { items: res.rows };
        });
    });
    app.post("/biometric-devices", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsBiometricDeviceBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from hrms_kitchens where tenant_id = $1 and id = $2 and is_active = true`, [tenantId, body.kitchenId]);
            if (!exists.rows[0])
                throw app.httpErrors.notFound("kitchen not found");
            const apiKey = crypto.randomBytes(24).toString("hex");
            const res = await client.query(`
        insert into hrms_biometric_devices (
          tenant_id,
          kitchen_id,
          code,
          name,
          vendor,
          api_key_hash,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,true)
        on conflict (tenant_id, code)
        do update set
          kitchen_id = excluded.kitchen_id,
          name = excluded.name,
          vendor = excluded.vendor,
          api_key_hash = excluded.api_key_hash,
          is_active = true,
          updated_at = now()
        returning id, kitchen_id as "kitchenId", code, name, vendor, is_active as "isActive", created_at as "createdAt"
        `, [
                tenantId,
                body.kitchenId,
                body.code.trim(),
                body.name.trim(),
                body.vendor?.trim() ?? null,
                sha256Hex(apiKey),
            ]);
            return { ...res.rows[0], apiKey };
        });
    });
    app.patch("/biometric-devices/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = z.object({ isActive: z.coerce.boolean() }).parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_biometric_devices
        set is_active = $3, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, kitchen_id as "kitchenId", code, name, vendor, is_active as "isActive", updated_at as "updatedAt"
        `, [tenantId, id, body.isActive]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("device not found");
            return res.rows[0];
        });
    });
    app.get("/employees", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            q: z.string().max(120).optional(),
            kitchenId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["e.tenant_id = $1"];
            if (query.q) {
                values.push(`%${query.q.trim()}%`);
                where.push(`(e.employee_no ilike $${values.length} or e.name ilike $${values.length} or coalesce(e.email,'') ilike $${values.length})`);
            }
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`exists (select 1 from hrms_employee_kitchen_assignments a where a.tenant_id = $1 and a.employee_id = e.id and a.kitchen_id = $${values.length} and (a.end_date is null or a.end_date >= current_date))`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        with primary_assign as (
          select distinct on (a.employee_id)
            a.employee_id,
            a.kitchen_id,
            a.org_node_id,
            a.position_title,
            a.start_date,
            a.end_date
          from hrms_employee_kitchen_assignments a
          where a.tenant_id = $1
          order by a.employee_id, a.is_primary desc, a.start_date desc, a.created_at desc
        )
        select
          e.id,
          e.employee_no as "employeeNo",
          e.name,
          e.phone,
          e.email,
          e.hire_date as "hireDate",
          e.status,
          pa.kitchen_id as "primaryKitchenId",
          k.name as "primaryKitchenName",
          pa.org_node_id as "primaryOrgNodeId",
          pa.position_title as "positionTitle",
          p.role_code as "roleCode",
          e.created_at as "createdAt"
        from employees e
        left join primary_assign pa on pa.employee_id = e.id
        left join hrms_kitchens k on k.id = pa.kitchen_id
        left join hrms_employee_profiles p on p.employee_id = e.id and p.tenant_id = $1
        where ${where.join(" and ")}
        order by e.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/employees", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            employeeNo: z.string().min(1).max(50),
            name: z.string().min(2).max(200),
            phone: z.string().min(6).max(30).optional(),
            email: z.string().email().optional(),
            hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            departmentId: z.string().uuid().optional(),
            positionId: z.string().uuid().optional(),
        })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into employees (
          tenant_id,
          employee_no,
          name,
          phone,
          email,
          hire_date,
          department_id,
          position_id
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8)
        returning
          id,
          employee_no as "employeeNo",
          name,
          phone,
          email,
          hire_date as "hireDate",
          department_id as "departmentId",
          position_id as "positionId",
          status,
          created_at as "createdAt"
        `, [
                tenantId,
                body.employeeNo.trim(),
                body.name.trim(),
                body.phone ?? null,
                body.email?.toLowerCase() ?? null,
                body.hireDate ?? null,
                body.departmentId ?? null,
                body.positionId ?? null,
            ]);
            return res.rows[0];
        });
    });
    app.get("/employees/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const employeeId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        with primary_assign as (
          select distinct on (a.employee_id)
            a.employee_id,
            a.kitchen_id,
            a.org_node_id,
            a.position_title,
            a.start_date,
            a.end_date
          from hrms_employee_kitchen_assignments a
          where a.tenant_id = $1 and a.employee_id = $2
          order by a.employee_id, a.is_primary desc, a.start_date desc, a.created_at desc
        )
        select
          e.id,
          e.employee_no as "employeeNo",
          e.name,
          e.phone,
          e.email,
          e.hire_date as "hireDate",
          e.status,
          p.role_code as "roleCode",
          p.nik,
          p.address,
          p.emergency_contact_name as "emergencyContactName",
          p.emergency_contact_phone as "emergencyContactPhone",
          p.notes,
          p.is_active as "isActive",
          pa.kitchen_id as "primaryKitchenId",
          k.name as "primaryKitchenName",
          pa.org_node_id as "primaryOrgNodeId",
          pa.position_title as "positionTitle",
          (
            select count(*)::int
            from hrms_employee_certifications c
            where c.tenant_id = $1 and c.employee_id = e.id and c.is_active = true
          ) as "certificationCount",
          (
            select count(*)::int
            from hrms_employee_certifications c
            where c.tenant_id = $1 and c.employee_id = e.id and c.is_active = true and c.expiry_date is not null and c.expiry_date < current_date
          ) as "expiredCertificationCount",
          e.created_at as "createdAt"
        from employees e
        left join hrms_employee_profiles p on p.employee_id = e.id and p.tenant_id = $1
        left join primary_assign pa on pa.employee_id = e.id
        left join hrms_kitchens k on k.id = pa.kitchen_id
        where e.tenant_id = $1 and e.id = $2
        `, [tenantId, employeeId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("employee not found");
            return row;
        });
    });
    app.put("/employees/:id/profile", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const employeeId = z.string().uuid().parse(req.params.id);
        const body = UpsertHrmsEmployeeProfileBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from employees where tenant_id = $1 and id = $2`, [tenantId, employeeId]);
            if (!exists.rows[0])
                throw app.httpErrors.notFound("employee not found");
            const res = await client.query(`
        insert into hrms_employee_profiles (
          employee_id,
          tenant_id,
          role_code,
          nik,
          address,
          emergency_contact_name,
          emergency_contact_phone,
          notes,
          is_active
        )
        values ($2,$1,$3,$4,$5,$6,$7,$8,$9)
        on conflict (employee_id)
        do update set
          tenant_id = excluded.tenant_id,
          role_code = excluded.role_code,
          nik = excluded.nik,
          address = excluded.address,
          emergency_contact_name = excluded.emergency_contact_name,
          emergency_contact_phone = excluded.emergency_contact_phone,
          notes = excluded.notes,
          is_active = excluded.is_active,
          updated_at = now()
        returning
          employee_id as "employeeId",
          role_code as "roleCode",
          nik,
          address,
          emergency_contact_name as "emergencyContactName",
          emergency_contact_phone as "emergencyContactPhone",
          notes,
          is_active as "isActive",
          updated_at as "updatedAt"
        `, [
                tenantId,
                employeeId,
                body.roleCode ?? null,
                body.nik?.trim() ?? null,
                body.address?.trim() ?? null,
                body.emergencyContactName?.trim() ?? null,
                body.emergencyContactPhone?.trim() ?? null,
                body.notes?.trim() ?? null,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.get("/employees/:id/certifications", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const employeeId = z.string().uuid().parse(req.params.id);
        const query = z
            .object({
            activeOnly: z.coerce.boolean().optional(),
            limit: z.coerce.number().int().min(1).max(1000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId, employeeId];
            const where = ["c.tenant_id = $1", "c.employee_id = $2"];
            if (query.activeOnly)
                where.push("c.is_active = true");
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          c.id,
          c.employee_id as "employeeId",
          c.name,
          c.issuer,
          c.certificate_no as "certificateNo",
          c.issued_date as "issuedDate",
          c.expiry_date as "expiryDate",
          c.file_url as "fileUrl",
          c.notes,
          c.is_active as "isActive",
          case
            when c.is_active = false then 'inactive'
            when c.expiry_date is null then 'valid'
            when c.expiry_date < current_date then 'expired'
            else 'valid'
          end as "status",
          c.created_at as "createdAt",
          c.updated_at as "updatedAt"
        from hrms_employee_certifications c
        where ${where.join(" and ")}
        order by c.expiry_date nulls last, c.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/employees/:id/certifications", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const employeeId = z.string().uuid().parse(req.params.id);
        const body = CreateHrmsEmployeeCertificationBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from employees where tenant_id = $1 and id = $2`, [tenantId, employeeId]);
            if (!exists.rows[0])
                throw app.httpErrors.notFound("employee not found");
            const res = await client.query(`
        insert into hrms_employee_certifications (
          tenant_id,
          employee_id,
          name,
          issuer,
          certificate_no,
          issued_date,
          expiry_date,
          file_url,
          notes,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        returning
          id,
          employee_id as "employeeId",
          name,
          issuer,
          certificate_no as "certificateNo",
          issued_date as "issuedDate",
          expiry_date as "expiryDate",
          file_url as "fileUrl",
          notes,
          is_active as "isActive",
          created_at as "createdAt"
        `, [
                tenantId,
                employeeId,
                body.name.trim(),
                body.issuer?.trim() ?? null,
                body.certificateNo?.trim() ?? null,
                body.issuedDate ?? null,
                body.expiryDate ?? null,
                body.fileUrl?.trim() ?? null,
                body.notes?.trim() ?? null,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.patch("/certifications/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = PatchHrmsEmployeeCertificationBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_employee_certifications
        set
          name = coalesce($3, name),
          issuer = coalesce($4, issuer),
          certificate_no = coalesce($5, certificate_no),
          issued_date = coalesce($6::date, issued_date),
          expiry_date = coalesce($7::date, expiry_date),
          file_url = coalesce($8, file_url),
          notes = coalesce($9, notes),
          is_active = coalesce($10::boolean, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning
          id,
          employee_id as "employeeId",
          name,
          issuer,
          certificate_no as "certificateNo",
          issued_date as "issuedDate",
          expiry_date as "expiryDate",
          file_url as "fileUrl",
          notes,
          is_active as "isActive",
          updated_at as "updatedAt"
        `, [
                tenantId,
                id,
                typeof body.name === "string" ? body.name.trim() : null,
                typeof body.issuer === "string" ? body.issuer.trim() : null,
                typeof body.certificateNo === "string" ? body.certificateNo.trim() : null,
                body.issuedDate ?? null,
                body.expiryDate ?? null,
                typeof body.fileUrl === "string" ? body.fileUrl.trim() : null,
                typeof body.notes === "string" ? body.notes.trim() : null,
                typeof body.isActive === "boolean" ? body.isActive : null,
            ]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("certification not found");
            return res.rows[0];
        });
    });
    app.delete("/certifications/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_employee_certifications
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("certification not found");
            return { ok: true };
        });
    });
    app.get("/kitchens", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            q: z.string().max(120).optional(),
            isActive: z.coerce.boolean().optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["k.tenant_id = $1"];
            if (query.q) {
                values.push(`%${query.q.trim()}%`);
                where.push(`(k.code ilike $${values.length} or k.name ilike $${values.length})`);
            }
            if (typeof query.isActive === "boolean") {
                values.push(query.isActive);
                where.push(`k.is_active = $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          k.id,
          k.code,
          k.name,
          k.address,
          k.latitude,
          k.longitude,
          k.geofence_radius_m as "geofenceRadiusM",
          k.timezone,
          k.is_active as "isActive",
          k.created_at as "createdAt"
        from hrms_kitchens k
        where ${where.join(" and ")}
        order by k.name asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/kitchens", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsKitchenBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_kitchens (
          tenant_id,
          code,
          name,
          address,
          latitude,
          longitude,
          geofence_radius_m,
          timezone,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        returning
          id,
          code,
          name,
          address,
          latitude,
          longitude,
          geofence_radius_m as "geofenceRadiusM",
          timezone,
          is_active as "isActive",
          created_at as "createdAt"
        `, [
                tenantId,
                body.code.trim(),
                body.name.trim(),
                body.address ?? null,
                typeof body.latitude === "number" ? body.latitude : null,
                typeof body.longitude === "number" ? body.longitude : null,
                body.geofenceRadiusM ?? 150,
                body.timezone ?? "Asia/Jakarta",
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.patch("/kitchens/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = CreateHrmsKitchenBody.partial().parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_kitchens
        set
          code = coalesce($3, code),
          name = coalesce($4, name),
          address = coalesce($5, address),
          latitude = coalesce($6::double precision, latitude),
          longitude = coalesce($7::double precision, longitude),
          geofence_radius_m = coalesce($8::int, geofence_radius_m),
          timezone = coalesce($9, timezone),
          is_active = coalesce($10::boolean, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning
          id,
          code,
          name,
          address,
          latitude,
          longitude,
          geofence_radius_m as "geofenceRadiusM",
          timezone,
          is_active as "isActive",
          updated_at as "updatedAt"
        `, [
                tenantId,
                id,
                typeof body.code === "string" ? body.code.trim() : null,
                typeof body.name === "string" ? body.name.trim() : null,
                typeof body.address === "string" ? body.address.trim() : null,
                typeof body.latitude === "number" ? body.latitude : null,
                typeof body.longitude === "number" ? body.longitude : null,
                typeof body.geofenceRadiusM === "number" ? body.geofenceRadiusM : null,
                typeof body.timezone === "string" ? body.timezone.trim() : null,
                typeof body.isActive === "boolean" ? body.isActive : null,
            ]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("kitchen not found");
            return res.rows[0];
        });
    });
    app.get("/kitchens/:id/org-nodes", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const kitchenId = z.string().uuid().parse(req.params.id);
        const query = z
            .object({
            includeInactive: z.coerce.boolean().optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          n.id,
          n.kitchen_id as "kitchenId",
          n.code,
          n.title,
          n.parent_id as "parentId",
          n.sort_order as "sortOrder",
          n.is_active as "isActive",
          n.created_at as "createdAt",
          n.updated_at as "updatedAt"
        from hrms_kitchen_org_nodes n
        where n.tenant_id = $1 and n.kitchen_id = $2 and ($3::boolean = true or n.is_active = true)
        order by n.sort_order asc, n.title asc
        `, [tenantId, kitchenId, query.includeInactive ?? false]);
            return { items: res.rows };
        });
    });
    app.post("/kitchens/:id/org-nodes", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const kitchenId = z.string().uuid().parse(req.params.id);
        const body = CreateHrmsOrgNodeBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const kitchen = await client.query(`select 1 from hrms_kitchens where tenant_id = $1 and id = $2`, [tenantId, kitchenId]);
            if (!kitchen.rows[0])
                throw app.httpErrors.notFound("kitchen not found");
            const res = await client.query(`
        insert into hrms_kitchen_org_nodes (
          tenant_id,
          kitchen_id,
          code,
          title,
          parent_id,
          sort_order,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,$7)
        returning
          id,
          kitchen_id as "kitchenId",
          code,
          title,
          parent_id as "parentId",
          sort_order as "sortOrder",
          is_active as "isActive",
          created_at as "createdAt"
        `, [
                tenantId,
                kitchenId,
                body.code?.trim() ?? null,
                body.title.trim(),
                body.parentId ?? null,
                body.sortOrder ?? 0,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.patch("/org-nodes/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = CreateHrmsOrgNodeBody.partial().parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_kitchen_org_nodes
        set
          code = coalesce($3, code),
          title = coalesce($4, title),
          parent_id = coalesce($5::uuid, parent_id),
          sort_order = coalesce($6::int, sort_order),
          is_active = coalesce($7::boolean, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning
          id,
          kitchen_id as "kitchenId",
          code,
          title,
          parent_id as "parentId",
          sort_order as "sortOrder",
          is_active as "isActive",
          updated_at as "updatedAt"
        `, [
                tenantId,
                id,
                typeof body.code === "string" ? body.code.trim() : null,
                typeof body.title === "string" ? body.title.trim() : null,
                body.parentId ?? null,
                typeof body.sortOrder === "number" ? body.sortOrder : null,
                typeof body.isActive === "boolean" ? body.isActive : null,
            ]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("org node not found");
            return res.rows[0];
        });
    });
    app.delete("/org-nodes/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_kitchen_org_nodes
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("org node not found");
            return { ok: true };
        });
    });
    app.get("/kitchens/:id/org-chart", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const kitchenId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const nodesRes = await client.query(`
        select
          n.id,
          n.code,
          n.title,
          n.parent_id as "parentId",
          n.sort_order as "sortOrder",
          n.is_active as "isActive"
        from hrms_kitchen_org_nodes n
        where n.tenant_id = $1 and n.kitchen_id = $2 and n.is_active = true
        order by n.sort_order asc, n.title asc
        `, [tenantId, kitchenId]);
            const membersRes = await client.query(`
        select
          a.org_node_id as "orgNodeId",
          e.id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          p.role_code as "roleCode",
          a.position_title as "positionTitle"
        from hrms_employee_kitchen_assignments a
        join employees e on e.id = a.employee_id
        left join hrms_employee_profiles p on p.employee_id = e.id and p.tenant_id = $1
        where a.tenant_id = $1 and a.kitchen_id = $2 and (a.end_date is null or a.end_date >= current_date)
        order by e.name asc
        `, [tenantId, kitchenId]);
            const byNode = new Map();
            const withoutNode = [];
            for (const m of membersRes.rows) {
                const key = m.orgNodeId ? String(m.orgNodeId) : "";
                if (!key) {
                    withoutNode.push(m);
                    continue;
                }
                const arr = byNode.get(key) ?? [];
                arr.push(m);
                byNode.set(key, arr);
            }
            const nodes = nodesRes.rows.map((n) => ({
                ...n,
                members: byNode.get(String(n.id)) ?? [],
            }));
            return { nodes, membersWithoutNode: withoutNode };
        });
    });
    app.get("/recruitment/candidates", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            q: z.string().max(120).optional(),
            status: CandidateStatus.optional(),
            role: CandidateRole.optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["c.tenant_id = $1"];
            if (query.q) {
                values.push(`%${query.q.trim()}%`);
                where.push(`(c.full_name ilike $${values.length} or coalesce(c.phone,'') ilike $${values.length} or coalesce(c.email,'') ilike $${values.length})`);
            }
            if (query.status) {
                values.push(query.status);
                where.push(`c.status = $${values.length}`);
            }
            if (query.role) {
                values.push(query.role);
                where.push(`c.role = $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          c.id,
          c.full_name as "fullName",
          c.phone,
          c.email,
          c.role,
          c.desired_kitchen_id as "desiredKitchenId",
          k.name as "desiredKitchenName",
          c.status,
          c.notes,
          c.hired_employee_id as "hiredEmployeeId",
          c.created_at as "createdAt",
          c.updated_at as "updatedAt"
        from hrms_candidates c
        left join hrms_kitchens k on k.id = c.desired_kitchen_id
        where ${where.join(" and ")}
        order by c.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/recruitment/candidates", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsCandidateBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_candidates (
          tenant_id,
          full_name,
          phone,
          email,
          role,
          desired_kitchen_id,
          status,
          notes
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8)
        returning
          id,
          full_name as "fullName",
          phone,
          email,
          role,
          desired_kitchen_id as "desiredKitchenId",
          status,
          notes,
          hired_employee_id as "hiredEmployeeId",
          created_at as "createdAt",
          updated_at as "updatedAt"
        `, [
                tenantId,
                body.fullName.trim(),
                body.phone ?? null,
                body.email?.toLowerCase() ?? null,
                body.role,
                body.desiredKitchenId ?? null,
                body.status ?? "applied",
                body.notes ?? null,
            ]);
            return res.rows[0];
        });
    });
    app.post("/recruitment/candidates/:id/approve", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const candidateId = z.string().uuid().parse(req.params.id);
        const body = ApproveHrmsCandidateBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const candRes = await client.query(`
          select id, full_name, phone, email, role, desired_kitchen_id, status, hired_employee_id
          from hrms_candidates
          where tenant_id = $1 and id = $2
          for update
          `, [tenantId, candidateId]);
                const c = candRes.rows[0];
                if (!c)
                    throw app.httpErrors.notFound("candidate not found");
                if (c.status === "hired" && c.hired_employee_id) {
                    await client.query("commit");
                    return { candidateId, employeeId: c.hired_employee_id, alreadyHired: true };
                }
                const kitchenId = body.kitchenId ?? c.desired_kitchen_id;
                if (!kitchenId)
                    throw app.httpErrors.badRequest("kitchenId is required (or set desiredKitchenId on candidate)");
                const employeeName = (body.employeeName ?? c.full_name).trim();
                const hireDate = body.hireDate ?? null;
                const empRes = await client.query(`
          insert into employees (
            tenant_id,
            employee_no,
            name,
            phone,
            email,
            hire_date,
            department_id,
            position_id
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8)
          returning id
          `, [
                    tenantId,
                    body.employeeNo.trim(),
                    employeeName,
                    c.phone ?? null,
                    c.email ? c.email.toLowerCase() : null,
                    hireDate,
                    body.departmentId ?? null,
                    body.positionId ?? null,
                ]);
                const employeeId = empRes.rows[0].id;
                const title = c.role === "koki" ? "Koki" : "Kru Dapur";
                const asgRes = await client.query(`
          insert into hrms_employee_kitchen_assignments (
            tenant_id,
            employee_id,
            kitchen_id,
            position_title,
            is_primary,
            start_date,
            end_date
          )
          values ($1,$2,$3,$4,true,coalesce($5::date, current_date), null)
          returning id
          `, [tenantId, employeeId, kitchenId, title, hireDate]);
                const assignmentId = asgRes.rows[0].id;
                await client.query(`
          update hrms_candidates
          set status = 'hired', hired_employee_id = $3, updated_at = now()
          where tenant_id = $1 and id = $2
          `, [tenantId, candidateId, employeeId]);
                const profileVals = [
                    body.npwp?.trim() ?? null,
                    body.bpjsKesehatanNo?.trim() ?? null,
                    body.bpjsKetenagakerjaanNo?.trim() ?? null,
                    body.ptkpStatus ?? "TK0",
                ];
                await client.query(`
          insert into hrms_employee_statutory_profiles (
            employee_id,
            tenant_id,
            npwp,
            bpjs_kesehatan_no,
            bpjs_ketenagakerjaan_no,
            ptkp_status
          )
          values ($1,$2,$3,$4,$5,$6)
          on conflict (employee_id)
          do update set
            npwp = excluded.npwp,
            bpjs_kesehatan_no = excluded.bpjs_kesehatan_no,
            bpjs_ketenagakerjaan_no = excluded.bpjs_ketenagakerjaan_no,
            ptkp_status = excluded.ptkp_status,
            updated_at = now()
          `, [employeeId, tenantId, ...profileVals]);
                const createDefaults = body.createOnboardingDefaults ?? true;
                if (createDefaults) {
                    const defaults = [
                        { code: "ktp", label: "KTP sudah diunggah" },
                        { code: "npwp", label: "NPWP sudah diisi (jika ada)" },
                        { code: "bpjs", label: "Nomor BPJS Kesehatan & Ketenagakerjaan" },
                        { code: "rekening", label: "Rekening bank untuk payroll" },
                        { code: "pelatihan", label: "Pelatihan SOP dapur" },
                        { code: "seragam", label: "Seragam & atribut" },
                    ];
                    for (const it of defaults) {
                        await client.query(`
              insert into hrms_onboarding_items (tenant_id, employee_id, code, label, status)
              values ($1,$2,$3,$4,'pending')
              on conflict (tenant_id, employee_id, code) do nothing
              `, [tenantId, employeeId, it.code, it.label]);
                    }
                }
                await client.query("commit");
                return { candidateId, employeeId, assignmentId };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/recruitment/candidates/:id/reject", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const candidateId = z.string().uuid().parse(req.params.id);
        const body = z.object({ notes: z.string().max(1000).optional() }).parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_candidates
        set status = 'rejected', notes = coalesce($3, notes), updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, candidateId, body.notes ?? null]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("candidate not found");
            return { ok: true };
        });
    });
    app.post("/assignments", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsAssignmentBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                if (body.isPrimary) {
                    await client.query(`
            update hrms_employee_kitchen_assignments
            set is_primary = false, updated_at = now()
            where tenant_id = $1 and employee_id = $2
            `, [tenantId, body.employeeId]);
                }
                const res = await client.query(`
          insert into hrms_employee_kitchen_assignments (
            tenant_id,
            employee_id,
            kitchen_id,
            org_node_id,
            position_title,
            is_primary,
            start_date,
            end_date
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8)
          returning id, employee_id as "employeeId", kitchen_id as "kitchenId", org_node_id as "orgNodeId", position_title as "positionTitle", is_primary as "isPrimary", start_date as "startDate", end_date as "endDate", created_at as "createdAt"
          `, [
                    tenantId,
                    body.employeeId,
                    body.kitchenId,
                    body.orgNodeId ?? null,
                    body.positionTitle ?? null,
                    body.isPrimary ?? false,
                    body.startDate ?? null,
                    body.endDate ?? null,
                ]);
                await client.query("commit");
                return res.rows[0];
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/assignments", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            employeeId: z.string().uuid().optional(),
            kitchenId: z.string().uuid().optional(),
            activeOnly: z.coerce.boolean().optional(),
            limit: z.coerce.number().int().min(1).max(1000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["a.tenant_id = $1"];
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`a.employee_id = $${values.length}`);
            }
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`a.kitchen_id = $${values.length}`);
            }
            if (query.activeOnly) {
                where.push(`(a.end_date is null or a.end_date >= current_date)`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          a.id,
          a.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          a.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          a.org_node_id as "orgNodeId",
          n.title as "orgNodeTitle",
          a.position_title as "positionTitle",
          a.is_primary as "isPrimary",
          a.start_date as "startDate",
          a.end_date as "endDate",
          a.created_at as "createdAt"
        from hrms_employee_kitchen_assignments a
        join employees e on e.id = a.employee_id
        join hrms_kitchens k on k.id = a.kitchen_id
        left join hrms_kitchen_org_nodes n on n.id = a.org_node_id
        where ${where.join(" and ")}
        order by a.start_date desc, a.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/assignments/:id/end", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = z
            .object({ endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_employee_kitchen_assignments
        set end_date = coalesce($3::date, current_date), updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, id, body.endDate ?? null]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("assignment not found");
            return { ok: true };
        });
    });
    app.get("/onboarding/items", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            employeeId: z.string().uuid(),
            status: z.enum(["pending", "done", "na"]).optional(),
            limit: z.coerce.number().int().min(1).max(1000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId, query.employeeId];
            const where = ["i.tenant_id = $1", "i.employee_id = $2"];
            if (query.status) {
                values.push(query.status);
                where.push(`i.status = $${values.length}`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          i.id,
          i.employee_id as "employeeId",
          i.code,
          i.label,
          i.status,
          i.due_date as "dueDate",
          i.completed_at as "completedAt",
          i.note,
          i.created_at as "createdAt"
        from hrms_onboarding_items i
        where ${where.join(" and ")}
        order by i.created_at asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/onboarding/items", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsOnboardingItemBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const status = body.status ?? "pending";
            const completedAt = status === "done" ? new Date().toISOString() : null;
            const res = await client.query(`
        insert into hrms_onboarding_items (
          tenant_id,
          employee_id,
          code,
          label,
          status,
          due_date,
          completed_at,
          note
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (tenant_id, employee_id, code)
        do update set
          label = excluded.label,
          status = excluded.status,
          due_date = excluded.due_date,
          completed_at = excluded.completed_at,
          note = excluded.note,
          updated_at = now()
        returning id, employee_id as "employeeId", code, label, status, due_date as "dueDate", completed_at as "completedAt", note, created_at as "createdAt"
        `, [
                tenantId,
                body.employeeId,
                body.code.trim(),
                body.label.trim(),
                status,
                body.dueDate ?? null,
                completedAt,
                body.note ?? null,
            ]);
            return res.rows[0];
        });
    });
    app.patch("/onboarding/items/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = PatchHrmsOnboardingItemBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update hrms_onboarding_items
        set
          status = coalesce($3, status),
          note = coalesce($4, note),
          completed_at = case when coalesce($3, status) = 'done' then coalesce(completed_at, now()) else null end,
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, employee_id as "employeeId", code, label, status, due_date as "dueDate", completed_at as "completedAt", note, created_at as "createdAt"
        `, [tenantId, id, body.status ?? null, body.note ?? null]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("onboarding item not found");
            return res.rows[0];
        });
    });
    app.get("/statutory/profiles", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            employeeId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(1000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["p.tenant_id = $1"];
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`p.employee_id = $${values.length}`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          p.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          p.npwp,
          p.bpjs_kesehatan_no as "bpjsKesehatanNo",
          p.bpjs_ketenagakerjaan_no as "bpjsKetenagakerjaanNo",
          p.ptkp_status as "ptkpStatus",
          p.pph21_rate_pct as "pph21RatePct",
          p.bpjs_kes_employee_pct as "bpjsKesEmployeePct",
          p.bpjs_kes_employer_pct as "bpjsKesEmployerPct",
          p.bpjs_tk_employee_pct as "bpjsTkEmployeePct",
          p.bpjs_tk_employer_pct as "bpjsTkEmployerPct",
          p.is_active as "isActive",
          p.created_at as "createdAt",
          p.updated_at as "updatedAt"
        from hrms_employee_statutory_profiles p
        join employees e on e.id = p.employee_id
        where ${where.join(" and ")}
        order by e.name asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/statutory/profiles", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = UpsertHrmsStatutoryProfileBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_employee_statutory_profiles (
          employee_id,
          tenant_id,
          npwp,
          bpjs_kesehatan_no,
          bpjs_ketenagakerjaan_no,
          ptkp_status,
          pph21_rate_pct,
          bpjs_kes_employee_pct,
          bpjs_kes_employer_pct,
          bpjs_tk_employee_pct,
          bpjs_tk_employer_pct,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        on conflict (employee_id)
        do update set
          npwp = excluded.npwp,
          bpjs_kesehatan_no = excluded.bpjs_kesehatan_no,
          bpjs_ketenagakerjaan_no = excluded.bpjs_ketenagakerjaan_no,
          ptkp_status = excluded.ptkp_status,
          pph21_rate_pct = excluded.pph21_rate_pct,
          bpjs_kes_employee_pct = excluded.bpjs_kes_employee_pct,
          bpjs_kes_employer_pct = excluded.bpjs_kes_employer_pct,
          bpjs_tk_employee_pct = excluded.bpjs_tk_employee_pct,
          bpjs_tk_employer_pct = excluded.bpjs_tk_employer_pct,
          is_active = excluded.is_active,
          updated_at = now()
        returning employee_id as "employeeId"
        `, [
                body.employeeId,
                tenantId,
                (body.npwp ?? "").trim() || null,
                (body.bpjsKesehatanNo ?? "").trim() || null,
                (body.bpjsKetenagakerjaanNo ?? "").trim() || null,
                body.ptkpStatus ?? "TK0",
                body.pph21RatePct ?? 5,
                body.bpjsKesEmployeePct ?? 1,
                body.bpjsKesEmployerPct ?? 4,
                body.bpjsTkEmployeePct ?? 2,
                body.bpjsTkEmployerPct ?? 3.7,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.get("/payroll/config", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const kitchenId = z.string().uuid().parse(req.query?.kitchenId);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          kitchen_id as "kitchenId",
          per_shift as "perShift",
          food_incentive as "foodIncentive",
          overtime_per_hour as "overtimePerHour",
          default_shift_minutes as "defaultShiftMinutes",
          pph21_method as "pph21Method",
          pph21_scheme as "pph21Scheme",
          apply_bpjs_caps as "applyBpjsCaps",
          currency,
          created_at as "createdAt",
          updated_at as "updatedAt"
        from hrms_payroll_configs
        where tenant_id = $1 and kitchen_id = $2
        `, [tenantId, kitchenId]);
            return res.rows[0] ?? null;
        });
    });
    app.post("/payroll/config", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = UpsertHrmsPayrollConfigBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_payroll_configs (
          tenant_id,
          kitchen_id,
          per_shift,
          food_incentive,
          overtime_per_hour,
          default_shift_minutes,
          pph21_method,
          pph21_scheme,
          apply_bpjs_caps,
          currency
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        on conflict (tenant_id, kitchen_id)
        do update set
          per_shift = excluded.per_shift,
          food_incentive = excluded.food_incentive,
          overtime_per_hour = excluded.overtime_per_hour,
          default_shift_minutes = excluded.default_shift_minutes,
          pph21_method = excluded.pph21_method,
          pph21_scheme = excluded.pph21_scheme,
          apply_bpjs_caps = excluded.apply_bpjs_caps,
          currency = excluded.currency,
          updated_at = now()
        returning kitchen_id as "kitchenId", per_shift as "perShift", food_incentive as "foodIncentive", overtime_per_hour as "overtimePerHour", default_shift_minutes as "defaultShiftMinutes", pph21_method as "pph21Method", pph21_scheme as "pph21Scheme", apply_bpjs_caps as "applyBpjsCaps", currency, created_at as "createdAt", updated_at as "updatedAt"
        `, [
                tenantId,
                body.kitchenId,
                body.perShift ?? 80000,
                body.foodIncentive ?? 5000,
                body.overtimePerHour ?? 15000,
                body.defaultShiftMinutes ?? 480,
                body.pph21Method ?? "ter",
                body.pph21Scheme ?? "netto",
                typeof body.applyBpjsCaps === "boolean" ? body.applyBpjsCaps : true,
                body.currency ?? "IDR",
            ]);
            return res.rows[0];
        });
    });
    app.get("/bpjs/config", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          kes_employee_pct as "kesEmployeePct",
          kes_employer_pct as "kesEmployerPct",
          kes_wage_cap as "kesWageCap",
          tk_jht_employee_pct as "tkJhtEmployeePct",
          tk_jht_employer_pct as "tkJhtEmployerPct",
          tk_jp_employee_pct as "tkJpEmployeePct",
          tk_jp_employer_pct as "tkJpEmployerPct",
          tk_jp_wage_cap as "tkJpWageCap",
          tk_jkk_employer_pct as "tkJkkEmployerPct",
          tk_jkm_employer_pct as "tkJkmEmployerPct",
          is_active as "isActive",
          created_at as "createdAt",
          updated_at as "updatedAt"
        from hrms_bpjs_configs
        where tenant_id = $1
        `, [tenantId]);
            return res.rows[0] ?? null;
        });
    });
    app.post("/bpjs/config", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = UpsertHrmsBpjsConfigBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_bpjs_configs (
          tenant_id,
          kes_employee_pct,
          kes_employer_pct,
          kes_wage_cap,
          tk_jht_employee_pct,
          tk_jht_employer_pct,
          tk_jp_employee_pct,
          tk_jp_employer_pct,
          tk_jp_wage_cap,
          tk_jkk_employer_pct,
          tk_jkm_employer_pct,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        on conflict (tenant_id)
        do update set
          kes_employee_pct = excluded.kes_employee_pct,
          kes_employer_pct = excluded.kes_employer_pct,
          kes_wage_cap = excluded.kes_wage_cap,
          tk_jht_employee_pct = excluded.tk_jht_employee_pct,
          tk_jht_employer_pct = excluded.tk_jht_employer_pct,
          tk_jp_employee_pct = excluded.tk_jp_employee_pct,
          tk_jp_employer_pct = excluded.tk_jp_employer_pct,
          tk_jp_wage_cap = excluded.tk_jp_wage_cap,
          tk_jkk_employer_pct = excluded.tk_jkk_employer_pct,
          tk_jkm_employer_pct = excluded.tk_jkm_employer_pct,
          is_active = excluded.is_active,
          updated_at = now()
        returning tenant_id as "tenantId"
        `, [
                tenantId,
                body.kesEmployeePct ?? 1,
                body.kesEmployerPct ?? 4,
                body.kesWageCap ?? 12000000,
                body.tkJhtEmployeePct ?? 2,
                body.tkJhtEmployerPct ?? 3.7,
                body.tkJpEmployeePct ?? 1,
                body.tkJpEmployerPct ?? 2,
                body.tkJpWageCap ?? 10042300,
                body.tkJkkEmployerPct ?? 0.24,
                body.tkJkmEmployerPct ?? 0.3,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.get("/payroll/profiles", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            employeeId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(2000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["p.tenant_id = $1"];
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`p.employee_id = $${values.length}`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          p.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          p.base_salary_monthly as "baseSalaryMonthly",
          p.fixed_allowance as "fixedAllowance",
          p.fixed_deduction as "fixedDeduction",
          p.per_shift as "perShift",
          p.food_incentive_per_shift as "foodIncentivePerShift",
          p.overtime_per_hour as "overtimePerHour",
          p.currency,
          p.is_active as "isActive",
          p.created_at as "createdAt",
          p.updated_at as "updatedAt"
        from hrms_employee_payroll_profiles p
        join employees e on e.id = p.employee_id
        where ${where.join(" and ")}
        order by e.name asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/payroll/profiles", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = UpsertHrmsEmployeePayrollProfileBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_employee_payroll_profiles (
          tenant_id,
          employee_id,
          base_salary_monthly,
          fixed_allowance,
          fixed_deduction,
          per_shift,
          food_incentive_per_shift,
          overtime_per_hour,
          currency,
          is_active
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        on conflict (tenant_id, employee_id)
        do update set
          base_salary_monthly = excluded.base_salary_monthly,
          fixed_allowance = excluded.fixed_allowance,
          fixed_deduction = excluded.fixed_deduction,
          per_shift = excluded.per_shift,
          food_incentive_per_shift = excluded.food_incentive_per_shift,
          overtime_per_hour = excluded.overtime_per_hour,
          currency = excluded.currency,
          is_active = excluded.is_active,
          updated_at = now()
        returning employee_id as "employeeId"
        `, [
                tenantId,
                body.employeeId,
                body.baseSalaryMonthly ?? 0,
                body.fixedAllowance ?? 0,
                body.fixedDeduction ?? 0,
                typeof body.perShift === "number" ? body.perShift : null,
                typeof body.foodIncentivePerShift === "number" ? body.foodIncentivePerShift : null,
                typeof body.overtimePerHour === "number" ? body.overtimePerHour : null,
                body.currency ?? "IDR",
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.post("/attendance", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = CreateHrmsAttendanceBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const occurredAt = body.occurredAt ?? new Date().toISOString();
            const kitchenRes = await client.query(`
        select latitude, longitude, geofence_radius_m, timezone
        from hrms_kitchens
        where tenant_id = $1 and id = $2 and is_active = true
        `, [tenantId, body.kitchenId]);
            const k = kitchenRes.rows[0];
            if (!k)
                throw app.httpErrors.notFound("kitchen not found");
            const tz = k.timezone ?? "Asia/Jakarta";
            const assignedRes = await client.query(`
        select 1
        from hrms_employee_kitchen_assignments a
        where
          a.tenant_id = $1
          and a.employee_id = $2
          and a.kitchen_id = $3
          and a.start_date <= (($4::timestamptz at time zone $5)::date)
          and (a.end_date is null or a.end_date >= (($4::timestamptz at time zone $5)::date))
        limit 1
        `, [tenantId, body.employeeId, body.kitchenId, occurredAt, tz]);
            if (!assignedRes.rows[0]) {
                throw app.httpErrors.badRequest("employee is not assigned to this kitchen");
            }
            let resolvedShiftId = body.shiftId ?? null;
            if (!resolvedShiftId) {
                const shiftsRes = await client.query(`
          select id, start_time::text, end_time::text, grace_minutes
          from hrms_kitchen_shifts
          where tenant_id = $1 and kitchen_id = $2 and is_active = true
          order by grace_minutes desc, created_at desc
          `, [tenantId, body.kitchenId]);
                const minute = localMinuteOfDay(occurredAt, tz);
                for (const s of shiftsRes.rows) {
                    const startBase = timeToMinutes(s.start_time);
                    const endBase = timeToMinutes(s.end_time);
                    const g = Number(s.grace_minutes ?? 0);
                    const startMin = (startBase - g + 1440) % 1440;
                    const endMin = (endBase + g) % 1440;
                    if (isMinuteInWindow(minute, startMin, endMin)) {
                        resolvedShiftId = s.id;
                        break;
                    }
                }
            }
            let geoVerified = false;
            let geoDistanceM = null;
            if (typeof body.latitude === "number" &&
                typeof body.longitude === "number" &&
                typeof k.latitude === "number" &&
                typeof k.longitude === "number") {
                const d = distanceMeters(body.latitude, body.longitude, k.latitude, k.longitude);
                geoDistanceM = d;
                const radius = Number(k.geofence_radius_m ?? 150);
                const acc = typeof body.accuracyM === "number" ? Math.max(body.accuracyM, 0) : 0;
                geoVerified = d <= radius + acc;
            }
            const source = body.source ?? "mobile";
            if (source === "mobile" &&
                body.eventType === "clock_in" &&
                typeof k.latitude === "number" &&
                typeof k.longitude === "number" &&
                typeof body.latitude === "number" &&
                typeof body.longitude === "number" &&
                !geoVerified) {
                throw app.httpErrors.badRequest("outside geofence");
            }
            const dedupBucket = Math.floor(Date.parse(occurredAt) / 60000);
            const dedupKey = `hrms:att:${tenantId}:${body.kitchenId}:${body.employeeId}:${body.eventType}:${dedupBucket}`;
            const dedupOk = await redisTrySetDedupKey(dedupKey, 5 * 60 * 1000);
            if (dedupOk === false)
                return { ok: true, duplicated: true };
            if (dedupOk === null) {
                const recent = await client.query(`
          select 1
          from hrms_attendance_logs
          where
            tenant_id = $1
            and kitchen_id = $2
            and employee_id = $3
            and event_type = $4
            and occurred_at >= ($5::timestamptz - interval '2 minutes')
          limit 1
          `, [tenantId, body.kitchenId, body.employeeId, body.eventType, occurredAt]);
                if (recent.rows[0])
                    return { ok: true, duplicated: true };
            }
            const res = await client.query(`
        insert into hrms_attendance_logs (
          tenant_id,
          kitchen_id,
          employee_id,
          shift_id,
          event_type,
          occurred_at,
          source,
          device_id,
          latitude,
          longitude,
          accuracy_m,
          geo_verified,
          geo_distance_m
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        returning
          id,
          kitchen_id as "kitchenId",
          employee_id as "employeeId",
          shift_id as "shiftId",
          event_type as "eventType",
          occurred_at as "occurredAt",
          source,
          device_id as "deviceId",
          latitude,
          longitude,
          accuracy_m as "accuracyM",
          geo_verified as "geoVerified",
          geo_distance_m as "geoDistanceM",
          created_at as "createdAt"
        `, [
                tenantId,
                body.kitchenId,
                body.employeeId,
                resolvedShiftId,
                body.eventType,
                occurredAt,
                source,
                body.deviceId ?? null,
                typeof body.latitude === "number" ? body.latitude : null,
                typeof body.longitude === "number" ? body.longitude : null,
                typeof body.accuracyM === "number" ? body.accuracyM : null,
                geoVerified,
                geoDistanceM,
            ]);
            void redisPublishJson("hrms:attendance:events", {
                tenantId,
                kitchenId: body.kitchenId,
                employeeId: body.employeeId,
                eventType: body.eventType,
                occurredAt,
                id: res.rows[0]?.id ?? null,
            });
            return res.rows[0];
        });
    });
    app.post("/attendance/biometric/ingest", { config: { public: true } }, async (req) => {
        const tenantId = req.tenantId;
        if (!tenantId)
            throw app.httpErrors.badRequest("missing x-tenant-id");
        const deviceCode = String(req.headers["x-device-code"] || "").trim();
        const deviceKey = String(req.headers["x-device-key"] || "").trim();
        if (!deviceCode || !deviceKey)
            throw app.httpErrors.unauthorized("missing device auth");
        const body = BiometricIngestBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const devRes = await client.query(`
          select kitchen_id, api_key_hash, is_active
          from hrms_biometric_devices
          where tenant_id = $1 and code = $2
          `, [tenantId, deviceCode]);
            const dev = devRes.rows[0];
            if (!dev || dev.is_active === false)
                throw app.httpErrors.unauthorized("device not found");
            if (dev.api_key_hash !== sha256Hex(deviceKey))
                throw app.httpErrors.unauthorized("invalid device key");
            const nowIso = new Date().toISOString();
            const needNos = Array.from(new Set(body.events
                .filter((e) => !e.employeeId && e.employeeNo)
                .map((e) => String(e.employeeNo).trim())
                .filter(Boolean)));
            const noToId = new Map();
            if (needNos.length) {
                const empRes = await client.query(`
            select id, employee_no
            from employees
            where tenant_id = $1 and employee_no = any($2::text[])
            `, [tenantId, needNos]);
                for (const r of empRes.rows)
                    noToId.set(r.employee_no, r.id);
            }
            const events = [];
            let skipped = 0;
            for (const e of body.events) {
                const employeeId = e.employeeId ?? (e.employeeNo ? noToId.get(String(e.employeeNo).trim()) : null);
                if (!employeeId) {
                    skipped++;
                    continue;
                }
                const occurredAt = e.occurredAt ?? nowIso;
                events.push({
                    employeeId,
                    occurredAt,
                    eventType: e.eventType,
                });
            }
            if (!events.length)
                return { ok: true, inserted: 0, skipped: skipped + (body.events.length - skipped) };
            const insertRes = await client.query(`
          with data as (
            select *
            from jsonb_to_recordset($3::jsonb) as x(
              employee_id uuid,
              occurred_at timestamptz,
              event_type text
            )
          )
          insert into hrms_attendance_logs (
            tenant_id,
            kitchen_id,
            employee_id,
            shift_id,
            event_type,
            occurred_at,
            source,
            device_id,
            geo_verified
          )
          select
            $1 as tenant_id,
            $2 as kitchen_id,
            x.employee_id,
            null as shift_id,
            x.event_type,
            x.occurred_at,
            'biometric' as source,
            $4 as device_id,
            true as geo_verified
          from data x
          join hrms_employee_kitchen_assignments a on
            a.tenant_id = $1
            and a.employee_id = x.employee_id
            and a.kitchen_id = $2
            and a.start_date <= current_date
            and (a.end_date is null or a.end_date >= current_date)
          on conflict do nothing
          returning id
          `, [tenantId, dev.kitchen_id, JSON.stringify(events), deviceCode]);
            void redisPublishJson("hrms:attendance:events", {
                tenantId,
                kitchenId: dev.kitchen_id,
                source: "biometric",
                deviceId: deviceCode,
                inserted: insertRes.rows.length,
            });
            return { ok: true, inserted: insertRes.rows.length, skipped };
        });
    });
    app.get("/attendance", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            kitchenId: z.string().uuid().optional(),
            employeeId: z.string().uuid().optional(),
            from: z.string().datetime().optional(),
            to: z.string().datetime().optional(),
            limit: z.coerce.number().int().min(1).max(1000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["a.tenant_id = $1"];
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`a.kitchen_id = $${values.length}`);
            }
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`a.employee_id = $${values.length}`);
            }
            if (query.from) {
                values.push(query.from);
                where.push(`a.occurred_at >= $${values.length}`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`a.occurred_at <= $${values.length}`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          a.id,
          a.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          a.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          a.shift_id as "shiftId",
          s.name as "shiftName",
          a.event_type as "eventType",
          a.occurred_at as "occurredAt",
          a.source,
          a.device_id as "deviceId",
          a.geo_verified as "geoVerified",
          a.geo_distance_m as "geoDistanceM",
          a.created_at as "createdAt"
        from hrms_attendance_logs a
        join hrms_kitchens k on k.id = a.kitchen_id
        join employees e on e.id = a.employee_id
        left join hrms_kitchen_shifts s on s.id = a.shift_id
        where ${where.join(" and ")}
        order by a.occurred_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/payroll/runs", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = HrmsPayrollRunBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_payroll_runs (tenant_id, kitchen_id, period_start, period_end, status)
        values ($1,$2,$3::date,$4::date,'draft')
        on conflict (tenant_id, kitchen_id, period_start, period_end)
        do update set status = hrms_payroll_runs.status
        returning id, kitchen_id as "kitchenId", period_start as "periodStart", period_end as "periodEnd", status, created_at as "createdAt"
        `, [tenantId, body.kitchenId, body.periodStart, body.periodEnd]);
            return res.rows[0];
        });
    });
    app.get("/payroll/runs", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            kitchenId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(200).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["r.tenant_id = $1"];
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`r.kitchen_id = $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          r.id,
          r.kitchen_id as "kitchenId",
          r.period_start as "periodStart",
          r.period_end as "periodEnd",
          r.status,
          r.created_at as "createdAt"
        from hrms_payroll_runs r
        where ${where.join(" and ")}
        order by r.period_end desc, r.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/payroll/runs/:id/process", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const runRes = await client.query(`
          update hrms_payroll_runs
          set status = 'processing', updated_at = now()
          where tenant_id = $1 and id = $2
          returning id, kitchen_id, period_start::text, period_end::text, status
          `, [tenantId, payrollRunId]);
                const run = runRes.rows[0];
                if (!run)
                    throw app.httpErrors.notFound("payroll run not found");
                const cfgRes = await client.query(`
          select
            per_shift::text,
            food_incentive::text,
            overtime_per_hour::text,
            default_shift_minutes,
            pph21_method,
            pph21_scheme,
            apply_bpjs_caps
          from hrms_payroll_configs
          where tenant_id = $1 and kitchen_id = $2
          `, [tenantId, run.kitchen_id]);
                const cfg = cfgRes.rows[0];
                const perShift = cfg ? Number(cfg.per_shift) : 80000;
                const foodIncentive = cfg ? Number(cfg.food_incentive) : 5000;
                const overtimePerHour = cfg ? Number(cfg.overtime_per_hour) : 15000;
                const defaultShiftMinutes = cfg ? Number(cfg.default_shift_minutes) : 480;
                const pph21Method = cfg ? String(cfg.pph21_method || "ter") : "ter";
                const pph21Scheme = cfg ? String(cfg.pph21_scheme || "netto") : "netto";
                const applyBpjsCaps = cfg ? Boolean(cfg.apply_bpjs_caps) : true;
                const bpjsCfgRes = await client.query(`
          select
            kes_employee_pct::text,
            kes_employer_pct::text,
            kes_wage_cap::text,
            tk_jht_employee_pct::text,
            tk_jht_employer_pct::text,
            tk_jp_employee_pct::text,
            tk_jp_employer_pct::text,
            tk_jp_wage_cap::text,
            tk_jkk_employer_pct::text,
            tk_jkm_employer_pct::text
          from hrms_bpjs_configs
          where tenant_id = $1 and is_active = true
          `, [tenantId]);
                const bp = bpjsCfgRes.rows[0];
                const bpKesEmpPct = bp ? Number(bp.kes_employee_pct ?? "1") : 1;
                const bpKesEmprPct = bp ? Number(bp.kes_employer_pct ?? "4") : 4;
                const bpKesCap = bp ? Number(bp.kes_wage_cap ?? "12000000") : 12000000;
                const bpJhtEmpPct = bp ? Number(bp.tk_jht_employee_pct ?? "2") : 2;
                const bpJhtEmprPct = bp ? Number(bp.tk_jht_employer_pct ?? "3.7") : 3.7;
                const bpJpEmpPct = bp ? Number(bp.tk_jp_employee_pct ?? "1") : 1;
                const bpJpEmprPct = bp ? Number(bp.tk_jp_employer_pct ?? "2") : 2;
                const bpJpCap = bp ? Number(bp.tk_jp_wage_cap ?? "10042300") : 10042300;
                const bpJkkEmprPct = bp ? Number(bp.tk_jkk_employer_pct ?? "0.24") : 0.24;
                const bpJkmEmprPct = bp ? Number(bp.tk_jkm_employer_pct ?? "0.3") : 0.3;
                const terBracketsByCat = new Map();
                const terRes = await client.query(`
          select category, min_income::text, max_income::text, rate_pct::text
          from hrms_pph21_ter_brackets
          order by category asc, min_income asc
          `);
                for (const r of terRes.rows) {
                    const cat = String(r.category || "");
                    const arr = terBracketsByCat.get(cat) ?? [];
                    arr.push({
                        min_income: Number(r.min_income ?? "0"),
                        max_income: r.max_income == null ? null : Number(r.max_income),
                        rate_pct: Number(r.rate_pct ?? "0"),
                    });
                    terBracketsByCat.set(cat, arr);
                }
                const terCategoryFromPtkp = (ptkpStatus) => {
                    const s = String(ptkpStatus || "TK0").toUpperCase().trim();
                    if (s === "K3")
                        return "C";
                    if (s === "TK2" || s === "TK3" || s === "K1" || s === "K2")
                        return "B";
                    return "A";
                };
                const terRatePct = (ptkpStatus, gross) => {
                    const cat = terCategoryFromPtkp(ptkpStatus);
                    const brackets = terBracketsByCat.get(cat) ?? [];
                    for (const b of brackets) {
                        if (gross >= b.min_income && (b.max_income == null || gross <= b.max_income))
                            return b.rate_pct;
                    }
                    return 0;
                };
                const computePph21 = (gross, prof) => {
                    const npwpMult = prof.npwp && String(prof.npwp).trim().length > 0 ? 1 : 1.2;
                    if (pph21Method === "ter") {
                        const rate = terRatePct(prof.ptkp_status, gross);
                        return Math.round((gross * (rate / 100)) * npwpMult);
                    }
                    const ptkpMonthly = ptkpMonthlyFromStatus(prof.ptkp_status);
                    const taxable = Math.max(gross - ptkpMonthly, 0);
                    return Math.round((taxable * (prof.pph21_rate_pct / 100)) * npwpMult);
                };
                await client.query(`delete from hrms_payroll_items where tenant_id = $1 and payroll_run_id = $2`, [tenantId, payrollRunId]);
                const from = `${run.period_start}T00:00:00.000Z`;
                const to = new Date(`${run.period_end}T00:00:00.000Z`);
                to.setUTCDate(to.getUTCDate() + 1);
                const periodStartDate = new Date(`${run.period_start}T00:00:00.000Z`);
                const periodEndDate = new Date(`${run.period_end}T00:00:00.000Z`);
                const periodDays = Math.max(Math.floor((periodEndDate.getTime() - periodStartDate.getTime()) / 86400000) + 1, 1);
                const aggRes = await client.query(`
          with assigned as (
            select distinct employee_id
            from hrms_employee_kitchen_assignments
            where tenant_id = $1
              and kitchen_id = $2
              and start_date <= $3::date
              and (end_date is null or end_date >= $4::date)
          ),
          ordered as (
            select
              l.employee_id,
              l.event_type,
              l.occurred_at,
              lead(l.event_type) over (partition by l.employee_id order by l.occurred_at) as next_type,
              lead(l.occurred_at) over (partition by l.employee_id order by l.occurred_at) as next_at
            from hrms_attendance_logs l
            join assigned a on a.employee_id = l.employee_id
            where l.tenant_id = $1
              and l.kitchen_id = $2
              and l.occurred_at >= $5::timestamptz
              and l.occurred_at < $6::timestamptz
          ),
          agg as (
            select
              employee_id,
              count(*) filter (where event_type = 'clock_in' and next_type = 'clock_out')::int as shift_count,
              coalesce(sum(
                greatest((extract(epoch from (next_at - occurred_at)) / 60) - $7, 0)
              ) filter (where event_type = 'clock_in' and next_type = 'clock_out'), 0)::int as overtime_minutes
            from ordered
            group by employee_id
          )
          select
            a.employee_id,
            coalesce(g.shift_count, 0) as shift_count,
            coalesce(g.overtime_minutes, 0) as overtime_minutes
          from assigned a
          left join agg g on g.employee_id = a.employee_id
          order by a.employee_id asc
          `, [
                    tenantId,
                    run.kitchen_id,
                    run.period_start,
                    run.period_end,
                    from,
                    to.toISOString(),
                    defaultShiftMinutes,
                ]);
                const employeeIdList = aggRes.rows.map((r) => r.employee_id);
                const profMap = new Map();
                if (employeeIdList.length > 0) {
                    const pRes = await client.query(`
            select
              employee_id,
              npwp,
              ptkp_status,
              pph21_rate_pct::text,
              bpjs_kes_employee_pct::text,
              bpjs_tk_employee_pct::text,
              bpjs_kes_employer_pct::text,
              bpjs_tk_employer_pct::text
            from hrms_employee_statutory_profiles
            where tenant_id = $1 and employee_id = any($2::uuid[])
            `, [tenantId, employeeIdList]);
                    for (const p of pRes.rows) {
                        profMap.set(p.employee_id, {
                            npwp: p.npwp,
                            ptkp_status: p.ptkp_status,
                            pph21_rate_pct: Number(p.pph21_rate_pct ?? "5"),
                            bpjs_kes_employee_pct: Number(p.bpjs_kes_employee_pct ?? "1"),
                            bpjs_tk_employee_pct: Number(p.bpjs_tk_employee_pct ?? "2"),
                            bpjs_kes_employer_pct: Number(p.bpjs_kes_employer_pct ?? "4"),
                            bpjs_tk_employer_pct: Number(p.bpjs_tk_employer_pct ?? "3.7"),
                        });
                    }
                }
                const payProfMap = new Map();
                if (employeeIdList.length > 0) {
                    const ppRes = await client.query(`
            select
              employee_id,
              base_salary_monthly::text,
              fixed_allowance::text,
              fixed_deduction::text,
              per_shift::text,
              food_incentive_per_shift::text,
              overtime_per_hour::text,
              currency
            from hrms_employee_payroll_profiles
            where tenant_id = $1 and employee_id = any($2::uuid[]) and is_active = true
            `, [tenantId, employeeIdList]);
                    for (const p of ppRes.rows) {
                        payProfMap.set(p.employee_id, {
                            base_salary_monthly: Number(p.base_salary_monthly ?? "0"),
                            fixed_allowance: Number(p.fixed_allowance ?? "0"),
                            fixed_deduction: Number(p.fixed_deduction ?? "0"),
                            per_shift: p.per_shift == null ? null : Number(p.per_shift),
                            food_incentive_per_shift: p.food_incentive_per_shift == null ? null : Number(p.food_incentive_per_shift),
                            overtime_per_hour: p.overtime_per_hour == null ? null : Number(p.overtime_per_hour),
                            currency: (p.currency || "IDR").trim() || "IDR",
                        });
                    }
                }
                const employeeIds = [];
                const shiftCounts = [];
                const overtimeMinutes = [];
                const grossPays = [];
                const netPays = [];
                const allowances = [];
                const deductions = [];
                for (const r of aggRes.rows) {
                    const pp = payProfMap.get(r.employee_id) ?? null;
                    const perShiftUsed = pp && typeof pp.per_shift === "number" ? pp.per_shift : perShift;
                    const foodUsed = pp && typeof pp.food_incentive_per_shift === "number"
                        ? pp.food_incentive_per_shift
                        : foodIncentive;
                    const overtimePerHourUsed = pp && typeof pp.overtime_per_hour === "number" ? pp.overtime_per_hour : overtimePerHour;
                    const baseSalaryMonthly = pp ? Number(pp.base_salary_monthly ?? 0) : 0;
                    const basePay = Math.round(baseSalaryMonthly * (periodDays / 30));
                    const fixedAllowance = pp ? Number(pp.fixed_allowance ?? 0) : 0;
                    const fixedDeduction = pp ? Number(pp.fixed_deduction ?? 0) : 0;
                    const shiftPay = r.shift_count * perShiftUsed;
                    const foodPay = r.shift_count * foodUsed;
                    const otPay = Math.floor((r.overtime_minutes * overtimePerHourUsed) / 60);
                    const baseGross = shiftPay + foodPay + otPay + basePay + fixedAllowance;
                    const prof = profMap.get(r.employee_id) ??
                        {
                            npwp: null,
                            ptkp_status: "TK0",
                            pph21_rate_pct: 5,
                            bpjs_kes_employee_pct: 1,
                            bpjs_tk_employee_pct: 2,
                            bpjs_kes_employer_pct: 4,
                            bpjs_tk_employer_pct: 3.7,
                        };
                    const wageKes = applyBpjsCaps ? Math.min(baseGross, bpKesCap) : baseGross;
                    const wageTk = applyBpjsCaps ? Math.min(baseGross, bpJpCap) : baseGross;
                    const bpjsKesEmployee = Math.round((wageKes * (Number(prof.bpjs_kes_employee_pct ?? bpKesEmpPct) / 100)));
                    const bpjsKesEmployer = Math.round((wageKes * (Number(prof.bpjs_kes_employer_pct ?? bpKesEmprPct) / 100)));
                    const bpjsTkJhtEmployee = Math.round((wageTk * (bpJhtEmpPct / 100)));
                    const bpjsTkJpEmployee = Math.round((wageTk * (bpJpEmpPct / 100)));
                    const bpjsTkJhtEmployer = Math.round((wageTk * (bpJhtEmprPct / 100)));
                    const bpjsTkJpEmployer = Math.round((wageTk * (bpJpEmprPct / 100)));
                    const bpjsTkJkkEmployer = Math.round((wageTk * (bpJkkEmprPct / 100)));
                    const bpjsTkJkmEmployer = Math.round((wageTk * (bpJkmEmprPct / 100)));
                    const bpjsEmployee = bpjsKesEmployee + bpjsTkJhtEmployee + bpjsTkJpEmployee;
                    const bpjsEmployer = bpjsKesEmployer +
                        bpjsTkJhtEmployer +
                        bpjsTkJpEmployer +
                        bpjsTkJkkEmployer +
                        bpjsTkJkmEmployer;
                    const ptkpMonthly = ptkpMonthlyFromStatus(prof.ptkp_status);
                    const calcPphForGross = (grossForTax) => {
                        const npwpMult = prof.npwp && String(prof.npwp).trim().length > 0 ? 1 : 1.2;
                        if (pph21Method === "ter") {
                            const rate = terRatePct(prof.ptkp_status, grossForTax);
                            return Math.round((grossForTax * (rate / 100)) * npwpMult);
                        }
                        const taxable = Math.max(grossForTax - bpjsEmployee - ptkpMonthly, 0);
                        return Math.round((taxable * (Number(prof.pph21_rate_pct ?? 5) / 100)) * npwpMult);
                    };
                    let pph21 = 0;
                    let pph21Allowance = 0;
                    if (pph21Scheme === "bruto") {
                        for (let i = 0; i < 10; i++) {
                            const next = calcPphForGross(baseGross + pph21Allowance);
                            if (next === pph21Allowance)
                                break;
                            pph21Allowance = next;
                        }
                        pph21 = pph21Allowance;
                    }
                    else {
                        pph21 = calcPphForGross(baseGross);
                    }
                    const gross = baseGross + (pph21Scheme === "bruto" ? pph21Allowance : 0);
                    const net = gross - bpjsEmployee - pph21 - fixedDeduction;
                    employeeIds.push(r.employee_id);
                    shiftCounts.push(r.shift_count);
                    overtimeMinutes.push(r.overtime_minutes);
                    grossPays.push(String(gross));
                    netPays.push(String(net));
                    allowances.push(JSON.stringify({
                        base_salary: basePay,
                        shift_pay: shiftPay,
                        food_handler_incentive: foodPay,
                        overtime_pay: otPay,
                        fixed_allowance: fixedAllowance,
                        pph21_allowance: pph21Scheme === "bruto" ? pph21Allowance : 0,
                        bpjs_employer_total: bpjsEmployer,
                        bpjs_kes_employer: bpjsKesEmployer,
                        bpjs_tk_jht_employer: bpjsTkJhtEmployer,
                        bpjs_tk_jp_employer: bpjsTkJpEmployer,
                        bpjs_tk_jkk_employer: bpjsTkJkkEmployer,
                        bpjs_tk_jkm_employer: bpjsTkJkmEmployer,
                        currency: "IDR",
                    }));
                    deductions.push(JSON.stringify({
                        bpjs_employee_total: bpjsEmployee,
                        bpjs_kes_employee: bpjsKesEmployee,
                        bpjs_tk_jht_employee: bpjsTkJhtEmployee,
                        bpjs_tk_jp_employee: bpjsTkJpEmployee,
                        pph21: pph21,
                        fixed_deduction: fixedDeduction,
                        currency: "IDR",
                    }));
                }
                if (employeeIds.length > 0) {
                    await client.query(`
            with data as (
              select
                unnest($1::uuid[]) as employee_id,
                unnest($2::int[]) as shift_count,
                unnest($3::int[]) as overtime_minutes,
                unnest($4::numeric[]) as gross_pay,
                unnest($5::numeric[]) as net_pay,
                unnest($6::text[])::jsonb as allowances,
                unnest($7::text[])::jsonb as deductions
            )
            insert into hrms_payroll_items (
              tenant_id,
              payroll_run_id,
              kitchen_id,
              employee_id,
              shift_count,
              overtime_minutes,
              gross_pay,
              net_pay,
              allowances,
              deductions
            )
            select
              $8::uuid as tenant_id,
              $9::uuid as payroll_run_id,
              $10::uuid as kitchen_id,
              d.employee_id,
              d.shift_count,
              d.overtime_minutes,
              d.gross_pay,
              d.net_pay,
              d.allowances,
              d.deductions
            from data d
            on conflict (tenant_id, payroll_run_id, employee_id)
            do update set
              shift_count = excluded.shift_count,
              overtime_minutes = excluded.overtime_minutes,
              gross_pay = excluded.gross_pay,
              net_pay = excluded.net_pay,
              allowances = excluded.allowances,
              deductions = excluded.deductions
            `, [
                        employeeIds,
                        shiftCounts,
                        overtimeMinutes,
                        grossPays,
                        netPays,
                        allowances,
                        deductions,
                        tenantId,
                        payrollRunId,
                        run.kitchen_id,
                    ]);
                }
                const doneRes = await client.query(`
          update hrms_payroll_runs
          set status = 'completed', updated_at = now()
          where tenant_id = $1 and id = $2
          returning id, kitchen_id as "kitchenId", period_start as "periodStart", period_end as "periodEnd", status, created_at as "createdAt"
          `, [tenantId, payrollRunId]);
                await client.query("commit");
                return doneRes.rows[0];
            }
            catch (err) {
                await client.query("rollback");
                await client.query(`update hrms_payroll_runs set status = 'failed', updated_at = now() where tenant_id = $1 and id = $2`, [tenantId, payrollRunId]);
                throw err;
            }
        });
    });
    app.get("/payroll/runs/:id/statutory-report", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          pi.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          pi.gross_pay as "grossPay",
          coalesce((pi.deductions->>'bpjs_employee_total')::numeric, 0) as "bpjsEmployee",
          coalesce((pi.allowances->>'bpjs_employer_total')::numeric, 0) as "bpjsEmployer",
          coalesce((pi.deductions->>'pph21')::numeric, 0) as "pph21",
          pi.net_pay as "netPay",
          sp.npwp as "npwp",
          sp.bpjs_kesehatan_no as "bpjsKesehatanNo",
          sp.bpjs_ketenagakerjaan_no as "bpjsKetenagakerjaanNo",
          sp.ptkp_status as "ptkpStatus"
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        left join hrms_employee_statutory_profiles sp
          on sp.tenant_id = $1 and sp.employee_id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        order by e.name asc
        `, [tenantId, payrollRunId]);
            const sums = res.rows.reduce((acc, r) => {
                acc.grossPay += Number(r.grossPay ?? 0);
                acc.bpjsEmployee += Number(r.bpjsEmployee ?? 0);
                acc.bpjsEmployer += Number(r.bpjsEmployer ?? 0);
                acc.pph21 += Number(r.pph21 ?? 0);
                acc.netPay += Number(r.netPay ?? 0);
                return acc;
            }, { grossPay: 0, bpjsEmployee: 0, bpjsEmployer: 0, pph21: 0, netPay: 0 });
            return { items: res.rows, summary: sums };
        });
    });
    app.get("/payroll/runs/:id/items", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        const query = z
            .object({
            limit: z.coerce.number().int().min(1).max(5000).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          pi.id,
          pi.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          pi.shift_count as "shiftCount",
          pi.overtime_minutes as "overtimeMinutes",
          pi.gross_pay as "grossPay",
          pi.net_pay as "netPay",
          pi.created_at as "createdAt"
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        order by e.name asc
        limit $3
        `, [tenantId, payrollRunId, query.limit ?? 500]);
            return { items: res.rows };
        });
    });
    app.get("/payroll/runs/:id/export/bpjs.csv", async (req, reply) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        const csvEscape = (v) => {
            const s = String(v ?? "");
            if (/[",\n\r]/.test(s))
                return `"${s.replaceAll('"', '""')}"`;
            return s;
        };
        const row = (cols) => cols.map(csvEscape).join(",");
        return withTenantClient(tenantId, async (client) => {
            const runRes = await client.query(`select period_start::text, period_end::text from hrms_payroll_runs where tenant_id = $1 and id = $2`, [tenantId, payrollRunId]);
            const run = runRes.rows[0];
            if (!run)
                throw app.httpErrors.notFound("payroll run not found");
            const res = await client.query(`
        select
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          sp.npwp as "npwp",
          sp.bpjs_kesehatan_no as "bpjsKesehatanNo",
          sp.bpjs_ketenagakerjaan_no as "bpjsKetenagakerjaanNo",
          pi.gross_pay as "grossPay",
          pi.net_pay as "netPay",
          coalesce((pi.deductions->>'bpjs_employee_total')::numeric, 0) as "bpjsEmployeeTotal",
          coalesce((pi.deductions->>'bpjs_kes_employee')::numeric, 0) as "bpjsKesEmployee",
          coalesce((pi.deductions->>'bpjs_tk_jht_employee')::numeric, 0) as "bpjsTkJhtEmployee",
          coalesce((pi.deductions->>'bpjs_tk_jp_employee')::numeric, 0) as "bpjsTkJpEmployee",
          coalesce((pi.allowances->>'bpjs_employer_total')::numeric, 0) as "bpjsEmployerTotal",
          coalesce((pi.allowances->>'bpjs_kes_employer')::numeric, 0) as "bpjsKesEmployer",
          coalesce((pi.allowances->>'bpjs_tk_jht_employer')::numeric, 0) as "bpjsTkJhtEmployer",
          coalesce((pi.allowances->>'bpjs_tk_jp_employer')::numeric, 0) as "bpjsTkJpEmployer",
          coalesce((pi.allowances->>'bpjs_tk_jkk_employer')::numeric, 0) as "bpjsTkJkkEmployer",
          coalesce((pi.allowances->>'bpjs_tk_jkm_employer')::numeric, 0) as "bpjsTkJkmEmployer"
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        left join hrms_employee_statutory_profiles sp
          on sp.tenant_id = $1 and sp.employee_id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        order by e.name asc
        `, [tenantId, payrollRunId]);
            const lines = [];
            lines.push(row(["periodStart", run.period_start, "periodEnd", run.period_end]));
            lines.push(row([
                "employeeNo",
                "employeeName",
                "npwp",
                "bpjsKesehatanNo",
                "bpjsKetenagakerjaanNo",
                "grossPay",
                "bpjsEmployeeTotal",
                "bpjsKesEmployee",
                "bpjsTkJhtEmployee",
                "bpjsTkJpEmployee",
                "bpjsEmployerTotal",
                "bpjsKesEmployer",
                "bpjsTkJhtEmployer",
                "bpjsTkJpEmployer",
                "bpjsTkJkkEmployer",
                "bpjsTkJkmEmployer",
                "netPay",
            ]));
            for (const r of res.rows) {
                lines.push(row([
                    r.employeeNo ?? "",
                    r.employeeName ?? "",
                    r.npwp ?? "",
                    r.bpjsKesehatanNo ?? "",
                    r.bpjsKetenagakerjaanNo ?? "",
                    r.grossPay ?? 0,
                    r.bpjsEmployeeTotal ?? 0,
                    r.bpjsKesEmployee ?? 0,
                    r.bpjsTkJhtEmployee ?? 0,
                    r.bpjsTkJpEmployee ?? 0,
                    r.bpjsEmployerTotal ?? 0,
                    r.bpjsKesEmployer ?? 0,
                    r.bpjsTkJhtEmployer ?? 0,
                    r.bpjsTkJpEmployer ?? 0,
                    r.bpjsTkJkkEmployer ?? 0,
                    r.bpjsTkJkmEmployer ?? 0,
                    r.netPay ?? 0,
                ]));
            }
            reply.type("text/csv; charset=utf-8");
            reply.header("content-disposition", `attachment; filename="bpjs_${run.period_start}_${run.period_end}.csv"`);
            return lines.join("\n");
        });
    });
    app.get("/payroll/runs/:id/export/pph21.csv", async (req, reply) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        const csvEscape = (v) => {
            const s = String(v ?? "");
            if (/[",\n\r]/.test(s))
                return `"${s.replaceAll('"', '""')}"`;
            return s;
        };
        const row = (cols) => cols.map(csvEscape).join(",");
        return withTenantClient(tenantId, async (client) => {
            const runRes = await client.query(`select period_start::text, period_end::text from hrms_payroll_runs where tenant_id = $1 and id = $2`, [tenantId, payrollRunId]);
            const run = runRes.rows[0];
            if (!run)
                throw app.httpErrors.notFound("payroll run not found");
            const res = await client.query(`
        select
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          sp.npwp as "npwp",
          sp.ptkp_status as "ptkpStatus",
          pi.gross_pay as "grossPay",
          coalesce((pi.deductions->>'pph21')::numeric, 0) as "pph21",
          pi.net_pay as "netPay"
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        left join hrms_employee_statutory_profiles sp
          on sp.tenant_id = $1 and sp.employee_id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        order by e.name asc
        `, [tenantId, payrollRunId]);
            const lines = [];
            lines.push(row(["periodStart", run.period_start, "periodEnd", run.period_end]));
            lines.push(row(["employeeNo", "employeeName", "npwp", "ptkpStatus", "grossPay", "pph21", "netPay"]));
            for (const r of res.rows) {
                lines.push(row([
                    r.employeeNo ?? "",
                    r.employeeName ?? "",
                    r.npwp ?? "",
                    r.ptkpStatus ?? "",
                    r.grossPay ?? 0,
                    r.pph21 ?? 0,
                    r.netPay ?? 0,
                ]));
            }
            reply.type("text/csv; charset=utf-8");
            reply.header("content-disposition", `attachment; filename="pph21_${run.period_start}_${run.period_end}.csv"`);
            return lines.join("\n");
        });
    });
    app.post("/payroll/runs/:id/payslip-links", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        const body = CreatePayslipLinksBody.parse(req.body);
        const expiresDays = body.expiresDays ?? 45;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_payslip_links (
          tenant_id,
          payroll_run_id,
          payroll_item_id,
          employee_id,
          to_email,
          token,
          expires_at
        )
        select
          $1::uuid as tenant_id,
          pi.payroll_run_id,
          pi.id as payroll_item_id,
          pi.employee_id,
          nullif(trim(e.email), '') as to_email,
          encode(gen_random_bytes(32), 'hex') as token,
          now() + ($3::int * interval '1 day') as expires_at
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        on conflict (tenant_id, payroll_item_id)
        do update set
          to_email = excluded.to_email,
          token = excluded.token,
          expires_at = excluded.expires_at,
          updated_at = now()
        returning id, employee_id as "employeeId", to_email as "toEmail", token, expires_at as "expiresAt"
        `, [tenantId, payrollRunId, expiresDays]);
            return { ok: true, generated: res.rowCount, items: res.rows.slice(0, 10) };
        });
    });
    app.post("/payroll/items/:id/payslip-link", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const payrollItemId = z.string().uuid().parse(req.params.id);
        const body = CreatePayslipLinksBody.parse(req.body);
        const expiresDays = body.expiresDays ?? 45;
        const protoRaw = String(req.headers["x-forwarded-proto"] ?? "http");
        const proto = protoRaw.split(",")[0]?.trim() || "http";
        const hostRaw = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:3000");
        const host = hostRaw.split(",")[0]?.trim() || "localhost:3000";
        const origin = `${proto}://${host}`;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_payslip_links (
          tenant_id,
          payroll_run_id,
          payroll_item_id,
          employee_id,
          to_email,
          token,
          expires_at
        )
        select
          $1::uuid as tenant_id,
          pi.payroll_run_id,
          pi.id as payroll_item_id,
          pi.employee_id,
          nullif(trim(e.email), '') as to_email,
          encode(gen_random_bytes(32), 'hex') as token,
          now() + ($3::int * interval '1 day') as expires_at
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        where pi.tenant_id = $1 and pi.id = $2
        on conflict (tenant_id, payroll_item_id)
        do update set
          to_email = excluded.to_email,
          token = excluded.token,
          expires_at = excluded.expires_at,
          updated_at = now()
        returning id, token, expires_at as "expiresAt"
        `, [tenantId, payrollItemId, expiresDays]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("payroll item not found");
            const url = `${origin}/hrms/payslips/${row.id}?token=${row.token}`;
            return { url, expiresAt: row.expiresAt };
        });
    });
    app.post("/payroll/runs/:id/email-slips", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const payrollRunId = z.string().uuid().parse(req.params.id);
        const body = EmailPayrollSlipsBody.parse(req.body);
        const expiresDays = body.expiresDays ?? 45;
        const protoRaw = String(req.headers["x-forwarded-proto"] ?? "http");
        const proto = protoRaw.split(",")[0]?.trim() || "http";
        const hostRaw = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:3000");
        const host = hostRaw.split(",")[0]?.trim() || "localhost:3000";
        const origin = `${proto}://${host}`;
        return withTenantClient(tenantId, async (client) => {
            const runRes = await client.query(`select period_start, period_end from hrms_payroll_runs where tenant_id = $1 and id = $2`, [tenantId, payrollRunId]);
            const run = runRes.rows[0];
            if (!run)
                throw app.httpErrors.notFound("payroll run not found");
            await client.query(`
        insert into hrms_payslip_links (
          tenant_id,
          payroll_run_id,
          payroll_item_id,
          employee_id,
          to_email,
          token,
          expires_at
        )
        select
          $1::uuid as tenant_id,
          pi.payroll_run_id,
          pi.id as payroll_item_id,
          pi.employee_id,
          nullif(trim(e.email), '') as to_email,
          encode(gen_random_bytes(32), 'hex') as token,
          now() + ($3::int * interval '1 day') as expires_at
        from hrms_payroll_items pi
        join employees e on e.id = pi.employee_id
        where pi.tenant_id = $1 and pi.payroll_run_id = $2
        on conflict (tenant_id, payroll_item_id)
        do update set
          to_email = excluded.to_email,
          token = excluded.token,
          expires_at = excluded.expires_at,
          updated_at = now()
        `, [tenantId, payrollRunId, expiresDays]);
            const queueRes = await client.query(`
        insert into hrms_email_outbox (
          tenant_id,
          payroll_run_id,
          payroll_item_id,
          to_email,
          subject,
          html_body,
          status
        )
        select
          $1::uuid as tenant_id,
          l.payroll_run_id,
          l.payroll_item_id,
          l.to_email,
          ('Slip Gaji ' || $4::text || ' → ' || $5::text || ' • ' || e.name) as subject,
          (
            '<p>Halo ' || e.name || ',</p>' ||
            '<p>Slip gaji periode <b>' || $4::text || ' → ' || $5::text || '</b> sudah tersedia.</p>' ||
            '<p>Silakan unduh di link berikut:</p>' ||
            '<p><a href="' || $3::text || '/hrms/payslips/' || l.id || '?token=' || l.token || '">Download Slip Gaji</a></p>' ||
            '<p>Link berlaku sampai: ' || to_char(l.expires_at, 'YYYY-MM-DD HH24:MI') || '.</p>'
          ) as html_body,
          'queued' as status
        from hrms_payslip_links l
        join employees e on e.id = l.employee_id
        where l.tenant_id = $1 and l.payroll_run_id = $2 and l.to_email is not null and l.to_email <> ''
        on conflict (tenant_id, payroll_item_id, to_email)
        do nothing
        returning id
        `, [tenantId, payrollRunId, origin, run.period_start, run.period_end]);
            return { ok: true, queued: queueRes.rowCount };
        });
    });
    app.get("/email/outbox", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            status: z.enum(["queued", "sending", "sent", "failed"]).optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["tenant_id = $1"];
            if (query.status) {
                values.push(query.status);
                where.push(`status = $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          id,
          to_email as "toEmail",
          subject,
          status,
          error,
          created_at as "createdAt",
          sent_at as "sentAt"
        from hrms_email_outbox
        where ${where.join(" and ")}
        order by created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/email/process", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z.object({ limit: z.coerce.number().int().min(1).max(200).optional() }).parse(req.body);
        const limit = body.limit ?? 50;
        const jobs = await withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const sel = await client.query(`
          select id, to_email, subject, html_body
          from hrms_email_outbox
          where tenant_id = $1 and status = 'queued'
          order by created_at asc
          limit $2
          for update skip locked
          `, [tenantId, limit]);
                const ids = sel.rows.map((r) => r.id);
                if (ids.length) {
                    await client.query(`update hrms_email_outbox set status = 'sending', updated_at = now() where tenant_id = $1 and id = any($2::uuid[])`, [tenantId, ids]);
                }
                await client.query("commit");
                return sel.rows;
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
        let sent = 0;
        let failed = 0;
        for (const j of jobs) {
            try {
                await sendEmail({ to: j.to_email, subject: j.subject, html: j.html_body });
                sent++;
                await withTenantClient(tenantId, (client) => client.query(`update hrms_email_outbox set status = 'sent', error = null, sent_at = now(), updated_at = now() where tenant_id = $1 and id = $2`, [tenantId, j.id]));
            }
            catch (err) {
                failed++;
                await withTenantClient(tenantId, (client) => client.query(`update hrms_email_outbox set status = 'failed', error = $3, updated_at = now() where tenant_id = $1 and id = $2`, [tenantId, j.id, String(err?.message || err || "send failed")]));
            }
        }
        return { ok: true, sent, failed, total: jobs.length };
    });
    app.get("/holidays", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            year: z.coerce.number().int().min(2000).max(2100),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select id, date::text as "date", name, is_national as "isNational"
        from hrms_holidays
        where tenant_id = $1 and date >= make_date($2,1,1) and date <= make_date($2,12,31)
        order by date asc
        `, [tenantId, query.year]);
            return { items: res.rows };
        });
    });
    app.post("/holidays/sync", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            year: z.coerce.number().int().min(2000).max(2100),
        })
            .parse(req.query);
        const year = query.year;
        const url = `https://date.nager.at/api/v3/PublicHolidays/${year}/ID`;
        const resp = await fetch(url);
        if (!resp.ok)
            throw app.httpErrors.badRequest("failed to fetch holidays");
        const jsonUnknown = await resp.json();
        const json = Array.isArray(jsonUnknown) ? jsonUnknown : [];
        const holidays = (json || [])
            .map((h) => ({
            date: String(h.date || "").trim(),
            name: String(h.localName || h.name || "").trim(),
        }))
            .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date) && h.name.length > 0);
        return withTenantClient(tenantId, async (client) => {
            for (const h of holidays) {
                await client.query(`
          insert into hrms_holidays (tenant_id, date, name, is_national)
          values ($1, $2::date, $3, true)
          on conflict (tenant_id, date, name)
          do update set is_national = true, updated_at = now()
          `, [tenantId, h.date, h.name]);
            }
            return { ok: true, imported: holidays.length };
        });
    });
    app.get("/leave/types", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select id, code, name, is_paid as "isPaid", is_active as "isActive"
        from hrms_leave_types
        where tenant_id = $1
        order by code asc
        `, [tenantId]);
            return { items: res.rows };
        });
    });
    app.post("/leave/types", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            code: z.string().min(2).max(30),
            name: z.string().min(2).max(120),
            isPaid: z.coerce.boolean().optional(),
            isActive: z.coerce.boolean().optional(),
        })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_leave_types (tenant_id, code, name, is_paid, is_active)
        values ($1, $2, $3, $4, $5)
        on conflict (tenant_id, code)
        do update set
          name = excluded.name,
          is_paid = excluded.is_paid,
          is_active = excluded.is_active,
          updated_at = now()
        returning id
        `, [
                tenantId,
                body.code.trim().toUpperCase(),
                body.name.trim(),
                typeof body.isPaid === "boolean" ? body.isPaid : true,
                typeof body.isActive === "boolean" ? body.isActive : true,
            ]);
            return res.rows[0];
        });
    });
    app.get("/leave/requests", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            status: z.enum(["pending", "approved", "rejected", "cancelled"]).optional(),
            kitchenId: z.string().uuid().optional(),
            employeeId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["r.tenant_id = $1"];
            if (query.status) {
                values.push(query.status);
                where.push(`r.status = $${values.length}`);
            }
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`r.kitchen_id = $${values.length}`);
            }
            if (query.employeeId) {
                values.push(query.employeeId);
                where.push(`r.employee_id = $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          r.id,
          r.employee_id as "employeeId",
          e.employee_no as "employeeNo",
          e.name as "employeeName",
          r.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          r.leave_type_id as "leaveTypeId",
          t.code as "leaveTypeCode",
          t.name as "leaveTypeName",
          r.start_date::text as "startDate",
          r.end_date::text as "endDate",
          r.requested_days as "requestedDays",
          r.reason,
          r.status,
          r.submitted_at as "submittedAt",
          r.decided_at as "decidedAt"
        from hrms_leave_requests r
        join employees e on e.id = r.employee_id
        join hrms_kitchens k on k.id = r.kitchen_id
        join hrms_leave_types t on t.id = r.leave_type_id
        where ${where.join(" and ")}
        order by r.submitted_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/leave/requests", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            employeeId: z.string().uuid(),
            kitchenId: z.string().uuid(),
            leaveTypeId: z.string().uuid(),
            startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            reason: z.string().max(1000).optional(),
        })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const start = new Date(`${body.startDate}T00:00:00.000Z`);
            const end = new Date(`${body.endDate}T00:00:00.000Z`);
            if (end.getTime() < start.getTime())
                throw app.httpErrors.badRequest("invalid date range");
            const holRes = await client.query(`select date::text as date from hrms_holidays where tenant_id = $1 and date >= $2::date and date <= $3::date`, [tenantId, body.startDate, body.endDate]);
            const holSet = new Set(holRes.rows.map((r) => r.date));
            let days = 0;
            const cur = new Date(start.getTime());
            while (cur.getTime() <= end.getTime()) {
                const wd = cur.getUTCDay();
                const dateStr = cur.toISOString().slice(0, 10);
                const isWeekend = wd === 0 || wd === 6;
                const isHoliday = holSet.has(dateStr);
                if (!isWeekend && !isHoliday)
                    days += 1;
                cur.setUTCDate(cur.getUTCDate() + 1);
            }
            await client.query("begin");
            try {
                const reqRes = await client.query(`
          insert into hrms_leave_requests (
            tenant_id, employee_id, kitchen_id, leave_type_id,
            start_date, end_date, requested_days, reason, status
          )
          values ($1,$2,$3,$4,$5::date,$6::date,$7,$8,'pending')
          returning id
          `, [tenantId, body.employeeId, body.kitchenId, body.leaveTypeId, body.startDate, body.endDate, days, body.reason ?? null]);
                const requestId = reqRes.rows[0].id;
                const steps = [
                    { step: 1, role: "kitchen_manager" },
                    { step: 2, role: "area_coordinator" },
                ];
                for (const s of steps) {
                    await client.query(`
            insert into hrms_leave_approvals (tenant_id, request_id, step, role_code, status)
            values ($1,$2,$3,$4,'pending')
            on conflict (tenant_id, request_id, step) do nothing
            `, [tenantId, requestId, s.step, s.role]);
                }
                await client.query("commit");
                return { id: requestId, requestedDays: days };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/leave/requests/:id/approve", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const requestId = z.string().uuid().parse(req.params.id);
        const body = z.object({ step: z.coerce.number().int().min(1).max(5).optional(), note: z.string().max(1000).optional() }).parse(req.body);
        const step = body.step ?? 1;
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const upd = await client.query(`
          update hrms_leave_approvals
          set status = 'approved', note = coalesce($4, note), acted_at = now(), updated_at = now()
          where tenant_id = $1 and request_id = $2 and step = $3 and status = 'pending'
          returning id
          `, [tenantId, requestId, step, body.note ?? null]);
                if (!upd.rows[0])
                    throw app.httpErrors.badRequest("approval step not pending");
                const pending = await client.query(`select count(*)::text as cnt from hrms_leave_approvals where tenant_id = $1 and request_id = $2 and status = 'pending'`, [tenantId, requestId]);
                const stillPending = Number(pending.rows[0]?.cnt ?? "0") > 0;
                if (!stillPending) {
                    const reqRes = await client.query(`
            update hrms_leave_requests
            set status = 'approved', decided_at = now(), updated_at = now()
            where tenant_id = $1 and id = $2 and status = 'pending'
            returning employee_id, leave_type_id, requested_days::text, start_date::text
            `, [tenantId, requestId]);
                    const r = reqRes.rows[0];
                    if (r) {
                        const year = Number(String(r.start_date).slice(0, 4));
                        const policyRes = await client.query(`
              select yearly_quota_days::text
              from hrms_leave_policies p
              where p.tenant_id = $1 and p.leave_type_id = $2 and p.year = $3 and p.is_active = true
              `, [tenantId, r.leave_type_id, year]);
                        const alloc = Number(policyRes.rows[0]?.yearly_quota_days ?? "0");
                        await client.query(`
              insert into hrms_leave_balances (tenant_id, employee_id, leave_type_id, year, allocated_days, used_days, remaining_days)
              values ($1,$2,$3,$4,$5,0,$5)
              on conflict (tenant_id, employee_id, leave_type_id, year)
              do update set allocated_days = greatest(hrms_leave_balances.allocated_days, excluded.allocated_days), updated_at = now()
              `, [tenantId, r.employee_id, r.leave_type_id, year, alloc]);
                        await client.query(`
              update hrms_leave_balances
              set
                used_days = used_days + $5::numeric,
                remaining_days = greatest(allocated_days - (used_days + $5::numeric), 0),
                updated_at = now()
              where tenant_id = $1 and employee_id = $2 and leave_type_id = $3 and year = $4
              `, [tenantId, r.employee_id, r.leave_type_id, year, Number(r.requested_days ?? "0")]);
                    }
                }
                await client.query("commit");
                return { ok: true };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/leave/requests/:id/reject", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const requestId = z.string().uuid().parse(req.params.id);
        const body = z.object({ note: z.string().max(1000).optional() }).parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                await client.query(`
          update hrms_leave_approvals
          set status = 'rejected', note = coalesce($3, note), acted_at = now(), updated_at = now()
          where tenant_id = $1 and request_id = $2 and status = 'pending'
          `, [tenantId, requestId, body.note ?? null]);
                await client.query(`
          update hrms_leave_requests
          set status = 'rejected', decided_at = now(), updated_at = now()
          where tenant_id = $1 and id = $2 and status = 'pending'
          `, [tenantId, requestId]);
                await client.query("commit");
                return { ok: true };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/ess/links", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z.object({ employeeId: z.string().uuid(), expiresDays: z.coerce.number().int().min(1).max(365).optional() }).parse(req.body);
        const expiresDays = body.expiresDays ?? 90;
        const protoRaw = String(req.headers["x-forwarded-proto"] ?? "http");
        const proto = protoRaw.split(",")[0]?.trim() || "http";
        const hostRaw = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:3000");
        const host = hostRaw.split(",")[0]?.trim() || "localhost:3000";
        const origin = `${proto}://${host}`;
        return withTenantClient(tenantId, async (client) => {
            const token = crypto.randomBytes(24).toString("hex");
            const res = await client.query(`
        insert into hrms_employee_portal_links (tenant_id, employee_id, token, expires_at, created_by_user_id)
        values ($1,$2,$3, now() + ($4::int * interval '1 day'), $5)
        on conflict (tenant_id, employee_id)
        do update set token = excluded.token, expires_at = excluded.expires_at, updated_at = now()
        returning id, token, expires_at as "expiresAt"
        `, [tenantId, body.employeeId, token, expiresDays, req.user?.id ?? null]);
            const row = res.rows[0];
            const url = `${origin}/ui/ess/${row.id}?token=${row.token}`;
            return { url, expiresAt: row.expiresAt };
        });
    });
    app.get("/ess/:id/summary", {
        config: { public: true },
    }, async (req) => {
        const linkId = z.string().uuid().parse(req.params.id);
        const token = String(req.query?.token || "").trim();
        if (!token)
            throw app.httpErrors.unauthorized("missing token");
        const protoRaw = String(req.headers["x-forwarded-proto"] ?? "http");
        const proto = protoRaw.split(",")[0]?.trim() || "http";
        const hostRaw = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:3000");
        const host = hostRaw.split(",")[0]?.trim() || "localhost:3000";
        const origin = `${proto}://${host}`;
        const link = await withClient(async (client) => {
            const res = await client.query(`
          select tenant_id, employee_id, token, expires_at
          from hrms_employee_portal_links
          where id = $1
          `, [linkId]);
            return res.rows[0] ?? null;
        });
        if (!link)
            throw app.httpErrors.notFound("portal not found");
        if (String(link.token || "") !== token)
            throw app.httpErrors.unauthorized("invalid token");
        if (new Date(link.expires_at).getTime() < Date.now())
            throw app.httpErrors.gone("link expired");
        void withTenantClient(link.tenant_id, (client) => client.query(`update hrms_employee_portal_links set last_used_at = now(), updated_at = now() where id = $1`, [
            linkId,
        ])).catch(() => { });
        return withTenantClient(link.tenant_id, async (client) => {
            const empRes = await client.query(`select id, employee_no as "employeeNo", name, email, phone from employees where tenant_id = $1 and id = $2`, [link.tenant_id, link.employee_id]);
            const employee = empRes.rows[0] ?? null;
            const asgRes = await client.query(`
          select
            a.kitchen_id as "kitchenId",
            k.name as "kitchenName",
            a.position_title as "positionTitle",
            a.is_primary as "isPrimary"
          from hrms_employee_kitchen_assignments a
          join hrms_kitchens k on k.id = a.kitchen_id
          where a.tenant_id = $1 and a.employee_id = $2 and (a.end_date is null or a.end_date >= current_date)
          order by a.is_primary desc, a.start_date desc
          `, [link.tenant_id, link.employee_id]);
            const attRes = await client.query(`
          select
            l.id,
            l.occurred_at as "occurredAt",
            l.event_type as "eventType",
            k.name as "kitchenName",
            s.name as "shiftName"
          from hrms_attendance_logs l
          join hrms_kitchens k on k.id = l.kitchen_id
          left join hrms_kitchen_shifts s on s.id = l.shift_id
          where l.tenant_id = $1 and l.employee_id = $2
          order by l.occurred_at desc
          limit 50
          `, [link.tenant_id, link.employee_id]);
            const year = new Date().getUTCFullYear();
            const balRes = await client.query(`
          select
            b.leave_type_id as "leaveTypeId",
            t.code as "leaveTypeCode",
            t.name as "leaveTypeName",
            b.allocated_days as "allocatedDays",
            b.used_days as "usedDays",
            b.remaining_days as "remainingDays"
          from hrms_leave_balances b
          join hrms_leave_types t on t.id = b.leave_type_id
          where b.tenant_id = $1 and b.employee_id = $2 and b.year = $3
          order by t.code asc
          `, [link.tenant_id, link.employee_id, year]);
            const reqRes = await client.query(`
          select
            r.id,
            t.name as "leaveTypeName",
            r.start_date::text as "startDate",
            r.end_date::text as "endDate",
            r.requested_days as "requestedDays",
            r.status,
            r.submitted_at as "submittedAt"
          from hrms_leave_requests r
          join hrms_leave_types t on t.id = r.leave_type_id
          where r.tenant_id = $1 and r.employee_id = $2
          order by r.submitted_at desc
          limit 20
          `, [link.tenant_id, link.employee_id]);
            const typesRes = await client.query(`select id, code, name from hrms_leave_types where tenant_id = $1 and is_active = true order by code asc`, [link.tenant_id]);
            const payslipRes = await client.query(`
          select
            pl.id,
            pl.token,
            pl.expires_at as "expiresAt",
            r.period
          from hrms_payslip_links pl
          join payroll_items pi on pi.id = pl.payroll_item_id and pi.tenant_id = pl.tenant_id
          join payroll_runs r on r.id = pi.payroll_run_id and r.tenant_id = pi.tenant_id
          where pl.tenant_id = $1 and pi.employee_id = $2
          order by r.period desc, pl.created_at desc
          limit 12
          `, [link.tenant_id, link.employee_id]);
            return {
                employee,
                assignments: asgRes.rows,
                attendance: attRes.rows,
                leaveBalances: balRes.rows,
                leaveRequests: reqRes.rows,
                leaveTypes: typesRes.rows,
                payslips: payslipRes.rows.map((r) => ({
                    period: r.period,
                    expiresAt: r.expiresAt,
                    url: `${origin}/hrms/payslips/${r.id}?token=${r.token}`,
                })),
            };
        });
    });
    app.post("/ess/:id/leave-request", {
        config: { public: true },
    }, async (req) => {
        const linkId = z.string().uuid().parse(req.params.id);
        const body = z
            .object({
            token: z.string().min(1),
            leaveTypeId: z.string().uuid(),
            startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            reason: z.string().max(1000).optional(),
        })
            .parse(req.body);
        const link = await withClient(async (client) => {
            const res = await client.query(`select tenant_id, employee_id, token, expires_at from hrms_employee_portal_links where id = $1`, [linkId]);
            return res.rows[0] ?? null;
        });
        if (!link)
            throw app.httpErrors.notFound("portal not found");
        if (String(link.token || "") !== String(body.token || ""))
            throw app.httpErrors.unauthorized("invalid token");
        if (new Date(link.expires_at).getTime() < Date.now())
            throw app.httpErrors.gone("link expired");
        return withTenantClient(link.tenant_id, async (client) => {
            const asgRes = await client.query(`
          select kitchen_id
          from hrms_employee_kitchen_assignments
          where tenant_id = $1 and employee_id = $2 and is_primary = true and (end_date is null or end_date >= current_date)
          order by start_date desc
          limit 1
          `, [link.tenant_id, link.employee_id]);
            const kitchenId = asgRes.rows[0]?.kitchen_id;
            if (!kitchenId)
                throw app.httpErrors.badRequest("employee has no active kitchen assignment");
            const start = new Date(`${body.startDate}T00:00:00.000Z`);
            const end = new Date(`${body.endDate}T00:00:00.000Z`);
            if (end.getTime() < start.getTime())
                throw app.httpErrors.badRequest("invalid date range");
            const holRes = await client.query(`select date::text as date from hrms_holidays where tenant_id = $1 and date >= $2::date and date <= $3::date`, [link.tenant_id, body.startDate, body.endDate]);
            const holSet = new Set(holRes.rows.map((r) => r.date));
            let days = 0;
            const cur = new Date(start.getTime());
            while (cur.getTime() <= end.getTime()) {
                const wd = cur.getUTCDay();
                const dateStr = cur.toISOString().slice(0, 10);
                const isWeekend = wd === 0 || wd === 6;
                const isHoliday = holSet.has(dateStr);
                if (!isWeekend && !isHoliday)
                    days += 1;
                cur.setUTCDate(cur.getUTCDate() + 1);
            }
            await client.query("begin");
            try {
                const reqRes = await client.query(`
            insert into hrms_leave_requests (
              tenant_id, employee_id, kitchen_id, leave_type_id,
              start_date, end_date, requested_days, reason, status
            )
            values ($1,$2,$3,$4,$5::date,$6::date,$7,$8,'pending')
            returning id
            `, [link.tenant_id, link.employee_id, kitchenId, body.leaveTypeId, body.startDate, body.endDate, days, body.reason ?? null]);
                const requestId = reqRes.rows[0].id;
                const steps = [
                    { step: 1, role: "kitchen_manager" },
                    { step: 2, role: "area_coordinator" },
                ];
                for (const s of steps) {
                    await client.query(`
              insert into hrms_leave_approvals (tenant_id, request_id, step, role_code, status)
              values ($1,$2,$3,$4,'pending')
              on conflict (tenant_id, request_id, step) do nothing
              `, [link.tenant_id, requestId, s.step, s.role]);
                }
                await client.query("commit");
                return { ok: true, id: requestId, requestedDays: days };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/ess/:id/issues", {
        config: { public: true },
    }, async (req) => {
        const linkId = z.string().uuid().parse(req.params.id);
        const body = z
            .object({
            token: z.string().min(1),
            kitchenId: z.string().uuid().optional(),
            title: z.string().min(3).max(120),
            description: z.string().min(5).max(5000),
        })
            .parse(req.body);
        const link = await withClient(async (client) => {
            const res = await client.query(`select tenant_id, employee_id, token, expires_at from hrms_employee_portal_links where id = $1`, [linkId]);
            return res.rows[0] ?? null;
        });
        if (!link)
            throw app.httpErrors.notFound("portal not found");
        if (String(link.token || "") !== String(body.token || ""))
            throw app.httpErrors.unauthorized("invalid token");
        if (new Date(link.expires_at).getTime() < Date.now())
            throw app.httpErrors.gone("link expired");
        return withTenantClient(link.tenant_id, async (client) => {
            const res = await client.query(`
          insert into hrms_employee_issues (tenant_id, employee_id, kitchen_id, title, description, status)
          values ($1,$2,$3,$4,$5,'open')
          returning id
          `, [link.tenant_id, link.employee_id, body.kitchenId ?? null, body.title.trim(), body.description.trim()]);
            return { ok: true, id: res.rows[0]?.id };
        });
    });
    app.get("/recruitment/jobs", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z.object({ status: z.enum(["draft", "open", "closed"]).optional(), limit: z.coerce.number().int().min(1).max(500).optional() }).parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["j.tenant_id = $1"];
            if (query.status) {
                values.push(query.status);
                where.push(`j.status = $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          j.id,
          j.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          j.title,
          j.description,
          j.channel,
          j.status,
          j.created_at as "createdAt"
        from hrms_job_posts j
        left join hrms_kitchens k on k.id = j.kitchen_id
        where ${where.join(" and ")}
        order by j.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/recruitment/jobs", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z.object({
            kitchenId: z.string().uuid().optional(),
            title: z.string().min(3).max(200),
            description: z.string().max(5000).optional(),
            channel: z.string().min(2).max(40).optional(),
            status: z.enum(["draft", "open", "closed"]).optional(),
        }).parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_job_posts (tenant_id, kitchen_id, title, description, channel, status)
        values ($1,$2,$3,$4,$5,$6)
        returning id
        `, [tenantId, body.kitchenId ?? null, body.title.trim(), body.description ?? null, body.channel ?? "internal", body.status ?? "open"]);
            return res.rows[0];
        });
    });
    app.post("/recruitment/candidates/:id/offer-link", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const candidateId = z.string().uuid().parse(req.params.id);
        const body = z.object({ expiresDays: z.coerce.number().int().min(1).max(365).optional() }).parse(req.body);
        const expiresDays = body.expiresDays ?? 30;
        const protoRaw = String(req.headers["x-forwarded-proto"] ?? "http");
        const proto = protoRaw.split(",")[0]?.trim() || "http";
        const hostRaw = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:3000");
        const host = hostRaw.split(",")[0]?.trim() || "localhost:3000";
        const origin = `${proto}://${host}`;
        return withTenantClient(tenantId, async (client) => {
            const cand = await client.query(`select id, full_name, email, status from hrms_candidates where tenant_id = $1 and id = $2`, [tenantId, candidateId]);
            if (!cand.rows[0])
                throw app.httpErrors.notFound("candidate not found");
            const token = crypto.randomBytes(24).toString("hex");
            const res = await client.query(`
        insert into hrms_offer_links (tenant_id, candidate_id, to_email, token, expires_at, status)
        values ($1,$2,$3,$4, now() + ($5::int * interval '1 day'), 'active')
        on conflict (tenant_id, candidate_id)
        do update set to_email = excluded.to_email, token = excluded.token, expires_at = excluded.expires_at, status = 'active', updated_at = now()
        returning id, token, expires_at as "expiresAt"
        `, [tenantId, candidateId, (cand.rows[0].email ?? null), token, expiresDays]);
            const row = res.rows[0];
            const url = `${origin}/hrms/offers/${row.id}?token=${row.token}`;
            return { url, expiresAt: row.expiresAt };
        });
    });
    app.get("/offers/:id", {
        config: { public: true },
    }, async (req, reply) => {
        const linkId = z.string().uuid().parse(req.params.id);
        const token = String(req.query?.token || "").trim();
        if (!token)
            throw app.httpErrors.unauthorized("missing token");
        const link = await withClient(async (client) => {
            const res = await client.query(`select tenant_id, candidate_id, token, expires_at, status from hrms_offer_links where id = $1`, [linkId]);
            return res.rows[0] ?? null;
        });
        if (!link)
            throw app.httpErrors.notFound("offer not found");
        if (link.status !== "active")
            throw app.httpErrors.gone("offer revoked");
        if (String(link.token || "") !== token)
            throw app.httpErrors.unauthorized("invalid token");
        if (new Date(link.expires_at).getTime() < Date.now())
            throw app.httpErrors.gone("link expired");
        const data = await withTenantClient(link.tenant_id, async (client) => {
            const res = await client.query(`
          select
            c.full_name as "fullName",
            c.email,
            c.phone,
            c.role,
            c.status,
            k.name as "desiredKitchenName",
            coalesce(ts.company_name, t.name) as "companyName"
          from hrms_candidates c
          left join hrms_kitchens k on k.id = c.desired_kitchen_id
          join tenants t on t.id = c.tenant_id
          left join tenant_settings ts on ts.tenant_id = c.tenant_id
          where c.tenant_id = $1 and c.id = $2
          `, [link.tenant_id, link.candidate_id]);
            return res.rows[0] ?? null;
        });
        if (!data)
            throw app.httpErrors.notFound("candidate not found");
        const html = `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Offer Letter</title>
    <style>
      :root{--bg:#f3f4f6;--panel:#fff;--text:#111827;--muted:#6b7280;--line:#e5e7eb;--primary:#2563eb;}
      *{box-sizing:border-box;}
      body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial;background:var(--bg);color:var(--text);}
      .wrap{max-width:860px;margin:20px auto;padding:0 14px;}
      .card{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:hidden;}
      .head{padding:16px;border-bottom:1px solid #f3f4f6;}
      h1{margin:0;font-size:18px;font-weight:900;}
      .sub{color:var(--muted);font-size:12px;margin-top:6px;}
      .body{padding:16px;line-height:1.6;font-size:14px;}
      .btn{height:32px;border:1px solid var(--line);border-radius:10px;padding:0 12px;background:#fff;cursor:pointer;font-size:12px;font-weight:900;}
      @media print { body{background:#fff;} .wrap{max-width:none;margin:0;padding:0;} .card{border:none;border-radius:0;} .btn{display:none;} }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="card">
        <div class="head">
          <h1>${escapeHtml(data.companyName || "Dapur MBG")} • Offer Letter</h1>
          <div class="sub">${escapeHtml(data.desiredKitchenName || "")}</div>
          <div class="sub"><button class="btn" onclick="window.print()">Cetak / Save PDF</button></div>
        </div>
        <div class="body">
          <p>Yth. <b>${escapeHtml(data.fullName)}</b>,</p>
          <p>Kami dengan senang hati menyampaikan penawaran kerja untuk posisi <b>${escapeHtml(String(data.role || "").toUpperCase())}</b>.</p>
          <p>Silakan hubungi tim HR untuk detail kontrak, jadwal mulai, dan administrasi onboarding.</p>
          <p>Terima kasih.</p>
        </div>
      </div>
    </div>
  </body>
</html>`;
        reply.type("text/html; charset=utf-8");
        return html;
    });
    app.get("/kpi/periods", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z.object({ kitchenId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(500).optional() }).parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["p.tenant_id = $1"];
            if (query.kitchenId) {
                values.push(query.kitchenId);
                where.push(`p.kitchen_id = $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          p.id,
          p.kitchen_id as "kitchenId",
          k.name as "kitchenName",
          p.period_start::text as "periodStart",
          p.period_end::text as "periodEnd",
          p.name,
          p.status,
          coalesce(s.overall_score, 0) as "overallScore"
        from hrms_kpi_periods p
        join hrms_kitchens k on k.id = p.kitchen_id
        left join hrms_kpi_scores s on s.period_id = p.id and s.tenant_id = p.tenant_id
        where ${where.join(" and ")}
        order by p.period_end desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/kpi/periods", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const body = z.object({
            kitchenId: z.string().uuid(),
            periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            name: z.string().min(3).max(120),
        }).parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_kpi_periods (tenant_id, kitchen_id, period_start, period_end, name, status)
        values ($1,$2,$3::date,$4::date,$5,'draft')
        on conflict (tenant_id, kitchen_id, period_start, period_end)
        do update set name = excluded.name, updated_at = now()
        returning id
        `, [tenantId, body.kitchenId, body.periodStart, body.periodEnd, body.name.trim()]);
            return res.rows[0];
        });
    });
    app.post("/kpi/periods/:id/score", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const periodId = z.string().uuid().parse(req.params.id);
        const body = z.object({
            foodSafetyScore: z.coerce.number().finite().min(0).max(100).optional(),
            onTimeDeliveryPct: z.coerce.number().finite().min(0).max(100).optional(),
            cleanlinessScore: z.coerce.number().finite().min(0).max(100).optional(),
            menuExecutionScore: z.coerce.number().finite().min(0).max(100).optional(),
            notes: z.string().max(5000).optional(),
        }).parse(req.body);
        const metrics = {
            food_safety_score: body.foodSafetyScore ?? null,
            on_time_delivery_pct: body.onTimeDeliveryPct ?? null,
            cleanliness_score: body.cleanlinessScore ?? null,
            menu_execution_score: body.menuExecutionScore ?? null,
        };
        const vals = Object.values(metrics).filter((v) => typeof v === "number");
        const overall = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : 0;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_kpi_scores (tenant_id, period_id, metrics, overall_score, notes)
        values ($1,$2,$3::jsonb,$4,$5)
        on conflict (tenant_id, period_id)
        do update set metrics = excluded.metrics, overall_score = excluded.overall_score, notes = excluded.notes, updated_at = now()
        returning id
        `, [tenantId, periodId, JSON.stringify(metrics), overall, body.notes ?? null]);
            return res.rows[0];
        });
    });
    app.post("/kpi/periods/:id/feedback", async (req) => {
        requireRoles(req, ["admin_tenant", "hr_manager"]);
        const tenantId = req.tenantId;
        const periodId = z.string().uuid().parse(req.params.id);
        const body = z.object({
            toEmployeeId: z.string().uuid(),
            rating: z.coerce.number().int().min(0).max(10),
            feedback: z.string().min(3).max(2000),
        }).parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into hrms_feedback_360 (tenant_id, period_id, from_user_id, to_employee_id, rating, feedback)
        values ($1,$2,$3,$4,$5,$6)
        returning id
        `, [tenantId, periodId, req.user?.id ?? null, body.toEmployeeId, body.rating, body.feedback.trim()]);
            return res.rows[0];
        });
    });
    app.get("/payslips/:id", {
        config: { public: true },
    }, async (req, reply) => {
        const linkId = z.string().uuid().parse(req.params.id);
        const token = String(req.query?.token || "").trim();
        if (!token)
            throw app.httpErrors.unauthorized("missing token");
        const link = await withClient(async (client) => {
            const res = await client.query(`
          select tenant_id, payroll_item_id, token, expires_at
          from hrms_payslip_links
          where id = $1
          `, [linkId]);
            return res.rows[0] ?? null;
        });
        if (!link)
            throw app.httpErrors.notFound("payslip not found");
        if (String(link.token || "") !== token)
            throw app.httpErrors.unauthorized("invalid token");
        if (new Date(link.expires_at).getTime() < Date.now())
            throw app.httpErrors.gone("link expired");
        const data = await withTenantClient(link.tenant_id, async (client) => {
            const res = await client.query(`
          select
            pi.shift_count as "shiftCount",
            pi.overtime_minutes as "overtimeMinutes",
            pi.gross_pay as "grossPay",
            pi.net_pay as "netPay",
            pi.allowances,
            pi.deductions,
            r.period_start as "periodStart",
            r.period_end as "periodEnd",
            k.name as "kitchenName",
            e.employee_no as "employeeNo",
            e.name as "employeeName",
            coalesce(ts.company_name, t.name) as "companyName"
          from hrms_payroll_items pi
          join hrms_payroll_runs r on r.id = pi.payroll_run_id
          join hrms_kitchens k on k.id = r.kitchen_id
          join employees e on e.id = pi.employee_id
          join tenants t on t.id = pi.tenant_id
          left join tenant_settings ts on ts.tenant_id = pi.tenant_id
          where pi.tenant_id = $1 and pi.id = $2
          `, [link.tenant_id, link.payroll_item_id]);
            return res.rows[0] ?? null;
        });
        if (!data)
            throw app.httpErrors.notFound("payroll item not found");
        const html = buildPayslipHtml({
            companyName: data.companyName || "Dapur MBG",
            kitchenName: data.kitchenName || "Dapur",
            periodStart: data.periodStart,
            periodEnd: data.periodEnd,
            employeeNo: data.employeeNo ?? null,
            employeeName: data.employeeName || "Karyawan",
            grossPay: num(data.grossPay),
            netPay: num(data.netPay),
            shiftCount: Number(data.shiftCount ?? 0),
            overtimeMinutes: Number(data.overtimeMinutes ?? 0),
            allowances: data.allowances,
            deductions: data.deductions,
        });
        reply.type("text/html; charset=utf-8");
        return html;
    });
}
