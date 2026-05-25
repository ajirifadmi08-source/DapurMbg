package middleware

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

const tenantKey = "tenant_id"

func TenantFromHeader() gin.HandlerFunc {
	return func(c *gin.Context) {
		tenantID := strings.TrimSpace(c.GetHeader("x-tenant-id"))
		if tenantID == "" {
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{
				"error": "x-tenant-id header is required",
			})
			return
		}
		c.Set(tenantKey, tenantID)
		c.Next()
	}
}

func TenantID(c *gin.Context) string {
	v, _ := c.Get(tenantKey)
	s, _ := v.(string)
	return s
}

