import { Card } from "../../../components/ui/Card";
import { Kicker } from "../../../components/ui/Kicker";
import { Marker } from "../../../components/ui/Marker";
import { MediaSlot } from "../../../components/ui/MediaSlot";
import { Scribble } from "../../../components/ui/Scribble";
import { ACTOR_LABELS, DASHBOARD_IMAGES, HOW_IT_WORKS, JOURNEY_STEPS } from "../content";

/** Photo collage with the key figure on the left, the PRD journey on the right. */
export function HowItWorks() {
  return (
    <Card
      padding="none"
      aria-labelledby="how-title"
      role="region"
      className="rounded-[2rem] p-6 sm:p-10"
    >
      <div className="grid gap-12 lg:grid-cols-2 lg:gap-14">
        <div className="grid grid-cols-5 gap-4 self-start">
          <MediaSlot
            kind="image"
            src={DASHBOARD_IMAGES.pickup.src}
            alt={DASHBOARD_IMAGES.pickup.alt}
            aspect="wide"
            fade="bottom"
            className="col-span-5"
          />
          <div className="col-span-3 flex flex-col justify-center rounded-[1.75rem] bg-canvas p-6">
            <p className="font-display text-5xl font-semibold tracking-tight text-primary sm:text-6xl">
              <Marker>{HOW_IT_WORKS.stat.value}</Marker>
            </p>
            <p className="mt-3 text-base font-semibold leading-snug text-ink">
              {HOW_IT_WORKS.stat.label}
            </p>
            <p className="mt-1 text-xs text-ink-muted">{HOW_IT_WORKS.stat.source}</p>
          </div>
          <MediaSlot
            kind="image"
            src={DASHBOARD_IMAGES.packing.src}
            alt={DASHBOARD_IMAGES.packing.alt}
            shape="arch"
            aspect="fill"
            className="col-span-2"
          />
        </div>

        <div>
          <Kicker>{HOW_IT_WORKS.kicker}</Kicker>
          <h2
            id="how-title"
            className="mt-7 font-display text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl"
          >
            {HOW_IT_WORKS.title}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-ink-muted">
            {HOW_IT_WORKS.description}
          </p>

          <ol className="mt-9 space-y-6">
            {JOURNEY_STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-on-primary">
                  {index + 1}
                </span>
                <div>
                  <p className="font-semibold text-ink">{step.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.description}</p>
                  <p className="mt-1.5 text-xs font-semibold text-accent-strong">
                    {step.actors.map((actor) => ACTOR_LABELS[actor]).join(" · ")}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <p className="relative mt-10 inline-block font-hand text-3xl font-bold text-primary">
            {HOW_IT_WORKS.note}
            <Scribble className="absolute -bottom-3 left-0 h-3 w-2/3 text-accent" />
          </p>
        </div>
      </div>
    </Card>
  );
}
