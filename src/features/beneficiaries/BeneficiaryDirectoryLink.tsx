"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { buttonStyles } from "../../components/ui/Button";
import { ROUTES } from "../../config/routes";

// One-use navigation hint. Never written to a URL, log or persistent storage.
let searchHint: string | undefined;
export function takeDirectorySearchHint() {
  const hint = searchHint ?? "";
  searchHint = undefined;
  return hint;
}

export function BeneficiaryDirectoryLink({
  search,
  children,
}: {
  search: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={ROUTES.beneficiaries}
      className={buttonStyles({ variant: "secondary" })}
      onClick={() => {
        searchHint = search;
      }}
    >
      {children}
    </Link>
  );
}
