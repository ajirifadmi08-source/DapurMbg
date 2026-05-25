[OPEN] Debug Session: overview-scroll-jump

## Symptom
- Overview (Penjualan/Pembelian) “gerak sendiri” (scroll/jump) saat load/demo atau saat render chart.

## Expected
- Scroll posisi tetap stabil (tidak loncat) saat user klik Demo/Load atau ganti mode.

## Hypotheses (falsifiable)
- A: Ada layout shift besar saat Chart.js render/resize yang mengubah tinggi konten dan memicu scroll anchoring.
- B: Logic restoreScroll/lockScroll memulihkan ke posisi yang salah (misalnya y tersimpan tidak sesuai karena fixed-body/top).
- C: Fokus otomatis ke input / elemen tertentu (tenant/token, tombol, dsb) membuat browser scroll ke elemen tersebut.
- D: Ada handler lain (loadLink/mode switch) yang memanggil render berkali-kali sehingga scroll berubah.
- E: Ada resize event/scroll event berantai (Chart.js responsive + reflow) yang memicu scroll berulang.

## Evidence Plan
- Tambahkan instrumentation client-side di halaman sales overview & purchase overview:
  - log scrollY sebelum/after: click Demo/Load, sebelum/after render, sebelum/after restoreScroll, sebelum/after unlockScroll
  - log layout-shift entries (PerformanceObserver) sekitar waktu render
  - log focusin target + scrollY
  - log resize event + scrollY

## Repro Steps
1) Buka /ui/sales/overview atau /ui/purchase/overview
2) Scroll ke tengah halaman
3) Klik Demo / Load / ganti Bulan-Tahun
4) Amati apakah scroll loncat

## Status
- [ ] Instrumented
- [ ] Reproduced with logs
- [ ] Root cause confirmed
- [ ] Fix implemented
- [ ] Verified by user
