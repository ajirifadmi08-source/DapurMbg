package httpserver

import (
	"context"
	"errors"
	"time"

	"dapurmbg/services/hrms-api/internal/config"
	"dapurmbg/services/hrms-api/internal/httpserver/handlers"
	"dapurmbg/services/hrms-api/internal/httpserver/middleware"
	"dapurmbg/services/hrms-api/internal/repository/postgres"
	"dapurmbg/services/hrms-api/internal/repository/rediscache"
	"dapurmbg/services/hrms-api/internal/usecase/attendance"
	"dapurmbg/services/hrms-api/internal/usecase/payroll"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type Server struct {
	Router *gin.Engine

	db    *pgxpool.Pool
	redis *redis.Client
}

func New(cfg config.Config) (*Server, error) {
	if cfg.DatabaseURL == "" {
		return nil, errors.New("DATABASE_URL is required")
	}
	if cfg.RedisURL == "" {
		return nil, errors.New("REDIS_URL is required")
	}

	dbCfg, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	dbCfg.MaxConns = 20
	dbCfg.MinConns = 2
	dbCfg.MaxConnIdleTime = 5 * time.Minute
	dbCfg.MaxConnLifetime = 60 * time.Minute
	db, err := pgxpool.NewWithConfig(context.Background(), dbCfg)
	if err != nil {
		return nil, err
	}

	redisAddr, redisPassword, redisDB := cfg.RedisAddr()
	rdb := redis.NewClient(&redis.Options{
		Addr:     redisAddr,
		Password: redisPassword,
		DB:       redisDB,
	})

	cache := rediscache.New(rdb)
	kitchenRepo := postgres.NewKitchenRepo(db, cache)
	employeeRepo := postgres.NewEmployeeRepo(db, cache)
	shiftRepo := postgres.NewShiftRepo(db, cache)
	attendanceRepo := postgres.NewAttendanceRepo(db)
	payrollRepo := postgres.NewPayrollRepo(db)

	attendanceSvc := attendance.NewService(attendance.Deps{
		Config:        cfg,
		KitchenRepo:   kitchenRepo,
		EmployeeRepo:  employeeRepo,
		AttendanceRepo: attendanceRepo,
		Cache:         cache,
	})

	payrollSvc := payroll.NewService(payroll.Deps{
		Config:        cfg,
		KitchenRepo:   kitchenRepo,
		EmployeeRepo:  employeeRepo,
		AttendanceRepo: attendanceRepo,
		PayrollRepo:   payrollRepo,
	})

	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())

	r.GET("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{"ok": true})
	})

	api := r.Group("/api/v1")
	api.Use(middleware.TenantFromHeader())
	api.Use(middleware.RoleFromHeader())

	attHandler := handlers.NewAttendanceHandler(attendanceSvc)
	payHandler := handlers.NewPayrollHandler(payrollSvc)
	kitchenHandler := handlers.NewKitchenHandler(shiftRepo)

	att := api.Group("/attendance")
	att.POST("/clock-in", attHandler.ClockIn)
	att.POST("/clock-out", attHandler.ClockOut)
	att.GET("/logs", attHandler.ListLogs)

	pay := api.Group("/payroll")
	pay.POST("/runs", payHandler.CreateRun)
	pay.GET("/runs", payHandler.ListRuns)
	pay.POST("/runs/:id/process", payHandler.ProcessRun)
	pay.GET("/runs/:id/items", payHandler.ListRunItems)

	k := api.Group("/kitchens")
	k.GET("/:id/shifts/active", kitchenHandler.ListActiveShifts)

	return &Server{Router: r, db: db, redis: rdb}, nil
}

func (s *Server) Close(ctx context.Context) error {
	if s.redis != nil {
		_ = s.redis.Close()
	}
	if s.db != nil {
		s.db.Close()
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	default:
		return nil
	}
}
