package postgres

import (
	"context"
	"fmt"
	"time"

	"dapurmbg/services/hrms-api/internal/repository/rediscache"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Kitchen struct {
	ID              string   `json:"id"`
	TenantID        string   `json:"tenantId"`
	Code            string   `json:"code"`
	Name            string   `json:"name"`
	Latitude        *float64 `json:"latitude"`
	Longitude       *float64 `json:"longitude"`
	GeofenceRadiusM int      `json:"geofenceRadiusM"`
	Timezone        string   `json:"timezone"`
	IsActive        bool     `json:"isActive"`
}

type KitchenRepo struct {
	pool  *pgxpool.Pool
	cache *rediscache.Cache
}

func NewKitchenRepo(pool *pgxpool.Pool, cache *rediscache.Cache) *KitchenRepo {
	return &KitchenRepo{pool: pool, cache: cache}
}

func (r *KitchenRepo) GetByID(ctx context.Context, tenantID, kitchenID string) (Kitchen, bool, error) {
	cacheKey := fmt.Sprintf("kitchen:%s:%s", tenantID, kitchenID)
	var cached Kitchen
	if ok, err := r.cache.GetJSON(ctx, cacheKey, &cached); err == nil && ok {
		return cached, true, nil
	}

	var out Kitchen
	var found bool
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
      select id, tenant_id, code, name, latitude, longitude, geofence_radius_m, timezone, is_active
      from kitchens
      where id = $1
    `, kitchenID)
		if err := row.Scan(
			&out.ID,
			&out.TenantID,
			&out.Code,
			&out.Name,
			&out.Latitude,
			&out.Longitude,
			&out.GeofenceRadiusM,
			&out.Timezone,
			&out.IsActive,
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
		return Kitchen{}, false, err
	}
	if !found {
		return Kitchen{}, false, nil
	}
	_ = r.cache.SetJSON(ctx, cacheKey, out, 5*time.Minute)
	return out, true, nil
}

