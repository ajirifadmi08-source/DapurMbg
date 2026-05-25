package postgres

import (
	"context"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AttendanceEventType string

const (
	EventClockIn  AttendanceEventType = "clock_in"
	EventClockOut AttendanceEventType = "clock_out"
)

type AttendanceLog struct {
	ID                 int64             `json:"id"`
	TenantID            string            `json:"tenantId"`
	KitchenID           string            `json:"kitchenId"`
	EmployeeID          string            `json:"employeeId"`
	ShiftID             *string           `json:"shiftId"`
	EventType           AttendanceEventType `json:"eventType"`
	AttendanceTimestamp time.Time         `json:"attendanceTimestamp"`
	Source              string            `json:"source"`
	DeviceID            *string           `json:"deviceId"`
	Latitude            *float64          `json:"latitude"`
	Longitude           *float64          `json:"longitude"`
	AccuracyM           *float64          `json:"accuracyM"`
	GeoVerified         bool              `json:"geoVerified"`
	GeoDistanceM        *float64          `json:"geoDistanceM"`
	CreatedAt           time.Time         `json:"createdAt"`
}

type AttendanceRepo struct {
	pool *pgxpool.Pool
}

func NewAttendanceRepo(pool *pgxpool.Pool) *AttendanceRepo {
	return &AttendanceRepo{pool: pool}
}

func (r *AttendanceRepo) Insert(ctx context.Context, tenantID string, in AttendanceLog) (AttendanceLog, error) {
	var out AttendanceLog
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
      insert into attendance_logs (
        tenant_id, kitchen_id, employee_id, shift_id, event_type, attendance_timestamp,
        source, device_id, latitude, longitude, accuracy_m, geo_verified, geo_distance_m
      )
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      returning id, tenant_id, kitchen_id, employee_id, shift_id, event_type, attendance_timestamp,
        source, device_id, latitude, longitude, accuracy_m, geo_verified, geo_distance_m, created_at
    `,
			tenantID,
			in.KitchenID,
			in.EmployeeID,
			in.ShiftID,
			string(in.EventType),
			in.AttendanceTimestamp,
			in.Source,
			in.DeviceID,
			in.Latitude,
			in.Longitude,
			in.AccuracyM,
			in.GeoVerified,
			in.GeoDistanceM,
		)
		var evType string
		if err := row.Scan(
			&out.ID,
			&out.TenantID,
			&out.KitchenID,
			&out.EmployeeID,
			&out.ShiftID,
			&evType,
			&out.AttendanceTimestamp,
			&out.Source,
			&out.DeviceID,
			&out.Latitude,
			&out.Longitude,
			&out.AccuracyM,
			&out.GeoVerified,
			&out.GeoDistanceM,
			&out.CreatedAt,
		); err != nil {
			return err
		}
		out.EventType = AttendanceEventType(evType)
		return nil
	})
	return out, err
}

type ListAttendanceFilters struct {
	KitchenID  string
	EmployeeID string
	From       *time.Time
	To         *time.Time
	Limit      int
}

func (r *AttendanceRepo) List(ctx context.Context, tenantID string, f ListAttendanceFilters) ([]AttendanceLog, error) {
	if f.Limit <= 0 || f.Limit > 500 {
		f.Limit = 100
	}

	var rowsOut []AttendanceLog
	err := withTenantTx(ctx, r.pool, tenantID, func(tx pgx.Tx) error {
		where := "where tenant_id = $1"
		args := []any{tenantID}

		argPos := 1
		add := func(cond string, v any) {
			argPos++
			where += " and " + cond + " $" + strconv.Itoa(argPos)
			args = append(args, v)
		}

		if f.KitchenID != "" {
			add("kitchen_id = ", f.KitchenID)
		}
		if f.EmployeeID != "" {
			add("employee_id = ", f.EmployeeID)
		}
		if f.From != nil {
			add("attendance_timestamp >= ", *f.From)
		}
		if f.To != nil {
			add("attendance_timestamp < ", *f.To)
		}

		argPos++
		args = append(args, f.Limit)

		q := `
      select id, tenant_id, kitchen_id, employee_id, shift_id, event_type, attendance_timestamp,
        source, device_id, latitude, longitude, accuracy_m, geo_verified, geo_distance_m, created_at
      from attendance_logs
      ` + where + `
      order by attendance_timestamp desc
      limit $` + strconv.Itoa(argPos)

		rows, err := tx.Query(ctx, q, args...)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var r AttendanceLog
			var evType string
			if err := rows.Scan(
				&r.ID,
				&r.TenantID,
				&r.KitchenID,
				&r.EmployeeID,
				&r.ShiftID,
				&evType,
				&r.AttendanceTimestamp,
				&r.Source,
				&r.DeviceID,
				&r.Latitude,
				&r.Longitude,
				&r.AccuracyM,
				&r.GeoVerified,
				&r.GeoDistanceM,
				&r.CreatedAt,
			); err != nil {
				return err
			}
			r.EventType = AttendanceEventType(evType)
			rowsOut = append(rowsOut, r)
		}
		return rows.Err()
	})
	return rowsOut, err
}
