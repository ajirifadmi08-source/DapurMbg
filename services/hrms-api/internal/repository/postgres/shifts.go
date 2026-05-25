package postgres

import (
	"context"
	"fmt"
	"time"

	"dapurmbg/services/hrms-api/internal/repository/rediscache"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type KitchenShift struct {
	ID           string `json:"id"`
	TenantID     string `json:"tenantId"`
	KitchenID    string `json:"kitchenId"`
	Name         string `json:"name"`
	StartTime    string `json:"startTime"`
	EndTime      string `json:"endTime"`
	BreakMinutes int    `json:"breakMinutes"`
	GraceMinutes int    `json:"graceMinutes"`
	IsActive     bool   `json:"isActive"`
}

type ShiftRepo struct {
	pool  *pgxpool.Pool
	cache *rediscache.Cache
}

func NewShiftRepo(pool *pgxpool.Pool, cache *rediscache.Cache) *ShiftRepo {
	return &ShiftRepo{pool: pool, cache: cache}
}

func (r *ShiftRepo) ListActiveByKitchen(ctx context.Context, tenantID, kitchenID string) ([]KitchenShift, error) {
	cacheKey := fmt.Sprintf("shifts:active:%s:%s", tenantID, kitchenID)
	var cached []KitchenShift
	if ok, err := r.cache.GetJSON(ctx, cacheKey, &cached); err == nil && ok {
		return cached, nil
	}

	var out []KitchenShift
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
      select id, tenant_id, kitchen_id, name,
        to_char(start_time, 'HH24:MI') as start_time,
        to_char(end_time, 'HH24:MI') as end_time,
        break_minutes, grace_minutes, is_active
      from kitchen_shifts
      where tenant_id = $1 and kitchen_id = $2 and is_active = true
      order by start_time asc
    `, tenantID, kitchenID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var s KitchenShift
			if err := rows.Scan(
				&s.ID,
				&s.TenantID,
				&s.KitchenID,
				&s.Name,
				&s.StartTime,
				&s.EndTime,
				&s.BreakMinutes,
				&s.GraceMinutes,
				&s.IsActive,
			); err != nil {
				return err
			}
			out = append(out, s)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	_ = r.cache.SetJSON(ctx, cacheKey, out, 2*time.Minute)
	return out, nil
}

