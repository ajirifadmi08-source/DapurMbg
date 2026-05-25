package handlers

import (
	"net/http"
	"time"

	"dapurmbg/services/hrms-api/internal/httpserver/middleware"
	"dapurmbg/services/hrms-api/internal/usecase/payroll"
	"github.com/gin-gonic/gin"
)

type PayrollHandler struct {
	svc *payroll.Service
}

func NewPayrollHandler(svc *payroll.Service) *PayrollHandler {
	return &PayrollHandler{svc: svc}
}

type createRunBody struct {
	KitchenID   *string `json:"kitchenId"`
	PeriodStart string  `json:"periodStart" binding:"required"`
	PeriodEnd   string  `json:"periodEnd" binding:"required"`
}

func (h *PayrollHandler) CreateRun(c *gin.Context) {
	tenantID := middleware.TenantID(c)

	var body createRunBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	start, err1 := time.Parse("2006-01-02", body.PeriodStart)
	end, err2 := time.Parse("2006-01-02", body.PeriodEnd)
	if err1 != nil || err2 != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "periodStart/periodEnd must be YYYY-MM-DD"})
		return
	}

	run, err := h.svc.CreateRun(c.Request.Context(), tenantID, body.KitchenID, start, end)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"run": run})
}

func (h *PayrollHandler) ListRuns(c *gin.Context) {
	tenantID := middleware.TenantID(c)
	limit := 50
	if v := c.Query("limit"); v != "" {
		if n, err := parseInt(v); err == nil {
			limit = n
		}
	}
	var kitchenID *string
	if v := c.Query("kitchenId"); v != "" {
		kitchenID = &v
	}

	items, err := h.svc.ListRuns(c.Request.Context(), tenantID, kitchenID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *PayrollHandler) ProcessRun(c *gin.Context) {
	tenantID := middleware.TenantID(c)
	runID := c.Param("id")
	if runID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id is required"})
		return
	}
	if err := h.svc.ProcessRun(c.Request.Context(), tenantID, runID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *PayrollHandler) ListRunItems(c *gin.Context) {
	tenantID := middleware.TenantID(c)
	runID := c.Param("id")
	limit := 500
	if v := c.Query("limit"); v != "" {
		if n, err := parseInt(v); err == nil {
			limit = n
		}
	}

	items, err := h.svc.ListRunItems(c.Request.Context(), tenantID, runID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

