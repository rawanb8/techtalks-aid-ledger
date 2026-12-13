"use client";

import { useEffect, useEffectEvent, useId, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";
import { Button } from "../../components/ui/Button";
import { parsePickupCode } from "./pickup-api";

function cameraError(error: unknown) {
  const name = error instanceof DOMException ? error.name : String(error);
  if (/NotAllowed|PermissionDenied|permission denied/i.test(name))
    return "Camera permission denied. Allow camera access in site settings, then try again.";
  if (/NotFound|DevicesNotFound/i.test(name))
    return "No camera is available. Try another approved device.";
  if (/NotReadable|TrackStart|busy/i.test(name))
    return "The camera is busy or unavailable. Close other camera apps and try again.";
  return "Could not start the camera. Try again or use another approved device.";
}

export function PickupCamera({
  onScan,
  onClose,
}: {
  onScan: (token: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const scan = useEffectEvent(onScan);
  const close = useEffectEvent(onClose);
  const [notice, setNotice] = useState<{ error: boolean; text: string }>({
    error: false,
    text: "Waiting for camera permission…",
  });

  useEffect(() => {
    let canceled = false;
    let accepted = false;
    let scanner: Html5Qrcode | undefined;

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw new Error("unsupported");
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
      if (canceled) return false;
      scanner = new Html5Qrcode(id, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      await scanner.start(
        { facingMode: "environment" },
        {
          fps: 8,
          qrbox: (width, height) => {
            const size = Math.floor(Math.min(width, height) * 0.7);
            return { width: size, height: size };
          },
        },
        (text) => {
          if (canceled || accepted) return;
          const token = parsePickupCode(text);
          if (!token) {
            setNotice({
              error: true,
              text: "This code is not a valid AidLedger pickup QR. Scan the household card.",
            });
            return;
          }
          accepted = true;
          scan(token);
        },
        () => {},
      );
      if (!canceled && !accepted)
        setNotice({ error: false, text: "Hold the household QR code inside the frame." });
      return true;
    }

    const started = start().catch((error: unknown) => {
      if (!canceled)
        setNotice({
          error: true,
          text:
            !window.isSecureContext || !navigator.mediaDevices?.getUserMedia
              ? "Camera access requires a supported browser and HTTPS."
              : cameraError(error),
        });
      return false;
    });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") close();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      canceled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void started
        .then(async (running) => {
          if (running) await scanner?.stop();
          // The reader node may already be removed during navigation.
          if (document.getElementById(id)) scanner?.clear();
        })
        .catch(() => {});
    };
  }, [id]);

  return (
    <div className="mt-4 space-y-3">
      <div id={id} className="max-w-xl overflow-hidden rounded-xl" />
      <p role={notice.error ? "alert" : "status"}>{notice.text}</p>
      <Button variant="secondary" onClick={onClose}>
        Close camera
      </Button>
    </div>
  );
}
