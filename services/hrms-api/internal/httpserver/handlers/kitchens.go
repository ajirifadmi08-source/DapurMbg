package handlers

import (
	"net/http"

	"dapurmbg/services/hrms-api/internal/httpserver/middleware"
	"dapurmbg/services/hrms-api/internal/repository/postgres"
	"github.com/gin-gonic/gin"
)

type KitchenHandler struct {
	shifts *postgres.ShiftRepo
}

func NewKitchenHandler(shifts *postgres.ShiftRepo) *KitchenHandler {
	return &KitchenHandler{shifts: shifts}
}

func (h *KitchenHandler) ListActiveShifts(c *gin.Context) {
	tenantID := middleware.TenantID(c)
	kitchenID := c.Param("id")
	if kitchenID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "kitchen id is required"})
		return
	}
	items, err := h.shifts.ListActiveByKitchen(c.Request.Context(), tenantID, kitchenID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

