import { Bell, ChevronDown, ChevronRight, House, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BeneficiaryRegistrationForm } from "../../../src/features/beneficiaries/BeneficiaryRegistrationForm";
import { TemporarySidebar } from "../../../src/features/beneficiaries/TemporarySidebar";

export const metadata: Metadata = {
  title: "Register Beneficiary | AidLedger",
};

function RegistrationTopBar() {
  return (
    <header className="relative z-10 flex min-h-[72px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#eadfd5] bg-[#fcf7f1] px-4 py-3 text-sm text-[#17373a] sm:px-8">
      <nav aria-label="Breadcrumb">
        <ol className="flex items-center gap-2.5 sm:gap-3.5">
          <li>
            <Link
              href="/"
              aria-label="Home"
              className="grid size-9 place-items-center rounded-lg text-[#285b60] hover:bg-[#e5f1ee] focus-visible:outline-2 focus-visible:outline-[#285b60]"
            >
              <House aria-hidden="true" className="size-5" />
            </Link>
          </li>
          <li className="flex items-center gap-2.5 font-medium sm:gap-3.5">
            Households
            <ChevronRight aria-hidden="true" className="size-4 text-[#667579]" />
          </li>
          <li aria-current="page" className="font-semibold text-[#142e34]">
            Register household
          </li>
        </ol>
      </nav>

      <div className="flex items-center gap-3 sm:gap-5">
        <span className="relative text-[#285b60]" role="img" aria-label="Notifications">
          <Bell aria-hidden="true" className="size-6" />
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[#f2755c] ring-2 ring-[#fcf7f1]"
          />
        </span>
        <span aria-hidden="true" className="h-7 w-px bg-[#e5dcd3]" />
        <span className="flex items-center gap-2.5 font-semibold">
          <span className="grid size-9 place-items-center rounded-full bg-[#285b60] text-white">
            <UserRound aria-hidden="true" className="size-5" />
          </span>
          Coordinator
          <ChevronDown aria-hidden="true" className="size-4" />
        </span>
      </div>
    </header>
  );
}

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

export default function RegisterBeneficiaryPage() {
  return (
    <div className="flex-1 bg-[#faf5eb] font-sans text-[#243d3e] lg:pl-80">
      {/* TODO: Remove TemporarySidebar and the desktop left padding when the official layout is integrated. */}
      <TemporarySidebar />
      <div className="flex min-h-screen flex-col">
        <RegistrationTopBar />
        <main className="relative flex-1 bg-[radial-gradient(ellipse_at_center,#faf5eb,#f7ede4)] px-4 pt-10 pb-14 sm:px-8 sm:pt-14 sm:pb-20">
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

            <BeneficiaryRegistrationForm />
          </div>
        </main>
      </div>
    </div>
  );
}
