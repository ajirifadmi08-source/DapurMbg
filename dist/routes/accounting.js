import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { withTenantClient } from "../db/pool.js";
import { env } from "../config.js";
import { requireRoles } from "../rbac/authorize.js";
const AccountType = z.enum(["asset", "liability", "equity", "revenue", "expense"]);
const CreateAccountBody = z.object({
    code: z.string().min(1).max(30),
    name: z.string().min(2).max(200),
    type: AccountType,
});
const PatchAccountBody = z.object({
    code: z.string().min(1).max(30).optional(),
    name: z.string().min(2).max(200).optional(),
    type: AccountType.optional(),
    isActive: z.coerce.boolean().optional(),
});
const CreateContactBody = z.object({
    type: z.enum(["customer", "vendor", "employee", "investor", "other"]),
    name: z.string().min(2).max(200),
    company: z.string().min(2).max(200).optional(),
    email: z.string().email().optional(),
    phone: z.string().min(6).max(30).optional(),
    address: z.string().min(3).max(500).optional(),
    groupId: z.string().uuid().optional(),
});
const ContactGroupScopeType = z.enum(["all", "customer", "vendor", "employee", "investor", "other"]);
const CreateContactGroupBody = z.object({
    name: z.string().min(2).max(120),
    scopeType: ContactGroupScopeType.optional(),
});
const CreateJournalBody = z.object({
    entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    memo: z.string().max(500).optional(),
    lines: z
        .array(z.object({
        accountId: z.string().uuid(),
        description: z.string().max(300).optional(),
        debit: z.coerce.number().finite().nonnegative().optional(),
        credit: z.coerce.number().finite().nonnegative().optional(),
    }))
        .min(2),
});
const CreateInvoiceBody = z.object({
    type: z.enum(["sales", "purchase"]),
    contactId: z.string().uuid(),
    invoiceNo: z.string().min(1).max(60).optional(),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    termsCode: z.string().min(1).max(30).optional(),
    warehouseId: z.string().uuid().optional(),
    currency: z.string().min(3).max(10).optional(),
    shippingCost: z.coerce.number().finite().nonnegative().optional(),
    feeCost: z.coerce.number().finite().nonnegative().optional(),
    deduction: z.coerce.number().finite().nonnegative().optional(),
    downPayment: z.coerce.number().finite().nonnegative().optional(),
    reference: z.string().max(200).optional(),
    tag: z.string().max(100).optional(),
    salesPerson: z.string().max(120).optional(),
    note: z.string().max(500).optional(),
    message: z.string().max(2000).optional(),
    shipTo: z.string().max(500).optional(),
    carrier: z.string().max(200).optional(),
    items: z
        .array(z.object({
        productId: z.string().uuid().optional(),
        accountId: z.string().uuid().optional(),
        description: z.string().min(1).max(300).optional(),
        qty: z.coerce.number().finite().positive(),
        unitPrice: z.coerce.number().finite().nonnegative().optional(),
        taxRate: z.coerce.number().finite().nonnegative().optional(),
    }))
        .min(1),
});
const CreateProductBody = z.object({
    type: z.enum(["product", "service"]).optional(),
    sku: z.string().min(1).max(60).optional(),
    name: z.string().min(2).max(200),
    category: z.string().min(1).max(100).optional(),
    unit: z.string().min(1).max(30).optional(),
    sellPrice: z.coerce.number().finite().nonnegative().optional(),
    buyPrice: z.coerce.number().finite().nonnegative().optional(),
    stockQty: z.coerce.number().finite().nonnegative().optional(),
    hpp: z.coerce.number().finite().nonnegative().optional(),
    incomeAccountId: z.string().uuid().optional(),
    expenseAccountId: z.string().uuid().optional(),
});
const BulkUpsertProductsBody = z.object({
    items: z
        .array(CreateProductBody.extend({
        sku: z.string().min(1).max(60),
    }))
        .min(1)
        .max(500),
});
const CreateWarehouseBody = z.object({
    name: z.string().min(2).max(200),
    code: z
        .string()
        .min(1)
        .max(30)
        .regex(/^[A-Za-z0-9_-]+$/)
        .optional(),
    description: z.string().max(500).optional(),
});
const WarehousesQuery = z.object({
    q: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
});
const CashBankOverviewQuery = z.object({
    q: z.string().max(200).optional(),
    months: z.coerce.number().int().min(3).max(24).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
});
const AccountsBalanceQuery = z.object({
    q: z.string().max(200).optional(),
    type: AccountType.optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
});
const FixedAssetsQuery = z.object({
    tab: z.enum(["draft", "registered", "disposed"]).optional(),
    q: z.string().max(200).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const CreateFixedAssetBody = z.object({
    assetNo: z.string().min(1).max(50).optional(),
    name: z.string().min(2).max(200),
    reference: z.string().max(200).optional(),
    tag: z.string().max(100).optional(),
    purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    purchaseCost: z.coerce.number().finite().nonnegative(),
    residualValue: z.coerce.number().finite().nonnegative().optional(),
    usefulLifeMonths: z.coerce.number().int().min(1).max(600).optional(),
    notes: z.string().max(2000).optional(),
});
const DepreciateRunBody = z.object({
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const DisposeAssetBody = z.object({
    disposedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    proceeds: z.coerce.number().finite().nonnegative().optional(),
});
const SetPosFavoritesBody = z.object({
    productIds: z.array(z.string().uuid()).max(30),
});
const PosUserRole = z.enum(["owner", "manager", "cashier"]);
const PosUsersQuery = z.object({
    q: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
});
const UpsertPosUserBody = z.object({
    email: z.string().email().optional(),
    userId: z.string().uuid().optional(),
    role: PosUserRole,
});
const PosOutletsQuery = z.object({
    q: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
});
const PosOrdersQuery = z.object({
    outletId: z.string().uuid().optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const PosOrdersOverviewQuery = z.object({
    outletId: z.string().uuid().optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const PosSettingsQuery = z.object({
    outletId: z.string().uuid().optional(),
});
const UpdatePosSettingsBody = z.object({
    customProductId: z.string().uuid().nullable().optional(),
    defaultCustomerContactId: z.string().uuid().nullable().optional(),
    defaultSendFundsAccountId: z.string().uuid().nullable().optional(),
    defaultReceiveFundsAccountId: z.string().uuid().nullable().optional(),
    defaultOpenShiftAccountId: z.string().uuid().nullable().optional(),
    defaultCloseShiftAccountId: z.string().uuid().nullable().optional(),
    defaultPaymentAccountId: z.string().uuid().nullable().optional(),
    salesTag: z.string().max(100).nullable().optional(),
    serviceChargeProductId: z.string().uuid().nullable().optional(),
});
const PosOjekOnlinePriceType = z.enum(["fixed", "percent"]);
const PosOjekOnlineFeeKind = z.enum(["markup", "discount"]);
const PosOjekOnlineQuery = z.object({
    outletId: z.string().uuid().optional(),
    q: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
});
const CreatePosOjekOnlineBody = z.object({
    outletId: z.string().uuid(),
    name: z.string().min(2).max(200),
    feeKind: PosOjekOnlineFeeKind.optional(),
    priceType: PosOjekOnlinePriceType,
    amount: z.coerce.number().finite().nonnegative(),
    productId: z.string().uuid().nullable().optional(),
});
const UpdatePosOjekOnlineBody = z.object({
    outletId: z.string().uuid().optional(),
    name: z.string().min(2).max(200).optional(),
    feeKind: PosOjekOnlineFeeKind.optional(),
    priceType: PosOjekOnlinePriceType.optional(),
    amount: z.coerce.number().finite().nonnegative().optional(),
    productId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
});
const CreatePosOutletBody = z.object({
    name: z.string().min(2).max(200),
    code: z.string().min(1).max(50).optional(),
    address: z.string().max(500).optional(),
    phone: z.string().max(50).optional(),
});
const UpdatePosOutletBody = z.object({
    name: z.string().min(2).max(200).optional(),
    code: z.string().min(1).max(50).optional(),
    address: z.string().max(500).optional(),
    phone: z.string().max(50).optional(),
    isActive: z.boolean().optional(),
});
const PayInvoiceBody = z.object({
    amount: z.coerce.number().finite().positive(),
    method: z.string().min(1).max(50).optional(),
    reference: z.string().min(1).max(100).optional(),
    paidAt: z.string().datetime().optional(),
});
const SalesInvoicesQuery = z.object({
    tab: z
        .enum(["all", "unpaid", "partial", "paid", "overdue", "draft", "cancelled"])
        .optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const SalesShipmentsQuery = z.object({
    tab: z.enum(["all", "open", "completed", "shipped", "cancelled"]).optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const SalesOrdersQuery = z.object({
    tab: z.enum(["all", "open", "partially_shipped", "completed", "cancelled"]).optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const SalesQuotesQuery = z.object({
    tab: z
        .enum([
        "all",
        "draft",
        "sent",
        "rejected",
        "accepted",
        "completed",
        "partially_ordered",
        "cancelled",
    ])
        .optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const SalesLineItemInput = z.object({
    productId: z.string().uuid().optional(),
    description: z.string().min(1).max(300).optional(),
    qty: z.coerce.number().finite().positive(),
    unitPrice: z.coerce.number().finite().nonnegative(),
    discountPct: z.coerce.number().finite().min(0).max(100).optional(),
});
const CreateSalesOrderBody = z.object({
    orderNo: z.string().min(1).max(80),
    contactId: z.string().uuid(),
    reference: z.string().max(200).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(["open", "completed"]).optional(),
    downPayment: z.coerce.number().finite().nonnegative().optional(),
    items: z.array(SalesLineItemInput).min(1),
});
const CreateSalesQuoteBody = z.object({
    quoteNo: z.string().min(1).max(80),
    contactId: z.string().uuid(),
    reference: z.string().max(200).optional(),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(["draft", "sent"]).optional(),
    items: z.array(SalesLineItemInput).min(1),
});
const CreatePurchaseOrderBody = z.object({
    orderNo: z.string().min(1).max(80),
    contactId: z.string().uuid(),
    reference: z.string().max(200).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(["draft", "approved", "completed"]).optional(),
    items: z.array(SalesLineItemInput).min(1),
});
const CreatePurchaseQuoteBody = z.object({
    quoteNo: z.string().min(1).max(80),
    contactId: z.string().uuid(),
    reference: z.string().max(200).optional(),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(["open", "completed"]).optional(),
    items: z.array(SalesLineItemInput).min(1),
});
const ExpenseLineInput = z.object({
    accountId: z.string().uuid().optional(),
    description: z.string().min(1).max(300).optional(),
    total: z.coerce.number().finite().nonnegative(),
});
const CreateExpenseBody = z.object({
    billNo: z.string().min(1).max(80),
    contactId: z.string().uuid(),
    reference: z.string().max(200).optional(),
    tag: z.string().max(100).optional(),
    message: z.string().max(2000).optional(),
    billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    deduction: z.coerce.number().finite().nonnegative().optional(),
    payNow: z.boolean().optional(),
    paymentMethod: z.string().max(60).optional(),
    paymentReference: z.string().max(200).optional(),
    items: z.array(ExpenseLineInput).min(1),
});
const PurchaseInvoicesQuery = z.object({
    tab: z
        .enum(["all", "unpaid", "partial", "paid", "overdue", "draft", "cancelled"])
        .optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const PurchaseShipmentsQuery = z.object({
    tab: z.enum(["all", "open", "completed", "cancelled"]).optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const PurchaseOrdersQuery = z.object({
    tab: z.enum(["all", "draft", "approved", "partially_received", "completed", "cancelled"]).optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const PurchaseQuotesQuery = z.object({
    tab: z.enum(["all", "open", "completed", "partially_ordered", "rejected", "cancelled"]).optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
const ExpensesQuery = z.object({
    tab: z
        .enum(["all", "unpaid", "partial", "paid", "overdue", "draft", "cancelled"])
        .optional(),
    q: z.string().max(200).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(5).max(200).optional(),
});
function normalizeJournalLines(lines) {
    return lines.map((l) => {
        const debit = Number(l.debit ?? 0);
        const credit = Number(l.credit ?? 0);
        if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
            throw new Error("each line must have either debit or credit");
        }
        return {
            accountId: l.accountId,
            description: l.description,
            debit,
            credit,
        };
    });
}
function roundMoney(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
}
async function ensureDefaultWarehouses(client, tenantId) {
    await client.query(`
    insert into warehouses (tenant_id, code, name, is_system)
    values
      ($1,'UNASSIGNED','Unassigned', true),
      ($1,'MAIN','Gudang Utama', false),
      ($1,'ELEC','Gudang Elektronik', false)
    on conflict (tenant_id, code)
    do update set name = excluded.name, is_system = excluded.is_system, is_active = true, updated_at = now()
    `, [tenantId]);
}
function monthLabelsIdUTC(monthStarts) {
    const labelsId = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    return monthStarts.map((d) => labelsId[d.getUTCMonth()]);
}
function addMonthsUTC(d, months) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, 0, 0, 0, 0));
}
function addDaysISO(dateStr, days) {
    const d = new Date(String(dateStr) + "T00:00:00.000Z");
    if (!Number.isFinite(d.getTime()))
        return dateStr;
    d.setUTCDate(d.getUTCDate() + days);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${dd}`;
}
function displayNameFromEmail(email) {
    const left = String(email || "").split("@")[0] || "";
    const words = left
        .replace(/[._-]+/g, " ")
        .split(" ")
        .map((w) => w.trim())
        .filter(Boolean);
    const titled = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1));
    return titled.join(" ").trim() || email;
}
async function ensureDefaultPosOutlet(client, tenantId) {
    const exists = await client.query(`select id from pos_outlets where tenant_id = $1 and is_active = true limit 1`, [tenantId]);
    if (exists.rows.length > 0)
        return;
    await client.query(`
    insert into pos_outlets (tenant_id, code, name)
    values ($1,'123456','Default Outlet')
    on conflict (tenant_id, code) do nothing
    `, [tenantId]);
}
async function getFirstPosOutletId(client, tenantId) {
    const res = await client.query(`select id from pos_outlets where tenant_id = $1 and is_active = true order by created_at asc limit 1`, [tenantId]);
    return res.rows[0]?.id ?? null;
}
const AttachmentSourceType = z.enum(["invoice", "expense", "product", "contact", "fixed_asset", "company"]);
function uploadRootDir() {
    return path.resolve(process.cwd(), env.UPLOAD_DIR);
}
function safeFileName(name) {
    const raw = String(name || "file").trim() || "file";
    const cleaned = raw.replaceAll("\\", "_").replaceAll("/", "_").replaceAll("..", "_");
    return cleaned.slice(0, 180) || "file";
}
async function saveUploadToDisk(tenantId, fileName, buffer) {
    const ext = (() => {
        const dot = fileName.lastIndexOf(".");
        if (dot < 0)
            return "";
        const e = fileName.slice(dot).trim();
        if (!e || e.length > 10)
            return "";
        return e;
    })();
    const key = `${tenantId}/${randomUUID()}${ext}`;
    const fullPath = path.join(uploadRootDir(), key);
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, buffer);
    return { key, fullPath };
}
function attachmentDownloadUrl(id) {
    return `/acc/attachments/${encodeURIComponent(id)}`;
}
async function ensurePosSettingsRow(client, tenantId, outletId) {
    await client.query(`
    insert into pos_settings (tenant_id, outlet_id)
    values ($1,$2)
    on conflict (tenant_id, outlet_id) do nothing
    `, [tenantId, outletId]);
}
async function getDefaultAccounts(client, tenantId, keys) {
    const res = await client.query(`
    select key, account_id
    from account_defaults
    where tenant_id = $1 and key = any($2::text[])
    `, [tenantId, keys]);
    return new Map(res.rows.map((r) => [r.key, r.account_id]));
}
async function computeInvoiceItems(client, tenantId, invoiceType, items) {
    const productIds = items
        .map((i) => i.productId)
        .filter((v) => typeof v === "string");
    const productsById = new Map();
    if (productIds.length > 0) {
        const res = await client.query(`
      select id, name, sell_price, buy_price, income_account_id, expense_account_id
      from products
      where tenant_id = $1 and id = any($2::uuid[])
      `, [tenantId, productIds]);
        for (const p of res.rows) {
            productsById.set(p.id, p);
        }
    }
    const computed = [];
    for (const raw of items) {
        const p = raw.productId ? productsById.get(raw.productId) : undefined;
        const description = (raw.description ?? p?.name ?? "").trim();
        if (!description) {
            throw new Error("description is required");
        }
        const qty = Number(raw.qty);
        const unitPrice = raw.unitPrice !== undefined
            ? Number(raw.unitPrice)
            : invoiceType === "sales"
                ? Number(p?.sell_price ?? 0)
                : Number(p?.buy_price ?? 0);
        const taxRate = Number(raw.taxRate ?? 0);
        const lineTotal = roundMoney(qty * unitPrice);
        const taxAmount = roundMoney((lineTotal * taxRate) / 100);
        const accountId = raw.accountId ??
            (invoiceType === "sales" ? p?.income_account_id : p?.expense_account_id) ??
            null;
        computed.push({
            productId: raw.productId ?? null,
            accountId,
            description,
            qty,
            unitPrice,
            taxRate,
            lineTotal,
            taxAmount,
        });
    }
    return computed;
}
export async function accountingRoutes(app) {
    app.get("/dashboard", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const now = new Date();
            const year = now.getUTCFullYear();
            const month = now.getUTCMonth() + 1;
            const monthStr = String(month).padStart(2, "0");
            const from = `${year}-${monthStr}-01`;
            const to = `${year}-${monthStr}-31`;
            const defaults = await getDefaultAccounts(client, tenantId, [
                "cash",
                "ar",
                "ap",
            ]);
            const cashId = defaults.get("cash") ?? null;
            const cashBalanceRes = cashId
                ? await client.query(`
            select
              coalesce(sum(debit), 0)::text as debit,
              coalesce(sum(credit), 0)::text as credit
            from journal_lines jl
            join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
            where jl.tenant_id = $1 and jl.account_id = $2
            `, [tenantId, cashId])
                : { rows: [{ debit: "0", credit: "0" }] };
            const cashBalance = roundMoney(Number(cashBalanceRes.rows[0]?.debit ?? 0) -
                Number(cashBalanceRes.rows[0]?.credit ?? 0));
            const overdueRes = await client.query(`
        with inv as (
          select
            i.type,
            i.id,
            i.due_date,
            i.total,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          where
            i.tenant_id = $1
            and i.status in ('issued','paid')
            and i.type in ('sales','purchase')
        ),
        open_inv as (
          select
            type,
            due_date,
            greatest(total - paid_total, 0) as outstanding
          from inv
          where (total - paid_total) > 0.00001
        )
        select
          type,
          count(*) filter (where due_date is null or due_date >= current_date) as awaiting_count,
          coalesce(sum(outstanding) filter (where due_date is null or due_date >= current_date), 0)::text as awaiting_amount,
          count(*) filter (where due_date is not null and due_date < current_date) as overdue_count,
          coalesce(sum(outstanding) filter (where due_date is not null and due_date < current_date), 0)::text as overdue_amount
        from open_inv
        group by type
        `, [tenantId]);
            const arRow = overdueRes.rows.find((r) => r.type === "sales");
            const apRow = overdueRes.rows.find((r) => r.type === "purchase");
            const apAgingRes = await client.query(`
        with inv as (
          select
            i.id,
            i.due_date,
            i.total,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          where
            i.tenant_id = $1
            and i.type = 'purchase'
            and i.status in ('issued','paid')
        ),
        open_inv as (
          select
            due_date,
            greatest(total - paid_total, 0) as outstanding
          from inv
          where (total - paid_total) > 0.00001
        )
        select
          case
            when due_date is null then '< 1 bulan'
            when current_date - due_date <= 30 then '< 1 bulan'
            when current_date - due_date <= 60 then '1 bulan'
            when current_date - due_date <= 90 then '2 bulan'
            when current_date - due_date <= 120 then '3 bulan'
            else 'Lebih'
          end as bucket,
          coalesce(sum(outstanding), 0)::text as amount
        from open_inv
        group by 1
        `, [tenantId]);
            const bucketOrder = new Map([
                ["< 1 bulan", 0],
                ["1 bulan", 1],
                ["2 bulan", 2],
                ["3 bulan", 3],
                ["Lebih", 4],
            ]);
            const bucketAmounts = ["< 1 bulan", "1 bulan", "2 bulan", "3 bulan", "Lebih"].map((b) => {
                const row = apAgingRes.rows.find((r) => r.bucket === b);
                return roundMoney(Number(row?.amount ?? 0));
            });
            const expenseMonthRes = await client.query(`
        select
          a.code,
          a.name,
          coalesce(sum(jl.debit - jl.credit), 0) as amount
        from chart_accounts a
        join journal_lines jl on jl.account_id = a.id and jl.tenant_id = a.tenant_id
        join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
        where
          a.tenant_id = $1
          and a.type = 'expense'
          and je.entry_date >= (date_trunc('month', current_date) - interval '1 month')::date
          and je.entry_date < (date_trunc('month', current_date))::date
        group by a.code, a.name
        order by amount desc
        limit 5
        `, [tenantId]);
            const salesMonthRes = await client.query(`
        select
          count(*)::int as count,
          coalesce(sum(total), 0)::text as total
        from invoices
        where
          tenant_id = $1
          and type = 'sales'
          and status <> 'cancelled'
          and issue_date >= (date_trunc('month', current_date))::date
          and issue_date < (date_trunc('month', current_date) + interval '1 month')::date
        `, [tenantId]);
            const labels = ["Des", "Jan", "Feb", "Mar", "Apr", "Mei"];
            const zeros = [0, 0, 0, 0, 0, 0];
            return {
                range: { from, to },
                cash: {
                    labels,
                    series: zeros,
                    balance: cashBalance,
                },
                bank: {
                    labels,
                    series: zeros,
                    balance: 0,
                },
                apAging: {
                    awaitingCount: apRow?.awaiting_count ?? 0,
                    awaitingAmount: roundMoney(Number(apRow?.awaiting_amount ?? 0)),
                    overdueCount: apRow?.overdue_count ?? 0,
                    overdueAmount: roundMoney(Number(apRow?.overdue_amount ?? 0)),
                    buckets: ["< 1 bulan", "1 bulan", "2 bulan", "3 bulan", "Lebih"],
                    amounts: bucketAmounts,
                },
                expenseLastMonth: {
                    labels: expenseMonthRes.rows.map((r) => String(r.name)),
                    amounts: expenseMonthRes.rows.map((r) => roundMoney(Number(r.amount ?? 0))),
                },
                cashFlow: {
                    labels,
                    in: zeros,
                    out: zeros,
                    net: zeros,
                },
                pl: {
                    labels,
                    gross: zeros,
                    net: zeros,
                },
                sales: {
                    labels,
                    values: zeros,
                    count: salesMonthRes.rows[0]?.count ?? 0,
                    total: roundMoney(Number(salesMonthRes.rows[0]?.total ?? 0)),
                },
                arap: {
                    labels,
                    ar: zeros,
                    ap: zeros,
                    arTotal: roundMoney(Number(arRow?.awaiting_amount ?? 0) + Number(arRow?.overdue_amount ?? 0)),
                    apTotal: roundMoney(Number(apRow?.awaiting_amount ?? 0) + Number(apRow?.overdue_amount ?? 0)),
                },
            };
        });
    });
    app.get("/sales/invoices", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = SalesInvoicesQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["i.tenant_id = $1", "i.type = 'sales'"];
            if (query.from) {
                values.push(query.from);
                where.push(`i.issue_date >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`i.issue_date <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(i.invoice_no ilike $${p} or c.name ilike $${p})`);
            }
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const tabWhere = [];
            if (tab === "draft")
                tabWhere.push(`status = 'draft'`);
            if (tab === "cancelled")
                tabWhere.push(`status = 'cancelled'`);
            if (tab === "paid")
                tabWhere.push(`payment_status = 'paid' and status <> 'cancelled'`);
            if (tab === "unpaid")
                tabWhere.push(`payment_status = 'unpaid' and status <> 'cancelled'`);
            if (tab === "partial")
                tabWhere.push(`payment_status = 'partial' and status <> 'cancelled'`);
            if (tab === "overdue")
                tabWhere.push(`is_overdue = true and status <> 'cancelled'`);
            const baseWhereSql = where.join(" and ");
            const tabWhereSql = tabWhere.length > 0 ? `and ${tabWhere.join(" and ")}` : "";
            const itemsRes = await client.query(`
        with inv as (
          select
            i.id,
            i.invoice_no,
            i.issue_date,
            i.due_date,
            i.status,
            i.total,
            i.created_at,
            c.name as customer_name,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          join contacts c on c.id = i.contact_id
          where ${baseWhereSql}
        )
        select
          inv.id,
          inv.invoice_no as "invoiceNo",
          inv.issue_date as "issueDate",
          inv.due_date as "dueDate",
          inv.status,
          inv.total,
          inv.customer_name as "customerName",
          inv.paid_total as "paidTotal",
          greatest(inv.total - inv.paid_total, 0) as "outstanding",
          case
            when greatest(inv.total - inv.paid_total, 0) = 0 then 'paid'
            when inv.paid_total = 0 then 'unpaid'
            else 'partial'
          end as payment_status,
          case
            when inv.due_date is not null and inv.due_date < current_date and greatest(inv.total - inv.paid_total, 0) > 0 then true
            else false
          end as is_overdue
        from inv
        where 1=1
        ${tabWhereSql}
        order by inv.issue_date desc, inv.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        with inv as (
          select
            i.id,
            i.status,
            i.total,
            i.due_date,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          join contacts c on c.id = i.contact_id
          where ${baseWhereSql}
        ),
        inv2 as (
          select
            inv.*,
            greatest(inv.total - inv.paid_total, 0) as outstanding,
            case
              when greatest(inv.total - inv.paid_total, 0) = 0 then 'paid'
              when inv.paid_total = 0 then 'unpaid'
              else 'partial'
            end as payment_status,
            case
              when inv.due_date is not null and inv.due_date < current_date and greatest(inv.total - inv.paid_total, 0) > 0 then true
              else false
            end as is_overdue
          from inv
        )
        select
          count(*)::int as total_count,
          coalesce(sum(total), 0) as total_amount,
          coalesce(sum(outstanding), 0) as outstanding_amount
        from inv2
        where 1=1
        ${tabWhereSql}
        `, values.slice(0, values.length - 2));
            const totals = totalRes.rows[0] ?? {
                total_count: 0,
                total_amount: 0,
                outstanding_amount: 0,
            };
            const totalCount = Number(totals.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const mapped = itemsRes.rows.map((r) => {
                const paymentStatus = String(r.payment_status);
                let statusLabel = "Lainnya";
                if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                else if (paymentStatus === "paid")
                    statusLabel = "Lunas";
                else if (paymentStatus === "unpaid")
                    statusLabel = "Belum Dibayar";
                else if (paymentStatus === "partial")
                    statusLabel = "Dibayar Sebagian";
                return {
                    id: r.id,
                    invoiceNo: r.invoiceNo,
                    customerName: r.customerName,
                    issueDate: r.issueDate,
                    dueDate: r.dueDate,
                    status: r.status,
                    statusLabel,
                    paidTotal: roundMoney(Number(r.paidTotal ?? 0)),
                    outstanding: roundMoney(Number(r.outstanding ?? 0)),
                    total: roundMoney(Number(r.total ?? 0)),
                    isOverdue: Boolean(r.is_overdue),
                };
            });
            return {
                page,
                pageSize,
                totalCount,
                totalPages,
                totals: {
                    total: roundMoney(Number(totals.total_amount ?? 0)),
                    outstanding: roundMoney(Number(totals.outstanding_amount ?? 0)),
                },
                items: mapped,
            };
        });
    });
    app.get("/sales/shipments", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = SalesShipmentsQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["s.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`coalesce(s.ship_date, s.created_at::date) >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`coalesce(s.ship_date, s.created_at::date) <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(s.shipment_no ilike $${p} or c.name ilike $${p})`);
            }
            const tabWhere = [];
            if (tab !== "all")
                tabWhere.push(`s.status = '${tab}'`);
            const whereSql = where.concat(tabWhere).join(" and ");
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const itemsRes = await client.query(`
        select
          s.id,
          s.shipment_no as "shipmentNo",
          c.name as "customerName",
          i.invoice_no as "referenceInvoiceNo",
          s.status,
          s.ship_date as "shipDate",
          s.created_at as "createdAt"
        from sales_shipments s
        join contacts c on c.id = s.contact_id
        left join invoices i on i.id = s.reference_invoice_id
        where ${whereSql}
        order by coalesce(s.ship_date, s.created_at::date) desc, s.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        select count(*)::int as total_count
        from sales_shipments s
        join contacts c on c.id = s.contact_id
        where ${whereSql}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(totalRes.rows[0]?.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const mapped = itemsRes.rows.map((r) => {
                let statusLabel = "Lainnya";
                if (r.status === "open")
                    statusLabel = "Open";
                else if (r.status === "completed")
                    statusLabel = "Selesai";
                else if (r.status === "shipped")
                    statusLabel = "Terkirim";
                else if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                return {
                    id: r.id,
                    shipmentNo: r.shipmentNo,
                    customerName: r.customerName,
                    reference: r.referenceInvoiceNo ?? null,
                    status: r.status,
                    statusLabel,
                    shipDate: r.shipDate,
                    createdAt: r.createdAt,
                };
            });
            return { page, pageSize, totalCount, totalPages, items: mapped };
        });
    });
    app.get("/sales/shipments/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const shipmentId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          s.id,
          s.shipment_no as "shipmentNo",
          c.name as "customerName",
          i.invoice_no as "referenceInvoiceNo",
          s.status,
          s.ship_date as "shipDate",
          s.created_at as "createdAt"
        from sales_shipments s
        join contacts c on c.id = s.contact_id
        left join invoices i on i.id = s.reference_invoice_id
        where s.tenant_id = $1 and s.id = $2
        `, [tenantId, shipmentId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("shipment not found");
            return row;
        });
    });
    app.delete("/sales/shipments/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const shipmentId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update sales_shipments
        set status = 'cancelled'
        where tenant_id = $1 and id = $2 and status <> 'cancelled'
        returning id
        `, [tenantId, shipmentId]);
            if (!res.rows[0]) {
                const exist = await client.query(`select 1 from sales_shipments where tenant_id = $1 and id = $2`, [
                    tenantId,
                    shipmentId,
                ]);
                if (!exist.rows[0])
                    throw app.httpErrors.notFound("shipment not found");
            }
            return { ok: true };
        });
    });
    app.get("/purchase/orders/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const orderId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          o.id,
          o.order_no as "orderNo",
          c.name as "vendorName",
          o.reference as "reference",
          o.due_date as "dueDate",
          o.status,
          o.total,
          o.created_at as "createdAt"
        from purchase_orders o
        join contacts c on c.id = o.contact_id
        where o.tenant_id = $1 and o.id = $2
        `, [tenantId, orderId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("purchase order not found");
            return row;
        });
    });
    app.delete("/purchase/orders/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const orderId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const st = await client.query(`select status from purchase_orders where tenant_id = $1 and id = $2`, [tenantId, orderId]);
            const row = st.rows[0];
            if (!row)
                throw app.httpErrors.notFound("purchase order not found");
            if (row.status === "completed")
                throw app.httpErrors.badRequest("order already completed");
            await client.query(`
        update purchase_orders
        set status = 'cancelled'
        where tenant_id = $1 and id = $2
        `, [tenantId, orderId]);
            return { ok: true };
        });
    });
    app.get("/purchase/quotes/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const quoteId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          q.id,
          q.quote_no as "quoteNo",
          c.name as "vendorName",
          q.reference as "reference",
          q.valid_until as "validUntil",
          q.status,
          q.total,
          q.created_at as "createdAt"
        from purchase_quotes q
        join contacts c on c.id = q.contact_id
        where q.tenant_id = $1 and q.id = $2
        `, [tenantId, quoteId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("purchase quote not found");
            return row;
        });
    });
    app.delete("/purchase/quotes/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const quoteId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const st = await client.query(`select status from purchase_quotes where tenant_id = $1 and id = $2`, [tenantId, quoteId]);
            const row = st.rows[0];
            if (!row)
                throw app.httpErrors.notFound("purchase quote not found");
            if (row.status === "completed")
                throw app.httpErrors.badRequest("quote already completed");
            await client.query(`
        update purchase_quotes
        set status = 'cancelled'
        where tenant_id = $1 and id = $2
        `, [tenantId, quoteId]);
            return { ok: true };
        });
    });
    app.get("/sales/orders", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = SalesOrdersQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["o.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`coalesce(o.due_date, o.created_at::date) >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`coalesce(o.due_date, o.created_at::date) <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(o.order_no ilike $${p} or c.name ilike $${p})`);
            }
            const tabWhere = [];
            if (tab !== "all")
                tabWhere.push(`o.status = '${tab}'`);
            const whereSql = where.concat(tabWhere).join(" and ");
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const itemsRes = await client.query(`
        select
          o.id,
          o.order_no as "orderNo",
          c.name as "customerName",
          o.reference as "reference",
          o.due_date as "dueDate",
          o.status,
          o.down_payment as "downPayment",
          o.total,
          o.created_at as "createdAt"
        from sales_orders o
        join contacts c on c.id = o.contact_id
        where ${whereSql}
        order by coalesce(o.due_date, o.created_at::date) desc, o.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        select
          count(*)::int as total_count,
          coalesce(sum(o.total), 0) as total_amount
        from sales_orders o
        join contacts c on c.id = o.contact_id
        where ${whereSql}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(totalRes.rows[0]?.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const totalAmount = roundMoney(Number(totalRes.rows[0]?.total_amount ?? 0));
            const mapped = itemsRes.rows.map((r) => {
                let statusLabel = "Lainnya";
                if (r.status === "open")
                    statusLabel = "Open";
                else if (r.status === "partially_shipped")
                    statusLabel = "Dikirim Sebagian";
                else if (r.status === "completed")
                    statusLabel = "Selesai";
                else if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                return {
                    id: r.id,
                    orderNo: r.orderNo,
                    customerName: r.customerName,
                    reference: r.reference ?? null,
                    dueDate: r.dueDate,
                    status: r.status,
                    statusLabel,
                    downPayment: roundMoney(Number(r.downPayment ?? 0)),
                    total: roundMoney(Number(r.total ?? 0)),
                };
            });
            return { page, pageSize, totalCount, totalPages, totals: { total: totalAmount }, items: mapped };
        });
    });
    app.post("/sales/orders", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateSalesOrderBody.parse(req.body);
        const computedTotal = roundMoney(body.items.reduce((sum, it) => {
            const disc = Math.max(0, Math.min(100, Number(it.discountPct ?? 0)));
            const line = Number(it.qty) * Number(it.unitPrice) * (1 - disc / 100);
            return sum + line;
        }, 0));
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          insert into sales_orders (
            tenant_id,
            order_no,
            contact_id,
            reference,
            due_date,
            status,
            down_payment,
            total
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8)
          returning
            id,
            order_no as "orderNo",
            contact_id as "contactId",
            reference,
            due_date as "dueDate",
            status,
            down_payment as "downPayment",
            total,
            created_at as "createdAt"
          `, [
                    tenantId,
                    body.orderNo.trim(),
                    body.contactId,
                    body.reference?.trim() ?? null,
                    body.dueDate ?? null,
                    body.status ?? "open",
                    body.downPayment ?? 0,
                    computedTotal,
                ]);
                return res.rows[0];
            }
            catch (err) {
                throw app.httpErrors.badRequest(err?.message ?? "invalid sales order");
            }
        });
    });
    app.get("/sales/orders/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const orderId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          o.id,
          o.order_no as "orderNo",
          c.name as "customerName",
          o.reference as "reference",
          o.due_date as "dueDate",
          o.status,
          o.down_payment as "downPayment",
          o.total,
          o.created_at as "createdAt"
        from sales_orders o
        join contacts c on c.id = o.contact_id
        where o.tenant_id = $1 and o.id = $2
        `, [tenantId, orderId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("sales order not found");
            return row;
        });
    });
    app.delete("/sales/orders/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const orderId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const st = await client.query(`select status from sales_orders where tenant_id = $1 and id = $2`, [tenantId, orderId]);
            const row = st.rows[0];
            if (!row)
                throw app.httpErrors.notFound("sales order not found");
            if (row.status === "completed")
                throw app.httpErrors.badRequest("order already completed");
            await client.query(`
        update sales_orders
        set status = 'cancelled'
        where tenant_id = $1 and id = $2
        `, [tenantId, orderId]);
            return { ok: true };
        });
    });
    app.get("/sales/quotes", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = SalesQuotesQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["q.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`coalesce(q.valid_until, q.created_at::date) >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`coalesce(q.valid_until, q.created_at::date) <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(q.quote_no ilike $${p} or c.name ilike $${p})`);
            }
            const tabWhere = [];
            if (tab !== "all")
                tabWhere.push(`q.status = '${tab}'`);
            const whereSql = where.concat(tabWhere).join(" and ");
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const itemsRes = await client.query(`
        select
          q.id,
          q.quote_no as "quoteNo",
          c.name as "customerName",
          q.reference as "reference",
          q.valid_until as "validUntil",
          q.status,
          q.total,
          q.created_at as "createdAt"
        from sales_quotes q
        join contacts c on c.id = q.contact_id
        where ${whereSql}
        order by coalesce(q.valid_until, q.created_at::date) desc, q.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        select
          count(*)::int as total_count,
          coalesce(sum(q.total), 0) as total_amount
        from sales_quotes q
        join contacts c on c.id = q.contact_id
        where ${whereSql}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(totalRes.rows[0]?.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const totalAmount = roundMoney(Number(totalRes.rows[0]?.total_amount ?? 0));
            const mapped = itemsRes.rows.map((r) => {
                let statusLabel = "Lainnya";
                if (r.status === "draft")
                    statusLabel = "Draft";
                else if (r.status === "sent")
                    statusLabel = "Terkirim";
                else if (r.status === "rejected")
                    statusLabel = "Ditolak Pelanggan";
                else if (r.status === "accepted")
                    statusLabel = "Disetujui Pelanggan";
                else if (r.status === "completed")
                    statusLabel = "Selesai";
                else if (r.status === "partially_ordered")
                    statusLabel = "Dipesan Sebagian";
                else if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                return {
                    id: r.id,
                    quoteNo: r.quoteNo,
                    customerName: r.customerName,
                    reference: r.reference ?? null,
                    validUntil: r.validUntil,
                    status: r.status,
                    statusLabel,
                    total: roundMoney(Number(r.total ?? 0)),
                };
            });
            return { page, pageSize, totalCount, totalPages, totals: { total: totalAmount }, items: mapped };
        });
    });
    app.post("/sales/quotes", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateSalesQuoteBody.parse(req.body);
        const computedTotal = roundMoney(body.items.reduce((sum, it) => {
            const disc = Math.max(0, Math.min(100, Number(it.discountPct ?? 0)));
            const line = Number(it.qty) * Number(it.unitPrice) * (1 - disc / 100);
            return sum + line;
        }, 0));
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          insert into sales_quotes (
            tenant_id,
            quote_no,
            contact_id,
            reference,
            valid_until,
            status,
            total
          )
          values ($1,$2,$3,$4,$5,$6,$7)
          returning
            id,
            quote_no as "quoteNo",
            contact_id as "contactId",
            reference,
            valid_until as "validUntil",
            status,
            total,
            created_at as "createdAt"
          `, [
                    tenantId,
                    body.quoteNo.trim(),
                    body.contactId,
                    body.reference?.trim() ?? null,
                    body.validUntil ?? null,
                    body.status ?? "draft",
                    computedTotal,
                ]);
                return res.rows[0];
            }
            catch (err) {
                throw app.httpErrors.badRequest(err?.message ?? "invalid sales quote");
            }
        });
    });
    app.get("/sales/quotes/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const quoteId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          q.id,
          q.quote_no as "quoteNo",
          c.name as "customerName",
          q.reference as "reference",
          q.valid_until as "validUntil",
          q.status,
          q.total,
          q.created_at as "createdAt"
        from sales_quotes q
        join contacts c on c.id = q.contact_id
        where q.tenant_id = $1 and q.id = $2
        `, [tenantId, quoteId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("sales quote not found");
            return row;
        });
    });
    app.delete("/sales/quotes/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const quoteId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const st = await client.query(`select status from sales_quotes where tenant_id = $1 and id = $2`, [tenantId, quoteId]);
            const row = st.rows[0];
            if (!row)
                throw app.httpErrors.notFound("sales quote not found");
            if (row.status === "completed")
                throw app.httpErrors.badRequest("quote already completed");
            await client.query(`
        update sales_quotes
        set status = 'cancelled'
        where tenant_id = $1 and id = $2
        `, [tenantId, quoteId]);
            return { ok: true };
        });
    });
    app.get("/sales/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            mode: z.enum(["month", "year"]).optional(),
        })
            .parse(req.query);
        const mode = query.mode ?? "month";
        const now = new Date();
        const ym = (d) => {
            const y = d.getUTCFullYear();
            const m = String(d.getUTCMonth() + 1).padStart(2, "0");
            return `${y}-${m}`;
        };
        const monthStart = (year, monthIndex0) => new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0));
        const labelsId = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
        let buckets = [];
        let rangeStart;
        let rangeEndExclusive;
        if (mode === "year") {
            const year = now.getUTCFullYear();
            rangeStart = monthStart(year, 0);
            rangeEndExclusive = monthStart(year + 1, 0);
            for (let i = 0; i < 12; i++) {
                const s = monthStart(year, i);
                const e = monthStart(year, i + 1);
                buckets.push({ key: ym(s), label: labelsId[i], start: s, end: e });
            }
        }
        else {
            const year = now.getUTCFullYear();
            const month = now.getUTCMonth();
            const startMonth = monthStart(year, month - 5);
            rangeStart = startMonth;
            rangeEndExclusive = monthStart(year, month + 1);
            for (let i = 0; i < 6; i++) {
                const s = monthStart(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i);
                const e = monthStart(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i + 1);
                buckets.push({
                    key: ym(s),
                    label: labelsId[s.getUTCMonth()],
                    start: s,
                    end: e,
                });
            }
        }
        const from = `${rangeStart.getUTCFullYear()}-${String(rangeStart.getUTCMonth() + 1).padStart(2, "0")}-01`;
        const to = `${rangeEndExclusive.getUTCFullYear()}-${String(rangeEndExclusive.getUTCMonth() + 1).padStart(2, "0")}-01`;
        return withTenantClient(tenantId, async (client) => {
            const kpiRes = await client.query(`
        with inv as (
          select
            i.id,
            i.status,
            i.due_date,
            i.total,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          where
            i.tenant_id = $1
            and i.type = 'sales'
            and i.status <> 'cancelled'
            and i.issue_date >= $2::date
            and i.issue_date < $3::date
        ),
        open_inv as (
          select
            id,
            status,
            due_date,
            total,
            paid_total,
            greatest(total - paid_total, 0) as outstanding
          from inv
        )
        select
          count(*)::int as sales_count,
          coalesce(sum(total), 0)::text as sales_total,
          coalesce(sum(paid_total), 0)::text as paid_total,
          (
            select count(*)::int
            from payments p
            join invoices i on i.id = p.invoice_id and i.tenant_id = p.tenant_id
            where
              p.tenant_id = $1
              and i.type = 'sales'
              and i.status <> 'cancelled'
              and i.issue_date >= $2::date
              and i.issue_date < $3::date
          ) as payment_count,
          coalesce(sum(outstanding) filter (where outstanding > 0 and (due_date is null or due_date >= current_date)), 0)::text as awaiting_total,
          count(*) filter (where outstanding > 0 and (due_date is null or due_date >= current_date))::int as awaiting_count,
          coalesce(sum(outstanding) filter (where outstanding > 0 and due_date is not null and due_date < current_date), 0)::text as overdue_total,
          count(*) filter (where outstanding > 0 and due_date is not null and due_date < current_date)::int as overdue_count
        from open_inv
        `, [tenantId, from, to]);
            const k = kpiRes.rows[0] ?? {
                sales_count: 0,
                sales_total: "0",
                paid_total: "0",
                payment_count: 0,
                awaiting_total: "0",
                awaiting_count: 0,
                overdue_total: "0",
                overdue_count: 0,
            };
            const salesTotal = roundMoney(Number(k.sales_total ?? 0));
            const paidTotal = roundMoney(Number(k.paid_total ?? 0));
            const paidRatio = salesTotal > 0 ? Math.max(0, Math.min(1, paidTotal / salesTotal)) : 0;
            const salesSeriesRes = await client.query(`
        select to_char(date_trunc('month', issue_date), 'YYYY-MM') as ym, coalesce(sum(total),0)::text as total
        from invoices
        where
          tenant_id = $1
          and type = 'sales'
          and status <> 'cancelled'
          and issue_date >= $2::date
          and issue_date < $3::date
        group by 1
        order by 1 asc
        `, [tenantId, from, to]);
            const salesByYm = new Map(salesSeriesRes.rows.map((r) => [r.ym, roundMoney(Number(r.total ?? 0))]));
            const paymentsSeriesRes = await client.query(`
        select to_char(date_trunc('month', p.paid_at), 'YYYY-MM') as ym, coalesce(sum(p.amount),0)::text as total
        from payments p
        join invoices i on i.id = p.invoice_id and i.tenant_id = p.tenant_id
        where
          p.tenant_id = $1
          and i.type = 'sales'
          and i.status <> 'cancelled'
          and p.paid_at >= $2::date
          and p.paid_at < $3::date
        group by 1
        order by 1 asc
        `, [tenantId, from, to]);
            const payByYm = new Map(paymentsSeriesRes.rows.map((r) => [r.ym, roundMoney(Number(r.total ?? 0))]));
            const salesByProductRes = await client.query(`
        select
          coalesce(p.name, it.description, 'Item') as name,
          coalesce(sum(it.line_total), 0)::text as amount
        from invoice_items it
        join invoices i on i.id = it.invoice_id and i.tenant_id = it.tenant_id
        left join products p on p.id = it.product_id
        where
          it.tenant_id = $1
          and i.type = 'sales'
          and i.status <> 'cancelled'
          and i.issue_date >= $2::date
          and i.issue_date < $3::date
        group by 1
        order by sum(it.line_total) desc
        limit 6
        `, [tenantId, from, to]);
            const salesByCustomerRes = await client.query(`
        select
          c.name as name,
          coalesce(sum(i.total), 0)::text as amount
        from invoices i
        join contacts c on c.id = i.contact_id
        where
          i.tenant_id = $1
          and i.type = 'sales'
          and i.status <> 'cancelled'
          and i.issue_date >= $2::date
          and i.issue_date < $3::date
        group by c.name
        order by sum(i.total) desc
        limit 6
        `, [tenantId, from, to]);
            const statusCountsRes = await client.query(`
        select status, count(*)::int as c
        from invoices
        where
          tenant_id = $1
          and type = 'sales'
          and status <> 'cancelled'
          and issue_date >= $2::date
          and issue_date < $3::date
        group by status
        `, [tenantId, from, to]);
            const statusCounts = new Map(statusCountsRes.rows.map((r) => [r.status, r.c]));
            const quotesCountRes = await client.query(`
        select count(*)::int as c
        from sales_quotes
        where
          tenant_id = $1
          and status not in ('cancelled','rejected','completed')
          and created_at >= $2::date
          and created_at < $3::date
        `, [tenantId, from, to]);
            const ordersCountRes = await client.query(`
        select count(*)::int as c
        from sales_orders
        where
          tenant_id = $1
          and status in ('open','partially_shipped')
          and created_at >= $2::date
          and created_at < $3::date
        `, [tenantId, from, to]);
            const shipmentsCountRes = await client.query(`
        select count(*)::int as c
        from sales_shipments
        where
          tenant_id = $1
          and status = 'open'
          and created_at >= $2::date
          and created_at < $3::date
        `, [tenantId, from, to]);
            return {
                mode,
                range: { from, to },
                kpi: {
                    salesTotal,
                    salesCount: k.sales_count ?? 0,
                    paymentReceived: paidTotal,
                    paymentCount: k.payment_count ?? 0,
                    awaitingTotal: roundMoney(Number(k.awaiting_total ?? 0)),
                    awaitingCount: k.awaiting_count ?? 0,
                    overdueTotal: roundMoney(Number(k.overdue_total ?? 0)),
                    overdueCount: k.overdue_count ?? 0,
                    paidRatio,
                },
                series: {
                    labels: buckets.map((b) => b.label),
                    sales: buckets.map((b) => salesByYm.get(b.key) ?? 0),
                    payments: buckets.map((b) => payByYm.get(b.key) ?? 0),
                },
                donuts: {
                    byProduct: {
                        labels: salesByProductRes.rows.map((r) => String(r.name)),
                        amounts: salesByProductRes.rows.map((r) => roundMoney(Number(r.amount ?? 0))),
                    },
                    byCustomer: {
                        labels: salesByCustomerRes.rows.map((r) => String(r.name)),
                        amounts: salesByCustomerRes.rows.map((r) => roundMoney(Number(r.amount ?? 0))),
                    },
                },
                pipeline: {
                    penawaran: quotesCountRes.rows[0]?.c ?? 0,
                    pemesanan: ordersCountRes.rows[0]?.c ?? 0,
                    pengiriman: shipmentsCountRes.rows[0]?.c ?? 0,
                    tagihan: (statusCounts.get("issued") ?? 0) + (statusCounts.get("paid") ?? 0),
                },
            };
        });
    });
    app.get("/purchase/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            mode: z.enum(["month", "year"]).optional(),
        })
            .parse(req.query);
        const mode = query.mode ?? "month";
        const now = new Date();
        const ym = (d) => {
            const y = d.getUTCFullYear();
            const m = String(d.getUTCMonth() + 1).padStart(2, "0");
            return `${y}-${m}`;
        };
        const monthStart = (year, monthIndex0) => new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0));
        const labelsId = [
            "Jan",
            "Feb",
            "Mar",
            "Apr",
            "Mei",
            "Jun",
            "Jul",
            "Agu",
            "Sep",
            "Okt",
            "Nov",
            "Des",
        ];
        let buckets = [];
        let rangeStart;
        let rangeEndExclusive;
        if (mode === "year") {
            const year = now.getUTCFullYear();
            rangeStart = monthStart(year, 0);
            rangeEndExclusive = monthStart(year + 1, 0);
            for (let i = 0; i < 12; i++) {
                const s = monthStart(year, i);
                const e = monthStart(year, i + 1);
                buckets.push({ key: ym(s), label: labelsId[i], start: s, end: e });
            }
        }
        else {
            const year = now.getUTCFullYear();
            const month = now.getUTCMonth();
            const startMonth = monthStart(year, month - 5);
            rangeStart = startMonth;
            rangeEndExclusive = monthStart(year, month + 1);
            for (let i = 0; i < 6; i++) {
                const s = monthStart(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i);
                const e = monthStart(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i + 1);
                buckets.push({ key: ym(s), label: labelsId[s.getUTCMonth()], start: s, end: e });
            }
        }
        const from = `${rangeStart.getUTCFullYear()}-${String(rangeStart.getUTCMonth() + 1).padStart(2, "0")}-01`;
        const to = `${rangeEndExclusive.getUTCFullYear()}-${String(rangeEndExclusive.getUTCMonth() + 1).padStart(2, "0")}-01`;
        return withTenantClient(tenantId, async (client) => {
            const kpiRes = await client.query(`
        with inv as (
          select
            i.id,
            i.status,
            i.due_date,
            i.total,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          where
            i.tenant_id = $1
            and i.type = 'purchase'
            and i.status <> 'cancelled'
            and i.issue_date >= $2::date
            and i.issue_date < $3::date
        ),
        open_inv as (
          select
            id,
            status,
            due_date,
            total,
            paid_total,
            greatest(total - paid_total, 0) as outstanding
          from inv
        )
        select
          count(*)::int as purchase_count,
          coalesce(sum(total), 0)::text as purchase_total,
          coalesce(sum(paid_total), 0)::text as paid_total,
          (
            select count(*)::int
            from payments p
            join invoices i on i.id = p.invoice_id and i.tenant_id = p.tenant_id
            where
              p.tenant_id = $1
              and i.type = 'purchase'
              and i.status <> 'cancelled'
              and p.paid_at >= $2::date
              and p.paid_at < $3::date
          ) as payment_count,
          coalesce(sum(outstanding) filter (where outstanding > 0 and (due_date is null or due_date >= current_date)), 0)::text as awaiting_total,
          count(*) filter (where outstanding > 0 and (due_date is null or due_date >= current_date))::int as awaiting_count,
          coalesce(sum(outstanding) filter (where outstanding > 0 and due_date is not null and due_date < current_date), 0)::text as overdue_total,
          count(*) filter (where outstanding > 0 and due_date is not null and due_date < current_date)::int as overdue_count
        from open_inv
        `, [tenantId, from, to]);
            const k = kpiRes.rows[0] ?? {
                purchase_count: 0,
                purchase_total: "0",
                paid_total: "0",
                payment_count: 0,
                awaiting_total: "0",
                awaiting_count: 0,
                overdue_total: "0",
                overdue_count: 0,
            };
            const purchaseTotal = roundMoney(Number(k.purchase_total ?? 0));
            const paidTotal = roundMoney(Number(k.paid_total ?? 0));
            const paidRatio = purchaseTotal > 0 ? Math.max(0, Math.min(1, paidTotal / purchaseTotal)) : 0;
            const purchaseSeriesRes = await client.query(`
        select to_char(date_trunc('month', issue_date), 'YYYY-MM') as ym, coalesce(sum(total),0)::text as total
        from invoices
        where
          tenant_id = $1
          and type = 'purchase'
          and status <> 'cancelled'
          and issue_date >= $2::date
          and issue_date < $3::date
        group by 1
        order by 1 asc
        `, [tenantId, from, to]);
            const purchasesByYm = new Map(purchaseSeriesRes.rows.map((r) => [r.ym, roundMoney(Number(r.total ?? 0))]));
            const paymentsSeriesRes = await client.query(`
        select to_char(date_trunc('month', p.paid_at), 'YYYY-MM') as ym, coalesce(sum(p.amount),0)::text as total
        from payments p
        join invoices i on i.id = p.invoice_id and i.tenant_id = p.tenant_id
        where
          p.tenant_id = $1
          and i.type = 'purchase'
          and i.status <> 'cancelled'
          and p.paid_at >= $2::date
          and p.paid_at < $3::date
        group by 1
        order by 1 asc
        `, [tenantId, from, to]);
            const payByYm = new Map(paymentsSeriesRes.rows.map((r) => [r.ym, roundMoney(Number(r.total ?? 0))]));
            const byProductRes = await client.query(`
        select
          coalesce(p.name, it.description, 'Item') as name,
          coalesce(sum(it.line_total), 0)::text as amount
        from invoice_items it
        join invoices i on i.id = it.invoice_id and i.tenant_id = it.tenant_id
        left join products p on p.id = it.product_id
        where
          it.tenant_id = $1
          and i.type = 'purchase'
          and i.status <> 'cancelled'
          and i.issue_date >= $2::date
          and i.issue_date < $3::date
        group by 1
        order by sum(it.line_total) desc
        limit 6
        `, [tenantId, from, to]);
            const byVendorRes = await client.query(`
        select
          c.name as name,
          coalesce(sum(i.total), 0)::text as amount
        from invoices i
        join contacts c on c.id = i.contact_id
        where
          i.tenant_id = $1
          and i.type = 'purchase'
          and i.status <> 'cancelled'
          and i.issue_date >= $2::date
          and i.issue_date < $3::date
        group by c.name
        order by sum(i.total) desc
        limit 6
        `, [tenantId, from, to]);
            const statusCountsRes = await client.query(`
        select status, count(*)::int as c
        from invoices
        where
          tenant_id = $1
          and type = 'purchase'
          and status <> 'cancelled'
          and issue_date >= $2::date
          and issue_date < $3::date
        group by status
        `, [tenantId, from, to]);
            const statusCounts = new Map(statusCountsRes.rows.map((r) => [r.status, r.c]));
            return {
                mode,
                range: { from, to },
                kpi: {
                    purchaseTotal,
                    purchaseCount: k.purchase_count ?? 0,
                    paymentSent: paidTotal,
                    paymentCount: k.payment_count ?? 0,
                    awaitingTotal: roundMoney(Number(k.awaiting_total ?? 0)),
                    awaitingCount: k.awaiting_count ?? 0,
                    overdueTotal: roundMoney(Number(k.overdue_total ?? 0)),
                    overdueCount: k.overdue_count ?? 0,
                    paidRatio,
                },
                series: {
                    labels: buckets.map((b) => b.label),
                    purchases: buckets.map((b) => purchasesByYm.get(b.key) ?? 0),
                    payments: buckets.map((b) => payByYm.get(b.key) ?? 0),
                    orders: buckets.map(() => 0),
                },
                donuts: {
                    byProduct: {
                        labels: byProductRes.rows.map((r) => String(r.name)),
                        amounts: byProductRes.rows.map((r) => roundMoney(Number(r.amount ?? 0))),
                    },
                    byVendor: {
                        labels: byVendorRes.rows.map((r) => String(r.name)),
                        amounts: byVendorRes.rows.map((r) => roundMoney(Number(r.amount ?? 0))),
                    },
                },
                pipeline: {
                    penawaran: 0,
                    pesanan: 0,
                    pengiriman: 0,
                    tagihan: (statusCounts.get("issued") ?? 0) + (statusCounts.get("paid") ?? 0),
                },
            };
        });
    });
    app.get("/purchase/invoices", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PurchaseInvoicesQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["i.tenant_id = $1", "i.type = 'purchase'"];
            if (query.from) {
                values.push(query.from);
                where.push(`i.issue_date >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`i.issue_date <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(i.invoice_no ilike $${p} or c.name ilike $${p})`);
            }
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const tabWhere = [];
            if (tab === "draft")
                tabWhere.push(`status = 'draft'`);
            if (tab === "cancelled")
                tabWhere.push(`status = 'cancelled'`);
            if (tab === "paid")
                tabWhere.push(`payment_status = 'paid' and status <> 'cancelled'`);
            if (tab === "unpaid")
                tabWhere.push(`payment_status = 'unpaid' and status <> 'cancelled'`);
            if (tab === "partial")
                tabWhere.push(`payment_status = 'partial' and status <> 'cancelled'`);
            if (tab === "overdue")
                tabWhere.push(`is_overdue = true and status <> 'cancelled'`);
            const baseWhereSql = where.join(" and ");
            const tabWhereSql = tabWhere.length > 0 ? `and ${tabWhere.join(" and ")}` : "";
            const itemsRes = await client.query(`
        with inv as (
          select
            i.id,
            i.invoice_no,
            i.issue_date,
            i.due_date,
            i.status,
            i.total,
            i.created_at,
            c.name as vendor_name,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          join contacts c on c.id = i.contact_id
          where ${baseWhereSql}
        )
        select
          inv.id,
          inv.invoice_no as "invoiceNo",
          inv.issue_date as "issueDate",
          inv.due_date as "dueDate",
          inv.status,
          inv.total,
          inv.vendor_name as "vendorName",
          inv.paid_total as "paidTotal",
          greatest(inv.total - inv.paid_total, 0) as "outstanding",
          case
            when greatest(inv.total - inv.paid_total, 0) = 0 then 'paid'
            when inv.paid_total = 0 then 'unpaid'
            else 'partial'
          end as payment_status,
          case
            when inv.due_date is not null and inv.due_date < current_date and greatest(inv.total - inv.paid_total, 0) > 0 then true
            else false
          end as is_overdue
        from inv
        where 1=1
        ${tabWhereSql}
        order by inv.issue_date desc, inv.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        with inv as (
          select
            i.id,
            i.status,
            i.total,
            i.due_date,
            coalesce((
              select sum(p.amount)
              from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          join contacts c on c.id = i.contact_id
          where ${baseWhereSql}
        ),
        inv2 as (
          select
            inv.*,
            greatest(inv.total - inv.paid_total, 0) as outstanding,
            case
              when greatest(inv.total - inv.paid_total, 0) = 0 then 'paid'
              when inv.paid_total = 0 then 'unpaid'
              else 'partial'
            end as payment_status,
            case
              when inv.due_date is not null and inv.due_date < current_date and greatest(inv.total - inv.paid_total, 0) > 0 then true
              else false
            end as is_overdue
          from inv
        )
        select
          count(*)::int as total_count,
          coalesce(sum(total), 0) as total_amount,
          coalesce(sum(outstanding), 0) as outstanding_amount
        from inv2
        where 1=1
        ${tabWhereSql}
        `, values.slice(0, values.length - 2));
            const totals = totalRes.rows[0] ?? {
                total_count: 0,
                total_amount: 0,
                outstanding_amount: 0,
            };
            const totalCount = Number(totals.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const mapped = itemsRes.rows.map((r) => {
                const paymentStatus = String(r.payment_status);
                let statusLabel = "Lainnya";
                if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                else if (paymentStatus === "paid")
                    statusLabel = "Lunas";
                else if (paymentStatus === "unpaid")
                    statusLabel = "Belum Dibayar";
                else if (paymentStatus === "partial")
                    statusLabel = "Dibayar Sebagian";
                return {
                    id: r.id,
                    invoiceNo: r.invoiceNo,
                    vendorName: r.vendorName,
                    reference: null,
                    issueDate: r.issueDate,
                    dueDate: r.dueDate,
                    status: r.status,
                    statusLabel,
                    paidTotal: roundMoney(Number(r.paidTotal ?? 0)),
                    outstanding: roundMoney(Number(r.outstanding ?? 0)),
                    total: roundMoney(Number(r.total ?? 0)),
                    isOverdue: Boolean(r.is_overdue),
                };
            });
            return {
                page,
                pageSize,
                totalCount,
                totalPages,
                totals: {
                    total: roundMoney(Number(totals.total_amount ?? 0)),
                    outstanding: roundMoney(Number(totals.outstanding_amount ?? 0)),
                },
                items: mapped,
            };
        });
    });
    app.get("/purchase/orders", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PurchaseOrdersQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["o.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`coalesce(o.due_date, o.created_at::date) >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`coalesce(o.due_date, o.created_at::date) <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(o.order_no ilike $${p} or c.name ilike $${p})`);
            }
            const tabWhere = [];
            if (tab !== "all")
                tabWhere.push(`o.status = '${tab}'`);
            const whereSql = where.concat(tabWhere).join(" and ");
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const itemsRes = await client.query(`
        select
          o.id,
          o.order_no as "orderNo",
          c.name as "vendorName",
          o.reference as "reference",
          o.due_date as "dueDate",
          o.status,
          o.total,
          o.created_at as "createdAt"
        from purchase_orders o
        join contacts c on c.id = o.contact_id
        where ${whereSql}
        order by coalesce(o.due_date, o.created_at::date) desc, o.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        select
          count(*)::int as total_count,
          coalesce(sum(o.total), 0) as total_amount
        from purchase_orders o
        join contacts c on c.id = o.contact_id
        where ${whereSql}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(totalRes.rows[0]?.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const totalAmount = roundMoney(Number(totalRes.rows[0]?.total_amount ?? 0));
            const mapped = itemsRes.rows.map((r) => {
                let statusLabel = "Lainnya";
                if (r.status === "draft")
                    statusLabel = "Draft";
                else if (r.status === "approved")
                    statusLabel = "Disetujui";
                else if (r.status === "partially_received")
                    statusLabel = "Dikirim Sebagian";
                else if (r.status === "completed")
                    statusLabel = "Selesai";
                else if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                return {
                    id: r.id,
                    orderNo: r.orderNo,
                    vendorName: r.vendorName,
                    reference: r.reference ?? null,
                    dueDate: r.dueDate,
                    status: r.status,
                    statusLabel,
                    total: roundMoney(Number(r.total ?? 0)),
                };
            });
            return { page, pageSize, totalCount, totalPages, totals: { total: totalAmount }, items: mapped };
        });
    });
    app.post("/purchase/orders", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreatePurchaseOrderBody.parse(req.body);
        const computedTotal = roundMoney(body.items.reduce((sum, it) => {
            const disc = Math.max(0, Math.min(100, Number(it.discountPct ?? 0)));
            const line = Number(it.qty) * Number(it.unitPrice) * (1 - disc / 100);
            return sum + line;
        }, 0));
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          insert into purchase_orders (
            tenant_id,
            order_no,
            contact_id,
            reference,
            due_date,
            status,
            total
          )
          values ($1,$2,$3,$4,$5,$6,$7)
          returning
            id,
            order_no as "orderNo",
            contact_id as "contactId",
            reference,
            due_date as "dueDate",
            status,
            total,
            created_at as "createdAt"
          `, [
                    tenantId,
                    body.orderNo.trim(),
                    body.contactId,
                    body.reference?.trim() ?? null,
                    body.dueDate ?? null,
                    body.status ?? "draft",
                    computedTotal,
                ]);
                return res.rows[0];
            }
            catch (err) {
                throw app.httpErrors.badRequest(err?.message ?? "invalid purchase order");
            }
        });
    });
    app.get("/purchase/quotes", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PurchaseQuotesQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["q.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`coalesce(q.valid_until, q.created_at::date) >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`coalesce(q.valid_until, q.created_at::date) <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(q.quote_no ilike $${p} or c.name ilike $${p})`);
            }
            const tabWhere = [];
            if (tab !== "all")
                tabWhere.push(`q.status = '${tab}'`);
            const whereSql = where.concat(tabWhere).join(" and ");
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const itemsRes = await client.query(`
        select
          q.id,
          q.quote_no as "quoteNo",
          c.name as "vendorName",
          q.reference as "reference",
          q.valid_until as "validUntil",
          q.status,
          q.total,
          q.created_at as "createdAt"
        from purchase_quotes q
        join contacts c on c.id = q.contact_id
        where ${whereSql}
        order by coalesce(q.valid_until, q.created_at::date) desc, q.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        select
          count(*)::int as total_count,
          coalesce(sum(q.total), 0) as total_amount
        from purchase_quotes q
        join contacts c on c.id = q.contact_id
        where ${whereSql}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(totalRes.rows[0]?.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const totalAmount = roundMoney(Number(totalRes.rows[0]?.total_amount ?? 0));
            const mapped = itemsRes.rows.map((r) => {
                let statusLabel = "Lainnya";
                if (r.status === "open")
                    statusLabel = "Open";
                else if (r.status === "completed")
                    statusLabel = "Selesai";
                else if (r.status === "partially_ordered")
                    statusLabel = "Dipesan Sebagian";
                else if (r.status === "rejected")
                    statusLabel = "Ditolak Vendor";
                else if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                return {
                    id: r.id,
                    quoteNo: r.quoteNo,
                    vendorName: r.vendorName,
                    reference: r.reference ?? null,
                    validUntil: r.validUntil,
                    status: r.status,
                    statusLabel,
                    total: roundMoney(Number(r.total ?? 0)),
                };
            });
            return { page, pageSize, totalCount, totalPages, totals: { total: totalAmount }, items: mapped };
        });
    });
    app.post("/purchase/quotes", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreatePurchaseQuoteBody.parse(req.body);
        const computedTotal = roundMoney(body.items.reduce((sum, it) => {
            const disc = Math.max(0, Math.min(100, Number(it.discountPct ?? 0)));
            const line = Number(it.qty) * Number(it.unitPrice) * (1 - disc / 100);
            return sum + line;
        }, 0));
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          insert into purchase_quotes (
            tenant_id,
            quote_no,
            contact_id,
            reference,
            valid_until,
            status,
            total
          )
          values ($1,$2,$3,$4,$5,$6,$7)
          returning
            id,
            quote_no as "quoteNo",
            contact_id as "contactId",
            reference,
            valid_until as "validUntil",
            status,
            total,
            created_at as "createdAt"
          `, [
                    tenantId,
                    body.quoteNo.trim(),
                    body.contactId,
                    body.reference?.trim() ?? null,
                    body.validUntil ?? null,
                    body.status ?? "open",
                    computedTotal,
                ]);
                return res.rows[0];
            }
            catch (err) {
                throw app.httpErrors.badRequest(err?.message ?? "invalid purchase quote");
            }
        });
    });
    app.get("/purchase/shipments", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PurchaseShipmentsQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["s.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`coalesce(s.ship_date, s.created_at::date) >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`coalesce(s.ship_date, s.created_at::date) <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(s.shipment_no ilike $${p} or c.name ilike $${p})`);
            }
            const tabWhere = [];
            if (tab !== "all")
                tabWhere.push(`s.status = '${tab}'`);
            const whereSql = where.concat(tabWhere).join(" and ");
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const itemsRes = await client.query(`
        select
          s.id,
          s.shipment_no as "shipmentNo",
          c.name as "vendorName",
          o.order_no as "referenceOrderNo",
          s.status,
          s.ship_date as "shipDate",
          s.created_at as "createdAt"
        from purchase_shipments s
        join contacts c on c.id = s.contact_id
        left join purchase_orders o on o.id = s.reference_order_id
        where ${whereSql}
        order by coalesce(s.ship_date, s.created_at::date) desc, s.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        select count(*)::int as total_count
        from purchase_shipments s
        join contacts c on c.id = s.contact_id
        where ${whereSql}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(totalRes.rows[0]?.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const mapped = itemsRes.rows.map((r) => {
                let statusLabel = "Lainnya";
                if (r.status === "open")
                    statusLabel = "Open";
                else if (r.status === "completed")
                    statusLabel = "Selesai";
                else if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                return {
                    id: r.id,
                    shipmentNo: r.shipmentNo,
                    vendorName: r.vendorName,
                    reference: r.referenceOrderNo ?? null,
                    status: r.status,
                    statusLabel,
                    shipDate: r.shipDate,
                    createdAt: r.createdAt,
                };
            });
            return { page, pageSize, totalCount, totalPages, items: mapped };
        });
    });
    app.get("/purchase/shipments/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const shipmentId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          s.id,
          s.shipment_no as "shipmentNo",
          c.name as "vendorName",
          o.order_no as "referenceOrderNo",
          s.status,
          s.ship_date as "shipDate",
          s.created_at as "createdAt"
        from purchase_shipments s
        join contacts c on c.id = s.contact_id
        left join purchase_orders o on o.id = s.reference_order_id
        where s.tenant_id = $1 and s.id = $2
        `, [tenantId, shipmentId]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound("shipment not found");
            return row;
        });
    });
    app.delete("/purchase/shipments/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const shipmentId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update purchase_shipments
        set status = 'cancelled'
        where tenant_id = $1 and id = $2 and status <> 'cancelled'
        returning id
        `, [tenantId, shipmentId]);
            if (!res.rows[0]) {
                const exist = await client.query(`select 1 from purchase_shipments where tenant_id = $1 and id = $2`, [
                    tenantId,
                    shipmentId,
                ]);
                if (!exist.rows[0])
                    throw app.httpErrors.notFound("shipment not found");
            }
            return { ok: true };
        });
    });
    app.get("/expenses/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        with bounds as (
          select
            date_trunc('month', current_date)::date as month_start,
            (date_trunc('month', current_date) + interval '1 month')::date as month_end,
            (current_date - interval '30 days')::date as last30_start,
            current_date::date as today
        ),
        bills as (
          select
            b.id,
            b.status,
            b.bill_date,
            b.due_date,
            b.total,
            coalesce((
              select sum(p.amount)
              from expense_payments p
              where p.tenant_id = b.tenant_id and p.bill_id = b.id
            ), 0) as paid_total
          from expense_bills b
          where b.tenant_id = $1 and b.status <> 'cancelled'
        ),
        bills2 as (
          select
            bills.*,
            greatest(bills.total - bills.paid_total, 0) as outstanding
          from bills
        )
        select
          coalesce(sum(total) filter (where status in ('issued','paid') and bill_date >= bounds.month_start and bill_date < bounds.month_end), 0)::text as month_total,
          count(*) filter (where status in ('issued','paid') and bill_date >= bounds.month_start and bill_date < bounds.month_end)::int as month_count,
          coalesce(sum(total) filter (where status in ('issued','paid') and bill_date >= bounds.last30_start and bill_date < bounds.today), 0)::text as last30_total,
          count(*) filter (where status in ('issued','paid') and bill_date >= bounds.last30_start and bill_date < bounds.today)::int as last30_count,
          coalesce(sum(outstanding) filter (where outstanding > 0), 0)::text as unpaid_outstanding,
          count(*) filter (where outstanding > 0)::int as unpaid_count,
          coalesce(sum(outstanding) filter (where outstanding > 0 and due_date is not null and due_date < current_date), 0)::text as overdue_outstanding,
          count(*) filter (where outstanding > 0 and due_date is not null and due_date < current_date)::int as overdue_count
        from bills2, bounds
        `, [tenantId]);
            const row = res.rows[0] ?? {
                month_total: "0",
                month_count: 0,
                last30_total: "0",
                last30_count: 0,
                unpaid_outstanding: "0",
                unpaid_count: 0,
                overdue_outstanding: "0",
                overdue_count: 0,
            };
            return {
                month: { total: roundMoney(Number(row.month_total ?? 0)), count: row.month_count ?? 0 },
                last30: { total: roundMoney(Number(row.last30_total ?? 0)), count: row.last30_count ?? 0 },
                unpaid: { outstanding: roundMoney(Number(row.unpaid_outstanding ?? 0)), count: row.unpaid_count ?? 0 },
                overdue: { outstanding: roundMoney(Number(row.overdue_outstanding ?? 0)), count: row.overdue_count ?? 0 },
            };
        });
    });
    app.get("/expenses/stats", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const monthNames = [
                "Jan",
                "Feb",
                "Mar",
                "Apr",
                "Mei",
                "Jun",
                "Jul",
                "Agu",
                "Sep",
                "Okt",
                "Nov",
                "Des",
            ];
            function monthKey(d) {
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, "0");
                return `${y}-${m}-01`;
            }
            const now = new Date();
            const cur = new Date(now.getFullYear(), now.getMonth(), 1);
            const start = new Date(cur.getFullYear(), cur.getMonth() - 5, 1);
            const endExclusive = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
            const months = [];
            for (let i = 0; i < 6; i++) {
                const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
                months.push({ key: monthKey(d), label: monthNames[d.getMonth()] });
            }
            const aggRes = await client.query(`
        select
          to_char(date_trunc('month', b.bill_date)::date, 'YYYY-MM-01') as month_key,
          c.name as payee_name,
          coalesce(sum(b.total), 0)::text as total
        from expense_bills b
        join contacts c on c.id = b.contact_id
        where
          b.tenant_id = $1
          and b.status <> 'cancelled'
          and b.bill_date >= $2::date
          and b.bill_date < $3::date
        group by 1, 2
        order by 1 asc, 2 asc
        `, [tenantId, monthKey(start), monthKey(endExclusive)]);
            const totalsAll = new Map();
            const totalsCurMonth = new Map();
            const currentMonthKey = monthKey(cur);
            const monthIndex = new Map();
            months.forEach((m, idx) => monthIndex.set(m.key, idx));
            const rows = aggRes.rows.map((r) => ({
                monthKey: String(r.month_key),
                payeeName: String(r.payee_name),
                total: roundMoney(Number(r.total ?? 0)),
            }));
            for (const r of rows) {
                totalsAll.set(r.payeeName, (totalsAll.get(r.payeeName) ?? 0) + r.total);
                if (r.monthKey === currentMonthKey) {
                    totalsCurMonth.set(r.payeeName, (totalsCurMonth.get(r.payeeName) ?? 0) + r.total);
                }
            }
            function topN(map, n) {
                return Array.from(map.entries())
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, n);
            }
            const topPayees = topN(totalsAll, 5);
            const topPayeeSet = new Set(topPayees.map((x) => x[0]));
            const seriesMap = new Map();
            for (const [name] of topPayees) {
                seriesMap.set(name, new Array(months.length).fill(0));
            }
            seriesMap.set("Other", new Array(months.length).fill(0));
            for (const r of rows) {
                const idx = monthIndex.get(r.monthKey);
                if (typeof idx !== "number")
                    continue;
                const key = topPayeeSet.has(r.payeeName) ? r.payeeName : "Other";
                const arr = seriesMap.get(key);
                if (!arr)
                    continue;
                arr[idx] = roundMoney(arr[idx] + r.total);
            }
            const stackedSeries = Array.from(seriesMap.entries())
                .filter(([name, vals]) => name !== "Other" && vals.some((x) => x > 0))
                .map(([name, values]) => ({ name, values }));
            const otherVals = seriesMap.get("Other") || [];
            if (otherVals.some((x) => x > 0))
                stackedSeries.push({ name: "Other", values: otherVals });
            const donutTop = topN(totalsCurMonth, 5);
            const donutTopSet = new Set(donutTop.map((x) => x[0]));
            let donutOther = 0;
            let donutTotal = 0;
            for (const [name, total] of totalsCurMonth.entries()) {
                donutTotal += total;
                if (!donutTopSet.has(name))
                    donutOther += total;
            }
            const donutItems = donutTop.map(([name, total]) => ({ name, total: roundMoney(total) }));
            if (donutOther > 0)
                donutItems.push({ name: "Other", total: roundMoney(donutOther) });
            return {
                months,
                stacked: { labels: months.map((m) => m.label), series: stackedSeries },
                donut: { items: donutItems, total: roundMoney(donutTotal) },
            };
        });
    });
    app.get("/expenses", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = ExpensesQuery.parse(req.query);
        const tab = query.tab ?? "all";
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["b.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`b.bill_date >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`b.bill_date <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                const p = values.length;
                where.push(`(b.bill_no ilike $${p} or c.name ilike $${p} or coalesce(b.reference,'') ilike $${p})`);
            }
            values.push(pageSize);
            values.push(offset);
            const limitPos = values.length - 1;
            const offsetPos = values.length;
            const tabWhere = [];
            if (tab === "draft")
                tabWhere.push(`status = 'draft'`);
            if (tab === "cancelled")
                tabWhere.push(`status = 'cancelled'`);
            if (tab === "paid")
                tabWhere.push(`payment_status = 'paid' and status <> 'cancelled'`);
            if (tab === "unpaid")
                tabWhere.push(`payment_status = 'unpaid' and status <> 'cancelled'`);
            if (tab === "partial")
                tabWhere.push(`payment_status = 'partial' and status <> 'cancelled'`);
            if (tab === "overdue")
                tabWhere.push(`is_overdue = true and status <> 'cancelled'`);
            const baseWhereSql = where.join(" and ");
            const tabWhereSql = tabWhere.length > 0 ? `and ${tabWhere.join(" and ")}` : "";
            const itemsRes = await client.query(`
        with bills as (
          select
            b.id,
            b.bill_no,
            b.bill_date,
            b.due_date,
            b.status,
            b.total,
            b.reference,
            b.created_at,
            c.name as payee_name,
            coalesce((
              select sum(p.amount)
              from expense_payments p
              where p.tenant_id = b.tenant_id and p.bill_id = b.id
            ), 0) as paid_total
          from expense_bills b
          join contacts c on c.id = b.contact_id
          where ${baseWhereSql}
        )
        select
          bills.id,
          bills.bill_no as "billNo",
          bills.bill_date as "billDate",
          bills.due_date as "dueDate",
          bills.status,
          bills.total,
          bills.reference,
          bills.payee_name as "payeeName",
          bills.paid_total as "paidTotal",
          greatest(bills.total - bills.paid_total, 0) as "outstanding",
          case
            when greatest(bills.total - bills.paid_total, 0) = 0 then 'paid'
            when bills.paid_total = 0 then 'unpaid'
            else 'partial'
          end as payment_status,
          case
            when bills.due_date is not null and bills.due_date < current_date and greatest(bills.total - bills.paid_total, 0) > 0 then true
            else false
          end as is_overdue
        from bills
        where 1=1
        ${tabWhereSql}
        order by bills.bill_date desc, bills.created_at desc
        limit $${limitPos} offset $${offsetPos}
        `, values);
            const totalRes = await client.query(`
        with bills as (
          select
            b.id,
            b.status,
            b.total,
            b.due_date,
            coalesce((
              select sum(p.amount)
              from expense_payments p
              where p.tenant_id = b.tenant_id and p.bill_id = b.id
            ), 0) as paid_total
          from expense_bills b
          join contacts c on c.id = b.contact_id
          where ${baseWhereSql}
        ),
        bills2 as (
          select
            bills.*,
            greatest(bills.total - bills.paid_total, 0) as outstanding,
            case
              when greatest(bills.total - bills.paid_total, 0) = 0 then 'paid'
              when bills.paid_total = 0 then 'unpaid'
              else 'partial'
            end as payment_status,
            case
              when bills.due_date is not null and bills.due_date < current_date and greatest(bills.total - bills.paid_total, 0) > 0 then true
              else false
            end as is_overdue
          from bills
        )
        select
          count(*)::int as total_count,
          coalesce(sum(total), 0) as total_amount,
          coalesce(sum(outstanding), 0) as outstanding_amount
        from bills2
        where 1=1
        ${tabWhereSql}
        `, values.slice(0, values.length - 2));
            const totals = totalRes.rows[0] ?? {
                total_count: 0,
                total_amount: 0,
                outstanding_amount: 0,
            };
            const totalCount = Number(totals.total_count ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const mapped = itemsRes.rows.map((r) => {
                const paymentStatus = String(r.payment_status);
                let statusLabel = "Lainnya";
                if (r.status === "cancelled")
                    statusLabel = "Dibatalkan";
                else if (paymentStatus === "paid")
                    statusLabel = "Lunas";
                else if (paymentStatus === "unpaid")
                    statusLabel = "Belum Dibayar";
                else if (paymentStatus === "partial")
                    statusLabel = "Dibayar Sebagian";
                return {
                    id: r.id,
                    billDate: r.billDate,
                    billNo: r.billNo,
                    reference: r.reference ?? null,
                    payeeName: r.payeeName,
                    dueDate: r.dueDate,
                    status: r.status,
                    statusLabel,
                    outstanding: roundMoney(Number(r.outstanding ?? 0)),
                    total: roundMoney(Number(r.total ?? 0)),
                    isOverdue: Boolean(r.is_overdue),
                };
            });
            return {
                page,
                pageSize,
                totalCount,
                totalPages,
                totals: {
                    total: roundMoney(Number(totals.total_amount ?? 0)),
                    outstanding: roundMoney(Number(totals.outstanding_amount ?? 0)),
                },
                items: mapped,
            };
        });
    });
    app.get("/expenses/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const billId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const billRes = await client.query(`
        select
          b.id,
          b.bill_no as "billNo",
          b.bill_date as "billDate",
          b.due_date as "dueDate",
          b.status,
          b.total,
          b.reference,
          b.tag,
          b.message,
          c.name as "payeeName",
          coalesce((
            select sum(p.amount)
            from expense_payments p
            where p.tenant_id = b.tenant_id and p.bill_id = b.id
          ), 0) as "paidTotal"
        from expense_bills b
        join contacts c on c.id = b.contact_id
        where b.tenant_id = $1 and b.id = $2
        `, [tenantId, billId]);
            const bill = billRes.rows[0];
            if (!bill)
                throw app.httpErrors.notFound("expense not found");
            const payRes = await client.query(`
        select
          id,
          amount,
          method,
          reference,
          created_at as "createdAt"
        from expense_payments
        where tenant_id = $1 and bill_id = $2
        order by created_at asc
        `, [tenantId, billId]);
            const total = roundMoney(Number(bill.total ?? 0));
            const paidTotal = roundMoney(Number(bill.paidTotal ?? 0));
            const outstanding = roundMoney(Math.max(0, total - paidTotal));
            return {
                bill: {
                    id: bill.id,
                    billNo: bill.billNo,
                    billDate: bill.billDate,
                    dueDate: bill.dueDate,
                    status: bill.status,
                    reference: bill.reference ?? null,
                    tag: bill.tag ?? null,
                    message: bill.message ?? null,
                    payeeName: bill.payeeName,
                    total,
                    paidTotal,
                    outstanding,
                },
                payments: payRes.rows.map((p) => ({
                    id: p.id,
                    amount: roundMoney(Number(p.amount ?? 0)),
                    method: p.method ?? null,
                    reference: p.reference ?? null,
                    createdAt: p.createdAt,
                })),
            };
        });
    });
    app.delete("/expenses/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const billId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const st = await client.query(`select status from expense_bills where tenant_id = $1 and id = $2`, [tenantId, billId]);
            const row = st.rows[0];
            if (!row)
                throw app.httpErrors.notFound("expense not found");
            if (row.status === "paid")
                throw app.httpErrors.badRequest("expense already paid");
            await client.query(`
        update expense_bills
        set status = 'cancelled'
        where tenant_id = $1 and id = $2
        `, [tenantId, billId]);
            return { ok: true };
        });
    });
    app.post("/expenses", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateExpenseBody.parse(req.body);
        const grossTotal = roundMoney(body.items.reduce((sum, it) => sum + Number(it.total || 0), 0));
        const computedTotal = roundMoney(Math.max(0, grossTotal - Number(body.deduction ?? 0)));
        const payNow = Boolean(body.payNow);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const status = payNow ? "paid" : "issued";
                const billRes = await client.query(`
          insert into expense_bills (
            tenant_id,
            bill_no,
            contact_id,
            reference,
            tag,
            message,
            bill_date,
            due_date,
            status,
            total
          )
          values ($1,$2,$3,$4,$5,$6,$7::date,$8::date,$9,$10)
          returning
            id,
            bill_no as "billNo",
            contact_id as "contactId",
            reference,
            tag,
            message,
            bill_date as "billDate",
            due_date as "dueDate",
            status,
            total,
            created_at as "createdAt"
          `, [
                    tenantId,
                    body.billNo.trim(),
                    body.contactId,
                    body.reference?.trim() ?? null,
                    body.tag?.trim() ?? null,
                    body.message?.trim() ?? null,
                    body.billDate,
                    body.dueDate ?? null,
                    status,
                    computedTotal,
                ]);
                const bill = billRes.rows[0];
                if (!bill)
                    throw app.httpErrors.badRequest("failed to create bill");
                if (payNow && computedTotal > 0) {
                    await client.query(`
            insert into expense_payments (tenant_id, bill_id, amount, method, reference)
            values ($1,$2,$3,$4,$5)
            `, [
                        tenantId,
                        bill.id,
                        computedTotal,
                        body.paymentMethod?.trim() ?? null,
                        body.paymentReference?.trim() ?? null,
                    ]);
                }
                await client.query("commit");
                return bill;
            }
            catch (err) {
                await client.query("rollback");
                throw app.httpErrors.badRequest(err?.message ?? "invalid expense");
            }
        });
    });
    app.get("/accounts", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            type: AccountType.optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["a.tenant_id = $1"];
            if (query.type) {
                values.push(query.type);
                where.push(`a.type = $${values.length}`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select id, code, name, type, is_active as "isActive", created_at as "createdAt"
        from chart_accounts a
        where ${where.join(" and ")}
        order by a.code asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.get("/accounts/balances", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = AccountsBalanceQuery.parse(req.query);
        const categorize = (type, code, name) => {
            const c = String(code || "");
            const n = String(name || "").toLowerCase();
            if (type === "asset") {
                if (c.startsWith("11") || n.includes("kas") || n.includes("bank") || n.includes("giro"))
                    return "Kas & Bank";
                if (c.startsWith("12") || n.includes("piutang"))
                    return "Akun Piutang";
                if (c.startsWith("13") || n.includes("persediaan"))
                    return "Persediaan";
                if (c.startsWith("16") || n.includes("aset tetap") || n.includes("bangunan") || n.includes("kendaraan"))
                    return "Aset Tetap";
                return "Aktiva Lancar Lainnya";
            }
            if (type === "liability")
                return "Hutang";
            if (type === "equity")
                return "Ekuitas";
            if (type === "revenue")
                return "Pendapatan";
            return "Beban";
        };
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["a.tenant_id = $1", "a.is_active = true"];
            if (query.type) {
                values.push(query.type);
                where.push(`a.type = $${values.length}`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(a.name ilike $${values.length} or a.code ilike $${values.length})`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          a.id,
          a.code,
          a.name,
          a.type,
          coalesce(sum(jl.debit), 0)::text as debit,
          coalesce(sum(jl.credit), 0)::text as credit
        from chart_accounts a
        left join journal_lines jl on jl.account_id = a.id and jl.tenant_id = a.tenant_id
        where ${where.join(" and ")}
        group by a.id, a.code, a.name, a.type
        order by a.code asc
        limit $${values.length}
        `, values);
            const toBalance = (type, debit, credit) => {
                const d = Number(debit);
                const c = Number(credit);
                if (type === "asset" || type === "expense")
                    return roundMoney(d - c);
                return roundMoney(c - d);
            };
            return {
                items: (res.rows || []).map((r) => ({
                    id: r.id,
                    code: r.code,
                    name: r.name,
                    type: r.type,
                    category: categorize(r.type, r.code, r.name),
                    balance: toBalance(r.type, r.debit, r.credit),
                })),
            };
        });
    });
    app.post("/accounts", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateAccountBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into chart_accounts (tenant_id, code, name, type)
        values ($1,$2,$3,$4)
        returning id, code, name, type, is_active as "isActive", created_at as "createdAt"
        `, [tenantId, body.code.trim(), body.name.trim(), body.type]);
            return res.rows[0];
        });
    });
    app.patch("/accounts/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = PatchAccountBody.parse(req.body);
        if (!body.code && !body.name && !body.type && typeof body.isActive !== "boolean") {
            throw app.httpErrors.badRequest("no changes");
        }
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          update chart_accounts
          set
            code = coalesce($3, code),
            name = coalesce($4, name),
            type = coalesce($5, type),
            is_active = coalesce($6, is_active)
          where tenant_id = $1 and id = $2
          returning id, code, name, type, is_active as "isActive", created_at as "createdAt"
          `, [
                    tenantId,
                    id,
                    body.code?.trim() ?? null,
                    body.name?.trim() ?? null,
                    body.type ?? null,
                    typeof body.isActive === "boolean" ? body.isActive : null,
                ]);
                if (!res.rows[0])
                    throw app.httpErrors.notFound("account not found");
                return res.rows[0];
            }
            catch (err) {
                if (err?.code === "23505")
                    throw app.httpErrors.conflict("account code already exists");
                throw err;
            }
        });
    });
    app.delete("/accounts/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const existsRes = await client.query(`select id, is_active as "isActive" from chart_accounts where tenant_id = $1 and id = $2`, [tenantId, id]);
            const acc = existsRes.rows[0];
            if (!acc)
                throw app.httpErrors.notFound("account not found");
            if (acc.isActive === false)
                return { ok: true };
            const usedDefaults = await client.query(`select 1 from account_defaults where tenant_id = $1 and account_id = $2 limit 1`, [tenantId, id]);
            if (usedDefaults.rows[0])
                throw app.httpErrors.badRequest("account is used by defaults");
            const usedJournal = await client.query(`select 1 from journal_lines where tenant_id = $1 and account_id = $2 limit 1`, [tenantId, id]);
            if (usedJournal.rows[0])
                throw app.httpErrors.badRequest("account has journal entries");
            const res = await client.query(`update chart_accounts set is_active = false where tenant_id = $1 and id = $2 returning id`, [tenantId, id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("account not found");
            return { ok: true };
        });
    });
    app.post("/accounts/init-defaults", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const defaults = [
            { key: "cash", code: "1100", name: "Kas/Bank", type: "asset" },
            {
                key: "ar",
                code: "1200",
                name: "Piutang Usaha",
                type: "asset",
            },
            {
                key: "tax_receivable",
                code: "1300",
                name: "Pajak Masukan",
                type: "asset",
            },
            {
                key: "ap",
                code: "2100",
                name: "Hutang Usaha",
                type: "liability",
            },
            {
                key: "tax_payable",
                code: "2200",
                name: "Hutang Pajak",
                type: "liability",
            },
            {
                key: "revenue",
                code: "4100",
                name: "Pendapatan",
                type: "revenue",
            },
            {
                key: "cogs",
                code: "5101",
                name: "Harga Pokok Penjualan (HPP)",
                type: "expense",
            },
            {
                key: "expense",
                code: "5100",
                name: "Beban Operasional",
                type: "expense",
            },
        ];
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                for (const d of defaults) {
                    const accRes = await client.query(`
            insert into chart_accounts (tenant_id, code, name, type)
            values ($1,$2,$3,$4)
            on conflict (tenant_id, code)
            do update set name = excluded.name, type = excluded.type, is_active = true
            returning id
            `, [tenantId, d.code, d.name, d.type]);
                    const accountId = accRes.rows[0].id;
                    await client.query(`
            insert into account_defaults (tenant_id, key, account_id)
            values ($1,$2,$3)
            on conflict (tenant_id, key)
            do update set account_id = excluded.account_id
            `, [tenantId, d.key, accountId]);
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
    app.post("/journals", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateJournalBody.parse(req.body);
        const lines = normalizeJournalLines(body.lines);
        const debitTotal = roundMoney(lines.reduce((s, l) => s + l.debit, 0));
        const creditTotal = roundMoney(lines.reduce((s, l) => s + l.credit, 0));
        if (debitTotal !== creditTotal) {
            throw app.httpErrors.badRequest("journal not balanced");
        }
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const entryRes = await client.query(`
          insert into journal_entries (tenant_id, entry_date, memo, created_by)
          values ($1,$2,$3,$4)
          returning id
          `, [tenantId, body.entryDate, body.memo ?? null, req.user?.userId ?? null]);
                const entryId = entryRes.rows[0].id;
                for (const l of lines) {
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [
                        tenantId,
                        entryId,
                        l.accountId,
                        l.description ?? null,
                        l.debit,
                        l.credit,
                    ]);
                }
                const result = await client.query(`
          select id, entry_date as "entryDate", memo, posted_at as "postedAt", created_at as "createdAt"
          from journal_entries
          where tenant_id = $1 and id = $2
          `, [tenantId, entryId]);
                await client.query("commit");
                return result.rows[0];
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/journals", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            limit: z.coerce.number().int().min(1).max(200).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["je.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`je.entry_date >= $${values.length}`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`je.entry_date <= $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          je.id,
          je.entry_date as "entryDate",
          je.memo,
          je.source_type as "sourceType",
          je.source_id as "sourceId",
          je.posted_at as "postedAt",
          (
            select coalesce(sum(jl.debit),0)
            from journal_lines jl
            where jl.tenant_id = je.tenant_id and jl.entry_id = je.id
          ) as "debitTotal"
        from journal_entries je
        where ${where.join(" and ")}
        order by je.entry_date desc, je.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.get("/trial-balance", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId, query.from ?? null, query.to ?? null];
            const res = await client.query(`
        select
          a.id as "accountId",
          a.code,
          a.name,
          a.type,
          coalesce(
            sum(jl.debit) filter (
              where ($2::date is null or je.entry_date >= $2::date)
                and ($3::date is null or je.entry_date <= $3::date)
            ),
            0
          ) as "debit",
          coalesce(
            sum(jl.credit) filter (
              where ($2::date is null or je.entry_date >= $2::date)
                and ($3::date is null or je.entry_date <= $3::date)
            ),
            0
          ) as "credit"
        from chart_accounts a
        left join journal_lines jl on jl.account_id = a.id and jl.tenant_id = a.tenant_id
        left join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
        where a.tenant_id = $1
        group by a.id, a.code, a.name, a.type
        order by a.code asc
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/products", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateProductBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into products (
          tenant_id,
          type,
          sku,
          name,
          category,
          unit,
          sell_price,
          buy_price,
          stock_qty,
          hpp,
          income_account_id,
          expense_account_id
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        returning
          id,
          type,
          sku,
          name,
          category,
          unit,
          sell_price as "sellPrice",
          buy_price as "buyPrice",
          stock_qty as "stockQty",
          hpp,
          income_account_id as "incomeAccountId",
          expense_account_id as "expenseAccountId",
          image_attachment_id as "imageAttachmentId",
          is_active as "isActive",
          created_at as "createdAt"
        `, [
                tenantId,
                body.type ?? "product",
                body.sku ?? null,
                body.name.trim(),
                body.category ?? null,
                body.unit ?? null,
                body.sellPrice ?? 0,
                body.buyPrice ?? 0,
                body.stockQty ?? 0,
                body.hpp ?? 0,
                body.incomeAccountId ?? null,
                body.expenseAccountId ?? null,
            ]);
            const row = res.rows[0];
            if (!row)
                return row;
            return { ...row, imageUrl: row.imageAttachmentId ? attachmentDownloadUrl(row.imageAttachmentId) : null };
        });
    });
    app.delete("/products/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update products
        set is_active = false
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("product not found");
            return { ok: true };
        });
    });
    app.post("/products/bulk-upsert", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = BulkUpsertProductsBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const results = [];
                for (const it of body.items) {
                    const res = await client.query(`
            insert into products (
              tenant_id,
              type,
              sku,
              name,
              category,
              unit,
              sell_price,
              buy_price,
              stock_qty,
              hpp,
              income_account_id,
              expense_account_id,
              is_active
            )
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true)
            on conflict (tenant_id, sku)
            do update set
              type = excluded.type,
              name = excluded.name,
              category = excluded.category,
              unit = excluded.unit,
              sell_price = excluded.sell_price,
              buy_price = excluded.buy_price,
              stock_qty = excluded.stock_qty,
              hpp = excluded.hpp,
              income_account_id = excluded.income_account_id,
              expense_account_id = excluded.expense_account_id,
              is_active = true
            returning
              id,
              type,
              sku,
              name,
              category,
              unit,
              sell_price as "sellPrice",
              buy_price as "buyPrice",
              stock_qty as "stockQty",
              hpp,
              income_account_id as "incomeAccountId",
              expense_account_id as "expenseAccountId",
              is_active as "isActive",
              created_at as "createdAt"
            `, [
                        tenantId,
                        it.type ?? "product",
                        it.sku.trim(),
                        it.name.trim(),
                        it.category ?? null,
                        it.unit ?? null,
                        it.sellPrice ?? 0,
                        it.buyPrice ?? 0,
                        it.stockQty ?? 0,
                        it.hpp ?? 0,
                        it.incomeAccountId ?? null,
                        it.expenseAccountId ?? null,
                    ]);
                    if (res.rows[0])
                        results.push(res.rows[0]);
                }
                await client.query("commit");
                return { items: results };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/products/summary", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            lowStockThreshold: z.coerce.number().finite().nonnegative().optional(),
        })
            .parse(req.query);
        const lowStockThreshold = query.lowStockThreshold ?? 5;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          count(*) filter (where is_active = true and stock_qty > 0)::int as in_stock_count,
          count(*) filter (where is_active = true and stock_qty > 0 and stock_qty <= $2)::int as low_stock_count,
          count(*) filter (where is_active = true and stock_qty = 0)::int as out_stock_count,
          coalesce(sum(stock_qty) filter (where is_active = true), 0)::text as total_stock,
          coalesce(sum(stock_qty * sell_price) filter (where is_active = true), 0)::text as total_value,
          coalesce(sum(stock_qty * hpp) filter (where is_active = true), 0)::text as total_hpp,
          count(*) filter (where is_active = true)::int as total_products
        from products
        where tenant_id = $1
        `, [tenantId, lowStockThreshold]);
            const row = res.rows[0] ?? {
                in_stock_count: 0,
                low_stock_count: 0,
                out_stock_count: 0,
                total_stock: "0",
                total_value: "0",
                total_hpp: "0",
                total_products: 0,
            };
            return {
                counts: {
                    inStock: row.in_stock_count ?? 0,
                    lowStock: row.low_stock_count ?? 0,
                    outOfStock: row.out_stock_count ?? 0,
                    totalProducts: row.total_products ?? 0,
                },
                totals: {
                    stockQty: roundMoney(Number(row.total_stock ?? 0)),
                    productValue: roundMoney(Number(row.total_value ?? 0)),
                    hpp: roundMoney(Number(row.total_hpp ?? 0)),
                },
                lowStockThreshold,
            };
        });
    });
    app.get("/products/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            mode: z.enum(["month", "year"]).optional(),
            lowStockThreshold: z.coerce.number().finite().nonnegative().optional(),
            topCategories: z.coerce.number().int().min(3).max(12).optional(),
        })
            .parse(req.query);
        const mode = query.mode ?? "month";
        const lowStockThreshold = query.lowStockThreshold ?? 5;
        const topCategories = query.topCategories ?? 6;
        const now = new Date();
        const ym = (d) => {
            const y = d.getUTCFullYear();
            const m = String(d.getUTCMonth() + 1).padStart(2, "0");
            return `${y}-${m}`;
        };
        const monthStart = (year, monthIndex0) => new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0));
        const labelsId = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
        let buckets = [];
        let rangeStart;
        let rangeEndExclusive;
        if (mode === "year") {
            const year = now.getUTCFullYear();
            rangeStart = monthStart(year, 0);
            rangeEndExclusive = monthStart(year + 1, 0);
            for (let i = 0; i < 12; i++) {
                const s = monthStart(year, i);
                const e = monthStart(year, i + 1);
                buckets.push({ key: ym(s), label: labelsId[i], start: s, end: e });
            }
        }
        else {
            const year = now.getUTCFullYear();
            const month = now.getUTCMonth();
            const startMonth = monthStart(year, month - 5);
            rangeStart = startMonth;
            rangeEndExclusive = monthStart(year, month + 1);
            for (let i = 0; i < 6; i++) {
                const s = monthStart(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i);
                const e = monthStart(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i + 1);
                buckets.push({ key: ym(s), label: labelsId[s.getUTCMonth()], start: s, end: e });
            }
        }
        const from = `${rangeStart.getUTCFullYear()}-${String(rangeStart.getUTCMonth() + 1).padStart(2, "0")}-01`;
        const to = `${rangeEndExclusive.getUTCFullYear()}-${String(rangeEndExclusive.getUTCMonth() + 1).padStart(2, "0")}-01`;
        return withTenantClient(tenantId, async (client) => {
            const summaryRes = await client.query(`
        select
          count(*) filter (where is_active = true and stock_qty > 0)::int as in_stock_count,
          count(*) filter (where is_active = true and stock_qty > 0 and stock_qty <= $2)::int as low_stock_count,
          count(*) filter (where is_active = true and stock_qty = 0)::int as out_stock_count,
          coalesce(sum(stock_qty) filter (where is_active = true), 0)::text as total_stock,
          coalesce(sum(stock_qty * sell_price) filter (where is_active = true), 0)::text as total_value,
          coalesce(sum(stock_qty * hpp) filter (where is_active = true), 0)::text as total_hpp,
          count(*) filter (where is_active = true)::int as total_products
        from products
        where tenant_id = $1
        `, [tenantId, lowStockThreshold]);
            const s = summaryRes.rows[0] ?? {
                in_stock_count: 0,
                low_stock_count: 0,
                out_stock_count: 0,
                total_stock: "0",
                total_value: "0",
                total_hpp: "0",
                total_products: 0,
            };
            const totalStock = roundMoney(Number(s.total_stock ?? 0));
            const totalValue = roundMoney(Number(s.total_value ?? 0));
            const totalHpp = roundMoney(Number(s.total_hpp ?? 0));
            const categoryStockRes = await client.query(`
        select
          coalesce(nullif(trim(category),''), 'Lainnya') as name,
          coalesce(sum(stock_qty), 0)::text as qty
        from products
        where tenant_id = $1 and is_active = true
        group by 1
        order by sum(stock_qty) desc
        `, [tenantId]);
            const categoryCountRes = await client.query(`
        select
          coalesce(nullif(trim(category),''), 'Lainnya') as name,
          count(*)::int as c
        from products
        where tenant_id = $1 and is_active = true
        group by 1
        order by count(*) desc
        `, [tenantId]);
            const normalizeTop = (rows, getValue) => {
                const top = rows.slice(0, topCategories);
                const rest = rows.slice(topCategories);
                const labels = top.map((r) => String(r.name));
                const values = top.map((r) => roundMoney(getValue(r)));
                if (rest.length > 0) {
                    labels.push("Lainnya");
                    values.push(roundMoney(rest.reduce((acc, r) => acc + getValue(r), 0)));
                }
                if (labels.length === 0)
                    return { labels: ["Lainnya"], values: [0] };
                return { labels, values };
            };
            const stockByCategory = normalizeTop(categoryStockRes.rows, (r) => Number(r.qty ?? 0));
            const productsByCategory = normalizeTop(categoryCountRes.rows, (r) => Number(r.c ?? 0));
            const labels = buckets.map((b) => b.label);
            const zeros = labels.map(() => 0);
            const categoryStacks = productsByCategory.labels.map((name, idx) => ({
                label: name,
                data: labels.map(() => productsByCategory.values[idx] ?? 0),
            }));
            return {
                mode,
                range: { from, to },
                movement: {
                    labels,
                    in: zeros,
                    out: zeros,
                    net: zeros,
                },
                productValue: {
                    labels,
                    values: labels.map(() => totalValue),
                },
                typeStack: {
                    labels,
                    datasets: categoryStacks,
                },
                donuts: {
                    stockByCategory,
                    productsByCategory,
                    availability: {
                        labels: ["Tersedia", "Hampir Habis", "Habis"],
                        values: [s.in_stock_count ?? 0, s.low_stock_count ?? 0, s.out_stock_count ?? 0],
                    },
                },
                totals: {
                    stockQty: totalStock,
                    productValue: totalValue,
                    hpp: totalHpp,
                },
                lowStockThreshold,
            };
        });
    });
    app.get("/products", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            q: z.string().max(200).optional(),
            type: z.enum(["product", "service"]).optional(),
            category: z.string().max(100).optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["p.tenant_id = $1", "p.is_active = true"];
            if (query.type) {
                values.push(query.type);
                where.push(`p.type = $${values.length}`);
            }
            if (query.category) {
                values.push(query.category);
                where.push(`p.category = $${values.length}`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(p.name ilike $${values.length} or coalesce(p.sku,'') ilike $${values.length})`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          p.id,
          p.type,
          p.sku,
          p.name,
          p.category,
          p.unit,
          p.sell_price as "sellPrice",
          p.buy_price as "buyPrice",
          p.stock_qty as "stockQty",
          p.hpp,
          p.income_account_id as "incomeAccountId",
          p.expense_account_id as "expenseAccountId",
          p.image_attachment_id as "imageAttachmentId",
          p.is_active as "isActive",
          p.created_at as "createdAt"
        from products p
        where ${where.join(" and ")}
        order by p.name asc
        limit $${values.length}
        `, values);
            return {
                items: res.rows.map((r) => ({
                    ...r,
                    imageUrl: r.imageAttachmentId ? attachmentDownloadUrl(r.imageAttachmentId) : null,
                })),
            };
        });
    });
    app.get("/inventory/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultWarehouses(client, tenantId);
            const totalsRes = await client.query(`
        select
          coalesce(sum(stock_qty) filter (where is_active = true), 0)::text as total_stock,
          coalesce(sum(stock_qty * sell_price) filter (where is_active = true), 0)::text as total_value,
          coalesce(sum(stock_qty * hpp) filter (where is_active = true), 0)::text as total_hpp,
          count(*) filter (where is_active = true)::int as total_products
        from products
        where tenant_id = $1
        `, [tenantId]);
            const t = totalsRes.rows[0] ?? {
                total_stock: "0",
                total_value: "0",
                total_hpp: "0",
                total_products: 0,
            };
            const whRes = await client.query(`
        with w as (
          select id, code, name, is_system
          from warehouses
          where tenant_id = $1 and is_active = true
        ),
        assigned_by_wh as (
          select
            pws.warehouse_id,
            coalesce(sum(pws.qty), 0)::numeric as qty,
            coalesce(sum(pws.qty * p.sell_price), 0)::numeric as value,
            coalesce(sum(pws.qty * p.hpp), 0)::numeric as hpp
          from product_warehouse_stocks pws
          join products p on p.id = pws.product_id and p.tenant_id = pws.tenant_id and p.is_active = true
          where pws.tenant_id = $1
          group by pws.warehouse_id
        ),
        assigned_total_by_product as (
          select product_id, coalesce(sum(qty), 0)::numeric as qty
          from product_warehouse_stocks
          where tenant_id = $1
          group by product_id
        ),
        unassigned as (
          select
            coalesce(sum(greatest(p.stock_qty - coalesce(atp.qty, 0), 0)), 0)::numeric as qty,
            coalesce(sum(greatest(p.stock_qty - coalesce(atp.qty, 0), 0) * p.sell_price), 0)::numeric as value,
            coalesce(sum(greatest(p.stock_qty - coalesce(atp.qty, 0), 0) * p.hpp), 0)::numeric as hpp
          from products p
          left join assigned_total_by_product atp on atp.product_id = p.id
          where p.tenant_id = $1 and p.is_active = true
        )
        select
          w.id,
          w.code,
          w.name,
          (case when w.code = 'UNASSIGNED' then u.qty else coalesce(a.qty, 0) end)::text as stock_qty,
          (case when w.code = 'UNASSIGNED' then u.value else coalesce(a.value, 0) end)::text as product_value,
          (case when w.code = 'UNASSIGNED' then u.hpp else coalesce(a.hpp, 0) end)::text as hpp
        from w
        left join assigned_by_wh a on a.warehouse_id = w.id
        cross join unassigned u
        order by w.is_system desc, w.name asc
        `, [tenantId]);
            const stockByWarehouse = whRes.rows.map((r) => ({
                warehouseId: r.id,
                name: r.name,
                qty: roundMoney(Number(r.stock_qty ?? 0)),
            }));
            const valueByWarehouse = whRes.rows.map((r) => ({
                warehouseId: r.id,
                name: r.name,
                value: roundMoney(Number(r.product_value ?? 0)),
            }));
            return {
                totals: {
                    stockQty: roundMoney(Number(t.total_stock ?? 0)),
                    productValue: roundMoney(Number(t.total_value ?? 0)),
                    hpp: roundMoney(Number(t.total_hpp ?? 0)),
                    totalProducts: t.total_products ?? 0,
                },
                donuts: {
                    stockByWarehouse: {
                        labels: stockByWarehouse.map((x) => x.name),
                        values: stockByWarehouse.map((x) => x.qty),
                    },
                    valueByWarehouse: {
                        labels: valueByWarehouse.map((x) => x.name),
                        values: valueByWarehouse.map((x) => x.value),
                    },
                },
            };
        });
    });
    app.get("/inventory/warehouses", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = WarehousesQuery.parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultWarehouses(client, tenantId);
            const values = [tenantId];
            const where = ["w.tenant_id = $1", "w.is_active = true"];
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(w.name ilike $${values.length} or w.code ilike $${values.length})`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        with w as (
          select id, code, name, is_system
          from warehouses w
          where ${where.join(" and ")}
          order by w.is_system desc, w.name asc
          limit $${values.length}
        ),
        assigned_by_wh as (
          select
            pws.warehouse_id,
            coalesce(sum(pws.qty), 0)::numeric as qty,
            coalesce(sum(pws.qty * p.sell_price), 0)::numeric as value,
            coalesce(sum(pws.qty * p.hpp), 0)::numeric as hpp,
            count(distinct pws.product_id)::int as product_count
          from product_warehouse_stocks pws
          join products p on p.id = pws.product_id and p.tenant_id = pws.tenant_id and p.is_active = true
          where pws.tenant_id = $1
          group by pws.warehouse_id
        ),
        assigned_total_by_product as (
          select product_id, coalesce(sum(qty), 0)::numeric as qty
          from product_warehouse_stocks
          where tenant_id = $1
          group by product_id
        ),
        unassigned as (
          select
            coalesce(sum(greatest(p.stock_qty - coalesce(atp.qty, 0), 0)), 0)::numeric as qty,
            coalesce(sum(greatest(p.stock_qty - coalesce(atp.qty, 0), 0) * p.sell_price), 0)::numeric as value,
            coalesce(sum(greatest(p.stock_qty - coalesce(atp.qty, 0), 0) * p.hpp), 0)::numeric as hpp,
            count(*) filter (where greatest(p.stock_qty - coalesce(atp.qty, 0), 0) > 0)::int as product_count
          from products p
          left join assigned_total_by_product atp on atp.product_id = p.id
          where p.tenant_id = $1 and p.is_active = true
        )
        select
          w.id,
          w.code,
          w.name,
          w.is_system,
          (case when w.code = 'UNASSIGNED' then u.qty else coalesce(a.qty, 0) end)::text as stock_qty,
          (case when w.code = 'UNASSIGNED' then u.value else coalesce(a.value, 0) end)::text as product_value,
          (case when w.code = 'UNASSIGNED' then u.hpp else coalesce(a.hpp, 0) end)::text as hpp,
          (case when w.code = 'UNASSIGNED' then u.product_count else coalesce(a.product_count, 0) end)::int as product_count
        from w
        left join assigned_by_wh a on a.warehouse_id = w.id
        cross join unassigned u
        order by w.is_system desc, w.name asc
        `, values);
            return {
                items: res.rows.map((r) => ({
                    id: r.id,
                    code: r.code,
                    name: r.name,
                    isSystem: r.is_system,
                    stockQty: roundMoney(Number(r.stock_qty ?? 0)),
                    productValue: roundMoney(Number(r.product_value ?? 0)),
                    hpp: roundMoney(Number(r.hpp ?? 0)),
                    productCount: r.product_count ?? 0,
                })),
            };
        });
    });
    app.post("/inventory/warehouses", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateWarehouseBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultWarehouses(client, tenantId);
            const raw = body.code?.trim() || "";
            const code = raw.length > 0 ? raw : `WH-${randomUUID().slice(0, 8).toUpperCase()}`;
            const name = body.name.trim();
            const description = body.description?.trim() || null;
            const res = await client.query(`
        insert into warehouses (tenant_id, code, name, is_system)
        values ($1,$2,$3,false)
        returning id, code, name, is_system as "isSystem", is_active as "isActive", created_at as "createdAt"
        `, [tenantId, code, name]);
            const created = res.rows[0];
            if (created && description) {
                try {
                    await client.query(`
            update warehouses
            set description = $1, updated_at = now()
            where tenant_id = $2 and id = $3
            `, [description, tenantId, created.id]);
                }
                catch (err) {
                    if (err?.code !== "42703")
                        throw err;
                }
            }
            return created;
        });
    });
    app.delete("/inventory/warehouses/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const sysRes = await client.query(`select is_system from warehouses where tenant_id = $1 and id = $2`, [tenantId, id]);
            const sys = sysRes.rows[0];
            if (!sys)
                throw app.httpErrors.notFound("warehouse not found");
            if (sys.is_system)
                throw app.httpErrors.badRequest("system warehouse cannot be deleted");
            const res = await client.query(`
        update warehouses
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("warehouse not found");
            return { ok: true };
        });
    });
    app.get("/cash-bank/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = CashBankOverviewQuery.parse(req.query);
        const monthsCount = query.months ?? 6;
        const now = new Date();
        const monthStartUTC = (year, monthIndex0) => new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0));
        const year = now.getUTCFullYear();
        const monthIndex0 = now.getUTCMonth();
        const startMonth = monthStartUTC(year, monthIndex0 - (monthsCount - 1));
        const endExclusive = monthStartUTC(year, monthIndex0 + 1);
        const monthStarts = [];
        for (let i = 0; i < monthsCount; i++) {
            monthStarts.push(monthStartUTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i));
        }
        const labels = monthLabelsIdUTC(monthStarts);
        const from = `${startMonth.getUTCFullYear()}-${String(startMonth.getUTCMonth() + 1).padStart(2, "0")}-01`;
        const toExclusive = `${endExclusive.getUTCFullYear()}-${String(endExclusive.getUTCMonth() + 1).padStart(2, "0")}-01`;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = [
                "a.tenant_id = $1",
                "a.is_active = true",
                "a.type in ('asset','liability')",
                `(
          (a.type = 'asset' and (a.code like '11%' or lower(a.name) like '%kas%' or lower(a.name) like '%bank%' or lower(a.name) like '%giro%'))
          or
          (a.type = 'liability' and (a.code like '21%' or lower(a.name) like '%kartu kredit%' or lower(a.name) like '%credit card%' or lower(a.name) like '%credit%'))
        )`,
            ];
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(a.name ilike $${values.length} or a.code ilike $${values.length})`);
            }
            values.push(query.limit ?? 20);
            const accountsRes = await client.query(`
        select a.id, a.code, a.name, a.type
        from chart_accounts a
        where ${where.join(" and ")}
        order by a.code asc
        limit $${values.length}
        `, values);
            const accounts = accountsRes.rows ?? [];
            const accountIds = accounts.map((a) => a.id);
            if (accountIds.length === 0) {
                return { range: { from, toExclusive }, labels, accounts: [] };
            }
            const openingRes = await client.query(`
        select
          jl.account_id as "accountId",
          coalesce(sum(
            case
              when ca.type = 'asset' then (jl.debit - jl.credit)
              else (jl.credit - jl.debit)
            end
          ), 0)::text as opening
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
        join chart_accounts ca on ca.id = jl.account_id and ca.tenant_id = jl.tenant_id
        where
          jl.tenant_id = $1
          and jl.account_id = any($2::uuid[])
          and je.entry_date < $3::date
        group by jl.account_id
        `, [tenantId, accountIds, from]);
            const openingByAccount = new Map(openingRes.rows.map((r) => [r.accountId, Number(r.opening ?? 0)]));
            const deltasRes = await client.query(`
        with months as (
          select generate_series(
            date_trunc('month', $3::date),
            date_trunc('month', $4::date) - interval '1 month',
            interval '1 month'
          )::date as m
        ),
        acc as (
          select unnest($2::uuid[]) as account_id
        ),
        data as (
          select
            jl.account_id,
            date_trunc('month', je.entry_date)::date as m,
            coalesce(sum(
              case
                when ca.type = 'asset' then (jl.debit - jl.credit)
                else (jl.credit - jl.debit)
              end
            ), 0)::numeric as delta
          from journal_lines jl
          join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
          join chart_accounts ca on ca.id = jl.account_id and ca.tenant_id = jl.tenant_id
          where
            jl.tenant_id = $1
            and jl.account_id = any($2::uuid[])
            and je.entry_date >= $3::date
            and je.entry_date < $4::date
          group by jl.account_id, date_trunc('month', je.entry_date)
        )
        select
          a.account_id as "accountId",
          m.m::text as month,
          coalesce(d.delta, 0)::text as delta
        from acc a
        cross join months m
        left join data d on d.account_id = a.account_id and d.m = m.m
        order by a.account_id, m.m
        `, [tenantId, accountIds, from, toExclusive]);
            const deltasByAccount = new Map();
            for (const id of accountIds)
                deltasByAccount.set(id, new Array(monthsCount).fill(0));
            const monthIndexByIso = new Map();
            for (let i = 0; i < monthStarts.length; i++) {
                const d = monthStarts[i];
                const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
                monthIndexByIso.set(iso, i);
            }
            for (const r of deltasRes.rows) {
                const idx = monthIndexByIso.get(r.month);
                if (idx === undefined)
                    continue;
                const arr = deltasByAccount.get(r.accountId);
                if (!arr)
                    continue;
                arr[idx] = Number(r.delta ?? 0);
            }
            const out = accounts.map((a) => {
                let bal = openingByAccount.get(a.id) ?? 0;
                const deltas = deltasByAccount.get(a.id) ?? new Array(monthsCount).fill(0);
                const series = [];
                for (let i = 0; i < monthsCount; i++) {
                    bal += Number(deltas[i] ?? 0);
                    series.push(roundMoney(bal));
                }
                return {
                    accountId: a.id,
                    code: a.code,
                    name: a.name,
                    type: a.type,
                    balance: series[series.length - 1] ?? roundMoney(openingByAccount.get(a.id) ?? 0),
                    series,
                };
            });
            return { range: { from, toExclusive }, labels, accounts: out };
        });
    });
    app.get("/fixed-assets/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const now = new Date();
            const year = now.getUTCFullYear();
            const yearStart = `${year}-01-01`;
            const yearEndExclusive = `${year + 1}-01-01`;
            const totalsRes = await client.query(`
        with acc as (
          select
            fa.id,
            fa.purchase_cost,
            fa.residual_value,
            fa.status,
            fa.disposed_at,
            fa.disposed_proceeds,
            coalesce((
              select sum(d.amount)
              from fixed_asset_depreciations d
              where
                d.tenant_id = fa.tenant_id
                and d.asset_id = fa.id
                and d.is_posted = true
                and d.period_end <= coalesce(fa.disposed_at, current_date)
            ), 0) as accum_depr
          from fixed_assets fa
          where fa.tenant_id = $1 and fa.is_active = true
        ),
        registered as (
          select
            greatest(purchase_cost - accum_depr, residual_value) as book_value
          from acc
          where status = 'registered' and disposed_at is null
        ),
        depr_ytd as (
          select coalesce(sum(d.amount), 0) as amt
          from fixed_asset_depreciations d
          join fixed_assets fa on fa.id = d.asset_id and fa.tenant_id = d.tenant_id
          where
            d.tenant_id = $1
            and d.is_posted = true
            and d.period_start >= $2::date
            and d.period_start < $3::date
        ),
        disposal_ytd as (
          select coalesce(sum(fa.disposed_proceeds - greatest(fa.purchase_cost - coalesce((
              select sum(d.amount)
              from fixed_asset_depreciations d
              where
                d.tenant_id = fa.tenant_id
                and d.asset_id = fa.id
                and d.is_posted = true
                and d.period_end <= fa.disposed_at
            ), 0), fa.residual_value)), 0) as gain_loss
          from fixed_assets fa
          where
            fa.tenant_id = $1
            and fa.is_active = true
            and fa.status = 'disposed'
            and fa.disposed_at is not null
            and fa.disposed_at >= $2::date
            and fa.disposed_at < $3::date
        ),
        new_ytd as (
          select count(*)::int as cnt
          from fixed_assets fa
          where
            fa.tenant_id = $1
            and fa.is_active = true
            and fa.purchase_date >= $2::date
            and fa.purchase_date < $3::date
        )
        select
          coalesce((select sum(book_value) from registered), 0)::text as asset_value,
          (select amt from depr_ytd)::text as depreciation_ytd,
          (select gain_loss from disposal_ytd)::text as disposal_gain_loss_ytd,
          (select cnt from new_ytd)::int as new_assets_ytd
        `, [tenantId, yearStart, yearEndExclusive]);
            const t = totalsRes.rows[0] ?? {
                asset_value: "0",
                depreciation_ytd: "0",
                disposal_gain_loss_ytd: "0",
                new_assets_ytd: 0,
            };
            return {
                year,
                kpis: {
                    assetValue: roundMoney(Number(t.asset_value ?? 0)),
                    depreciation: roundMoney(Number(t.depreciation_ytd ?? 0)),
                    disposalGainLoss: roundMoney(Number(t.disposal_gain_loss_ytd ?? 0)),
                    newAssets: t.new_assets_ytd ?? 0,
                },
            };
        });
    });
    app.get("/fixed-assets", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = FixedAssetsQuery.parse(req.query);
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 50;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["fa.tenant_id = $1", "fa.is_active = true"];
            if (query.tab) {
                values.push(query.tab);
                where.push(`fa.status = $${values.length}`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(fa.name ilike $${values.length} or fa.asset_no ilike $${values.length} or coalesce(fa.reference,'') ilike $${values.length} or coalesce(fa.tag,'') ilike $${values.length})`);
            }
            values.push(pageSize);
            values.push(offset);
            const itemsRes = await client.query(`
        with base as (
          select
            fa.*,
            coalesce((
              select sum(d.amount)
              from fixed_asset_depreciations d
              where
                d.tenant_id = fa.tenant_id
                and d.asset_id = fa.id
                and d.is_posted = true
                and d.period_end <= coalesce(fa.disposed_at, current_date)
            ), 0) as accum_depr
          from fixed_assets fa
          where ${where.join(" and ")}
        )
        select
          id,
          asset_no as "assetNo",
          name,
          reference,
          tag,
          image_attachment_id as "imageAttachmentId",
          purchase_date::text as "purchaseDate",
          purchase_cost::text as "purchaseCost",
          status,
          disposed_at::text as "disposedAt",
          greatest(purchase_cost - accum_depr, residual_value)::text as "bookValue"
        from base
        order by purchase_date desc, asset_no asc
        limit $${values.length - 1} offset $${values.length}
        `, values);
            const countRes = await client.query(`
        select count(*)::int as total
        from fixed_assets fa
        where ${where.join(" and ")}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(countRes.rows[0]?.total ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            return {
                page,
                pageSize,
                totalCount,
                totalPages,
                items: itemsRes.rows.map((r) => ({
                    id: r.id,
                    assetNo: r.assetNo,
                    name: r.name,
                    reference: r.reference,
                    tag: r.tag,
                    imageAttachmentId: r.imageAttachmentId ?? null,
                    imageUrl: r.imageAttachmentId ? attachmentDownloadUrl(r.imageAttachmentId) : null,
                    purchaseDate: r.purchaseDate,
                    purchaseCost: roundMoney(Number(r.purchaseCost ?? 0)),
                    status: r.status,
                    disposedAt: r.disposedAt,
                    bookValue: roundMoney(Number(r.bookValue ?? 0)),
                })),
            };
        });
    });
    app.get("/fixed-assets/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const assetId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        with base as (
          select
            fa.*,
            coalesce((
              select sum(d.amount)
              from fixed_asset_depreciations d
              where
                d.tenant_id = fa.tenant_id
                and d.asset_id = fa.id
                and d.is_posted = true
                and d.period_end <= coalesce(fa.disposed_at, current_date)
            ), 0) as accum_depr
          from fixed_assets fa
          where fa.tenant_id = $1 and fa.id = $2 and fa.is_active = true
        )
        select
          id,
          asset_no as "assetNo",
          name,
          reference,
          tag,
          image_attachment_id as "imageAttachmentId",
          purchase_date::text as "purchaseDate",
          purchase_cost::text as "purchaseCost",
          residual_value::text as "residualValue",
          useful_life_months::int as "usefulLifeMonths",
          notes,
          status,
          disposed_at::text as "disposedAt",
          disposed_proceeds::text as "disposedProceeds",
          accum_depr::text as "accumDepreciation",
          greatest(purchase_cost - accum_depr, residual_value)::text as "bookValue",
          created_at as "createdAt"
        from base
        `, [tenantId, assetId]);
            const asset = res.rows[0];
            if (!asset)
                throw app.httpErrors.notFound("fixed asset not found");
            const depRes = await client.query(`
        select
          id,
          period_start::text as "periodStart",
          period_end::text as "periodEnd",
          amount,
          is_posted as "isPosted",
          created_at as "createdAt"
        from fixed_asset_depreciations
        where tenant_id = $1 and asset_id = $2
        order by period_end asc
        `, [tenantId, assetId]);
            return {
                asset: {
                    id: asset.id,
                    assetNo: asset.assetNo,
                    name: asset.name,
                    reference: asset.reference ?? null,
                    tag: asset.tag ?? null,
                    imageAttachmentId: asset.imageAttachmentId ?? null,
                    imageUrl: asset.imageAttachmentId ? attachmentDownloadUrl(asset.imageAttachmentId) : null,
                    purchaseDate: asset.purchaseDate,
                    purchaseCost: roundMoney(Number(asset.purchaseCost ?? 0)),
                    residualValue: roundMoney(Number(asset.residualValue ?? 0)),
                    usefulLifeMonths: Number(asset.usefulLifeMonths ?? 0),
                    notes: asset.notes ?? null,
                    status: asset.status,
                    disposedAt: asset.disposedAt ?? null,
                    disposedProceeds: roundMoney(Number(asset.disposedProceeds ?? 0)),
                    accumDepreciation: roundMoney(Number(asset.accumDepreciation ?? 0)),
                    bookValue: roundMoney(Number(asset.bookValue ?? 0)),
                    createdAt: asset.createdAt,
                },
                depreciations: depRes.rows.map((d) => ({
                    id: d.id,
                    periodStart: d.periodStart,
                    periodEnd: d.periodEnd,
                    amount: roundMoney(Number(d.amount ?? 0)),
                    isPosted: Boolean(d.isPosted),
                    createdAt: d.createdAt,
                })),
            };
        });
    });
    app.delete("/fixed-assets/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const assetId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update fixed_assets
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, assetId]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("asset not found");
            return { ok: true };
        });
    });
    app.post("/fixed-assets", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateFixedAssetBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const assetNo = (body.assetNo?.trim() || "") || `FA-${randomUUID().slice(0, 8).toUpperCase()}`;
            const res = await client.query(`
        insert into fixed_assets (
          tenant_id,
          asset_no,
          name,
          reference,
          tag,
          purchase_date,
          purchase_cost,
          residual_value,
          useful_life_months,
          notes,
          status
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft')
        returning
          id,
          asset_no as "assetNo",
          name,
          reference,
          tag,
          image_attachment_id as "imageAttachmentId",
          purchase_date::text as "purchaseDate",
          purchase_cost::text as "purchaseCost",
          status,
          created_at as "createdAt"
        `, [
                tenantId,
                assetNo,
                body.name.trim(),
                body.reference ?? null,
                body.tag ?? null,
                body.purchaseDate,
                body.purchaseCost,
                body.residualValue ?? 0,
                body.usefulLifeMonths ?? 60,
                body.notes ?? null,
            ]);
            const row = res.rows[0];
            if (!row)
                return row;
            return { ...row, imageUrl: row.imageAttachmentId ? attachmentDownloadUrl(row.imageAttachmentId) : null };
        });
    });
    app.post("/fixed-assets/:id/register", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update fixed_assets
        set status = 'registered', updated_at = now()
        where tenant_id = $1 and id = $2 and is_active = true
        returning id, asset_no as "assetNo", status
        `, [tenantId, params.id]);
            return res.rows[0];
        });
    });
    app.post("/fixed-assets/:id/dispose", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        const body = DisposeAssetBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update fixed_assets
        set status = 'disposed', disposed_at = $3::date, disposed_proceeds = $4, updated_at = now()
        where tenant_id = $1 and id = $2 and is_active = true
        returning id, asset_no as "assetNo", status, disposed_at::text as "disposedAt", disposed_proceeds as "proceeds"
        `, [tenantId, params.id, body.disposedAt, body.proceeds ?? 0]);
            return res.rows[0];
        });
    });
    app.post("/fixed-assets/depreciate/run", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = DepreciateRunBody.parse(req.body ?? {});
        const now = new Date();
        const start = (() => {
            if (body.periodStart)
                return new Date(Date.UTC(Number(body.periodStart.slice(0, 4)), Number(body.periodStart.slice(5, 7)) - 1, 1, 0, 0, 0, 0));
            return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
        })();
        const endExclusive = addMonthsUTC(start, 1);
        const end = new Date(endExclusive.getTime() - 24 * 60 * 60 * 1000);
        const periodStart = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}-01`;
        const periodEnd = `${end.getUTCFullYear()}-${String(end.getUTCMonth() + 1).padStart(2, "0")}-${String(end.getUTCDate()).padStart(2, "0")}`;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        with eligible as (
          select
            fa.id as asset_id,
            fa.purchase_date,
            fa.purchase_cost,
            fa.residual_value,
            fa.useful_life_months
          from fixed_assets fa
          where
            fa.tenant_id = $1
            and fa.is_active = true
            and fa.status = 'registered'
            and fa.disposed_at is null
            and fa.purchase_date <= $3::date
            and fa.purchase_cost > fa.residual_value
            and not exists (
              select 1
              from fixed_asset_depreciations d
              where d.tenant_id = fa.tenant_id and d.asset_id = fa.id and d.period_start = $2::date
            )
            and (
              (date_part('year', age($2::date, date_trunc('month', fa.purchase_date)::date)) * 12)
              + date_part('month', age($2::date, date_trunc('month', fa.purchase_date)::date))
            ) < fa.useful_life_months
        ),
        ins as (
          insert into fixed_asset_depreciations (tenant_id, asset_id, period_start, period_end, amount, is_posted)
          select
            $1,
            e.asset_id,
            $2::date,
            $3::date,
            greatest((e.purchase_cost - e.residual_value) / nullif(e.useful_life_months, 0), 0),
            true
          from eligible e
          returning 1
        )
        select count(*)::int as inserted from ins
        `, [tenantId, periodStart, periodEnd]);
            return { periodStart, periodEnd, inserted: Number(res.rows[0]?.inserted ?? 0) };
        });
    });
    app.get("/pos/favorites", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          pfp.product_id as "productId",
          pfp.position,
          p.name,
          p.sku,
          p.sell_price::text as "sellPrice"
        from pos_favorite_products pfp
        join products p on p.id = pfp.product_id and p.tenant_id = pfp.tenant_id and p.is_active = true
        where pfp.tenant_id = $1
        order by pfp.position asc
        `, [tenantId]);
            return {
                items: res.rows.map((r) => ({
                    productId: r.productId,
                    position: r.position,
                    name: r.name,
                    sku: r.sku,
                    sellPrice: roundMoney(Number(r.sellPrice ?? 0)),
                })),
            };
        });
    });
    app.delete("/pos/favorites/:productId", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const productId = z.string().uuid().parse(req.params.productId);
        return withTenantClient(tenantId, async (client) => {
            await client.query(`
        delete from pos_favorite_products
        where tenant_id = $1 and product_id = $2
        `, [tenantId, productId]);
            return { ok: true };
        });
    });
    app.put("/pos/favorites", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = SetPosFavoritesBody.parse(req.body);
        const unique = [];
        const seen = new Set();
        for (const id of body.productIds) {
            if (seen.has(id))
                continue;
            seen.add(id);
            unique.push(id);
        }
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                await client.query(`delete from pos_favorite_products where tenant_id = $1`, [tenantId]);
                for (let i = 0; i < unique.length; i++) {
                    await client.query(`
            insert into pos_favorite_products (tenant_id, product_id, position)
            values ($1,$2,$3)
            `, [tenantId, unique[i], i + 1]);
                }
                await client.query("commit");
                return { count: unique.length };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/pos/users", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PosUsersQuery.parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["ut.tenant_id = $1", "u.is_active = true"];
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(u.email ilike $${values.length})`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          u.id as "userId",
          u.email,
          ut.role as "appRole",
          pur.role as "posRole"
        from user_tenants ut
        join users u on u.id = ut.user_id
        left join pos_user_roles pur on pur.tenant_id = ut.tenant_id and pur.user_id = ut.user_id
        where ${where.join(" and ")}
        order by u.email asc
        limit $${values.length}
        `, values);
            return {
                items: res.rows.map((r) => {
                    const inferred = r.posRole ??
                        (r.appRole === "admin_tenant" ? "owner" : "cashier");
                    return {
                        userId: r.userId,
                        name: displayNameFromEmail(r.email),
                        email: r.email,
                        role: r.appRole,
                        posRole: inferred,
                    };
                }),
            };
        });
    });
    app.put("/pos/users", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = UpsertPosUserBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            let userId = body.userId ?? null;
            if (!userId && body.email) {
                const u = await client.query(`select id, email from users where email = $1 and is_active = true`, [body.email.toLowerCase()]);
                userId = u.rows[0]?.id ?? null;
            }
            if (!userId)
                throw app.httpErrors.badRequest("user not found");
            await client.query(`
        insert into user_tenants (tenant_id, user_id, role)
        values ($1,$2,'viewer')
        on conflict do nothing
        `, [tenantId, userId]);
            const res = await client.query(`
        insert into pos_user_roles (tenant_id, user_id, role)
        values ($1,$2,$3)
        on conflict (tenant_id, user_id)
        do update set role = excluded.role, updated_at = now()
        returning tenant_id as "tenantId", user_id as "userId", role
        `, [tenantId, userId, body.role]);
            return res.rows[0];
        });
    });
    app.get("/pos/outlets", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PosOutletsQuery.parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const values = [tenantId];
            const where = ["o.tenant_id = $1", "o.is_active = true"];
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(o.name ilike $${values.length} or o.code ilike $${values.length})`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          o.id,
          o.code,
          o.name,
          o.address,
          o.phone,
          o.created_at as "createdAt"
        from pos_outlets o
        where ${where.join(" and ")}
        order by o.name asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/pos/outlets", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreatePosOutletBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const code = (body.code?.trim() || "") || `OUT-${randomUUID().slice(0, 6).toUpperCase()}`;
            const res = await client.query(`
        insert into pos_outlets (tenant_id, code, name, address, phone)
        values ($1,$2,$3,$4,$5)
        returning id, code, name, address, phone, created_at as "createdAt"
        `, [tenantId, code, body.name.trim(), body.address ?? null, body.phone ?? null]);
            return res.rows[0];
        });
    });
    app.put("/pos/outlets/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        const body = UpdatePosOutletBody.parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            const fields = [];
            const values = [tenantId, params.id];
            const set = (sql, v) => {
                values.push(v);
                fields.push(`${sql} = $${values.length}`);
            };
            if (body.name !== undefined)
                set("name", body.name.trim());
            if (body.code !== undefined)
                set("code", body.code.trim());
            if (body.address !== undefined)
                set("address", body.address || null);
            if (body.phone !== undefined)
                set("phone", body.phone || null);
            if (body.isActive !== undefined)
                set("is_active", body.isActive);
            set("updated_at", new Date().toISOString());
            const res = await client.query(`
        update pos_outlets
        set ${fields.join(", ")}
        where tenant_id = $1 and id = $2
        returning id, code, name, address, phone, is_active as "isActive", updated_at as "updatedAt"
        `, values);
            return res.rows[0];
        });
    });
    app.delete("/pos/outlets/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update pos_outlets
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, code, name, is_active as "isActive"
        `, [tenantId, params.id]);
            return res.rows[0];
        });
    });
    app.get("/pos/orders/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PosOrdersOverviewQuery.parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const values = [tenantId];
            const where = ["o.tenant_id = $1"];
            if (query.outletId) {
                values.push(query.outletId);
                where.push(`o.outlet_id = $${values.length}`);
            }
            if (query.from) {
                values.push(query.from);
                where.push(`o.created_at::date >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`o.created_at::date <= $${values.length}::date`);
            }
            const res = await client.query(`
        select
          count(*)::int as total,
          count(*) filter (where o.status in ('open','processing'))::int as not_processed,
          count(*) filter (where o.status = 'completed')::int as completed,
          count(*) filter (where o.status = 'void')::int as void
        from pos_sales_orders o
        where ${where.join(" and ")}
        `, values);
            const row = res.rows[0] ?? { total: 0, not_processed: 0, completed: 0, void: 0 };
            return {
                totalPesanan: row.total,
                totalBelumDiproses: row.not_processed,
                totalSelesai: row.completed,
                totalVoid: row.void,
            };
        });
    });
    app.get("/pos/orders", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PosOrdersQuery.parse(req.query);
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 15;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const values = [tenantId];
            const where = ["o.tenant_id = $1"];
            if (query.outletId) {
                values.push(query.outletId);
                where.push(`o.outlet_id = $${values.length}`);
            }
            if (query.from) {
                values.push(query.from);
                where.push(`o.created_at::date >= $${values.length}::date`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`o.created_at::date <= $${values.length}::date`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(o.order_no ilike $${values.length} or coalesce(c.name,'') ilike $${values.length} or coalesce(u.email,'') ilike $${values.length})`);
            }
            const countRes = await client.query(`
        select count(*)::int as total
        from pos_sales_orders o
        left join contacts c on c.id = o.customer_contact_id and c.tenant_id = o.tenant_id
        left join users u on u.id = o.cashier_user_id
        where ${where.join(" and ")}
        `, values);
            const totalCount = Number(countRes.rows[0]?.total ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            values.push(pageSize);
            values.push(offset);
            const listRes = await client.query(`
        select
          o.id,
          o.order_no as "orderNo",
          o.created_at as "createdAt",
          c.name as "customerName",
          u.email as "cashierEmail",
          o.total::text as total,
          o.status
        from pos_sales_orders o
        left join contacts c on c.id = o.customer_contact_id and c.tenant_id = o.tenant_id
        left join users u on u.id = o.cashier_user_id
        where ${where.join(" and ")}
        order by o.created_at desc
        limit $${values.length - 1} offset $${values.length}
        `, values);
            return {
                page,
                pageSize,
                totalCount,
                totalPages,
                items: listRes.rows.map((r) => ({
                    id: r.id,
                    orderNo: r.orderNo,
                    createdAt: r.createdAt,
                    customerName: r.customerName ?? null,
                    cashierName: r.cashierEmail ? displayNameFromEmail(r.cashierEmail) : null,
                    total: roundMoney(Number(r.total ?? 0)),
                    status: r.status,
                })),
            };
        });
    });
    app.get("/pos/settings", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PosSettingsQuery.parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const outletId = query.outletId ?? (await getFirstPosOutletId(client, tenantId));
            if (!outletId)
                throw app.httpErrors.badRequest("outlet not found");
            await ensurePosSettingsRow(client, tenantId, outletId);
            const res = await client.query(`
        select
          outlet_id as "outletId",
          custom_product_id as "customProductId",
          default_customer_contact_id as "defaultCustomerContactId",
          default_send_funds_account_id as "defaultSendFundsAccountId",
          default_receive_funds_account_id as "defaultReceiveFundsAccountId",
          default_open_shift_account_id as "defaultOpenShiftAccountId",
          default_close_shift_account_id as "defaultCloseShiftAccountId",
          default_payment_account_id as "defaultPaymentAccountId",
          sales_tag as "salesTag",
          service_charge_product_id as "serviceChargeProductId",
          updated_at as "updatedAt"
        from pos_settings
        where tenant_id = $1 and outlet_id = $2
        `, [tenantId, outletId]);
            return res.rows[0];
        });
    });
    app.put("/pos/settings", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const query = PosSettingsQuery.parse(req.query);
        const body = UpdatePosSettingsBody.parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const outletId = query.outletId ?? (await getFirstPosOutletId(client, tenantId));
            if (!outletId)
                throw app.httpErrors.badRequest("outlet not found");
            await ensurePosSettingsRow(client, tenantId, outletId);
            const fields = [];
            const values = [tenantId, outletId];
            const set = (col, v) => {
                values.push(v);
                fields.push(`${col} = $${values.length}`);
            };
            if (body.customProductId !== undefined)
                set("custom_product_id", body.customProductId);
            if (body.defaultCustomerContactId !== undefined)
                set("default_customer_contact_id", body.defaultCustomerContactId);
            if (body.defaultSendFundsAccountId !== undefined)
                set("default_send_funds_account_id", body.defaultSendFundsAccountId);
            if (body.defaultReceiveFundsAccountId !== undefined)
                set("default_receive_funds_account_id", body.defaultReceiveFundsAccountId);
            if (body.defaultOpenShiftAccountId !== undefined)
                set("default_open_shift_account_id", body.defaultOpenShiftAccountId);
            if (body.defaultCloseShiftAccountId !== undefined)
                set("default_close_shift_account_id", body.defaultCloseShiftAccountId);
            if (body.defaultPaymentAccountId !== undefined)
                set("default_payment_account_id", body.defaultPaymentAccountId);
            if (body.salesTag !== undefined)
                set("sales_tag", body.salesTag);
            if (body.serviceChargeProductId !== undefined)
                set("service_charge_product_id", body.serviceChargeProductId);
            set("updated_at", new Date().toISOString());
            const res = await client.query(`
        update pos_settings
        set ${fields.join(", ")}
        where tenant_id = $1 and outlet_id = $2
        returning
          outlet_id as "outletId",
          custom_product_id as "customProductId",
          default_customer_contact_id as "defaultCustomerContactId",
          default_send_funds_account_id as "defaultSendFundsAccountId",
          default_receive_funds_account_id as "defaultReceiveFundsAccountId",
          default_open_shift_account_id as "defaultOpenShiftAccountId",
          default_close_shift_account_id as "defaultCloseShiftAccountId",
          default_payment_account_id as "defaultPaymentAccountId",
          sales_tag as "salesTag",
          service_charge_product_id as "serviceChargeProductId",
          updated_at as "updatedAt"
        `, values);
            return res.rows[0];
        });
    });
    app.get("/pos/ojek-online", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = PosOjekOnlineQuery.parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            await ensureDefaultPosOutlet(client, tenantId);
            const values = [tenantId];
            const where = ["f.tenant_id = $1", "f.is_active = true"];
            if (query.outletId) {
                values.push(query.outletId);
                where.push(`f.outlet_id = $${values.length}`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(f.name ilike $${values.length})`);
            }
            values.push(query.limit ?? 200);
            try {
                const res = await client.query(`
          select
            f.id,
            f.name,
            f.fee_kind as "feeKind",
            f.price_type as "priceType",
            f.amount::text as amount,
            f.outlet_id as "outletId",
            o.name as "outletName",
            f.product_id as "productId",
            p.name as "productName"
          from pos_ojek_online_fees f
          join pos_outlets o on o.id = f.outlet_id and o.tenant_id = f.tenant_id
          left join products p on p.id = f.product_id and p.tenant_id = f.tenant_id
          where ${where.join(" and ")}
          order by f.created_at desc
          limit $${values.length}
          `, values);
                return {
                    items: res.rows.map((r) => ({
                        id: r.id,
                        name: r.name,
                        feeKind: r.feeKind,
                        priceType: r.priceType,
                        amount: roundMoney(Number(r.amount ?? 0)),
                        outletId: r.outletId,
                        outletName: r.outletName,
                        productId: r.productId,
                        productName: r.productName,
                    })),
                };
            }
            catch (e) {
                if (e && e.code === "42703") {
                    const res = await client.query(`
            select
              f.id,
              f.name,
              f.price_type as "priceType",
              f.amount::text as amount,
              f.outlet_id as "outletId",
              o.name as "outletName",
              f.product_id as "productId",
              p.name as "productName"
            from pos_ojek_online_fees f
            join pos_outlets o on o.id = f.outlet_id and o.tenant_id = f.tenant_id
            left join products p on p.id = f.product_id and p.tenant_id = f.tenant_id
            where ${where.join(" and ")}
            order by f.created_at desc
            limit $${values.length}
            `, values);
                    return {
                        items: res.rows.map((r) => {
                            const raw = Number(r.amount ?? 0);
                            const feeKind = raw < 0 ? "discount" : "markup";
                            return {
                                id: r.id,
                                name: r.name,
                                feeKind,
                                priceType: r.priceType,
                                amount: roundMoney(Math.abs(raw)),
                                outletId: r.outletId,
                                outletName: r.outletName,
                                productId: r.productId,
                                productName: r.productName,
                            };
                        }),
                    };
                }
                throw e;
            }
        });
    });
    app.post("/pos/ojek-online", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreatePosOjekOnlineBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const feeKind = body.feeKind ?? "markup";
            try {
                const res = await client.query(`
          insert into pos_ojek_online_fees (tenant_id, outlet_id, name, fee_kind, price_type, amount, product_id)
          values ($1,$2,$3,$4,$5,$6,$7)
          returning id, outlet_id as "outletId", name, fee_kind as "feeKind", price_type as "priceType", amount::text as amount, product_id as "productId"
          `, [
                    tenantId,
                    body.outletId,
                    body.name.trim(),
                    feeKind,
                    body.priceType,
                    body.amount,
                    body.productId ?? null,
                ]);
                const row = res.rows[0];
                return { ...row, amount: roundMoney(Number(row?.amount ?? 0)) };
            }
            catch (e) {
                if (e && e.code === "42703") {
                    const signedAmount = feeKind === "discount" ? -Math.abs(body.amount) : Math.abs(body.amount);
                    const res = await client.query(`
            insert into pos_ojek_online_fees (tenant_id, outlet_id, name, price_type, amount, product_id)
            values ($1,$2,$3,$4,$5,$6)
            returning id, outlet_id as "outletId", name, price_type as "priceType", amount::text as amount, product_id as "productId"
            `, [tenantId, body.outletId, body.name.trim(), body.priceType, signedAmount, body.productId ?? null]);
                    const row = res.rows[0];
                    return { ...row, feeKind, amount: roundMoney(Math.abs(Number(row?.amount ?? 0))) };
                }
                throw e;
            }
        });
    });
    app.put("/pos/ojek-online/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        const body = UpdatePosOjekOnlineBody.parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            const fields = [];
            const values = [tenantId, params.id];
            const set = (sql, v) => {
                values.push(v);
                fields.push(`${sql} = $${values.length}`);
            };
            if (body.outletId !== undefined)
                set("outlet_id", body.outletId);
            if (body.name !== undefined)
                set("name", body.name.trim());
            if (body.feeKind !== undefined)
                set("fee_kind", body.feeKind);
            if (body.priceType !== undefined)
                set("price_type", body.priceType);
            if (body.amount !== undefined)
                set("amount", body.amount);
            if (body.productId !== undefined)
                set("product_id", body.productId);
            if (body.isActive !== undefined)
                set("is_active", body.isActive);
            set("updated_at", new Date().toISOString());
            try {
                const res = await client.query(`
          update pos_ojek_online_fees
          set ${fields.join(", ")}
          where tenant_id = $1 and id = $2
          returning id, outlet_id as "outletId", name, fee_kind as "feeKind", price_type as "priceType", amount::text as amount, product_id as "productId", is_active as "isActive"
          `, values);
                const row = res.rows[0];
                return { ...row, amount: roundMoney(Number(row?.amount ?? 0)) };
            }
            catch (e) {
                if (e && e.code === "42703") {
                    const cur = await client.query(`select amount::text as amount from pos_ojek_online_fees where tenant_id = $1 and id = $2`, [tenantId, params.id]);
                    const currentRaw = Number(cur.rows[0]?.amount ?? 0);
                    const currentAbs = Math.abs(currentRaw);
                    const nextKind = body.feeKind ?? (currentRaw < 0 ? "discount" : "markup");
                    const baseAbs = body.amount !== undefined ? Math.abs(body.amount) : currentAbs;
                    const signedAmount = nextKind === "discount" ? -baseAbs : baseAbs;
                    const fields2 = [];
                    const values2 = [tenantId, params.id];
                    const set2 = (sql, v) => {
                        values2.push(v);
                        fields2.push(`${sql} = $${values2.length}`);
                    };
                    if (body.outletId !== undefined)
                        set2("outlet_id", body.outletId);
                    if (body.name !== undefined)
                        set2("name", body.name.trim());
                    if (body.priceType !== undefined)
                        set2("price_type", body.priceType);
                    if (body.amount !== undefined || body.feeKind !== undefined)
                        set2("amount", signedAmount);
                    if (body.productId !== undefined)
                        set2("product_id", body.productId);
                    if (body.isActive !== undefined)
                        set2("is_active", body.isActive);
                    set2("updated_at", new Date().toISOString());
                    const res = await client.query(`
            update pos_ojek_online_fees
            set ${fields2.join(", ")}
            where tenant_id = $1 and id = $2
            returning id, outlet_id as "outletId", name, price_type as "priceType", amount::text as amount, product_id as "productId", is_active as "isActive"
            `, values2);
                    const row = res.rows[0];
                    const raw = Number(row?.amount ?? 0);
                    const feeKind = raw < 0 ? "discount" : "markup";
                    return { ...row, feeKind, amount: roundMoney(Math.abs(raw)) };
                }
                throw e;
            }
        });
    });
    app.delete("/pos/ojek-online/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update pos_ojek_online_fees
        set is_active = false, updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, is_active as "isActive"
        `, [tenantId, params.id]);
            return res.rows[0];
        });
    });
    app.post("/contacts", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateContactBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            if (body.groupId) {
                const g = await client.query(`select id from contact_groups where tenant_id = $1 and id = $2`, [tenantId, body.groupId]);
                if (!g.rows[0])
                    throw app.httpErrors.badRequest("contact group not found");
            }
            const res = await client.query(`
        insert into contacts (tenant_id, type, name, company, email, phone, address, group_id)
        values ($1,$2,$3,$4,$5,$6,$7,$8)
        returning id, type, name, company, email, phone, address, group_id as "groupId", created_at as "createdAt"
        `, [
                tenantId,
                body.type,
                body.name.trim(),
                body.company?.trim() ?? null,
                body.email?.toLowerCase() ?? null,
                body.phone ?? null,
                body.address ?? null,
                body.groupId ?? null,
            ]);
            return res.rows[0];
        });
    });
    app.get("/contacts/groups", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            q: z.string().max(120).optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["g.tenant_id = $1"];
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`g.name ilike $${values.length}`);
            }
            values.push(query.limit ?? 200);
            const res = await client.query(`
        select
          g.id,
          g.name,
          g.scope_type as "scopeType",
          g.sort_order as "sortOrder",
          g.created_at as "createdAt"
        from contact_groups g
        where ${where.join(" and ")}
        order by g.sort_order asc, g.name asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/contacts/groups", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateContactGroupBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into contact_groups (tenant_id, name, scope_type)
        values ($1,$2,$3)
        on conflict (tenant_id, name)
        do update set scope_type = excluded.scope_type, updated_at = now()
        returning
          id,
          name,
          scope_type as "scopeType",
          sort_order as "sortOrder",
          created_at as "createdAt"
        `, [tenantId, body.name.trim(), body.scopeType ?? "all"]);
            return res.rows[0];
        });
    });
    app.delete("/contacts/groups/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        delete from contact_groups
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, params.id]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("contact group not found");
            return { ok: true };
        });
    });
    app.get("/contacts", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            type: z.enum(["customer", "vendor", "employee", "investor", "other"]).optional(),
            groupId: z.string().uuid().optional(),
            q: z.string().max(200).optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["c.tenant_id = $1", "c.is_active = true"];
            if (query.type) {
                values.push(query.type);
                where.push(`c.type = $${values.length}`);
            }
            if (query.groupId) {
                values.push(query.groupId);
                where.push(`c.group_id = $${values.length}`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`c.name ilike $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          c.id,
          c.type,
          c.name,
          c.company,
          c.email,
          c.phone,
          c.address,
          c.group_id as "groupId",
          g.name as "groupName",
          c.photo_attachment_id as "photoAttachmentId",
          c.is_active as "isActive",
          c.created_at as "createdAt"
        from contacts c
        left join contact_groups g on g.id = c.group_id and g.tenant_id = c.tenant_id
        where ${where.join(" and ")}
        order by c.name asc
        limit $${values.length}
        `, values);
            return {
                items: res.rows.map((r) => ({
                    ...r,
                    photoUrl: r.photoAttachmentId ? attachmentDownloadUrl(r.photoAttachmentId) : null,
                })),
            };
        });
    });
    app.delete("/contacts/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const contactId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update contacts
        set is_active = false
        where tenant_id = $1 and id = $2
        returning id
        `, [tenantId, contactId]);
            if (!res.rows[0])
                throw app.httpErrors.notFound("contact not found");
            return { ok: true };
        });
    });
    app.get("/contacts/overview", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const kpiRes = await client.query(`
        with inv as (
          select
            i.id,
            i.type,
            i.due_date,
            i.total,
            coalesce((
              select sum(p.amount) from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          where
            i.tenant_id = $1
            and i.status in ('issued','paid')
        ),
        open_inv as (
          select
            type,
            due_date,
            greatest(total - paid_total, 0) as outstanding
          from inv
          where (total - paid_total) > 0.00001
        ),
        open_agg as (
          select
            coalesce(sum(outstanding) filter (where type = 'purchase'), 0) as ap_outstanding,
            count(*) filter (where type = 'purchase')::int as ap_count,
            coalesce(sum(outstanding) filter (where type = 'purchase' and due_date is not null and due_date < current_date), 0) as ap_overdue,
            count(*) filter (where type = 'purchase' and due_date is not null and due_date < current_date)::int as ap_overdue_count,
            coalesce(sum(outstanding) filter (where type = 'sales'), 0) as ar_outstanding,
            count(*) filter (where type = 'sales')::int as ar_count,
            coalesce(sum(outstanding) filter (where type = 'sales' and due_date is not null and due_date < current_date), 0) as ar_overdue,
            count(*) filter (where type = 'sales' and due_date is not null and due_date < current_date)::int as ar_overdue_count
          from open_inv
        ),
        pay_30d as (
          select
            coalesce(sum(p.amount) filter (where i.type = 'sales'), 0) as received_30d,
            count(*) filter (where i.type = 'sales')::int as received_30d_count,
            coalesce(sum(p.amount) filter (where i.type = 'purchase'), 0) as sent_30d,
            count(*) filter (where i.type = 'purchase')::int as sent_30d_count
          from payments p
          join invoices i on i.id = p.invoice_id and i.tenant_id = p.tenant_id
          where p.tenant_id = $1 and p.paid_at >= now() - interval '30 days'
        )
        select
          open_agg.ap_outstanding::text as ap_outstanding,
          open_agg.ap_count,
          open_agg.ap_overdue::text as ap_overdue,
          open_agg.ap_overdue_count,
          open_agg.ar_outstanding::text as ar_outstanding,
          open_agg.ar_count,
          open_agg.ar_overdue::text as ar_overdue,
          open_agg.ar_overdue_count,
          pay_30d.received_30d::text as received_30d,
          pay_30d.received_30d_count,
          pay_30d.sent_30d::text as sent_30d,
          pay_30d.sent_30d_count
        from open_agg
        cross join pay_30d
        `, [tenantId]);
            const k = kpiRes.rows[0] ?? {
                ap_outstanding: "0",
                ap_count: 0,
                ap_overdue: "0",
                ap_overdue_count: 0,
                ar_outstanding: "0",
                ar_count: 0,
                ar_overdue: "0",
                ar_overdue_count: 0,
                received_30d: "0",
                received_30d_count: 0,
                sent_30d: "0",
                sent_30d_count: 0,
            };
            return {
                kpis: {
                    andaHutang: { amount: roundMoney(Number(k.ap_outstanding ?? 0)), count: k.ap_count ?? 0 },
                    merekaHutang: { amount: roundMoney(Number(k.ar_outstanding ?? 0)), count: k.ar_count ?? 0 },
                    pembayaranDiterima: { amount: roundMoney(Number(k.received_30d ?? 0)), count: k.received_30d_count ?? 0 },
                    hutangAndaJatuhTempo: { amount: roundMoney(Number(k.ap_overdue ?? 0)), count: k.ap_overdue_count ?? 0 },
                    hutangMerekaJatuhTempo: { amount: roundMoney(Number(k.ar_overdue ?? 0)), count: k.ar_overdue_count ?? 0 },
                    pembayaranDikirim: { amount: roundMoney(Number(k.sent_30d ?? 0)), count: k.sent_30d_count ?? 0 },
                },
            };
        });
    });
    app.get("/contacts/balances", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            tab: z.enum(["all", "vendor", "customer", "employee", "investor", "other"]).optional(),
            q: z.string().max(200).optional(),
            page: z.coerce.number().int().min(1).optional(),
            pageSize: z.coerce.number().int().min(5).max(200).optional(),
        })
            .parse(req.query);
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 50;
        const offset = (page - 1) * pageSize;
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["c.tenant_id = $1", "c.is_active = true"];
            if (query.tab && query.tab !== "all") {
                values.push(query.tab);
                where.push(`c.type = $${values.length}`);
            }
            if (query.q) {
                values.push(`%${query.q}%`);
                where.push(`(c.name ilike $${values.length} or coalesce(c.company,'') ilike $${values.length} or coalesce(c.email,'') ilike $${values.length})`);
            }
            values.push(pageSize);
            values.push(offset);
            const itemsRes = await client.query(`
        with inv as (
          select
            i.contact_id,
            i.type,
            i.total,
            coalesce((
              select sum(p.amount) from payments p
              where p.tenant_id = i.tenant_id and p.invoice_id = i.id
            ), 0) as paid_total
          from invoices i
          where
            i.tenant_id = $1
            and i.status in ('issued','paid')
        ),
        open_inv as (
          select
            contact_id,
            type,
            greatest(total - paid_total, 0) as outstanding
          from inv
          where (total - paid_total) > 0.00001
        )
        select
          c.id,
          c.type,
          c.name,
          c.company,
          c.address,
          c.email,
          c.phone,
          c.group_id,
          g.name as group_name,
          coalesce(sum(outstanding) filter (where oi.type = 'purchase'), 0)::text as ap,
          coalesce(sum(outstanding) filter (where oi.type = 'sales'), 0)::text as ar
        from contacts c
        left join contact_groups g on g.id = c.group_id and g.tenant_id = c.tenant_id
        left join open_inv oi on oi.contact_id = c.id
        where ${where.join(" and ")}
        group by c.id, c.type, c.name, c.company, c.address, c.email, c.phone, c.group_id, g.name
        order by c.name asc
        limit $${values.length - 1} offset $${values.length}
        `, values);
            const countRes = await client.query(`
        select count(*)::int as total
        from contacts c
        where ${where.join(" and ")}
        `, values.slice(0, values.length - 2));
            const totalCount = Number(countRes.rows[0]?.total ?? 0);
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            return {
                page,
                pageSize,
                totalCount,
                totalPages,
                items: itemsRes.rows.map((r) => ({
                    id: r.id,
                    type: r.type,
                    name: r.name,
                    company: r.company,
                    address: r.address,
                    email: r.email,
                    phone: r.phone,
                    groupId: r.group_id,
                    groupName: r.group_name,
                    andaHutang: roundMoney(Number(r.ap ?? 0)),
                    merekaHutang: roundMoney(Number(r.ar ?? 0)),
                })),
            };
        });
    });
    app.post("/invoices", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = CreateInvoiceBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                try {
                    const lockRes = await client.query(`select lock_date::text as "lockDate" from tenant_settings where tenant_id = $1`, [tenantId]);
                    const lockDate = lockRes.rows[0]?.lockDate ?? null;
                    if (lockDate && body.issueDate <= lockDate) {
                        throw new Error(`Tanggal transaksi terkunci (lock date ${lockDate}).`);
                    }
                }
                catch (err) {
                    if (err?.code !== "42P01")
                        throw err;
                }
                const computed = await computeInvoiceItems(client, tenantId, body.type, body.items);
                const subtotal = roundMoney(computed.reduce((s, i) => s + i.lineTotal, 0));
                const taxTotal = roundMoney(computed.reduce((s, i) => s + i.taxAmount, 0));
                const shippingCost = roundMoney(Number(body.shippingCost ?? 0));
                const feeCost = roundMoney(Number(body.feeCost ?? 0));
                const deduction = roundMoney(Number(body.deduction ?? 0));
                const downPayment = roundMoney(Number(body.downPayment ?? 0));
                const total = roundMoney(Math.max(0, subtotal + taxTotal + shippingCost + feeCost - deduction));
                const termsCode = (body.termsCode ?? "").trim() || null;
                let dueDate = body.dueDate ?? null;
                if (!dueDate && termsCode) {
                    try {
                        const termsRes = await client.query(`
              select days::int as days
              from payment_terms
              where tenant_id = $1 and code = $2 and is_active = true
              limit 1
              `, [tenantId, termsCode]);
                        const days = termsRes.rows[0]?.days;
                        if (typeof days === "number" && Number.isFinite(days)) {
                            dueDate = addDaysISO(body.issueDate, days);
                        }
                    }
                    catch (err) {
                        if (err?.code !== "42P01")
                            throw err;
                    }
                }
                let invoiceNo = (body.invoiceNo ?? "").trim();
                if (!invoiceNo) {
                    try {
                        const settingsRes = await client.query(`
              select invoice_prefix, purchase_invoice_prefix, next_invoice_seq, next_purchase_invoice_seq
              from tenant_settings
              where tenant_id = $1
              for update
              `, [tenantId]);
                        if (settingsRes.rows.length === 0) {
                            await client.query(`
                insert into tenant_settings (tenant_id)
                values ($1)
                on conflict (tenant_id) do nothing
                `, [tenantId]);
                            settingsRes.rows = (await client.query(`
                  select invoice_prefix, purchase_invoice_prefix, next_invoice_seq, next_purchase_invoice_seq
                  from tenant_settings
                  where tenant_id = $1
                  for update
                  `, [tenantId])).rows;
                        }
                        const s = settingsRes.rows[0];
                        const seq = body.type === "sales" ? s.next_invoice_seq : s.next_purchase_invoice_seq;
                        const prefix = body.type === "sales" ? s.invoice_prefix : s.purchase_invoice_prefix;
                        const padded = String(Math.max(1, Number(seq || 1))).padStart(5, "0");
                        invoiceNo = `${prefix}${padded}`;
                        if (body.type === "sales") {
                            await client.query(`update tenant_settings set next_invoice_seq = $2, updated_at = now() where tenant_id = $1`, [tenantId, Math.max(1, Number(seq || 1)) + 1]);
                        }
                        else {
                            await client.query(`update tenant_settings set next_purchase_invoice_seq = $2, updated_at = now() where tenant_id = $1`, [tenantId, Math.max(1, Number(seq || 1)) + 1]);
                        }
                    }
                    catch (err) {
                        if (err?.code !== "42P01")
                            throw err;
                        invoiceNo = `INV-${randomUUID().slice(0, 8).toUpperCase()}`;
                    }
                }
                const invRes = await client.query(`
          insert into invoices (
            tenant_id,
            type,
            contact_id,
            invoice_no,
            issue_date,
            due_date,
            terms_code,
            warehouse_id,
            status,
            currency,
            subtotal,
            tax_total,
            total,
            shipping_cost,
            fee_cost,
            deduction,
            down_payment,
            reference,
            tag,
            sales_person,
            note,
            message,
            ship_to,
            carrier
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
          returning id
          `, [
                    tenantId,
                    body.type,
                    body.contactId,
                    invoiceNo,
                    body.issueDate,
                    dueDate,
                    termsCode,
                    body.warehouseId ?? null,
                    body.currency ?? "IDR",
                    subtotal,
                    taxTotal,
                    total,
                    shippingCost,
                    feeCost,
                    deduction,
                    downPayment,
                    body.reference ?? null,
                    body.tag ?? null,
                    body.salesPerson ?? null,
                    body.note ?? null,
                    body.message ?? null,
                    body.shipTo ?? null,
                    body.carrier ?? null,
                ]);
                const invoiceId = invRes.rows[0].id;
                for (const item of computed) {
                    const accountId = item.accountId ??
                        (await (async () => {
                            const defaults = await getDefaultAccounts(client, tenantId, [
                                body.type === "sales" ? "revenue" : "expense",
                            ]);
                            return (defaults.get(body.type === "sales" ? "revenue" : "expense") ?? null);
                        })());
                    await client.query(`
            insert into invoice_items (
              tenant_id,
              invoice_id,
              product_id,
              account_id,
              description,
              qty,
              unit_price,
              tax_rate,
              line_total
            )
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
            `, [
                        tenantId,
                        invoiceId,
                        item.productId,
                        accountId,
                        item.description,
                        item.qty,
                        item.unitPrice,
                        item.taxRate,
                        item.lineTotal,
                    ]);
                }
                const full = await client.query(`
          select
            i.id,
            i.type,
            i.contact_id as "contactId",
            i.invoice_no as "invoiceNo",
            i.issue_date as "issueDate",
            i.due_date as "dueDate",
            i.terms_code as "termsCode",
            i.warehouse_id as "warehouseId",
            i.status,
            i.currency,
            i.subtotal,
            i.tax_total as "taxTotal",
            i.total,
            i.shipping_cost as "shippingCost",
            i.fee_cost as "feeCost",
            i.deduction,
            i.down_payment as "downPayment",
            i.reference,
            i.tag,
            i.sales_person as "salesPerson",
            i.note,
            i.message,
            i.ship_to as "shipTo",
            i.carrier,
            i.created_at as "createdAt"
          from invoices i
          where i.tenant_id = $1 and i.id = $2
          `, [tenantId, invoiceId]);
                await client.query("commit");
                return full.rows[0];
            }
            catch (err) {
                await client.query("rollback");
                throw app.httpErrors.badRequest(err?.message ?? "invalid invoice");
            }
        });
    });
    app.get("/invoices", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            type: z.enum(["sales", "purchase"]).optional(),
            status: z.enum(["draft", "issued", "paid", "cancelled"]).optional(),
            limit: z.coerce.number().int().min(1).max(200).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["i.tenant_id = $1"];
            if (query.type) {
                values.push(query.type);
                where.push(`i.type = $${values.length}`);
            }
            if (query.status) {
                values.push(query.status);
                where.push(`i.status = $${values.length}`);
            }
            values.push(query.limit ?? 50);
            const res = await client.query(`
        select
          i.id,
          i.type,
          i.invoice_no as "invoiceNo",
          i.issue_date as "issueDate",
          i.due_date as "dueDate",
          i.status,
          i.currency,
          i.total,
          c.name as "contactName",
          (
            select coalesce(sum(p.amount), 0)
            from payments p
            where p.tenant_id = i.tenant_id and p.invoice_id = i.id
          ) as "paidTotal",
          i.created_at as "createdAt"
        from invoices i
        join contacts c on c.id = i.contact_id
        where ${where.join(" and ")}
        order by i.issue_date desc, i.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.get("/invoices/:id", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const invoiceId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const headerRes = await client.query(`
        select
          i.id,
          i.type,
          i.contact_id as "contactId",
          c.name as "contactName",
          i.invoice_no as "invoiceNo",
          i.issue_date as "issueDate",
          i.due_date as "dueDate",
          i.terms_code as "termsCode",
          i.warehouse_id as "warehouseId",
          i.status,
          i.currency,
          i.subtotal,
          i.tax_total as "taxTotal",
          i.total,
          i.shipping_cost as "shippingCost",
          i.fee_cost as "feeCost",
          i.deduction,
          i.down_payment as "downPayment",
          i.reference,
          i.tag,
          i.sales_person as "salesPerson",
          i.note,
          i.message,
          i.ship_to as "shipTo",
          i.carrier,
          (
            select coalesce(sum(p.amount), 0)
            from payments p
            where p.tenant_id = i.tenant_id and p.invoice_id = i.id
          ) as "paidTotal",
          i.created_at as "createdAt"
        from invoices i
        join contacts c on c.id = i.contact_id
        where i.tenant_id = $1 and i.id = $2
        `, [tenantId, invoiceId]);
            const header = headerRes.rows[0];
            if (!header)
                throw app.httpErrors.notFound();
            const itemsRes = await client.query(`
        select
          it.id,
          it.product_id as "productId",
          it.account_id as "accountId",
          it.description,
          it.qty,
          it.unit_price as "unitPrice",
          it.tax_rate as "taxRate",
          it.line_total as "lineTotal",
          p.name as "productName",
          a.code as "accountCode",
          a.name as "accountName",
          it.created_at as "createdAt"
        from invoice_items it
        left join products p on p.id = it.product_id
        left join chart_accounts a on a.id = it.account_id
        where it.tenant_id = $1 and it.invoice_id = $2
        order by it.created_at asc
        `, [tenantId, invoiceId]);
            const paymentsRes = await client.query(`
        select id, paid_at as "paidAt", amount, method, reference, created_at as "createdAt"
        from payments
        where tenant_id = $1 and invoice_id = $2
        order by paid_at asc
        `, [tenantId, invoiceId]);
            return { ...header, items: itemsRes.rows, payments: paymentsRes.rows };
        });
    });
    app.delete("/invoices/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const invoiceId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            const st = await client.query(`select status from invoices where tenant_id = $1 and id = $2`, [tenantId, invoiceId]);
            const row = st.rows[0];
            if (!row)
                throw app.httpErrors.notFound("invoice not found");
            if (row.status === "paid")
                throw app.httpErrors.badRequest("invoice already paid");
            await client.query(`
        update invoices
        set status = 'cancelled'
        where tenant_id = $1 and id = $2
        `, [tenantId, invoiceId]);
            return { ok: true };
        });
    });
    app.post("/invoices/:id/issue", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const invoiceId = z.string().uuid().parse(req.params.id);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const invRes = await client.query(`
          select id, type, status, subtotal, tax_total, total, issue_date, shipping_cost, fee_cost, deduction, down_payment
          from invoices
          where tenant_id = $1 and id = $2
          `, [tenantId, invoiceId]);
                const invoice = invRes.rows[0];
                if (!invoice)
                    throw app.httpErrors.notFound();
                if (invoice.status !== "draft") {
                    throw app.httpErrors.badRequest("invoice must be draft");
                }
                const itemRes = await client.query(`
          select account_id, line_total, tax_rate
          from invoice_items
          where tenant_id = $1 and invoice_id = $2
          `, [tenantId, invoiceId]);
                const baseKey = invoice.type === "sales" ? "revenue" : "expense";
                const requiredKeys = invoice.type === "sales"
                    ? ["ar", baseKey, "tax_payable"]
                    : ["ap", baseKey, "tax_receivable"];
                const defaults = await getDefaultAccounts(client, tenantId, requiredKeys);
                const arId = defaults.get("ar") ?? null;
                const apId = defaults.get("ap") ?? null;
                const baseDefaultId = defaults.get(baseKey) ?? null;
                const taxPayableId = defaults.get("tax_payable") ?? null;
                const taxReceivableId = defaults.get("tax_receivable") ?? null;
                if (invoice.type === "sales" && !arId) {
                    throw app.httpErrors.badRequest("missing ar default; init first");
                }
                if (invoice.type === "purchase" && !apId) {
                    throw app.httpErrors.badRequest("missing ap default; init first");
                }
                if (!baseDefaultId) {
                    throw app.httpErrors.badRequest("missing base default; init first");
                }
                if (invoice.tax_total > 0) {
                    if (invoice.type === "sales" && !taxPayableId) {
                        throw app.httpErrors.badRequest("missing tax_payable; init first");
                    }
                    if (invoice.type === "purchase" && !taxReceivableId) {
                        throw app.httpErrors.badRequest("missing tax_receivable; init first");
                    }
                }
                const entryRes = await client.query(`
          insert into journal_entries (tenant_id, entry_date, memo, source_type, source_id, created_by)
          values ($1, $2::date, $3, 'invoice', $4, $5)
          returning id
          `, [
                    tenantId,
                    invoice.issue_date,
                    `issue invoice ${invoiceId}`,
                    invoiceId,
                    req.user?.userId ?? null,
                ]);
                const entryId = entryRes.rows[0].id;
                if (invoice.type === "sales") {
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [tenantId, entryId, arId, "Accounts Receivable", invoice.total, 0]);
                }
                else {
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [tenantId, entryId, apId, "Accounts Payable", 0, invoice.total]);
                }
                const sums = new Map();
                for (const it of itemRes.rows) {
                    const acc = it.account_id ?? baseDefaultId;
                    sums.set(acc, roundMoney((sums.get(acc) ?? 0) + Number(it.line_total)));
                }
                const extraCharges = roundMoney(Number(invoice.shipping_cost ?? 0) + Number(invoice.fee_cost ?? 0));
                if (extraCharges > 0) {
                    sums.set(baseDefaultId, roundMoney((sums.get(baseDefaultId) ?? 0) + extraCharges));
                }
                for (const [accId, amount] of sums) {
                    if (amount === 0)
                        continue;
                    if (invoice.type === "sales") {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, entryId, accId, "Revenue", 0, amount]);
                    }
                    else {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, entryId, accId, "Expense", amount, 0]);
                    }
                }
                if (invoice.tax_total > 0) {
                    if (invoice.type === "sales") {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, entryId, taxPayableId, "Tax Payable", 0, invoice.tax_total]);
                    }
                    else {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [
                            tenantId,
                            entryId,
                            taxReceivableId,
                            "Tax Receivable",
                            invoice.tax_total,
                            0,
                        ]);
                    }
                }
                const deduction = roundMoney(Number(invoice.deduction ?? 0));
                if (deduction > 0) {
                    if (invoice.type === "sales") {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, entryId, baseDefaultId, "Discount", deduction, 0]);
                    }
                    else {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, entryId, baseDefaultId, "Discount", 0, deduction]);
                    }
                }
                const downPayment = roundMoney(Number(invoice.down_payment ?? 0));
                const dpAmount = roundMoney(Math.min(downPayment, Number(invoice.total ?? 0)));
                if (dpAmount > 0) {
                    const defaultsRes = await client.query(`
            select key, account_id
            from account_defaults
            where tenant_id = $1 and key in ('cash','ar','ap')
            `, [tenantId]);
                    const defaults2 = new Map(defaultsRes.rows.map((r) => [r.key, r.account_id]));
                    const cashId = defaults2.get("cash");
                    const arId2 = defaults2.get("ar");
                    const apId2 = defaults2.get("ap");
                    if (!cashId || (!arId2 && invoice.type === "sales") || (!apId2 && invoice.type === "purchase")) {
                        throw app.httpErrors.badRequest("missing account defaults; init first");
                    }
                    await client.query(`
            insert into payments (tenant_id, invoice_id, paid_at, amount, method, reference)
            values ($1,$2,$3::timestamptz,$4,$5,$6)
            `, [tenantId, invoiceId, invoice.issue_date, dpAmount, "Down Payment", null]);
                    const payEntryRes = await client.query(`
            insert into journal_entries (tenant_id, entry_date, memo, source_type, source_id, created_by)
            values ($1, $2::date, $3, 'payment', $4, $5)
            returning id
            `, [
                        tenantId,
                        invoice.issue_date,
                        `down payment invoice ${invoiceId}`,
                        invoiceId,
                        req.user?.userId ?? null,
                    ]);
                    const payEntryId = payEntryRes.rows[0].id;
                    if (invoice.type === "sales") {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, payEntryId, cashId, "Cash/Bank", dpAmount, 0]);
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, payEntryId, arId2, "Accounts Receivable", 0, dpAmount]);
                    }
                    else {
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, payEntryId, apId2, "Accounts Payable", dpAmount, 0]);
                        await client.query(`
              insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
              values ($1,$2,$3,$4,$5,$6)
              `, [tenantId, payEntryId, cashId, "Cash/Bank", 0, dpAmount]);
                    }
                }
                const paidRes = await client.query(`
          select coalesce(sum(amount), 0) as paid_total
          from payments
          where tenant_id = $1 and invoice_id = $2
          `, [tenantId, invoiceId]);
                const paidTotal = Number(paidRes.rows[0]?.paid_total ?? 0);
                const status = paidTotal >= Number(invoice.total) ? "paid" : "issued";
                const upd = await client.query(`
          update invoices
          set status = $1
          where tenant_id = $2 and id = $3
          returning id, status
          `, [status, tenantId, invoiceId]);
                await client.query("commit");
                return { ...upd.rows[0], paidTotal };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/invoices/:id/pay", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const invoiceId = z.string().uuid().parse(req.params.id);
        const body = PayInvoiceBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const invRes = await client.query(`
          select id, type, status, total
          from invoices
          where tenant_id = $1 and id = $2
          `, [tenantId, invoiceId]);
                const invoice = invRes.rows[0];
                if (!invoice)
                    throw app.httpErrors.notFound();
                if (invoice.status !== "issued" && invoice.status !== "paid") {
                    throw app.httpErrors.badRequest("invoice must be issued/paid");
                }
                const defaultsRes = await client.query(`
          select key, account_id
          from account_defaults
          where tenant_id = $1 and key in ('cash','ar','ap')
          `, [tenantId]);
                const defaults = new Map(defaultsRes.rows.map((r) => [r.key, r.account_id]));
                const cashId = defaults.get("cash");
                const arId = defaults.get("ar");
                const apId = defaults.get("ap");
                if (!cashId || (!arId && invoice.type === "sales") || (!apId && invoice.type === "purchase")) {
                    throw app.httpErrors.badRequest("missing account defaults; init first");
                }
                await client.query(`
          insert into payments (tenant_id, invoice_id, paid_at, amount, method, reference)
          values ($1,$2,coalesce($3, now()),$4,$5,$6)
          `, [
                    tenantId,
                    invoiceId,
                    body.paidAt ?? null,
                    body.amount,
                    body.method ?? null,
                    body.reference ?? null,
                ]);
                const entryRes = await client.query(`
          insert into journal_entries (tenant_id, entry_date, memo, source_type, source_id, created_by)
          values ($1, current_date, $2, 'payment', $3, $4)
          returning id
          `, [
                    tenantId,
                    `payment invoice ${invoiceId}`,
                    invoiceId,
                    req.user?.userId ?? null,
                ]);
                const entryId = entryRes.rows[0].id;
                if (invoice.type === "sales") {
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [tenantId, entryId, cashId, "Cash/Bank", body.amount, 0]);
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [tenantId, entryId, arId, "Accounts Receivable", 0, body.amount]);
                }
                else {
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [tenantId, entryId, apId, "Accounts Payable", body.amount, 0]);
                    await client.query(`
            insert into journal_lines (tenant_id, entry_id, account_id, description, debit, credit)
            values ($1,$2,$3,$4,$5,$6)
            `, [tenantId, entryId, cashId, "Cash/Bank", 0, body.amount]);
                }
                const paidRes = await client.query(`
          select coalesce(sum(amount), 0) as paid_total
          from payments
          where tenant_id = $1 and invoice_id = $2
          `, [tenantId, invoiceId]);
                const paidTotal = Number(paidRes.rows[0]?.paid_total ?? 0);
                const status = paidTotal >= Number(invoice.total) ? "paid" : "issued";
                const upd = await client.query(`
          update invoices
          set status = $1
          where tenant_id = $2 and id = $3
          returning id, status
          `, [status, tenantId, invoiceId]);
                await client.query("commit");
                return { ...upd.rows[0], paidTotal };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/reports/profit-loss", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          a.type,
          a.id as "accountId",
          a.code,
          a.name,
          coalesce(sum(jl.debit), 0) as debit,
          coalesce(sum(jl.credit), 0) as credit
        from chart_accounts a
        left join journal_lines jl on jl.account_id = a.id and jl.tenant_id = a.tenant_id
        left join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
        where
          a.tenant_id = $1
          and a.type in ('revenue','expense')
          and je.entry_date >= $2::date
          and je.entry_date <= $3::date
        group by a.type, a.id, a.code, a.name
        order by a.type asc, a.code asc
        `, [tenantId, query.from, query.to]);
            const revenue = res.rows
                .filter((r) => r.type === "revenue")
                .map((r) => ({
                accountId: r.accountId,
                code: r.code,
                name: r.name,
                amount: roundMoney(Number(r.credit) - Number(r.debit)),
            }));
            const expense = res.rows
                .filter((r) => r.type === "expense")
                .map((r) => ({
                accountId: r.accountId,
                code: r.code,
                name: r.name,
                amount: roundMoney(Number(r.debit) - Number(r.credit)),
            }));
            const revenueTotal = roundMoney(revenue.reduce((s, r) => s + r.amount, 0));
            const expenseTotal = roundMoney(expense.reduce((s, r) => s + r.amount, 0));
            const netIncome = roundMoney(revenueTotal - expenseTotal);
            return { from: query.from, to: query.to, revenue, expense, revenueTotal, expenseTotal, netIncome };
        });
    });
    app.get("/reports/balance-sheet", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          a.type,
          a.id as "accountId",
          a.code,
          a.name,
          coalesce(sum(jl.debit), 0) as debit,
          coalesce(sum(jl.credit), 0) as credit
        from chart_accounts a
        left join journal_lines jl on jl.account_id = a.id and jl.tenant_id = a.tenant_id
        left join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
        where
          a.tenant_id = $1
          and a.type in ('asset','liability','equity')
          and je.entry_date <= $2::date
        group by a.type, a.id, a.code, a.name
        order by a.type asc, a.code asc
        `, [tenantId, query.asOf]);
            const toBalance = (type, debit, credit) => {
                const d = Number(debit);
                const c = Number(credit);
                if (type === "asset")
                    return roundMoney(d - c);
                return roundMoney(c - d);
            };
            const assets = res.rows
                .filter((r) => r.type === "asset")
                .map((r) => ({
                accountId: r.accountId,
                code: r.code,
                name: r.name,
                balance: toBalance("asset", r.debit, r.credit),
            }));
            const liabilities = res.rows
                .filter((r) => r.type === "liability")
                .map((r) => ({
                accountId: r.accountId,
                code: r.code,
                name: r.name,
                balance: toBalance("liability", r.debit, r.credit),
            }));
            const equity = res.rows
                .filter((r) => r.type === "equity")
                .map((r) => ({
                accountId: r.accountId,
                code: r.code,
                name: r.name,
                balance: toBalance("equity", r.debit, r.credit),
            }));
            const assetsTotal = roundMoney(assets.reduce((s, a) => s + a.balance, 0));
            const liabilitiesTotal = roundMoney(liabilities.reduce((s, a) => s + a.balance, 0));
            const equityTotal = roundMoney(equity.reduce((s, a) => s + a.balance, 0));
            return { asOf: query.asOf, assets, liabilities, equity, assetsTotal, liabilitiesTotal, equityTotal };
        });
    });
    app.get("/reports/cash-flow", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const defaults = await getDefaultAccounts(client, tenantId, ["cash"]);
            const cashId = defaults.get("cash");
            if (!cashId)
                throw app.httpErrors.badRequest("missing cash default; init first");
            const res = await client.query(`
        select
          coalesce(sum(jl.debit), 0) as debit,
          coalesce(sum(jl.credit), 0) as credit
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id and je.tenant_id = jl.tenant_id
        where
          jl.tenant_id = $1
          and jl.account_id = $2
          and je.entry_date >= $3::date
          and je.entry_date <= $4::date
        `, [tenantId, cashId, query.from, query.to]);
            const debit = Number(res.rows[0]?.debit ?? 0);
            const credit = Number(res.rows[0]?.credit ?? 0);
            const netChange = roundMoney(debit - credit);
            return { from: query.from, to: query.to, cashAccountId: cashId, netChange };
        });
    });
    app.get("/attachments/:id", async (req, reply) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          id,
          file_name as "fileName",
          mime_type as "mimeType",
          size_bytes as "sizeBytes",
          storage_key as "storageKey"
        from attachments
        where tenant_id = $1 and id = $2
        `, [tenantId, params.id]);
            const row = res.rows[0];
            if (!row)
                throw app.httpErrors.notFound();
            const fullPath = path.join(uploadRootDir(), row.storageKey);
            try {
                await fsp.stat(fullPath);
            }
            catch {
                throw app.httpErrors.notFound();
            }
            reply.type(row.mimeType || "application/octet-stream");
            reply.header("content-disposition", `attachment; filename="${safeFileName(row.fileName || "file")}"`);
            return reply.send(fs.createReadStream(fullPath));
        });
    });
    app.delete("/attachments/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                await client.query(`update products set image_attachment_id = null where tenant_id = $1 and image_attachment_id = $2`, [tenantId, params.id]);
                await client.query(`update contacts set photo_attachment_id = null where tenant_id = $1 and photo_attachment_id = $2`, [tenantId, params.id]);
                await client.query(`update fixed_assets set image_attachment_id = null where tenant_id = $1 and image_attachment_id = $2`, [tenantId, params.id]);
                try {
                    await client.query(`update tenant_settings set company_logo_attachment_id = null, updated_at = now() where tenant_id = $1 and company_logo_attachment_id = $2`, [tenantId, params.id]);
                }
                catch (err) {
                    if (err?.code !== "42P01")
                        throw err;
                }
                const delRes = await client.query(`
          delete from attachments
          where tenant_id = $1 and id = $2
          returning storage_key as "storageKey"
          `, [tenantId, params.id]);
                if (delRes.rowCount === 0)
                    throw app.httpErrors.notFound();
                await client.query("commit");
                const storageKey = delRes.rows[0].storageKey;
                const fullPath = path.join(uploadRootDir(), storageKey);
                await fsp.unlink(fullPath).catch(() => { });
                return { ok: true };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/invoices/:id/attachments", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from invoices where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const res = await client.query(`
        select
          id,
          file_name as "fileName",
          mime_type as "mimeType",
          size_bytes as "sizeBytes",
          created_at as "createdAt"
        from attachments
        where tenant_id = $1 and source_type = 'invoice' and source_id = $2
        order by created_at desc
        `, [tenantId, params.id]);
            return {
                items: res.rows.map((r) => ({
                    ...r,
                    downloadUrl: attachmentDownloadUrl(r.id),
                })),
            };
        });
    });
    app.post("/invoices/:id/attachments", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from invoices where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const file = await req.file();
            if (!file)
                throw app.httpErrors.badRequest("file is required");
            const fileName = safeFileName(file.filename);
            const mimeType = String(file.mimetype || "application/octet-stream");
            const buf = await file.toBuffer();
            const { key } = await saveUploadToDisk(tenantId, fileName, buf);
            const sizeBytes = buf.length;
            const ins = await client.query(`
        insert into attachments (tenant_id, source_type, source_id, file_name, mime_type, size_bytes, storage_key)
        values ($1,'invoice',$2,$3,$4,$5,$6)
        returning id, created_at as "createdAt"
        `, [tenantId, params.id, fileName, mimeType, sizeBytes, key]);
            const row = ins.rows[0];
            return {
                id: row.id,
                fileName,
                mimeType,
                sizeBytes,
                createdAt: row.createdAt,
                downloadUrl: attachmentDownloadUrl(row.id),
            };
        });
    });
    app.get("/expenses/:id/attachments", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from expense_bills where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const res = await client.query(`
        select
          id,
          file_name as "fileName",
          mime_type as "mimeType",
          size_bytes as "sizeBytes",
          created_at as "createdAt"
        from attachments
        where tenant_id = $1 and source_type = 'expense' and source_id = $2
        order by created_at desc
        `, [tenantId, params.id]);
            return {
                items: res.rows.map((r) => ({
                    ...r,
                    downloadUrl: attachmentDownloadUrl(r.id),
                })),
            };
        });
    });
    app.post("/expenses/:id/attachments", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from expense_bills where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const file = await req.file();
            if (!file)
                throw app.httpErrors.badRequest("file is required");
            const fileName = safeFileName(file.filename);
            const mimeType = String(file.mimetype || "application/octet-stream");
            const buf = await file.toBuffer();
            const { key } = await saveUploadToDisk(tenantId, fileName, buf);
            const sizeBytes = buf.length;
            const ins = await client.query(`
        insert into attachments (tenant_id, source_type, source_id, file_name, mime_type, size_bytes, storage_key)
        values ($1,'expense',$2,$3,$4,$5,$6)
        returning id, created_at as "createdAt"
        `, [tenantId, params.id, fileName, mimeType, sizeBytes, key]);
            const row = ins.rows[0];
            return {
                id: row.id,
                fileName,
                mimeType,
                sizeBytes,
                createdAt: row.createdAt,
                downloadUrl: attachmentDownloadUrl(row.id),
            };
        });
    });
    app.post("/products/:id/image", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from products where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const file = await req.file();
            if (!file)
                throw app.httpErrors.badRequest("file is required");
            const fileName = safeFileName(file.filename);
            const mimeType = String(file.mimetype || "application/octet-stream");
            const buf = await file.toBuffer();
            const { key } = await saveUploadToDisk(tenantId, fileName, buf);
            const sizeBytes = buf.length;
            await client.query("begin");
            try {
                const ins = await client.query(`
          insert into attachments (tenant_id, source_type, source_id, file_name, mime_type, size_bytes, storage_key)
          values ($1,'product',$2,$3,$4,$5,$6)
          returning id, created_at as "createdAt"
          `, [tenantId, params.id, fileName, mimeType, sizeBytes, key]);
                const att = ins.rows[0];
                await client.query(`update products set image_attachment_id = $3 where tenant_id = $1 and id = $2`, [tenantId, params.id, att.id]);
                await client.query("commit");
                return {
                    id: att.id,
                    fileName,
                    mimeType,
                    sizeBytes,
                    createdAt: att.createdAt,
                    downloadUrl: attachmentDownloadUrl(att.id),
                };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/contacts/:id/photo", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from contacts where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const file = await req.file();
            if (!file)
                throw app.httpErrors.badRequest("file is required");
            const fileName = safeFileName(file.filename);
            const mimeType = String(file.mimetype || "application/octet-stream");
            const buf = await file.toBuffer();
            const { key } = await saveUploadToDisk(tenantId, fileName, buf);
            const sizeBytes = buf.length;
            await client.query("begin");
            try {
                const ins = await client.query(`
          insert into attachments (tenant_id, source_type, source_id, file_name, mime_type, size_bytes, storage_key)
          values ($1,'contact',$2,$3,$4,$5,$6)
          returning id, created_at as "createdAt"
          `, [tenantId, params.id, fileName, mimeType, sizeBytes, key]);
                const att = ins.rows[0];
                await client.query(`update contacts set photo_attachment_id = $3 where tenant_id = $1 and id = $2`, [tenantId, params.id, att.id]);
                await client.query("commit");
                return {
                    id: att.id,
                    fileName,
                    mimeType,
                    sizeBytes,
                    createdAt: att.createdAt,
                    downloadUrl: attachmentDownloadUrl(att.id),
                };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/fixed-assets/:id/image", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        return withTenantClient(tenantId, async (client) => {
            const exists = await client.query(`select 1 from fixed_assets where tenant_id = $1 and id = $2`, [tenantId, params.id]);
            if (exists.rowCount === 0)
                throw app.httpErrors.notFound();
            const file = await req.file();
            if (!file)
                throw app.httpErrors.badRequest("file is required");
            const fileName = safeFileName(file.filename);
            const mimeType = String(file.mimetype || "application/octet-stream");
            const buf = await file.toBuffer();
            const { key } = await saveUploadToDisk(tenantId, fileName, buf);
            const sizeBytes = buf.length;
            await client.query("begin");
            try {
                const ins = await client.query(`
          insert into attachments (tenant_id, source_type, source_id, file_name, mime_type, size_bytes, storage_key)
          values ($1,'fixed_asset',$2,$3,$4,$5,$6)
          returning id, created_at as "createdAt"
          `, [tenantId, params.id, fileName, mimeType, sizeBytes, key]);
                const att = ins.rows[0];
                await client.query(`update fixed_assets set image_attachment_id = $3 where tenant_id = $1 and id = $2`, [tenantId, params.id, att.id]);
                await client.query("commit");
                return {
                    id: att.id,
                    fileName,
                    mimeType,
                    sizeBytes,
                    createdAt: att.createdAt,
                    downloadUrl: attachmentDownloadUrl(att.id),
                };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/settings/company", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const res = await client.query(`
          select company_name as "companyName", company_logo_attachment_id as "logoId"
          from tenant_settings
          where tenant_id = $1
          `, [tenantId]);
                const row = res.rows[0] ?? { companyName: null, logoId: null };
                return { ...row, logoUrl: row.logoId ? attachmentDownloadUrl(row.logoId) : null };
            }
            catch (err) {
                if (err?.code === "42P01")
                    return { companyName: null, logoId: null, logoUrl: null };
                throw err;
            }
        });
    });
    app.put("/settings/company", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            companyName: z.string().max(200).optional(),
        })
            .parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const res = await client.query(`
          update tenant_settings
          set company_name = $2, updated_at = now()
          where tenant_id = $1
          returning company_name as "companyName", company_logo_attachment_id as "logoId"
          `, [tenantId, body.companyName ?? null]);
                const row = res.rows[0] ?? { companyName: null, logoId: null };
                return { ...row, logoUrl: row.logoId ? attachmentDownloadUrl(row.logoId) : null };
            }
            catch (err) {
                if (err?.code === "42P01")
                    throw app.httpErrors.badRequest("settings table not ready; run migrate");
                throw err;
            }
        });
    });
    app.post("/settings/company/logo", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            const file = await req.file();
            if (!file)
                throw app.httpErrors.badRequest("file is required");
            const fileName = safeFileName(file.filename);
            const mimeType = String(file.mimetype || "application/octet-stream");
            const buf = await file.toBuffer();
            const { key } = await saveUploadToDisk(tenantId, fileName, buf);
            const sizeBytes = buf.length;
            await client.query("begin");
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const ins = await client.query(`
          insert into attachments (tenant_id, source_type, source_id, file_name, mime_type, size_bytes, storage_key)
          values ($1,'company',null,$2,$3,$4,$5)
          returning id, created_at as "createdAt"
          `, [tenantId, fileName, mimeType, sizeBytes, key]);
                const att = ins.rows[0];
                await client.query(`
          update tenant_settings
          set company_logo_attachment_id = $2, updated_at = now()
          where tenant_id = $1
          `, [tenantId, att.id]);
                await client.query("commit");
                return { logoId: att.id, logoUrl: attachmentDownloadUrl(att.id) };
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.get("/settings/numbering", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const res = await client.query(`
          select
            invoice_prefix as "invoicePrefix",
            purchase_invoice_prefix as "purchaseInvoicePrefix",
            next_invoice_seq as "nextInvoiceSeq",
            next_purchase_invoice_seq as "nextPurchaseInvoiceSeq"
          from tenant_settings
          where tenant_id = $1
          `, [tenantId]);
                const row = res.rows[0] ?? {
                    invoicePrefix: null,
                    purchaseInvoicePrefix: null,
                    nextInvoiceSeq: null,
                    nextPurchaseInvoiceSeq: null,
                };
                return row;
            }
            catch (err) {
                if (err?.code === "42P01") {
                    return {
                        invoicePrefix: null,
                        purchaseInvoicePrefix: null,
                        nextInvoiceSeq: null,
                        nextPurchaseInvoiceSeq: null,
                    };
                }
                throw err;
            }
        });
    });
    app.put("/settings/numbering", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            invoicePrefix: z.string().max(40).optional(),
            purchaseInvoicePrefix: z.string().max(40).optional(),
            nextInvoiceSeq: z.coerce.number().int().min(1).max(999999999).optional(),
            nextPurchaseInvoiceSeq: z.coerce.number().int().min(1).max(999999999).optional(),
        })
            .parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const res = await client.query(`
          update tenant_settings
          set
            invoice_prefix = coalesce($2, invoice_prefix),
            purchase_invoice_prefix = coalesce($3, purchase_invoice_prefix),
            next_invoice_seq = coalesce($4, next_invoice_seq),
            next_purchase_invoice_seq = coalesce($5, next_purchase_invoice_seq),
            updated_at = now()
          where tenant_id = $1
          returning
            invoice_prefix as "invoicePrefix",
            purchase_invoice_prefix as "purchaseInvoicePrefix",
            next_invoice_seq as "nextInvoiceSeq",
            next_purchase_invoice_seq as "nextPurchaseInvoiceSeq"
          `, [
                    tenantId,
                    typeof body.invoicePrefix === "string" ? body.invoicePrefix.trim() : null,
                    typeof body.purchaseInvoicePrefix === "string" ? body.purchaseInvoicePrefix.trim() : null,
                    typeof body.nextInvoiceSeq === "number" ? body.nextInvoiceSeq : null,
                    typeof body.nextPurchaseInvoiceSeq === "number" ? body.nextPurchaseInvoiceSeq : null,
                ]);
                return res.rows[0];
            }
            catch (err) {
                if (err?.code === "42P01")
                    throw app.httpErrors.badRequest("settings table not ready; run migrate");
                throw err;
            }
        });
    });
    app.get("/settings/lock-date", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const res = await client.query(`select lock_date::text as "lockDate" from tenant_settings where tenant_id = $1`, [tenantId]);
                return res.rows[0] ?? { lockDate: null };
            }
            catch (err) {
                if (err?.code === "42P01")
                    return { lockDate: null };
                throw err;
            }
        });
    });
    app.put("/settings/lock-date", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            lockDate: z
                .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
                .optional(),
        })
            .parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            try {
                await client.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
                const hasLockDate = Object.prototype.hasOwnProperty.call(body, "lockDate");
                if (!hasLockDate) {
                    const res = await client.query(`select lock_date::text as "lockDate" from tenant_settings where tenant_id = $1`, [tenantId]);
                    return res.rows[0] ?? { lockDate: null };
                }
                const res = await client.query(`
          update tenant_settings
          set lock_date = $2, updated_at = now()
          where tenant_id = $1
          returning lock_date::text as "lockDate"
          `, [tenantId, body.lockDate ?? null]);
                return res.rows[0] ?? { lockDate: null };
            }
            catch (err) {
                if (err?.code === "42P01")
                    throw app.httpErrors.badRequest("settings table not ready; run migrate");
                throw err;
            }
        });
    });
    app.get("/settings/terms", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          select id, code, name, days, is_active as "isActive", created_at as "createdAt"
          from payment_terms
          where tenant_id = $1
          order by is_active desc, days asc, name asc
          `, [tenantId]);
                return { items: res.rows };
            }
            catch (err) {
                if (err?.code === "42P01")
                    return { items: [] };
                throw err;
            }
        });
    });
    app.post("/settings/terms", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            code: z.string().min(1).max(30),
            name: z.string().min(2).max(120),
            days: z.coerce.number().int().min(0).max(3650),
        })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into payment_terms (tenant_id, code, name, days)
        values ($1,$2,$3,$4)
        on conflict (tenant_id, code)
        do update set name = excluded.name, days = excluded.days, is_active = true, updated_at = now()
        returning id, code, name, days, is_active as "isActive", created_at as "createdAt"
        `, [tenantId, body.code.trim(), body.name.trim(), body.days]);
            return res.rows[0];
        });
    });
    app.patch("/settings/terms/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        const body = z
            .object({
            name: z.string().min(2).max(120).optional(),
            days: z.coerce.number().int().min(0).max(3650).optional(),
            isActive: z.coerce.boolean().optional(),
        })
            .parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update payment_terms
        set
          name = coalesce($3, name),
          days = coalesce($4, days),
          is_active = coalesce($5, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, code, name, days, is_active as "isActive", created_at as "createdAt"
        `, [tenantId, params.id, body.name ?? null, body.days ?? null, typeof body.isActive === "boolean" ? body.isActive : null]);
            if (res.rowCount === 0)
                throw app.httpErrors.notFound();
            return res.rows[0];
        });
    });
    app.get("/settings/taxes", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        return withTenantClient(tenantId, async (client) => {
            try {
                const res = await client.query(`
          select id, code, name, rate_pct as "ratePct", is_active as "isActive", created_at as "createdAt"
          from tax_rates
          where tenant_id = $1
          order by is_active desc, rate_pct asc, name asc
          `, [tenantId]);
                return { items: res.rows };
            }
            catch (err) {
                if (err?.code === "42P01")
                    return { items: [] };
                throw err;
            }
        });
    });
    app.post("/settings/taxes", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            code: z.string().min(1).max(30),
            name: z.string().min(2).max(120),
            ratePct: z.coerce.number().finite().min(0).max(100),
        })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into tax_rates (tenant_id, code, name, rate_pct)
        values ($1,$2,$3,$4)
        on conflict (tenant_id, code)
        do update set name = excluded.name, rate_pct = excluded.rate_pct, is_active = true, updated_at = now()
        returning id, code, name, rate_pct as "ratePct", is_active as "isActive", created_at as "createdAt"
        `, [tenantId, body.code.trim(), body.name.trim(), body.ratePct]);
            return res.rows[0];
        });
    });
    app.patch("/settings/taxes/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        const body = z
            .object({
            name: z.string().min(2).max(120).optional(),
            ratePct: z.coerce.number().finite().min(0).max(100).optional(),
            isActive: z.coerce.boolean().optional(),
        })
            .parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update tax_rates
        set
          name = coalesce($3, name),
          rate_pct = coalesce($4, rate_pct),
          is_active = coalesce($5, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, code, name, rate_pct as "ratePct", is_active as "isActive", created_at as "createdAt"
        `, [tenantId, params.id, body.name ?? null, body.ratePct ?? null, typeof body.isActive === "boolean" ? body.isActive : null]);
            if (res.rowCount === 0)
                throw app.httpErrors.notFound();
            return res.rows[0];
        });
    });
    app.get("/settings/tags", async (req) => {
        requireRoles(req, ["admin_tenant", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            scope: z.enum(["all", "sales", "purchase", "expense", "product", "contact", "fixed_asset"]).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            try {
                const values = [tenantId];
                const where = ["tenant_id = $1"];
                if (query.scope) {
                    values.push(query.scope);
                    where.push(`scope = $${values.length}`);
                }
                const res = await client.query(`
          select id, scope, name, is_active as "isActive", created_at as "createdAt"
          from tags
          where ${where.join(" and ")}
          order by is_active desc, scope asc, name asc
          `, values);
                return { items: res.rows };
            }
            catch (err) {
                if (err?.code === "42P01")
                    return { items: [] };
                throw err;
            }
        });
    });
    app.post("/settings/tags", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const body = z
            .object({
            scope: z.enum(["all", "sales", "purchase", "expense", "product", "contact", "fixed_asset"]).optional(),
            name: z.string().min(1).max(100),
        })
            .parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const scope = body.scope ?? "all";
            const res = await client.query(`
        insert into tags (tenant_id, scope, name)
        values ($1,$2,$3)
        on conflict (tenant_id, scope, name)
        do update set is_active = true, updated_at = now()
        returning id, scope, name, is_active as "isActive", created_at as "createdAt"
        `, [tenantId, scope, body.name.trim()]);
            return res.rows[0];
        });
    });
    app.patch("/settings/tags/:id", async (req) => {
        requireRoles(req, ["admin_tenant"]);
        const tenantId = req.tenantId;
        const params = z.object({ id: z.string().uuid() }).parse(req.params);
        const body = z
            .object({
            name: z.string().min(1).max(100).optional(),
            isActive: z.coerce.boolean().optional(),
        })
            .parse(req.body ?? {});
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update tags
        set
          name = coalesce($3, name),
          is_active = coalesce($4, is_active),
          updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, scope, name, is_active as "isActive", created_at as "createdAt"
        `, [tenantId, params.id, body.name ?? null, typeof body.isActive === "boolean" ? body.isActive : null]);
            if (res.rowCount === 0)
                throw app.httpErrors.notFound();
            return res.rows[0];
        });
    });
}
