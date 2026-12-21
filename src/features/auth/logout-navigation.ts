import { ROUTES } from "../../config/routes";

/** Full navigation discards preserved layout and route state after sign-out. */
export function navigateAfterLogout() {
  window.location.replace(ROUTES.login);
}
