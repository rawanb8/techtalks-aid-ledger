import type { ReactNode } from "react";

const paths = {
  heart: <><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" /><path d="m12 5.67-3.2 3.2a1.9 1.9 0 0 0 2.69 2.69l1.25-1.25a2 2 0 0 1 2.83 0l3.3 3.3M15.5 17.7l-1.5-1.5m4-1-1.5-1.5" /></>,
  sparkles: <><path d="M9 2l1.7 5.3L16 9l-5.3 1.7L9 16l-1.7-5.3L2 9l5.3-1.7L9 2Z" /><path d="M18 14v6m-3-3h6m-2-15v4m-2-2h4" /></>,
  shield: <><path d="M12 22s8-3 8-10V5l-8-3-8 3v7c0 7 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></>,
  volunteer: <><circle cx="9" cy="7" r="4" /><path d="M2 22v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m1-11 2 2 4-4" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  eye: <><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" /></>,
  eyeOff: <><path d="M3 3l18 18M10.6 6.1 12 6c6.4 0 10 6 10 6a15 15 0 0 1-3 3.4m-3.5 2A10 10 0 0 1 12 18C5.6 18 2 12 2 12a15 15 0 0 1 4.2-4.3" /><path d="M10.2 10.2a2.5 2.5 0 0 0 3.6 3.6" /></>,
  arrow: <path d="M4 12h15m-7-7 7 7-7 7" />,
} satisfies Record<string, ReactNode>;

export function LoginIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

export function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48">
      <path
        fill="#4285F4"
        d="M43.61 24.46c0-1.36-.12-2.66-.34-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5.13h6.61c3.86-3.55 6.08-8.78 6.08-14.8Z"
      />
      <path
        fill="#34A853"
        d="M24 44c5.51 0 10.13-1.83 13.51-4.95l-6.61-5.13c-1.83 1.23-4.17 1.96-6.9 1.96-5.33 0-9.85-3.6-11.47-8.45H5.71v5.29A20 20 0 0 0 24 44Z"
      />
      <path
        fill="#FBBC05"
        d="M12.53 27.43a12 12 0 0 1 0-6.86v-5.29H5.71a20 20 0 0 0 0 17.44l6.82-5.29Z"
      />
      <path
        fill="#EA4335"
        d="M24 12.12c2.99 0 5.68 1.03 7.8 3.05l5.85-5.85C34.12 6.03 29.51 4 24 4A20 20 0 0 0 5.71 15.28l6.82 5.29C14.15 15.72 18.67 12.12 24 12.12Z"
      />
    </svg>
  );
}
