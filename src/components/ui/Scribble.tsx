/** Hand-drawn double stroke, used under handwritten text. Color = currentColor. */
export function Scribble({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 12"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      className={className}
    >
      <path d="M2 5 C 50 2, 110 3, 198 4" strokeWidth="2.6" />
      <path d="M14 10 C 70 7, 130 8, 186 8.5" strokeWidth="2" />
    </svg>
  );
}
