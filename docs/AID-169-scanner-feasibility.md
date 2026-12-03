# AID-169 | Investigate scanner and device feasibility

Evaluate camera permission and network limitations. Attach this evidence before Done.

## Recommended client approach

The lockfile includes `html5-qrcode` 2.3.8 for scanning and `qrcode` 1.5.4 for
generation. The existing verification page is a placeholder. Use the lower-level
`Html5Qrcode` API to keep the AidLedger interface and restrict detection to QR
codes. Import it on user request from a Next.js Client Component after its
scanner element mounts. Use a rear-camera preference (`facingMode: { ideal:
"environment" }`) on phones and allow the default camera or camera selection if
the preference cannot be met. Request video only.
[Scanner API](https://scanapp.org/html5-qrcode-docs/docs/apis/classes/Html5Qrcode)
[Next.js client components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
[Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/)

- Serve device tests over trusted HTTPS. Localhost on the same device can be
  a secure development origin. A phone visiting an unencrypted LAN IP should
  receive a secure-origin explanation instead of repeated prompts.
- Prompt after the operator picks a round and starts scanning. While the user
  decides, show a waiting state and a cancel action. On denied permission,
  offer site settings and a user-initiated retry. For no camera, offer another
  device. For a busy or unreadable camera, ask the operator to close other
  camera apps or choose another camera.
- Gate the first valid detection and pause/stop the scanner while checking or
  confirming. Ignore duplicate callbacks and results belonging to an earlier
  round/session. Stop and then clear the scanner on cancel, navigation and round
  change. Close a stream that resolves after cancellation. Verify the browser
  stops showing its camera indicator.
- For low light or damaged prints, offer steady framing, better lighting and
  requesting a replacement code. A torch option depends on actual camera
  capabilities. Manual opaque-token entry is a proposal requiring agreement.
- Show separate check and confirmation progress. Offline and interrupted requests
  leave the authoritative outcome unresolved. An interrupted check can retry when
  connected if it is read-only. A confirmation with an unknown result requires
  reconciliation. Keep frames local. Avoid logging tokens, storing camera media,
  or queuing pickup transactions offline.
  [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/)
  [Scanner lifecycle](https://scanapp.org/html5-qrcode-docs/docs/apis/classes/Html5Qrcode)

## Future device matrix

| Surface | Exercise | Current verification |
| --- | --- | --- |
| Android Chrome, HTTPS | Rear preference, permission prompt/deny/regrant, rapid detections, dim light and damaged print | Library documentation only |
| iOS Safari, HTTPS | Rear preference, inline preview, tab/background or navigation cleanup, denied/revoked permission | Library/WebKit documentation only |
| Desktop Chrome/Edge, HTTPS or localhost | Default and external webcam, occupied camera, no camera, keyboard controls | Documentation only for camera and decoding |
| Desktop Safari/Firefox, HTTPS | Permissions, camera selection where supported, cleanup | Documentation only |
| All supported surfaces | Throttled preview, offline before confirmation, lost confirmation response, reconnect/reconcile | Future disposable-environment checks |

Device support is an expectation based on the browser standard and the library
support matrix. No physical mobile device, webcam, frame decoding or network
pickup behavior was exercised in this design task. AID-170 checks layout in a
desktop browser at desktop and mobile viewport sizes.
[Library browser support](https://github.com/mebjas/html5-qrcode)
[WebKit capture guidance](https://webkit.org/blog/7763/a-closer-look-into-webrtc/)

Assessment and recommended Jira status: Ready for review as a feasibility
investigation. Field validation remains a future implementation dependency.
