"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { cn } from "../../lib/cn";
import { RoleProvider } from "../../providers/RoleProvider";
import type { SessionUser, UserRole } from "../../types/auth";
import { Icon } from "../icons";

import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

interface AppShellProps {
  children: ReactNode;
  /** Verified staff role supplied by the server. */
  role: UserRole;
  /** Signed-in staff member, for the user menu. */
  user: SessionUser;
  /** Session controls inside the user menu, e.g. a logout button (S1-01). */
  sessionActions?: ReactNode;
  /** Real counts for sidebar badges, e.g. { duplicates: 5 }. Leave empty until data exists. */
  navCounts?: Partial<Record<string, number>>;
}

const desktopQuery = "(min-width: 1024px)";
function subscribeToViewport(onChange: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const isDesktopViewport = () => window.matchMedia(desktopQuery).matches;
const serverViewport = () => false;

/** Frame for signed-in pages, as in the team prototype: left sidebar, top bar, content. */
export function AppShell({ children, role, user, sessionActions, navCounts }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDesktop = useSyncExternalStore(subscribeToViewport, isDesktopViewport, serverViewport);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  function toggleSidebar() {
    // Below the lg breakpoint the toggle opens a drawer; above it, it collapses the sidebar.
    if (isDesktop) setCollapsed((value) => !value);
    else setDrawerOpen(true);
  }

  // Drawer keyboard support: focus moves in on open, Escape closes, focus returns on close.
  useEffect(() => {
    if (drawerOpen && !isDesktop) {
      wasOpen.current = true;
      closeRef.current?.focus();
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") setDrawerOpen(false);
        if (event.key === "Tab") {
          const dialog = closeRef.current?.closest('[role="dialog"]');
          const controls = dialog?.querySelectorAll<HTMLAnchorElement | HTMLButtonElement>(
            "a[href], button:not([disabled])",
          );
          const first = controls?.[0];
          const last = controls?.[controls.length - 1];
          if (first && last && event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (first && last && !event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      toggleRef.current?.focus();
    }
  }, [drawerOpen, isDesktop]);

  return (
    <RoleProvider role={role}>
      <div className="min-h-screen w-full flex-1 bg-canvas text-ink">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-surface-raised focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary focus:shadow-float"
        >
          Skip to main content
        </a>

        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block",
            collapsed ? "w-20" : "w-64",
          )}
        >
          <Sidebar role={role} collapsed={collapsed} counts={navCounts} />
        </aside>

        {drawerOpen && !isDesktop && (
          <div
            className="fixed inset-0 z-40 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <div
              className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="relative h-full w-72 max-w-[85%] shadow-float">
              <button
                ref={closeRef}
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="absolute right-3 top-3.5 z-10 flex h-9 w-9 items-center justify-center rounded-lg text-on-inverse-muted hover:bg-inverse-hover hover:text-on-inverse"
              >
                <Icon name="close" size="md" />
              </button>
              <Sidebar role={role} counts={navCounts} onNavigate={() => setDrawerOpen(false)} />
            </div>
          </div>
        )}

        <div
          className={cn(
            "flex min-h-screen flex-col transition-[padding] duration-200",
            collapsed ? "lg:pl-20" : "lg:pl-64",
          )}
        >
          <Topbar
            role={role}
            user={user}
            sessionActions={sessionActions}
            onToggleSidebar={toggleSidebar}
            sidebarExpanded={isDesktop ? !collapsed : drawerOpen}
            toggleRef={toggleRef}
          />
          <main
            id="main-content"
            tabIndex={-1}
            className="relative mx-auto w-full max-w-7xl flex-1 px-4 py-8 focus:outline-none sm:px-6 lg:px-10 lg:py-10"
          >
            {children}
          </main>
        </div>
      </div>
    </RoleProvider>
  );
}
