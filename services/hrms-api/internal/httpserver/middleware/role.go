package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"
)

const roleKey = "role"

func RoleFromHeader() gin.HandlerFunc {
	return func(c *gin.Context) {
		role := strings.TrimSpace(c.GetHeader("x-role"))
		if role == "" {
			role = "viewer"
		}
		c.Set(roleKey, role)
		c.Next()
	}
}

func Role(c *gin.Context) string {
	v, _ := c.Get(roleKey)
	s, _ := v.(string)
	return s
}

