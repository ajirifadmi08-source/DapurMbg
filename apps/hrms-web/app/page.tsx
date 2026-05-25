import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function HomePage() {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Ringkasan</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-black/70">
          Modul prioritas: <Badge>Absensi</Badge> dan <Badge>Payroll</Badge>.
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Link href="/attendance">
          <Card className="hover:shadow-[0_18px_56px_rgba(17,24,39,.08)]">
            <CardHeader>
              <CardTitle>Absensi</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-black/70">
              Clock-in/out dengan geofencing, log absensi real-time.
            </CardContent>
          </Card>
        </Link>
        <Link href="/payroll">
          <Card className="hover:shadow-[0_18px_56px_rgba(17,24,39,.08)]">
            <CardHeader>
              <CardTitle>Payroll</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-black/70">
              Buat payroll run, proses batch, lihat daftar slip gaji (item).
            </CardContent>
          </Card>
        </Link>
      </div>
    </div>
  );
}

