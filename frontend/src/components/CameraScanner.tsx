import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Contrast,
  RefreshCw,
  ScanLine,
  SwitchCamera,
  X,
} from "lucide-react";

interface CameraScannerProps {
  onCapture: (file: File) => void;
  onClose: () => void;
  busy?: boolean;
}

interface FrameMetrics {
  sharpness: number;
  brightness: number;
  stabilityDelta: number;
  ready: boolean;
  label: string;
}

export const CameraScanner: React.FC<CameraScannerProps> = ({
  onCapture,
  onClose,
  busy = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevLumaRef = useRef<Uint8Array | null>(null);
  const stableStreakRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedOnceRef = useRef<boolean>(false);

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [autoCapture, setAutoCapture] = useState<boolean>(true);
  const [enhanceDoc, setEnhanceDoc] = useState<boolean>(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<FrameMetrics>({
    sharpness: 0,
    brightness: 0,
    stabilityDelta: 99,
    ready: false,
    label: "Initializing camera...",
  });

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  const startStream = useCallback(async () => {
    stopStream();
    setCameraError(null);
    capturedOnceRef.current = false;
    stableStreakRef.current = 0;
    prevLumaRef.current = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not supported in this browser context.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
    } catch (err) {
      const msg = (err as Error)?.message || "Unable to access camera.";
      setCameraError(
        `Camera permission or device error: ${msg}. Ensure camera access is allowed in your browser.`
      );
    }
  }, [facingMode, stopStream]);

  useEffect(() => {
    if (!previewUrl) {
      startStream();
    }
    return () => {
      stopStream();
    };
  }, [startStream, stopStream, previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0 || busy) return;
    if (capturedOnceRef.current) return;
    capturedOnceRef.current = true;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (enhanceDoc) {
      ctx.filter = "contrast(1.22) brightness(1.04)";
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          capturedOnceRef.current = false;
          return;
        }
        const file = new File([blob], `camera_receipt_${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        const objUrl = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return objUrl;
        });
        stopStream();
        onCapture(file);
      },
      "image/jpeg",
      0.95
    );
  }, [busy, enhanceDoc, onCapture, stopStream]);

  // Real-time frame sharpness, brightness & stability loop
  useEffect(() => {
    if (!cameraReady || previewUrl || busy) return;

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.readyState < 2) return;

      let offscreen = analysisCanvasRef.current;
      if (!offscreen) {
        offscreen = document.createElement("canvas");
        offscreen.width = 200;
        offscreen.height = 150;
        analysisCanvasRef.current = offscreen;
      }
      const ctx = offscreen.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, offscreen.width, offscreen.height);
      const { data } = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
      const w = offscreen.width;
      const h = offscreen.height;
      const luma = new Uint8Array(w * h);

      let sumBright = 0;
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        luma[p] = y;
        sumBright += y;
      }
      const brightness = sumBright / luma.length;

      // Edge sharpness in center ROI
      let edgeSum = 0;
      let edgeCount = 0;
      const x0 = Math.floor(w * 0.15);
      const x1 = Math.floor(w * 0.85);
      const y0 = Math.floor(h * 0.15);
      const y1 = Math.floor(h * 0.85);
      for (let y = y0; y < y1 - 1; y++) {
        for (let x = x0; x < x1 - 1; x++) {
          const idx = y * w + x;
          const gx = Math.abs(luma[idx + 1] - luma[idx]);
          const gy = Math.abs(luma[idx + w] - luma[idx]);
          edgeSum += gx + gy;
          edgeCount++;
        }
      }
      const sharpness = edgeCount > 0 ? edgeSum / edgeCount : 0;

      // Frame-to-frame stability
      let stabilityDelta = 99;
      if (prevLumaRef.current && prevLumaRef.current.length === luma.length) {
        let diffSum = 0;
        for (let i = 0; i < luma.length; i += 2) {
          diffSum += Math.abs(luma[i] - prevLumaRef.current[i]);
        }
        stabilityDelta = diffSum / (luma.length / 2);
      }
      prevLumaRef.current = luma;

      const brightOk = brightness >= 50;
      const sharpOk = sharpness >= 8.5;
      const steadyOk = stabilityDelta <= 7.5;
      const ready = brightOk && sharpOk && steadyOk;

      let label = "Ready — Hold steady";
      if (!brightOk) label = "Low light — Move closer to light";
      else if (!steadyOk) label = "Hold steady to focus...";
      else if (!sharpOk) label = "Align receipt inside frame";
      else if (autoCapture) label = `Aligned — Auto-capturing (${Math.min(stableStreakRef.current + 1, 4)}/4)`;

      setMetrics({ sharpness, brightness, stabilityDelta, ready, label });

      if (ready && autoCapture) {
        stableStreakRef.current += 1;
        if (stableStreakRef.current >= 4) {
          captureFrame();
        }
      } else {
        stableStreakRef.current = 0;
      }
    }, 260);

    return () => window.clearInterval(timer);
  }, [cameraReady, previewUrl, busy, autoCapture, captureFrame]);

  const handleRetake = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    capturedOnceRef.current = false;
  };

  return (
    <div className="corporate-card overflow-hidden border-[#00C2E8] bg-[#FFFFFF]">
      <div className="bg-[#091E53] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-[#FFFFFF]">
        <div className="flex items-center gap-2.5">
          <Camera className="h-5 w-5 text-[#00C2E8]" />
          <span className="text-sm font-bold">Real-Time Document Camera Scanner</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEnhanceDoc((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border transition ${
              enhanceDoc
                ? "bg-[#00C2E8] text-[#091E53] border-[#00C2E8]"
                : "bg-[#174EA6] text-[#FFFFFF] border-[#174EA6]"
            }`}
          >
            <Contrast className="h-3.5 w-3.5" />
            Enhance: {enhanceDoc ? "ON" : "OFF"}
          </button>

          <button
            type="button"
            onClick={() => {
              stableStreakRef.current = 0;
              setAutoCapture((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border transition ${
              autoCapture
                ? "bg-[#00C2E8] text-[#091E53] border-[#00C2E8]"
                : "bg-[#174EA6] text-[#FFFFFF] border-[#174EA6]"
            }`}
          >
            <ScanLine className="h-3.5 w-3.5" />
            Auto-Capture: {autoCapture ? "ON" : "OFF"}
          </button>

          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
            }
            className="inline-flex items-center gap-1 rounded-lg bg-[#174EA6] hover:bg-[#2476D2] px-2.5 py-1 text-xs font-semibold text-[#FFFFFF]"
            title="Switch Camera"
          >
            <SwitchCamera className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#174EA6] hover:bg-[#2476D2] px-2.5 py-1 text-xs font-semibold text-[#FFFFFF]"
            title="Close Camera"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {cameraError ? (
          <div className="rounded-xl border border-[#091E53] bg-[#F5F8FC] p-5 text-center space-y-3">
            <p className="text-sm font-semibold text-[#091E53]">{cameraError}</p>
            <button type="button" onClick={() => startStream()} className="corporate-btn-primary text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry Camera
            </button>
          </div>
        ) : previewUrl ? (
          <div className="space-y-3">
            <div className="relative rounded-xl overflow-hidden border border-[#D5DFEA] bg-[#091E53]/5 max-h-96 flex items-center justify-center">
              <img
                src={previewUrl}
                alt="Captured Receipt"
                className="max-h-96 w-auto object-contain"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#174EA6]">
                {busy ? "Scanning captured receipt..." : "Capture complete — review extracted fields below."}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={handleRetake}
                className="corporate-btn-secondary text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Scan Another / Retake
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative rounded-xl overflow-hidden bg-[#091E53] border border-[#D5DFEA] aspect-video max-h-[420px] mx-auto flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />

              {/* Document Alignment Frame Overlay */}
              <div className="pointer-events-none absolute inset-6 sm:inset-10 border border-[#00C2E8]/40 rounded-lg">
                <div className="absolute -top-0.5 -left-0.5 h-6 w-6 border-t-4 border-l-4 border-[#00C2E8] rounded-tl" />
                <div className="absolute -top-0.5 -right-0.5 h-6 w-6 border-t-4 border-r-4 border-[#00C2E8] rounded-tr" />
                <div className="absolute -bottom-0.5 -left-0.5 h-6 w-6 border-b-4 border-l-4 border-[#00C2E8] rounded-bl" />
                <div className="absolute -bottom-0.5 -right-0.5 h-6 w-6 border-b-4 border-r-4 border-[#00C2E8] rounded-br" />
              </div>

              {/* Live Quality Status Pill */}
              <div className="absolute top-3 left-1/2 -translate-x-1/2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-semibold shadow-sm ${
                    metrics.ready
                      ? "bg-[#00C2E8] text-[#091E53]"
                      : "bg-[#091E53]/85 text-[#FFFFFF] border border-[#00C2E8]/50"
                  }`}
                >
                  {metrics.ready ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <ScanLine className="h-3.5 w-3.5 animate-pulse" />
                  )}
                  {metrics.label}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-xs text-[#174EA6]">
                <span>Focus: {metrics.sharpness.toFixed(1)}</span>
                <span>&bull;</span>
                <span>Light: {Math.round(metrics.brightness)}</span>
              </div>

              <button
                type="button"
                disabled={!cameraReady || busy}
                onClick={captureFrame}
                className="corporate-btn-primary px-6"
              >
                <Camera className="h-4 w-4" />
                Capture & Scan Now
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
