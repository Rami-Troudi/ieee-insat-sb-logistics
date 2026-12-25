import { useState, useRef, useEffect, useCallback, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, QrCode, XCircle } from "lucide-react";
import type { ReservationDTO as Reservation } from "@/shared/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HandoverPanel } from "@/components/HandoverPanel";
import { api } from "@/lib/api";
import type { Notify } from "@/lib/notice";
import { fmtWindow, titleCase } from "@/lib/format";
const ITEM_LABEL_MESSAGE =
  "This is not a reservation QR. Ask the borrower to open My Reservations and show their handover QR.";

function readReservationId(value: string) {
  try {
    return new URL(value.trim(), window.location.origin).searchParams.get("res");
  } catch {
    return null;
  }
}

export default function BoardScan({
  initialToken,
  setNotice,
}: {
  initialToken: string;
  setNotice: Notify;
}) {
  const [token, setToken] = useState(initialToken);
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const reservationRef = useRef(reservation);
  reservationRef.current = reservation;
  const openReservation = useCallback(async (id: string) => {
    const detail = await api<Reservation>(`/api/v1/board/reservations/${encodeURIComponent(id)}`);
    if (detail.status === "PENDING") throw new Error("This reservation has not been approved yet.");
    if (detail.status === "DECLINED") throw new Error("This reservation was declined.");
    setReservation(detail);
  }, []);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("res");
    if (id) void openReservation(id).catch((e: Error) => setNotice(e.message, "error"));
  }, [openReservation, setNotice]);
  const [busy, setBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanError, setScanError] = useState<{ title: string; message: string } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<{ stop: () => void } | null>(null);
  const reader = useRef<import("@zxing/browser").BrowserQRCodeReader | null>(null);
  const isScanningRef = useRef(false);
  const lastScannedRef = useRef<{ code: string; time: number } | null>(null);

  const stop = () => {
    controls.current?.stop();
    controls.current = null;
    isScanningRef.current = false;
    setCameraActive(false);
  };
  useEffect(() => () => stop(), []);

  const executeScan = async (rawCode: string) => {
    setBusy(true);
    setScanError(null);
    try {
      const reservationId = readReservationId(rawCode);
      if (!reservationId) throw new Error(ITEM_LABEL_MESSAGE);
      if (reservationId !== reservationRef.current?.id) {
        await openReservation(reservationId);
        setToken("");
        // Felt in the hand, because the eyes are on the other person's phone.
        navigator.vibrate?.(60);
      }
      stop();
    } catch (e) {
      setScanError({
        title: "Scan not accepted",
        message: e instanceof Error ? e.message : "Scan could not be processed.",
      });
    } finally {
      setBusy(false);
      setTimeout(() => {
        isScanningRef.current = false;
      }, 1500);
    }
  };

  const executeScanRef = useRef(executeScan);
  useEffect(() => {
    executeScanRef.current = executeScan;
  });

  const beginCamera = async () => {
    if (!video.current) return;
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      reader.current ??= new BrowserQRCodeReader();
      controls.current = await reader.current.decodeFromVideoDevice(
        undefined,
        video.current,
        (decoded) => {
          if (!decoded) return;
          if (isScanningRef.current) return;

          const code = decoded.getText();

          const now = Date.now();
          if (
            lastScannedRef.current &&
            lastScannedRef.current.code === code &&
            now - lastScannedRef.current.time < 3000
          ) {
            return;
          }

          isScanningRef.current = true;
          lastScannedRef.current = { code, time: now };
          setToken(code);
          void executeScanRef.current(code);
        }
      );
      setCameraActive(true);
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Camera is unavailable. Paste the reservation link below.",
        "error"
      );
    }
  };

  const scan = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!token.trim()) return;
    await executeScan(token);
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-4 border-b border-border/70">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-primary mb-1">
            BOARD · HANDOVER
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Scan reservation</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Scan the borrower's QR once to give or take back their equipment.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link to="/board">
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </Link>
        </Button>
      </div>

      {reservation && (
        <section className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">
                {reservation.borrower.name} · {titleCase(reservation.derivedStatus)}
              </h2>
              <p className="text-sm text-muted-foreground">
                {fmtWindow(reservation.pickupAt, reservation.returnAt)}
              </p>
              <p className="text-sm text-muted-foreground">
                {reservation.collectedCount}/{reservation.totalQuantity} collected ·{" "}
                {reservation.returnedCount}/{reservation.totalQuantity} returned
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setReservation(null)}>
              Close
            </Button>
          </div>
          <HandoverPanel
            key={reservation.id}
            reservation={reservation}
            onRecorded={setReservation}
          />
        </section>
      )}
      <div className="rounded-2xl bg-brand-navy text-white p-6 shadow-elevation space-y-5 border border-white/10">
        {/* Camera Viewport with Dominant Viewfinder */}
        <div className="relative aspect-video w-full rounded-xl bg-black/80 overflow-hidden flex items-center justify-center border-2 border-white/20">
          <video
            ref={video}
            muted
            playsInline
            className="w-full h-full object-cover"
            aria-label="QR scanner preview"
          />

          {/* Scanner Frame Reticle */}
          <div className="absolute inset-8 sm:inset-12 pointer-events-none flex flex-col justify-between">
            <div className="flex justify-between">
              <span className="w-6 h-6 border-t-2 border-l-2 border-brand-periwinkle" />
              <span className="w-6 h-6 border-t-2 border-r-2 border-brand-periwinkle" />
            </div>
            {!cameraActive && (
              <div className="text-center space-y-1">
                <QrCode className="w-10 h-10 text-brand-periwinkle mx-auto animate-pulse" />
                <p className="text-xs text-white/90 font-medium">Keep QR code inside frame</p>
              </div>
            )}
            <div className="flex justify-between">
              <span className="w-6 h-6 border-b-2 border-l-2 border-brand-periwinkle" />
              <span className="w-6 h-6 border-b-2 border-r-2 border-brand-periwinkle" />
            </div>
          </div>
        </div>

        {/* Camera Controls */}
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="scanner"
            size="sm"
            onClick={cameraActive ? stop : beginCamera}
            className="gap-2 px-5 min-h-[44px]"
          >
            <QrCode className="w-4 h-4" />
            <span>{cameraActive ? "Stop Camera" : "Start Camera"}</span>
          </Button>
        </div>

        {/* Manual Token Fallback */}
        <form
          onSubmit={scan}
          className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-white/15"
        >
          <Input
            value={token}
            onChange={(e) => setToken(e.target.value)}
            aria-label="Reservation QR link"
            placeholder="No camera? Paste the QR link"
            className="sm:flex-1 bg-white/10 text-white placeholder:text-white/50 border-white/20 focus-visible:ring-brand-periwinkle"
          />
          <Button
            type="submit"
            variant="scanner"
            size="sm"
            disabled={busy || !token.trim()}
            className="shrink-0"
          >
            {busy ? "Opening…" : "Open reservation"}
          </Button>
        </form>

        {/* Section 23: Reusable Scanner Error State */}
        {scanError && (
          <div className="p-4 rounded-xl border border-rose-400/40 bg-rose-950/80 text-white space-y-2 animate-in fade-in duration-200 shadow-sm">
            <div className="flex items-center gap-2 font-bold text-sm text-rose-300">
              <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
              <span>{scanError.title}</span>
            </div>
            <p className="text-xs text-white/90 pl-7">{scanError.message}</p>
          </div>
        )}
      </div>
    </div>
  );
}
