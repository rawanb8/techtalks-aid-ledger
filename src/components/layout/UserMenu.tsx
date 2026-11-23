"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ROLE_LABELS, type SessionUser, type UserRole } from "../../types/auth";
import { cn } from "../../lib/cn";
import { Icon } from "../icons";

interface UserMenuProps {
  role: UserRole;
  user?: SessionUser;
  /** Session controls from authentication (S1-01), e.g. a logout button. */
  actions?: ReactNode;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/** Avatar, name and role with a dropdown (prototype top-right corner). */
export function UserMenu({ role, user, actions }: UserMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const name = user?.name ?? "Signed in";
  const roleLabel = `NGO ${ROLE_LABELS[role]}`;

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 hover:bg-surface-muted"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-strong">
          {user ? initials(user.name) : <Icon name="secure" size="sm" />}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-sm font-semibold text-ink">{name}</span>
          <span className="block text-xs text-ink-muted">{roleLabel}</span>
        </span>
        <Icon
          name="chevronDown"
          size="sm"
          className={cn("text-ink-subtle transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-30 mt-2 w-64 rounded-2xl border border-line bg-surface-raised p-2 shadow-float"
        >
          <div className="px-3 py-2">
            <p className="text-sm font-semibold text-ink">{name}</p>
            {user?.email && <p className="truncate text-xs text-ink-muted">{user.email}</p>}
            <p className="mt-2 inline-block rounded-md bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-strong">
              {roleLabel}
            </p>
          </div>
          {actions && <div className="mt-1 border-t border-line pt-1">{actions}</div>}
        </div>
      )}
    </div>
  );
}
