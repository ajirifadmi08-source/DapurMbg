package postgres

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PayrollRun struct {
	ID          string    `json:"id"`
	TenantID    string    `json:"tenantId"`
	KitchenID   *string   `json:"kitchenId"`
	PeriodStart time.Time `json:"periodStart"`
	PeriodEnd   time.Time `json:"periodEnd"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type PayrollItem struct {
	ID             string    `json:"id"`
	TenantID       string    `json:"tenantId"`
	PayrollRunID   string    `json:"payrollRunId"`
	KitchenID      *string   `json:"kitchenId"`
	EmployeeID     string    `json:"employeeId"`
	ShiftCount     int       `json:"shiftCount"`
	OvertimeMin    int       `json:"overtimeMinutes"`
	BaseSalary     string    `json:"baseSalary"`
	GrossPay       string    `json:"grossPay"`
	NetPay         string    `json:"netPay"`
	AllowancesJSON string    `json:"allowances"`
	DeductionsJSON string    `json:"deductions"`
	CreatedAt      time.Time `json:"createdAt"`
}

type PayrollRepo struct {
	pool *pgxpool.Pool
}

func NewPayrollRepo(pool *pgxpool.Pool) *PayrollRepo {
	return &PayrollRepo{pool: pool}
}

func (r *PayrollRepo) GetRun(ctx context.Context, tenantID, runID string) (PayrollRun, bool, error) {
	var out PayrollRun
	var found bool
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
      select id, tenant_id, kitchen_id, period_start, period_end, status, created_at, updated_at
      from payroll_runs
      where tenant_id = $1 and id = $2
    `, tenantID, runID)
		if err := row.Scan(
			&out.ID,
			&out.TenantID,
			&out.KitchenID,
			&out.PeriodStart,
			&out.PeriodEnd,
			&out.Status,
			&out.CreatedAt,
			&out.UpdatedAt,
		); err != nil {
			if err == pgx.ErrNoRows {
				found = false
				return nil
			}
			return err
		}
		found = true
		return nil
	})
	if err != nil {
		return PayrollRun{}, false, err
	}
	if !found {
		return PayrollRun{}, false, nil
	}
	return out, true, nil
}

func (r *PayrollRepo) CreateRun(ctx context.Context, tenantID string, kitchenID *string, start, end time.Time) (PayrollRun, error) {
	var out PayrollRun
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
      insert into payroll_runs (tenant_id, kitchen_id, period_start, period_end, status)
      values ($1,$2,$3::date,$4::date,'draft')
      returning id, tenant_id, kitchen_id, period_start, period_end, status, created_at, updated_at
    `, tenantID, kitchenID, start, end)
		return row.Scan(
			&out.ID,
			&out.TenantID,
			&out.KitchenID,
			&out.PeriodStart,
			&out.PeriodEnd,
			&out.Status,
			&out.CreatedAt,
			&out.UpdatedAt,
		)
	})
	return out, err
}

func (r *PayrollRepo) SetRunStatus(ctx context.Context, tenantID, runID, status string) error {
	return withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `update payroll_runs set status = $1, updated_at = now() where id = $2`, status, runID)
		return err
	})
}

func (r *PayrollRepo) ListRuns(ctx context.Context, tenantID string, kitchenID *string, limit int) ([]PayrollRun, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	var out []PayrollRun
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		var rows pgx.Rows
		var err error
		if kitchenID != nil && *kitchenID != "" {
			rows, err = tx.Query(ctx, `
        select id, tenant_id, kitchen_id, period_start, period_end, status, created_at, updated_at
        from payroll_runs
        where tenant_id = $1 and kitchen_id = $2
        order by period_end desc, created_at desc
        limit $3
      `, tenantID, *kitchenID, limit)
		} else {
			rows, err = tx.Query(ctx, `
        select id, tenant_id, kitchen_id, period_start, period_end, status, created_at, updated_at
        from payroll_runs
        where tenant_id = $1
        order by period_end desc, created_at desc
        limit $2
      `, tenantID, limit)
		}
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var r PayrollRun
			if err := rows.Scan(
				&r.ID,
				&r.TenantID,
				&r.KitchenID,
				&r.PeriodStart,
				&r.PeriodEnd,
				&r.Status,
				&r.CreatedAt,
				&r.UpdatedAt,
			); err != nil {
				return err
			}
			out = append(out, r)
		}
		return rows.Err()
	})
	return out, err
}

func (r *PayrollRepo) ListRunItems(ctx context.Context, tenantID, runID string, limit int) ([]PayrollItem, error) {
	if limit <= 0 || limit > 5000 {
		limit = 500
	}
	var out []PayrollItem
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
      select id, tenant_id, payroll_run_id, kitchen_id, employee_id, shift_count, overtime_minutes,
        base_salary::text, gross_pay::text, net_pay::text, allowances::text, deductions::text, created_at
      from payroll_items
      where tenant_id = $1 and payroll_run_id = $2
      order by created_at desc
      limit $3
    `, tenantID, runID, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var it PayrollItem
			if err := rows.Scan(
				&it.ID,
				&it.TenantID,
				&it.PayrollRunID,
				&it.KitchenID,
				&it.EmployeeID,
				&it.ShiftCount,
				&it.OvertimeMin,
				&it.BaseSalary,
				&it.GrossPay,
				&it.NetPay,
				&it.AllowancesJSON,
				&it.DeductionsJSON,
				&it.CreatedAt,
			); err != nil {
				return err
			}
			out = append(out, it)
		}
		return rows.Err()
	})
	return out, err
}

type PayrollItemRow struct {
	KitchenID      *string
	EmployeeID     string
	ShiftCount     int
	OvertimeMin    int
	BaseSalary     int64
	GrossPay       int64
	NetPay         int64
	AllowancesJSON string
	DeductionsJSON string
}

func (r *PayrollRepo) ReplaceRunItems(ctx context.Context, tenantID, runID string, items []PayrollItemRow) error {
	return withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `delete from payroll_items where tenant_id = $1 and payroll_run_id = $2`, tenantID, runID); err != nil {
			return err
		}
		if len(items) == 0 {
			return nil
		}

		batch := &pgx.Batch{}
		for _, it := range items {
			batch.Queue(`
        insert into payroll_items (
          tenant_id, payroll_run_id, kitchen_id, employee_id,
          shift_count, overtime_minutes,
          base_salary, allowances, deductions, gross_pay, net_pay
        )
        values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11)
      `,
				tenantID,
				runID,
				it.KitchenID,
				it.EmployeeID,
				it.ShiftCount,
				it.OvertimeMin,
				it.BaseSalary,
				it.AllowancesJSON,
				it.DeductionsJSON,
				it.GrossPay,
				it.NetPay,
			)
		}

		br := tx.SendBatch(ctx, batch)
		defer br.Close()
		for range items {
			if _, err := br.Exec(); err != nil {
				return err
			}
		}
		return nil
	})
}
