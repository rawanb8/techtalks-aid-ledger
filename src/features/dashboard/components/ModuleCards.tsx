"use client";

import { Kicker } from "../../../components/ui/Kicker";
import { NotchedCard, type NotchedCardTone } from "../../../components/ui/NotchedCard";
import { getNavItemsForRole } from "../../../lib/navigation";
import { useRole } from "../../../providers/RoleProvider";
import { MODULES_INTRO } from "../content";

/** Card colors in order. Coral appears once, so it stays a 10% accent. */
const TONE_ORDER: NotchedCardTone[] = ["light", "accent", "inverse", "inverse", "light"];

/**
 * Column span on the 6-column xl grid: 3 cards per row, and cards in an
 * unfinished last row stretch to fill it (5 cards = 3 + 2 wide).
 */
function xlSpan(index: number, total: number): string {
  const remainder = total % 3;
  const inLastRow = remainder > 0 && index >= total - remainder;
  if (!inLastRow) return "xl:col-span-2";
  return remainder === 1 ? "xl:col-span-6" : "xl:col-span-3";
}

/** Module cards for the current role, with a handwritten label and a split intro. */
export function ModuleCards() {
  const role = useRole();
  const modules = getNavItemsForRole(role).filter((item) => item.requirement);

  return (
    <section aria-labelledby="modules-title">
      <div className="grid gap-6 lg:grid-cols-2 lg:items-end">
        <div>
          <Kicker>{MODULES_INTRO.kicker}</Kicker>
          <h2
            id="modules-title"
            className="mt-7 max-w-md font-display text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl"
          >
            {MODULES_INTRO.title}
          </h2>
        </div>
        <p className="max-w-md text-base leading-relaxed text-ink-muted lg:justify-self-end">
          {MODULES_INTRO.description}
        </p>
      </div>

      <ul className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-6">
        {modules.map((item, index) => (
          <li key={item.id} className={xlSpan(index, modules.length)}>
            <NotchedCard
              href={item.href}
              icon={item.icon}
              title={item.label}
              description={item.summary}
              tag={`${item.requirement} · Sprint ${item.plannedSprint}`}
              linkLabel="Open"
              tone={TONE_ORDER[index % TONE_ORDER.length]}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
