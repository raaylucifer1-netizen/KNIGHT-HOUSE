"use client";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, RotateCcw, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export default function BarcodeScannerModal({ onDetected, onClose, title = "Scan Barcode" }: {
  onDetected: (code: string) => void;
  onClose: () => void;
  title?: string;
}) {
  const readerId = useId().replace(/:/g, "");
  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [attempt, setAttempt] = useState(0);
  const doneRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    doneRef.current = false;
    setStatus("starting");
    setError("");

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError("Camera API unavailable in this browser context. Make sure you are on the HTTPS link.");
      return;
    }

    const scanner = new Html5Qrcode(readerId);
    let active = true;

    const onSuccess = (decodedText: string) => {
      if (doneRef.current) return;
      doneRef.current = true;
      scanner.stop().catch(() => {}).finally(() => {
        if (active) onDetectedRef.current(decodedText.trim());
      });
    };

    const startCamera = async () => {
      try {
        await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 250, height: 150 } }, onSuccess, () => {});
        if (active) setStatus("scanning");
      } catch (firstErr) {
        try {
          const cams = await Html5Qrcode.getCameras();
          if (!cams.length) throw firstErr;
          await scanner.start(cams[cams.length - 1].id, { fps: 10, qrbox: { width: 250, height: 150 } }, onSuccess, () => {});
          if (active) setStatus("scanning");
        } catch (err) {
          if (!active) return;
          setStatus("error");
          const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
          setError(
            msg.includes("NotAllowed") || msg.includes("Permission")
              ? `Camera permission denied (${msg}). Site settings mein Camera Allow karke Retry dabaye.`
              : `Camera start failed (${msg}). Retry dabaye ya neeche manual code dalein.`
          );
        }
      }
    };

    startCamera();

    return () => {
      active = false;
      if (scanner.isScanning) {
        scanner.stop().then(() => scanner.clear()).catch(() => {});
      } else {
        try { scanner.clear(); } catch {}
      }
    };
  }, [readerId, attempt]);

  function retryCamera() {
    setAttempt((a) => a + 1);
  }

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    const code = manual.trim();
    if (!code || doneRef.current) return;
    doneRef.current = true;
    onDetectedRef.current(code);
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4">
      <div className="panel w-full max-w-md space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-bold"><Camera size={18} className="text-ok" /> {title}</h2>
          <button type="button" className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="relative min-h-[240px] w-full overflow-hidden rounded border border-line bg-black">
          <div id={readerId} className="w-full" />
          {status === "starting" && (
            <div className="absolute inset-0 grid place-items-center text-xs text-muted">Starting camera...</div>
          )}
        </div>
        {error && (
          <div role="alert" className="space-y-2 rounded border border-warn/50 bg-field p-2.5 text-xs text-warn">
            <p>{error}</p>
            <button type="button" className="btn w-full border-warn text-warn" onClick={retryCamera}>
              <RotateCcw size={14} /> Retry Camera
            </button>
          </div>
        )}
        <form onSubmit={submitManual} className="flex gap-2">
          <input
            className="input num flex-1"
            placeholder="Or type barcode / SKU"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
          <button className="btn">Go</button>
        </form>
      </div>
    </div>
  );
}
