import "./globals.css";
import { AppShell } from "../components/app-shell";

export const metadata = { title: "MBG HRMS" } as any;

export default function RootLayout({ children }: { children: any }) {
  return (
    <html lang="id">
      <body>
        <AppShell children={children} />
      </body>
    </html>
  );
}
