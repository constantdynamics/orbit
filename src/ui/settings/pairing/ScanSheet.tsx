"use client";
// Web scanner: the camera + BarcodeDetector where the browser has it; otherwise explain the camera-app route
// (a pairing link opens Orbit's koppel screen) and point to "Code invoeren". The Android app uses the native
// scanner instead (native.scanQr, see SyncSection).
import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/ui/kit";

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

export function ScanSheet({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const [state, setState] = useState<"starting" | "running" | "unsupported" | "denied">("starting");

  useEffect(() => {
    if (!open) return;
    const BD = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    setState("starting");
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const detector = new BD({ formats: ["qr_code"] });
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped) return;
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play();
        setState("running");
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(v);
            const text = codes.find((c) => c.rawValue)?.rawValue;
            if (text && !stopped) {
              stopped = true;
              resultRef.current(text);
              return;
            }
          } catch {
            /* a frame that could not be read: keep trying */
          }
          timer = window.setTimeout(() => void tick(), 200);
        };
        void tick();
      } catch {
        if (!stopped) setState("denied");
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  return (
    <Sheet open={open} onClose={onClose} title="Scan de QR-code">
      {state === "unsupported" ? (
        <p className="m-0 font-body text-sm leading-normal text-text2">
          Deze browser kan niet zelf scannen. Open de camera-app van je telefoon en richt die op de QR-code: de link opent Orbit en vraagt of je dit apparaat wilt koppelen. Of kies ‘Code invoeren’.
        </p>
      ) : state === "denied" ? (
        <p className="m-0 font-body text-sm leading-normal text-text2">Orbit mag de camera niet gebruiken. Sta cameratoegang toe, of kies ‘Code invoeren’.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="relative rounded-3xl overflow-hidden bg-black aspect-square">
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline aria-label="Camerabeeld" />
            <div className="absolute inset-10 rounded-2xl pointer-events-none" style={{ border: "2px solid var(--accent)" }} aria-hidden="true" />
          </div>
          <p className="m-0 text-sm text-text2" role="status">
            {state === "running" ? "Richt de camera op de QR-code op je andere apparaat." : "Camera starten…"}
          </p>
        </div>
      )}
    </Sheet>
  );
}
