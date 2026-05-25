[OPEN] Debug Session: hrms-web-payroll-error

## Symptom
- “Masih error” saat membuka HRMS Web (apps/hrms-web), terutama halaman payroll.

## Expected
- Halaman payroll bisa dibuka tanpa error (client + server).

## Hypotheses (falsifiable)
- H1: Error karena Next.js build/runtime di apps/hrms-web (import/module/env missing) sehingga page.tsx crash.
- H2: Error karena request API dari hrms-web ke backend gagal (401/403 tenant/token) dan tidak ditangani.
- H3: Error karena route backend untuk payroll belum ada / path salah, menghasilkan 404/500.
- H4: Error karena mismatch base URL (CORS) antara hrms-web dan backend.
- H5: Error hanya “noise” di terminal (mis. /@vite/*) bukan bug fungsional, tapi muncul sebagai error.

## Evidence Plan
- Ambil diagnostics TypeScript untuk apps/hrms-web/app/payroll/page.tsx
- Jalankan build/dev untuk apps/hrms-web untuk melihat stacktrace sebenarnya
- Tambah instrumentation minimal di page payroll untuk kirim error event ke debug server

## Repro Steps
1) Start backend
2) Start apps/hrms-web
3) Buka /payroll
4) Catat error (browser console + terminal)
