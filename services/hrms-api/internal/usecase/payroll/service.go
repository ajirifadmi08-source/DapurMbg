package payroll

import (
	"context"
	"encoding/json"
	"errors"
	"runtime"
	"sort"
	"sync"
	"time"

	"dapurmbg/services/hrms-api/internal/config"
	"dapurmbg/services/hrms-api/internal/repository/postgres"
)

type Deps struct {
	Config          config.Config
	KitchenRepo     *postgres.KitchenRepo
	EmployeeRepo    *postgres.EmployeeRepo
	AttendanceRepo  *postgres.AttendanceRepo
	PayrollRepo     *postgres.PayrollRepo
}

type Service struct {
	cfg           config.Config
	kitchens      *postgres.KitchenRepo
	employees     *postgres.EmployeeRepo
	attendanceLog *postgres.AttendanceRepo
	payrollRepo   *postgres.PayrollRepo
}

func NewService(d Deps) *Service {
	return &Service{
		cfg:           d.Config,
		kitchens:      d.KitchenRepo,
		employees:     d.EmployeeRepo,
		attendanceLog: d.AttendanceRepo,
		payrollRepo:   d.PayrollRepo,
	}
}

func (s *Service) CreateRun(ctx context.Context, tenantID string, kitchenID *string, start, end time.Time) (postgres.PayrollRun, error) {
	if tenantID == "" {
		return postgres.PayrollRun{}, errors.New("tenantId is required")
	}
	if start.IsZero() || end.IsZero() {
		return postgres.PayrollRun{}, errors.New("periodStart/periodEnd is required")
	}
	if end.Before(start) {
		return postgres.PayrollRun{}, errors.New("periodEnd must be >= periodStart")
	}
	return s.payrollRepo.CreateRun(ctx, tenantID, kitchenID, start, end)
}

func (s *Service) ListRuns(ctx context.Context, tenantID string, kitchenID *string, limit int) ([]postgres.PayrollRun, error) {
	return s.payrollRepo.ListRuns(ctx, tenantID, kitchenID, limit)
}

func (s *Service) ListRunItems(ctx context.Context, tenantID, runID string, limit int) ([]postgres.PayrollItem, error) {
	return s.payrollRepo.ListRunItems(ctx, tenantID, runID, limit)
}

func (s *Service) ProcessRun(ctx context.Context, tenantID, runID string) error {
	run, ok, err := s.payrollRepo.GetRun(ctx, tenantID, runID)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("payroll run not found")
	}
	if run.Status == "processing" {
		return errors.New("payroll run is processing")
	}

	if err := s.payrollRepo.SetRunStatus(ctx, tenantID, runID, "processing"); err != nil {
		return err
	}

	kitchenID := ""
	if run.KitchenID != nil {
		kitchenID = *run.KitchenID
	}

	now := time.Now()
	employeeIDs, err := s.employees.ListAssignedEmployeeIDs(ctx, tenantID, kitchenID, now, 20000)
	if err != nil {
		_ = s.payrollRepo.SetRunStatus(ctx, tenantID, runID, "failed")
		return err
	}

	from := time.Date(run.PeriodStart.Year(), run.PeriodStart.Month(), run.PeriodStart.Day(), 0, 0, 0, 0, time.UTC)
	to := time.Date(run.PeriodEnd.Year(), run.PeriodEnd.Month(), run.PeriodEnd.Day(), 0, 0, 0, 0, time.UTC).Add(24 * time.Hour)

	type result struct {
		row postgres.PayrollItemRow
	}

	workers := runtime.GOMAXPROCS(0)
	if workers < 4 {
		workers = 4
	}
	if workers > 16 {
		workers = 16
	}

	jobs := make(chan string, workers*2)
	results := make(chan result, workers*4)
	errs := make(chan error, 1)

	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for empID := range jobs {
				logs, err := s.attendanceLog.List(ctx, tenantID, postgres.ListAttendanceFilters{
					KitchenID:  kitchenID,
					EmployeeID: empID,
					From:       &from,
					To:         &to,
					Limit:      5000,
				})
				if err != nil {
					select {
					case errs <- err:
					default:
					}
					return
				}

				shiftCount, overtimeMin := computeShiftCountAndOvertime(logs, s.cfg.DefaultShiftMinutes)

				shiftPay := int64(shiftCount) * s.cfg.PayrollPerShift
				foodIncentive := int64(shiftCount) * s.cfg.FoodHandlerIncentiveShift
				overtimePay := (int64(overtimeMin) * s.cfg.OvertimePerHour) / 60

				allowances := map[string]any{
					"shift_pay":                shiftPay,
					"food_handler_incentive":   foodIncentive,
					"overtime_pay":             overtimePay,
					"currency":                 "IDR",
				}
				deductions := map[string]any{
					"bpjs": 0,
					"pph21": 0,
				}

				allowB, _ := json.Marshal(allowances)
				deductB, _ := json.Marshal(deductions)

				gross := shiftPay + foodIncentive + overtimePay
				net := gross

				var kid *string
				if kitchenID != "" {
					kid = &kitchenID
				}

				results <- result{
					row: postgres.PayrollItemRow{
						KitchenID:      kid,
						EmployeeID:     empID,
						ShiftCount:     shiftCount,
						OvertimeMin:    overtimeMin,
						BaseSalary:     0,
						GrossPay:       gross,
						NetPay:         net,
						AllowancesJSON: string(allowB),
						DeductionsJSON: string(deductB),
					},
				}
			}
		}()
	}

	go func() {
		for _, id := range employeeIDs {
			jobs <- id
		}
		close(jobs)
		wg.Wait()
		close(results)
	}()

	var items []postgres.PayrollItemRow
	for {
		select {
		case err := <-errs:
			if err != nil {
				_ = s.payrollRepo.SetRunStatus(ctx, tenantID, runID, "failed")
				return err
			}
		case res, ok := <-results:
			if !ok {
				goto done
			}
			items = append(items, res.row)
		}
	}

done:
	if err := s.payrollRepo.ReplaceRunItems(ctx, tenantID, runID, items); err != nil {
		_ = s.payrollRepo.SetRunStatus(ctx, tenantID, runID, "failed")
		return err
	}
	if err := s.payrollRepo.SetRunStatus(ctx, tenantID, runID, "completed"); err != nil {
		return err
	}

	return nil
}

func computeShiftCountAndOvertime(logs []postgres.AttendanceLog, defaultShiftMinutes int) (shiftCount int, overtimeMin int) {
	sort.Slice(logs, func(i, j int) bool {
		return logs[i].AttendanceTimestamp.Before(logs[j].AttendanceTimestamp)
	})

	var openIn *postgres.AttendanceLog
	for i := range logs {
		if logs[i].EventType == postgres.EventClockIn {
			openIn = &logs[i]
			continue
		}
		if logs[i].EventType == postgres.EventClockOut && openIn != nil {
			durMin := int(logs[i].AttendanceTimestamp.Sub(openIn.AttendanceTimestamp).Minutes())
			if durMin < 0 {
				openIn = nil
				continue
			}
			shiftCount++
			if durMin > defaultShiftMinutes {
				overtimeMin += durMin - defaultShiftMinutes
			}
			openIn = nil
		}
	}
	return
}
