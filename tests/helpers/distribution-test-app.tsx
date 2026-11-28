import { Activity, useSyncExternalStore, type ReactNode } from "react";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import { Sidebar } from "../../src/components/layout/Sidebar";
import { DistributionSessionProvider } from "../../src/features/distributions/distribution-session";
import { DistributionList } from "../../src/features/distributions/components/DistributionList";
import { DistributionCreation } from "../../src/features/distributions/components/DistributionCreation";
import { DistributionRoundScreen } from "../../src/features/distributions/components/DistributionRoundScreen";
import type {
  DemoBeneficiary,
  DistributionRoundPreview,
} from "../../src/features/distributions/types";

const navigation = vi.hoisted(() => {
  let entries = ["/distributions"];
  let position = 0;
  let revision = 0;
  const listeners = new Set<() => void>();
  function notify() {
    revision += 1;
    listeners.forEach((listener) => listener());
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => revision,
    get url() {
      return entries[position];
    },
    get bfcacheId() {
      return String(position);
    },
    push(url: string) {
      entries = [...entries.slice(0, position + 1), url];
      position += 1;
      notify();
    },
    replace(url: string) {
      entries[position] = url;
      notify();
    },
    back() {
      position = Math.max(0, position - 1);
      notify();
    },
    forward() {
      position = Math.min(entries.length - 1, position + 1);
      notify();
    },
    reset(url = "/distributions") {
      entries = [url];
      position = 0;
      notify();
    },
  };
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  function useLocation() {
    useSyncExternalStore(navigation.subscribe, navigation.snapshot);
    return new URL(navigation.url, "http://test.local");
  }
  return {
    useRouter: () => navigation,
    usePathname: () => useLocation().pathname,
    useSearchParams: () => useLocation().searchParams,
  };
});
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onClick,
    ...props
  }: {
    href: string;
    children: ReactNode;
    onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  }) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) {
          event.preventDefault();
          navigation.push(href);
        }
      }}
    >
      {children}
    </a>
  ),
}));

function Pages() {
  useSyncExternalStore(navigation.subscribe, navigation.snapshot);
  const url = new URL(navigation.url, "http://test.local");
  const parts = url.pathname.split("/");
  const step = url.searchParams.get("step");
  return (
    <>
      {/* Reproduce Next.js Activity keeping the list alive across module navigation. */}
      <Activity mode={url.pathname === "/distributions" ? "visible" : "hidden"}>
        <DistributionList />
      </Activity>
      {parts[2] === "new" ? (
        <DistributionCreation
          step={step === "households" || step === "review" ? step : "details"}
        />
      ) : parts[1] === "distributions" && parts[2] ? (
        <DistributionRoundScreen
          key={url.pathname}
          roundId={decodeURIComponent(parts[2])}
          assign={parts[3] === "assign"}
        />
      ) : url.pathname !== "/distributions" ? (
        <h1>Dashboard module</h1>
      ) : null}
    </>
  );
}
export function renderDistributionApp(
  options: {
    rounds?: readonly DistributionRoundPreview[];
    beneficiaries?: readonly DemoBeneficiary[];
    url?: string;
  } = {},
) {
  navigation.reset(options.url);
  return render(
    <DistributionSessionProvider
      initialRounds={options.rounds}
      beneficiaries={options.beneficiaries}
    >
      <Sidebar role="coordinator" />
      <main>
        <Pages />
      </main>
    </DistributionSessionProvider>,
  );
}

export { navigation };
