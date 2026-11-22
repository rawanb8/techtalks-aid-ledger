import { ProtectedPage } from "@/src/features/auth/protected-page";

export default function NewBeneficiaryPage() {
  return (
    <ProtectedPage>
      <h1 className="text-2xl font-semibold">New beneficiary</h1>
    </ProtectedPage>
  );
}
