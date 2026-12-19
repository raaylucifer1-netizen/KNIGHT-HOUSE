"use client";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { Camera, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats: string[] }) => NativeBarcodeDetector;
  }
}

export default function BarcodeScannerModal({ onDetected, onClose, title = "Scan Barcode / QR" }: {
  onDetected: (code: string) => void;
  onClose: () => void;
  title?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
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
      setError("Camera API unavailable. Make sure you are on the HTTPS link.");
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let zxingControls: { stop: () => void } | null = null;

    let lastCode = "";
    let lastAt = 0;

    const finish = (raw: string) => {
      const code = raw.trim();
      if (!code || doneRef.current || cancelled) return;
      const now = Date.now();
      // Require 2 matching reads within 1s to eliminate single-frame 1D barcode misreads
      if (code !== lastCode || now - lastAt > 1000) {
        lastCode = code;
        lastAt = now;
        return;
      }
      doneRef.current = true;
      if (navigator.vibrate) navigator.vibrate(80);
      onDetectedRef.current(code);
    };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }

        // Enable continuous autofocus if supported by the phone camera
        const track = stream.getVideoTracks()[0];
        if (track?.applyConstraints) {
          track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setStatus("scanning");

        if (window.BarcodeDetector) {
          const detector = new window.BarcodeDetector({
            formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"],
          });
          timer = setInterval(async () => {
            if (doneRef.current || cancelled || video.readyState < 2) return;
            try {
              const found = await detector.detect(video);
              if (found.length && found[0].rawValue) finish(found[0].rawValue);
            } catch {}
          }, 120);
        } else {
          const hints = new Map<DecodeHintType, unknown>([
            [DecodeHintType.TRY_HARDER, true],
            [DecodeHintType.POSSIBLE_FORMATS, [
              BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
              BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.QR_CODE,
            ]],
          ]);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });
          zxingControls = await reader.decodeFromStream(stream, video, (res) => {
            if (res) finish(res.getText());
          });
        }
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        setError(
          msg.includes("NotAllowed") || msg.includes("Permission")
            ? `Camera permission denied (${msg}). Site settings mein Camera Allow karke Retry dabaye.`
            : `Camera start failed (${msg}). Retry dabaye ya neeche manual code dalein.`
        );
      }
    };

    start();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (zxingControls) try { zxingControls.stop(); } catch {}
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [attempt]);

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
        <div className="relative h-64 w-full overflow-hidden rounded border border-line bg-black">
          <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
          {status === "scanning" && (
            <div className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-ok/70 shadow-[0_0_8px_#22c55e]" />
          )}
          {status === "starting" && (
            <div className="absolute inset-0 grid place-items-center text-xs text-muted">Starting camera...</div>
          )}
        </div>
        {status === "scanning" && (
          <p className="text-center text-xs text-ok">Align barcode or QR with the green line — scans automatically</p>
        )}
        {error && (
          <div role="alert" className="space-y-2 rounded border border-warn/50 bg-field p-2.5 text-xs text-warn">
            <p>{error}</p>
            <button type="button" className="btn w-full border-warn text-warn" onClick={() => setAttempt((a) => a + 1)}>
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
