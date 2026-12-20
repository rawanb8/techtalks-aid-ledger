import type { Metadata } from "next";
import { BeneficiaryRegistrationForm } from "@/src/features/beneficiaries/BeneficiaryRegistrationForm";
import { ROUTES } from "@/src/config/routes";
import { requireRouteAccess } from "@/src/lib/auth/server";

// Wait for the verified staff session before rendering this page.
export const instant = false;

export const metadata: Metadata = {
  title: "Register Beneficiary | AidLedger",
};

function RegistrationBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -top-[205px] -left-[230px] h-[320px] w-[520px] -rotate-[20deg] rounded-[50%] border border-[#e8ae8f]/50 bg-[#f4dabd]/20 ring-[30px] ring-[#f4dabd]/20" />
      <div className="absolute -right-[180px] -bottom-[230px] h-[335px] w-[590px] -rotate-[12deg] rounded-[50%] border border-[#e8ae8f]/45 bg-[#f5ddcd]/25" />
      <svg
        viewBox="0 0 200 225"
        className="absolute right-0 bottom-0 hidden w-40 text-[#7b8a72] opacity-25 sm:block lg:w-48"
        fill="currentColor"
      >
        <path d="M18 226C65 179 110 127 156 49" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M146 66c3-25 18-53 42-65 3 25-14 51-42 65ZM123 100c-12-18-14-47-2-66 16 14 18 43 2 66ZM116 114c22-24 49-35 73-28-13 21-40 28-73 28ZM94 135c-16-15-21-44-13-63 17 11 25 38 13 63ZM65 167c23-22 61-33 82-23-12 21-45 29-82 23ZM55 185c-16-18-21-47-11-69 17 13 24 43 11 69Z" />
      </svg>
    </div>
  );
}

export default async function RegisterBeneficiaryPage() {
  const { userId } = await requireRouteAccess(ROUTES.registerHousehold);
  return (
    <div className="relative overflow-hidden bg-[radial-gradient(ellipse_at_center,#faf5eb,#f7ede4)] px-4 pt-10 pb-14 font-sans text-[#243d3e] sm:px-8 sm:pt-14 sm:pb-20">
      <RegistrationBackdrop />
      <div className="relative mx-auto max-w-[1040px]">
        <header className="-mt-5 mb-5 sm:-mt-8">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight text-[#18292d] sm:text-[32px]">
            Register household
          </h1>
          <p className="mt-1 text-sm text-[#465b5d]">
            Enter the household details, preview duplicate review, and confirm the information.
          </p>
        </header>
        <BeneficiaryRegistrationForm key={userId} userId={userId} />
      </div>
    </div>
  );
}
