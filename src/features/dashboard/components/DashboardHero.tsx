"use client";

import { CalmPattern } from "../../../components/ui/CalmPattern";
import { ActionLink } from "../../../components/ui/ActionLink";
import { Kicker } from "../../../components/ui/Kicker";
import { Marker } from "../../../components/ui/Marker";
import { MediaSlot } from "../../../components/ui/MediaSlot";
import { Sticker } from "../../../components/ui/Sticker";
import { PRIMARY_ACTIONS } from "../../../config/navigation";
import { ROUTES } from "../../../config/routes";
import { SITE } from "../../../config/site";
import { useRole } from "../../../providers/RoleProvider";
import { DASHBOARD_IMAGES, WELCOME } from "../content";

/** Teal welcome card: the prototype tagline, the role's main action, and a photo with a sticker note. */
export function DashboardHero() {
  const role = useRole();
  const action = PRIMARY_ACTIONS[role];

  return (
    <section
      aria-labelledby="welcome-title"
      className="relative overflow-hidden rounded-[2rem] bg-inverse text-on-inverse"
    >
      <CalmPattern className="text-on-inverse/[0.06]" />

      <div className="relative grid items-center gap-10 p-7 sm:p-10 lg:grid-cols-2 lg:p-12">
        <div>
          <Kicker on="dark">{WELCOME.kicker}</Kicker>
          <h1
            id="welcome-title"
            className="mt-7 font-display text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl"
          >
            {WELCOME.headlineStart} <Marker tone="inverse">{WELCOME.highlight}</Marker>.
            <span className="mt-2 block italic text-on-inverse-muted">{WELCOME.secondLine}</span>
          </h1>
          <p className="mt-6 max-w-lg text-base leading-relaxed text-on-inverse-muted">
            {SITE.description}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <ActionLink href={action.href} variant="accent" size="lg" arrow>
              {action.label}
            </ActionLink>
            <ActionLink href={ROUTES.registerHousehold} variant="inverse" size="lg">
              Register household
            </ActionLink>
          </div>
        </div>

        <MediaSlot
          kind="image"
          src={DASHBOARD_IMAGES.hero.src}
          alt={DASHBOARD_IMAGES.hero.alt}
          shape="curve"
          fade="left"
          aspect="landscape"
          overlay={
            <Sticker
              icon="pickup"
              title={WELCOME.sticker.title}
              className="absolute -bottom-5 left-2 sm:-left-4"
            >
              {WELCOME.sticker.text}
            </Sticker>
          }
          className="mb-5 hidden md:block"
          priority
        />
      </div>
    </section>
  );
}
