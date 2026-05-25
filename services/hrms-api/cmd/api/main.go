package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"dapurmbg/services/hrms-api/internal/config"
	"dapurmbg/services/hrms-api/internal/httpserver"
)

func main() {
	cfg := config.FromEnv()

	srv, err := httpserver.New(cfg)
	if err != nil {
		log.Fatal(err)
	}

	httpSrv := &http.Server{
		Addr:              cfg.HTTPAddr(),
		Handler:           srv.Router,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("hrms-api listening on %s", cfg.HTTPAddr())
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()

	_ = httpSrv.Shutdown(ctx)
	_ = srv.Close(ctx)
}

