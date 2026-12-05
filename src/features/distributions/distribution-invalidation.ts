const listeners = new Set<() => void>();
export function refreshDistributionReads() {
  listeners.forEach((listener) => listener());
}
export function subscribeDistributionRefresh(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
