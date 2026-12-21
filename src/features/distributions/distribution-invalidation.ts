export type DistributionReadResource = "rounds" | "items";
const listeners = new Map<() => void, DistributionReadResource>();
function refresh(resource?: DistributionReadResource) {
  listeners.forEach((subscribedResource, listener) => {
    if (!resource || subscribedResource === resource) listener();
  });
}
export function refreshDistributionReads() {
  refresh();
}
export function refreshAidItemReads() {
  refresh("items");
}
export function subscribeDistributionRefresh(
  listener: () => void,
  resource: DistributionReadResource = "rounds",
) {
  listeners.set(listener, resource);
  return () => {
    listeners.delete(listener);
  };
}
