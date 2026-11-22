import type { ReactNode } from "react";

import { getNavItem } from "../../lib/navigation";
import { Icon } from "../icons";
import { Alert } from "../ui/Alert";
import { Card } from "../ui/Card";
import { MediaSlot } from "../ui/MediaSlot";
import { PageHeader } from "../ui/PageHeader";

interface ModulePlaceholderProps {
  /** Id from src/config/navigation.ts */
  moduleId: string;
  /** Buttons for the header, e.g. a link to the registration page. */
  actions?: ReactNode;
  /** Optional photo for the side panel, e.g. "/images/packing-parcel.webp". */
  imageSrc?: string;
  imageAlt?: string;
}

/**
 * Temporary page for a module that is planned but not built yet. It only
 * describes what the module will do (from the PRD); it never shows fake data.
 */
export function ModulePlaceholder({
  moduleId,
  actions,
  imageSrc,
  imageAlt = "",
}: ModulePlaceholderProps) {
  const item = getNavItem(moduleId);
  const meta = [item.requirement, item.plannedSprint && `Planned for Sprint ${item.plannedSprint}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader
        kicker={item.kicker}
        title={item.label}
        description={item.summary}
        meta={meta}
        actions={actions}
      />

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3" padding="lg">
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
            <Icon name="checklist" size="md" className="text-accent" />
            What this page will do
          </h2>
          <ul className="mt-6 space-y-4">
            {item.capabilities?.map((capability) => (
              <li key={capability} className="flex gap-3 text-sm leading-relaxed text-ink-muted">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                  <Icon name="check" size="xs" />
                </span>
                {capability}
              </li>
            ))}
          </ul>
        </Card>

        <MediaSlot
          kind="image"
          src={imageSrc}
          alt={imageAlt}
          tone="teal"
          shape="arch"
          aspect="fill"
          className="min-h-72 lg:col-span-2"
        />
      </div>

      <Alert tone="info" title="This page is still being built" className="mt-6">
        Nothing here reads or saves data yet
        {item.plannedSprint ? `. It is planned for Sprint ${item.plannedSprint}.` : "."}
      </Alert>
    </>
  );
}
