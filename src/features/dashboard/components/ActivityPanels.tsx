"use client";

import { EmptyState } from "../../../components/ui/EmptyState";
import { ActionLink } from "../../../components/ui/ActionLink";
import { ROUTES } from "../../../config/routes";
import { useRole } from "../../../providers/RoleProvider";
import { ACTIVITY_PANELS } from "../content";

/** Route to stored records without claiming an unimplemented activity feed is empty. */
export function ActivityPanels() {
  const role = useRole();
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      {ACTIVITY_PANELS.map((panel, index) => (
        <section
          key={panel.id}
          aria-labelledby={`${panel.id}-title`}
          className={index === 0 ? "lg:col-span-3" : "lg:col-span-2"}
        >
          <h2
            id={`${panel.id}-title`}
            className="mb-4 font-display text-2xl font-semibold text-ink"
          >
            {panel.title}
          </h2>
          <EmptyState
            icon={panel.icon}
            title={panel.descriptionTitle}
            description={panel.description}
            actions={
              <ActionLink
                variant="secondary"
                href={
                  index === 0
                    ? ROUTES.beneficiaries
                    : role === "coordinator"
                      ? ROUTES.distributions
                      : ROUTES.verify
                }
              >
                {index === 0
                  ? "Browse households"
                  : role === "coordinator"
                    ? "View distribution rounds"
                    : "Verify a pickup"}
              </ActionLink>
            }
          />
        </section>
      ))}
    </div>
  );
}
