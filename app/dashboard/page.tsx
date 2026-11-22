import { ProtectedPage } from "@/src/features/auth/protected-page";

export default function DashboardPage() {
  return (
    <ProtectedPage>
      <h1 className="text-2xl font-semibold">Dashboard</h1>
    </ProtectedPage>
  );
}
