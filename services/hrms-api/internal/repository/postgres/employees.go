package postgres

import (
	"context"
	"fmt"
	"time"

	"dapurmbg/services/hrms-api/internal/repository/rediscache"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Employee struct {
	ID         string  `json:"id"`
	TenantID   string  `json:"tenantId"`
	EmployeeNo string  `json:"employeeNo"`
	FullName   string  `json:"fullName"`
	Email      *string `json:"email"`
	Phone      *string `json:"phone"`
	RoleType   string  `json:"roleType"`
	Status     string  `json:"status"`
}

type EmployeeRepo struct {
	pool  *pgxpool.Pool
	cache *rediscache.Cache
}

func NewEmployeeRepo(pool *pgxpool.Pool, cache *rediscache.Cache) *EmployeeRepo {
	return &EmployeeRepo{pool: pool, cache: cache}
}

func (r *EmployeeRepo) GetByID(ctx context.Context, tenantID, employeeID string) (Employee, bool, error) {
	cacheKey := fmt.Sprintf("employee:%s:%s", tenantID, employeeID)
	var cached Employee
	if ok, err := r.cache.GetJSON(ctx, cacheKey, &cached); err == nil && ok {
		return cached, true, nil
	}

	var out Employee
	var found bool
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
      select id, tenant_id, employee_no, full_name, email, phone, role_type, status
      from employees
      where id = $1
    `, employeeID)
		if err := row.Scan(
			&out.ID,
			&out.TenantID,
			&out.EmployeeNo,
			&out.FullName,
			&out.Email,
			&out.Phone,
			&out.RoleType,
			&out.Status,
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
		return Employee{}, false, err
	}
	if !found {
		return Employee{}, false, nil
	}
	_ = r.cache.SetJSON(ctx, cacheKey, out, 10*time.Minute)
	return out, true, nil
}

func (r *EmployeeRepo) IsAssignedToKitchen(ctx context.Context, tenantID, employeeID, kitchenID string, at time.Time) (bool, error) {
	cacheKey := fmt.Sprintf("assign:%s:%s:%s:%s", tenantID, kitchenID, employeeID, at.Format("2006-01-02"))
	var cached struct {
		Ok bool `json:"ok"`
	}
	if ok, err := r.cache.GetJSON(ctx, cacheKey, &cached); err == nil && ok {
		return cached.Ok, nil
	}

	var out bool
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
      select exists (
        select 1
        from employee_kitchen_assignments
        where tenant_id = $1
          and employee_id = $2
          and kitchen_id = $3
          and start_date <= $4::date
          and (end_date is null or end_date >= $4::date)
      )
    `, tenantID, employeeID, kitchenID, at)
		return row.Scan(&out)
	})
	if err != nil {
		return false, err
	}
	_ = r.cache.SetJSON(ctx, cacheKey, struct {
		Ok bool `json:"ok"`
	}{Ok: out}, 10*time.Minute)
	return out, nil
}

func (r *EmployeeRepo) ListAssignedEmployeeIDs(ctx context.Context, tenantID, kitchenID string, at time.Time, limit int) ([]string, error) {
	if limit <= 0 || limit > 20000 {
		limit = 5000
	}

	var out []string
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
      select distinct e.id
      from employees e
      join employee_kitchen_assignments a on a.employee_id = e.id and a.tenant_id = e.tenant_id
      where
        e.tenant_id = $1
        and e.status = 'active'
        and a.kitchen_id = $2
        and a.start_date <= $3::date
        and (a.end_date is null or a.end_date >= $3::date)
      order by e.id asc
      limit $4
    `, tenantID, kitchenID, at, limit)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return err
			}
			out = append(out, id)
		}
		return rows.Err()
	})
	return out, err
}
