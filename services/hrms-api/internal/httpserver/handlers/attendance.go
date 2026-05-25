package handlers

import (
	"net/http"
	"time"

	"dapurmbg/services/hrms-api/internal/httpserver/middleware"
	"dapurmbg/services/hrms-api/internal/repository/postgres"
	"dapurmbg/services/hrms-api/internal/usecase/attendance"
	"github.com/gin-gonic/gin"
)

type AttendanceHandler struct {
	svc *attendance.Service
}

func NewAttendanceHandler(svc *attendance.Service) *AttendanceHandler {
	return &AttendanceHandler{svc: svc}
}

type recordBody struct {
	KitchenID  string   `json:"kitchenId" binding:"required"`
	EmployeeID string   `json:"employeeId" binding:"required"`
	ShiftID    *string  `json:"shiftId"`
	Source     string   `json:"source"`
	DeviceID   *string  `json:"deviceId"`
	Latitude   *float64 `json:"latitude"`
	Longitude  *float64 `json:"longitude"`
	AccuracyM  *float64 `json:"accuracyM"`
	OccurredAt *string  `json:"occurredAt"`
}

func (h *AttendanceHandler) ClockIn(c *gin.Context) {
	h.record(c, postgres.EventClockIn)
}

func (h *AttendanceHandler) ClockOut(c *gin.Context) {
	h.record(c, postgres.EventClockOut)
}

func (h *AttendanceHandler) record(c *gin.Context, ev postgres.AttendanceEventType) {
	tenantID := middleware.TenantID(c)

	var body recordBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var occurredAt *time.Time
	if body.OccurredAt != nil && *body.OccurredAt != "" {
		if t, err := time.Parse(time.RFC3339, *body.OccurredAt); err == nil {
			occurredAt = &t
		}
	}

	out, err := h.svc.RecordEvent(c.Request.Context(), attendance.RecordEventInput{
		TenantID:   tenantID,
		KitchenID:  body.KitchenID,
		EmployeeID: body.EmployeeID,
		ShiftID:    body.ShiftID,
		EventType:  ev,
		Source:     body.Source,
		DeviceID:   body.DeviceID,
		Latitude:   body.Latitude,
		Longitude:  body.Longitude,
		AccuracyM:  body.AccuracyM,
		OccurredAt: occurredAt,
		Now:        time.Now(),
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, out)
}

func (h *AttendanceHandler) ListLogs(c *gin.Context) {
	tenantID := middleware.TenantID(c)

	kitchenID := c.Query("kitchenId")
	employeeID := c.Query("employeeId")
	limit := 100
	if v := c.Query("limit"); v != "" {
		if n, err := parseInt(v); err == nil {
			limit = n
		}
	}

	var from *time.Time
	var to *time.Time
	if v := c.Query("from"); v != "" {
		if t, err := time.Parse(time.RFC3339, v); err == nil {
			from = &t
		}
	}
	if v := c.Query("to"); v != "" {
		if t, err := time.Parse(time.RFC3339, v); err == nil {
			to = &t
		}
	}

	items, err := h.svc.ListLogs(c.Request.Context(), tenantID, postgres.ListAttendanceFilters{
		KitchenID:  kitchenID,
		EmployeeID: employeeID,
		From:       from,
		To:         to,
		Limit:      limit,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

