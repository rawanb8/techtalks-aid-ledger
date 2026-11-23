import { EmptyState } from "../../../components/ui/EmptyState";
import { ACTIVITY_PANELS } from "../content";

/** "Recent registrations" and "Recent activity" panels (prototype layout), empty until records exist. */
export function ActivityPanels() {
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
          <EmptyState icon={panel.icon} title={panel.emptyTitle} description={panel.empty} />
        </section>
      ))}
    </div>
  );
}
