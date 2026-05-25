import { z } from "zod";
import { withTenantClient } from "../db/pool.js";
import { requireRoles } from "../rbac/authorize.js";
const CreateShiftBody = z.object({
    shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().min(1).max(100),
    startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
});
const CreateIngredientBody = z.object({
    name: z.string().min(2).max(200),
    uom: z.string().min(1).max(20),
});
const CreateInventoryMovementBody = z.object({
    ingredientId: z.string().uuid(),
    type: z.enum(["in", "out"]),
    qty: z.coerce.number().finite(),
    reason: z.string().min(2).max(200),
});
const CreateMenuItemBody = z.object({
    name: z.string().min(2).max(200),
});
const CreateProductionBatchBody = z.object({
    shiftId: z.string().uuid(),
    menuItemId: z.string().uuid(),
    plannedPortions: z.coerce.number().int().positive(),
});
const CreateBeneficiarySiteBody = z.object({
    name: z.string().min(2).max(200),
    address: z.string().min(3).max(500).optional(),
});
const CreateDeliveryBody = z.object({
    batchId: z.string().uuid(),
    siteId: z.string().uuid(),
    plannedQty: z.coerce.number().int().positive(),
});
const ConfirmDeliveryBody = z.object({
    deliveredQty: z.coerce.number().int().nonnegative(),
    deliveredAt: z.string().datetime().optional(),
});
export async function opsRoutes(app) {
    app.post("/shifts", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateShiftBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into kitchen_shifts (tenant_id, shift_date, name, start_time, end_time)
        values ($1,$2,$3,$4,$5)
        returning id, shift_date as "shiftDate", name, start_time as "startTime", end_time as "endTime", created_at as "createdAt"
        `, [tenantId, body.shiftDate, body.name.trim(), body.startTime, body.endTime]);
            return res.rows[0];
        });
    });
    app.get("/shifts", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["s.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`s.shift_date >= $${values.length}`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`s.shift_date <= $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          s.id,
          s.shift_date as "shiftDate",
          s.name,
          s.start_time as "startTime",
          s.end_time as "endTime",
          s.created_at as "createdAt"
        from kitchen_shifts s
        where ${where.join(" and ")}
        order by s.shift_date desc, s.start_time asc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/ingredients", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateIngredientBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into ingredients (tenant_id, name, uom)
        values ($1,$2,$3)
        returning id, name, uom, created_at as "createdAt"
        `, [tenantId, body.name.trim(), body.uom.trim()]);
            return res.rows[0];
        });
    });
    app.get("/inventory", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager", "viewer"]);
        const tenantId = req.tenantId;
        const limit = z.coerce.number().int().min(1).max(500).optional().parse(req.query?.limit ?? 200);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        select
          ii.ingredient_id as "ingredientId",
          i.name as "ingredientName",
          i.uom,
          ii.qty_on_hand as "qtyOnHand",
          ii.updated_at as "updatedAt"
        from inventory_items ii
        join ingredients i on i.id = ii.ingredient_id
        where ii.tenant_id = $1
        order by i.name asc
        limit $2
        `, [tenantId, limit]);
            return { items: res.rows };
        });
    });
    app.post("/inventory/movements", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateInventoryMovementBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            await client.query("begin");
            try {
                const movementRes = await client.query(`
          insert into inventory_movements (tenant_id, ingredient_id, type, qty, reason)
          values ($1,$2,$3,$4,$5)
          returning id, ingredient_id as "ingredientId", type, qty, reason, created_at as "createdAt"
          `, [tenantId, body.ingredientId, body.type, body.qty, body.reason.trim()]);
                const delta = body.type === "in" ? body.qty : -body.qty;
                await client.query(`
          insert into inventory_items (tenant_id, ingredient_id, qty_on_hand)
          values ($1,$2,$3)
          on conflict (tenant_id, ingredient_id)
          do update set qty_on_hand = inventory_items.qty_on_hand + excluded.qty_on_hand, updated_at = now()
          `, [tenantId, body.ingredientId, delta]);
                await client.query("commit");
                return movementRes.rows[0];
            }
            catch (err) {
                await client.query("rollback");
                throw err;
            }
        });
    });
    app.post("/menu-items", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateMenuItemBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into menu_items (tenant_id, name)
        values ($1,$2)
        returning id, name, created_at as "createdAt"
        `, [tenantId, body.name.trim()]);
            return res.rows[0];
        });
    });
    app.post("/production-batches", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateProductionBatchBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into production_batches (tenant_id, shift_id, menu_item_id, planned_portions)
        values ($1,$2,$3,$4)
        returning id, shift_id as "shiftId", menu_item_id as "menuItemId", planned_portions as "plannedPortions", produced_portions as "producedPortions", status, created_at as "createdAt"
        `, [tenantId, body.shiftId, body.menuItemId, body.plannedPortions]);
            return res.rows[0];
        });
    });
    app.get("/production-batches", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager", "viewer"]);
        const tenantId = req.tenantId;
        const query = z
            .object({
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            limit: z.coerce.number().int().min(1).max(500).optional(),
        })
            .parse(req.query);
        return withTenantClient(tenantId, async (client) => {
            const values = [tenantId];
            const where = ["pb.tenant_id = $1"];
            if (query.from) {
                values.push(query.from);
                where.push(`s.shift_date >= $${values.length}`);
            }
            if (query.to) {
                values.push(query.to);
                where.push(`s.shift_date <= $${values.length}`);
            }
            values.push(query.limit ?? 100);
            const res = await client.query(`
        select
          pb.id,
          pb.shift_id as "shiftId",
          s.shift_date as "shiftDate",
          s.name as "shiftName",
          pb.menu_item_id as "menuItemId",
          mi.name as "menuItemName",
          pb.planned_portions as "plannedPortions",
          pb.produced_portions as "producedPortions",
          pb.status,
          pb.created_at as "createdAt"
        from production_batches pb
        join kitchen_shifts s on s.id = pb.shift_id
        join menu_items mi on mi.id = pb.menu_item_id
        where ${where.join(" and ")}
        order by s.shift_date desc, pb.created_at desc
        limit $${values.length}
        `, values);
            return { items: res.rows };
        });
    });
    app.post("/beneficiary-sites", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateBeneficiarySiteBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into beneficiary_sites (tenant_id, name, address)
        values ($1,$2,$3)
        returning id, name, address, created_at as "createdAt"
        `, [tenantId, body.name.trim(), body.address ?? null]);
            return res.rows[0];
        });
    });
    app.post("/deliveries", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const body = CreateDeliveryBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        insert into deliveries (tenant_id, batch_id, site_id, planned_qty)
        values ($1,$2,$3,$4)
        returning id, batch_id as "batchId", site_id as "siteId", planned_qty as "plannedQty", delivered_qty as "deliveredQty", status, created_at as "createdAt"
        `, [tenantId, body.batchId, body.siteId, body.plannedQty]);
            return res.rows[0];
        });
    });
    app.post("/deliveries/:id/confirm", async (req) => {
        requireRoles(req, ["admin_tenant", "ops_manager"]);
        const tenantId = req.tenantId;
        const id = z.string().uuid().parse(req.params.id);
        const body = ConfirmDeliveryBody.parse(req.body);
        return withTenantClient(tenantId, async (client) => {
            const res = await client.query(`
        update deliveries
        set
          delivered_qty = $1,
          delivered_at = coalesce($2, now()),
          status = 'delivered'
        where tenant_id = $3 and id = $4
        returning id, batch_id as "batchId", site_id as "siteId", planned_qty as "plannedQty", delivered_qty as "deliveredQty", delivered_at as "deliveredAt", status
        `, [body.deliveredQty, body.deliveredAt ?? null, tenantId, id]);
            if (res.rowCount === 0)
                throw app.httpErrors.notFound();
            return res.rows[0];
        });
    });
}
