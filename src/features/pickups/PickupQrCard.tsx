"use client";

import { useEffect, useState } from "react";
import { pickupCardPayload } from "./pickup-api";

export function PickupQrCard({ token }: { token: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ token: string; attempt: number; url: string | null }>();
  const payload = pickupCardPayload(token);

  useEffect(() => {
    if (!payload) return;
    let active = true;
    void import("qrcode")
      .then((qr) => qr.toDataURL(payload, { width: 256, margin: 4, errorCorrectionLevel: "M" }))
      .then((url) => {
        if (active) setResult({ token, attempt, url });
      })
      .catch(() => {
        if (active) setResult({ token, attempt, url: null });
      });
    return () => {
      active = false;
    };
  }, [token, payload, attempt]);

  if (!payload) return <p role="alert">Pickup QR unavailable. Ask a coordinator.</p>;
  if (result?.token !== token || result.attempt !== attempt)
    return <p role="status">Generating pickup QR…</p>;
  if (!result.url)
    return (
      <div role="alert">
        <p>Could not generate the pickup QR.</p>
        <button
          type="button"
          className="min-h-11 underline"
          onClick={() => setAttempt(attempt + 1)}
        >
          Try again
        </button>
      </div>
    );
  return (
    <figure className="mt-3">
      {/* The source is a locally generated data URL, with no image fetch. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={result.url}
        alt="Household pickup QR card"
        width={256}
        height={256}
        className="h-auto max-w-full rounded-lg"
      />
      <figcaption className="mt-1 text-sm">
        Keep this code with the household’s pickup card.
      </figcaption>
      <a
        className="mt-2 inline-flex min-h-11 items-center underline"
        href={result.url}
        download="aidledger-pickup-qr.png"
      >
        Download QR (PNG)
      </a>
    </figure>
  );
}
