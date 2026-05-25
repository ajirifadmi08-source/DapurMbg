package attendance

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"dapurmbg/services/hrms-api/internal/config"
	"dapurmbg/services/hrms-api/internal/pkg/geo"
	"dapurmbg/services/hrms-api/internal/repository/postgres"
	"dapurmbg/services/hrms-api/internal/repository/rediscache"
)

type Deps struct {
	Config         config.Config
	KitchenRepo    *postgres.KitchenRepo
	EmployeeRepo   *postgres.EmployeeRepo
	AttendanceRepo *postgres.AttendanceRepo
	Cache          *rediscache.Cache
}

type Service struct {
	cfg           config.Config
	kitchens      *postgres.KitchenRepo
	employees     *postgres.EmployeeRepo
	attendanceLog *postgres.AttendanceRepo
	cache         *rediscache.Cache
}

func NewService(d Deps) *Service {
	return &Service{
		cfg:           d.Config,
		kitchens:      d.KitchenRepo,
		employees:     d.EmployeeRepo,
		attendanceLog: d.AttendanceRepo,
		cache:         d.Cache,
	}
}

type RecordEventInput struct {
	TenantID    string
	KitchenID   string
	EmployeeID  string
	ShiftID     *string
	EventType   postgres.AttendanceEventType
	Source      string
	DeviceID    *string
	Latitude    *float64
	Longitude   *float64
	AccuracyM   *float64
	OccurredAt  *time.Time
	Now         time.Time
}

type RecordEventOutput struct {
	Log postgres.AttendanceLog `json:"log"`
}

func (s *Service) RecordEvent(ctx context.Context, in RecordEventInput) (RecordEventOutput, error) {
	if in.TenantID == "" || in.KitchenID == "" || in.EmployeeID == "" {
		return RecordEventOutput{}, errors.New("tenantId/kitchenId/employeeId is required")
	}
	if in.Source == "" {
		in.Source = "mobile"
	}
	if in.Now.IsZero() {
		in.Now = time.Now()
	}

	lockKey := fmt.Sprintf("att:lock:%s:%s", in.TenantID, in.EmployeeID)
	got, err := s.cache.SetNX(ctx, lockKey, "1", s.cfg.AttendanceProcessingLockTT)
	if err != nil {
		return RecordEventOutput{}, err
	}
	if !got {
		return RecordEventOutput{}, errors.New("attendance is busy, try again")
	}
	defer func() { _ = s.cache.Del(ctx, lockKey) }()

	emp, ok, err := s.employees.GetByID(ctx, in.TenantID, in.EmployeeID)
	if err != nil {
		return RecordEventOutput{}, err
	}
	if !ok {
		return RecordEventOutput{}, errors.New("employee not found")
	}
	if emp.Status != "active" {
		return RecordEventOutput{}, errors.New("employee not active")
	}

	assigned, err := s.employees.IsAssignedToKitchen(ctx, in.TenantID, in.EmployeeID, in.KitchenID, in.Now)
	if err != nil {
		return RecordEventOutput{}, err
	}
	if !assigned {
		return RecordEventOutput{}, errors.New("employee is not assigned to this kitchen")
	}

	kitchen, ok, err := s.kitchens.GetByID(ctx, in.TenantID, in.KitchenID)
	if err != nil {
		return RecordEventOutput{}, err
	}
	if !ok {
		return RecordEventOutput{}, errors.New("kitchen not found")
	}
	if !kitchen.IsActive {
		return RecordEventOutput{}, errors.New("kitchen not active")
	}

	occurredAt := in.Now
	if in.OccurredAt != nil && !in.OccurredAt.IsZero() {
		occurredAt = *in.OccurredAt
	}

	lastKey := fmt.Sprintf("att:last:%s:%s", in.TenantID, in.EmployeeID)
	var last struct {
		EventType string    `json:"eventType"`
		At        time.Time `json:"at"`
		LogID     int64     `json:"logId"`
	}
	if ok, err := s.cache.GetJSON(ctx, lastKey, &last); err == nil && ok {
		if last.EventType == string(in.EventType) && occurredAt.Sub(last.At) >= 0 && occurredAt.Sub(last.At) <= s.cfg.AttendanceDuplicateWindow {
			items, err := s.attendanceLog.List(ctx, in.TenantID, postgres.ListAttendanceFilters{
				EmployeeID: in.EmployeeID,
				Limit:      1,
			})
			if err == nil && len(items) == 1 && items[0].ID == last.LogID {
				return RecordEventOutput{Log: items[0]}, nil
			}
		}
	}

	var geoVerified bool
	var geoDistance *float64
	if in.Latitude != nil && in.Longitude != nil && kitchen.Latitude != nil && kitchen.Longitude != nil {
		d := geo.DistanceMeters(*in.Latitude, *in.Longitude, *kitchen.Latitude, *kitchen.Longitude)
		geoDistance = &d
		geoVerified = d <= float64(kitchen.GeofenceRadiusM)
	}

	created, err := s.attendanceLog.Insert(ctx, in.TenantID, postgres.AttendanceLog{
		TenantID:            in.TenantID,
		KitchenID:           in.KitchenID,
		EmployeeID:          in.EmployeeID,
		ShiftID:             in.ShiftID,
		EventType:           in.EventType,
		AttendanceTimestamp: occurredAt,
		Source:              in.Source,
		DeviceID:            in.DeviceID,
		Latitude:            in.Latitude,
		Longitude:           in.Longitude,
		AccuracyM:           in.AccuracyM,
		GeoVerified:         geoVerified,
		GeoDistanceM:        geoDistance,
	})
	if err != nil {
		return RecordEventOutput{}, err
	}

	b, _ := json.Marshal(struct {
		EventType string    `json:"eventType"`
		At        time.Time `json:"at"`
		LogID     int64     `json:"logId"`
	}{
		EventType: string(in.EventType),
		At:        occurredAt,
		LogID:     created.ID,
	})
	_ = s.cache.SetJSON(ctx, lastKey, json.RawMessage(b), 24*time.Hour)

	return RecordEventOutput{Log: created}, nil
}

func (s *Service) ListLogs(ctx context.Context, tenantID string, f postgres.ListAttendanceFilters) ([]postgres.AttendanceLog, error) {
	return s.attendanceLog.List(ctx, tenantID, f)
}

