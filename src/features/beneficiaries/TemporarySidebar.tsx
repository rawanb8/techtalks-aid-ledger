"use client";

import {
  ChartNoAxesColumn,
  GitCompareArrows,
  LayoutDashboard,
  ListChecks,
  Menu,
  PackageCheck,
  ScanLine,
  UserRoundPlus,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const registrationHref = "/beneficiaries/register";
const focusClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#285b60]";
const sidebarFocusClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

type NavigationItem = {
  label: string;
  icon: LucideIcon;
  href?: string;
  current?: "page" | "location";
  badge?: { count: number; tone: "coral" | "teal" };
};

const operations: NavigationItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/" },
  { label: "Beneficiaries", icon: UsersRound, href: registrationHref, current: "location" },
  { label: "Duplicate Reviews", icon: GitCompareArrows, badge: { count: 5, tone: "coral" } },
  { label: "Distributions", icon: PackageCheck, badge: { count: 2, tone: "teal" } },
  { label: "QR Verification", icon: ScanLine },
  { label: "Reports", icon: ChartNoAxesColumn },
];

const quickActions: NavigationItem[] = [
  { label: "Register household", icon: UserRoundPlus, href: registrationHref, current: "page" },
  { label: "Scan QR code", icon: ScanLine },
];

function SidebarGroup({
  title,
  items,
  onNavigate,
}: {
  title: string;
  items: NavigationItem[];
  onNavigate?: () => void;
}) {
  return (
    <div>
      <h2 className="mb-3 px-3 text-[13px] font-medium tracking-[0.11em] text-[#d2e9e5] uppercase">
        {title}
      </h2>
      <ul className="space-y-1">
        {items.map(({ label, icon: Icon, href, current, badge }) => {
          const active = current === "location";
          const rowClass = `flex min-h-[50px] items-center gap-2.5 rounded-[15px] px-3 text-base ${active ? "bg-[#3e6e73] font-semibold text-white" : "text-[#edf7f4]"}`;
          const content = (
            <>
              <Icon
                aria-hidden="true"
                className={`size-5 shrink-0 ${active ? "text-white" : "text-[#d2e9e5]"}`}
                strokeWidth={1.8}
              />
              <span className="flex-1">{label}</span>
              {badge && (
                <span
                  aria-label={`${badge.count} demo items`}
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${badge.tone === "coral" ? "bg-[#f2755c] text-[#321a15]" : "bg-[#dceff1] text-[#18464b]"}`}
                >
                  {badge.count}
                </span>
              )}
            </>
          );

          return (
            <li key={label}>
              {href ? (
                <Link
                  href={href}
                  aria-current={current}
                  onClick={onNavigate}
                  className={`${rowClass} transition-colors hover:bg-[#44767b] ${sidebarFocusClass}`}
                >
                  {content}
                </Link>
              ) : (
                <span role="link" aria-disabled="true" className={rowClass}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SidebarContent({ onClose }: { onClose?: () => void }) {
  return (
    <div className="flex min-h-full flex-col px-3.5 pt-5 pb-3.5">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/"
          onClick={onClose}
          className={`inline-flex items-center gap-3.5 rounded-xl ${sidebarFocusClass}`}
        >
          <span className="relative grid size-[38px] shrink-0 place-items-center rounded-[13px] bg-[#204c50] text-white">
            <ListChecks aria-hidden="true" className="size-6" strokeWidth={2.4} />
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[#f2755c] ring-2 ring-[#204c50]"
            />
          </span>
          <span className="font-serif text-[28px] leading-none font-bold tracking-tight text-white">
            Aid<span className="text-[#ffad97]">Ledger</span>
          </span>
        </Link>
        {onClose && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={onClose}
            className={`grid size-10 shrink-0 place-items-center rounded-lg text-white hover:bg-[#44767b] ${sidebarFocusClass}`}
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        )}
      </div>

      <nav aria-label="AidLedger navigation" className="mt-12 space-y-12">
        <SidebarGroup title="Operations" items={operations} onNavigate={onClose} />
        <SidebarGroup title="Quick actions" items={quickActions} onNavigate={onClose} />
      </nav>

      <div className="mt-auto pt-8">
        <div className="rounded-[20px] border border-[#4c7a7e] bg-[#204c50] px-4 py-3.5">
          <p className="flex items-center justify-between gap-2 text-sm font-semibold text-white">
            Cedar Relief Network
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[#f2755c]" />
          </p>
          <p className="mt-1 text-xs text-[#d2e9e5]">NGO Coordinator · Demo workspace</p>
        </div>
      </div>
    </div>
  );
}

export function TemporarySidebar() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (event.matches) dialogRef.current?.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function openNavigation() {
    dialogRef.current?.showModal();
    setOpen(true);
  }

  function closeNavigation() {
    dialogRef.current?.close();
  }

  return (
    <>
      <aside
        aria-label="AidLedger sidebar"
        className="fixed inset-y-0 left-0 z-20 hidden w-80 overflow-y-auto border-r border-[#204c50] bg-[#285b60] lg:block"
      >
        <SidebarContent />
      </aside>

      <div className="border-b border-[#e9e0d4] bg-[#fcfbf8] px-4 py-2.5 sm:px-8 lg:hidden">
        <button
          type="button"
          aria-label="Open navigation"
          aria-controls="temporary-navigation"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={openNavigation}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[#285b60] hover:bg-[#dceff1] ${focusClass}`}
        >
          <Menu aria-hidden="true" className="size-5" />
          Menu
        </button>
      </div>

      <dialog
        ref={dialogRef}
        id="temporary-navigation"
        aria-label="AidLedger menu"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeNavigation();
        }}
        className="fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-80 max-w-[calc(100vw-2rem)] overflow-y-auto border-r border-[#204c50] bg-[#285b60] p-0 text-[#edf7f4] backdrop:bg-black/40 lg:hidden"
      >
        <SidebarContent onClose={closeNavigation} />
      </dialog>
    </>
  );
}
