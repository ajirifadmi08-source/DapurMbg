package config

import (
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port string

	DatabaseURL string
	RedisURL    string

	PayrollPerShift            int64
	FoodHandlerIncentiveShift  int64
	OvertimePerHour            int64
	DefaultShiftMinutes        int
	AttendanceDuplicateWindow  time.Duration
	AttendanceProcessingLockTT time.Duration
}

func FromEnv() Config {
	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8090"
	}

	payPerShift := int64FromEnv("PAYROLL_PER_SHIFT", 80000)
	foodIncentive := int64FromEnv("FOOD_HANDLER_INCENTIVE_PER_SHIFT", 5000)
	otPerHour := int64FromEnv("OVERTIME_PER_HOUR", 15000)
	defaultShiftMinutes := intFromEnv("DEFAULT_SHIFT_MINUTES", 480)

	dupWindowSeconds := intFromEnv("ATTENDANCE_DUP_WINDOW_SECONDS", 30)
	lockTTLSeconds := intFromEnv("ATTENDANCE_LOCK_TTL_SECONDS", 5)

	return Config{
		Port: port,

		DatabaseURL: strings.TrimSpace(os.Getenv("DATABASE_URL")),
		RedisURL:    strings.TrimSpace(os.Getenv("REDIS_URL")),

		PayrollPerShift:            payPerShift,
		FoodHandlerIncentiveShift:  foodIncentive,
		OvertimePerHour:            otPerHour,
		DefaultShiftMinutes:        defaultShiftMinutes,
		AttendanceDuplicateWindow:  time.Duration(dupWindowSeconds) * time.Second,
		AttendanceProcessingLockTT: time.Duration(lockTTLSeconds) * time.Second,
	}
}

func (c Config) HTTPAddr() string {
	return ":" + c.Port
}

func (c Config) RedisAddr() (addr string, password string, db int) {
	if c.RedisURL == "" {
		return "", "", 0
	}
	u, err := url.Parse(c.RedisURL)
	if err != nil {
		return "", "", 0
	}
	password, _ = u.User.Password()
	db = 0
	if u.Path != "" && u.Path != "/" {
		if v, err := strconv.Atoi(strings.TrimPrefix(u.Path, "/")); err == nil {
			db = v
		}
	}
	return u.Host, password, db
}

func intFromEnv(key string, def int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}

func int64FromEnv(key string, def int64) int64 {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return def
	}
	return n
}

