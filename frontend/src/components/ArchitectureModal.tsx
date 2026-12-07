import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import architectureDiagram from '../assets/civicscan-architecture.png';
import type { HealthInfo } from '../types';

interface ArchitectureModalProps {
  open: boolean;
  onClose: () => void;
  health: HealthInfo | null;
}

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

export function ArchitectureModal({ open, onClose }: ArchitectureModalProps) {
  const [zoom, setZoom] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(
    null,
  );

  const clampZoom = (val: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(val * 100) / 100));

  const handleZoomIn = () => setZoom((z) => clampZoom(z + ZOOM_STEP));
  const handleZoomOut = () => setZoom((z) => clampZoom(z - ZOOM_STEP));
  const handleResetZoom = () => {
    setZoom(1);
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ left: 0, top: 0 });
    }
  };

  useEffect(() => {
    if (!open) {
      setZoom(1);
      setIsDragging(false);
      dragStartRef.current = null;
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === '+' || e.key === '=') handleZoomIn();
      else if (e.key === '-') handleZoomOut();
      else if (e.key === '0') handleResetZoom();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
    }
  };

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1 || !viewportRef.current) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop: viewportRef.current.scrollTop,
    };
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current || !viewportRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    viewportRef.current.scrollLeft = dragStartRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = dragStartRef.current.scrollTop - dy;
  };

  const stopDragging = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-[#151515]/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="arch-modal-title"
    >
      <div
        className="max-h-[94vh] w-full max-w-4xl overflow-y-auto border-[3px] border-[#151515] bg-[#EFEADF] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-3">
          <div>
            <div className="font-mono-label text-[#D7261E]">
              SYSTEM ARCHITECTURE &amp; VERIFICATION PIPELINE
            </div>
            <h2
              id="arch-modal-title"
              className="font-headline mt-1.5 text-2xl uppercase text-[#151515]"
            >
              &ldquo;Spot the hazard. Verify the proof. Fix the city.&rdquo;
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close architecture modal"
            className="np-btn p-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="np-double-rule" />

        {/* Zoom Toolbar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-[#151515] bg-[#F5F2EA] px-3 py-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#4A463F]">
            Architecture Diagram {zoom > 1 ? '· Drag or scroll to pan' : '· Use zoom controls'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out architecture diagram"
              className="np-btn px-2.5 py-1.5"
            >
              <ZoomOut className="h-3.5 w-3.5" />
              Zoom Out
            </button>
            <span
              aria-live="polite"
              className="min-w-[54px] border border-[#151515] bg-[#EFEADF] px-2 py-1 text-center font-mono text-xs font-bold text-[#151515]"
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in architecture diagram"
              className="np-btn px-2.5 py-1.5"
            >
              <ZoomIn className="h-3.5 w-3.5" />
              Zoom In
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              disabled={zoom === 1}
              aria-label="Reset zoom to 100%"
              className="np-btn px-2.5 py-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Zoomable & Scrollable Diagram Viewport */}
        <div
          ref={viewportRef}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDragging}
          onMouseLeave={stopDragging}
          className={`mt-2 flex h-[58vh] overflow-auto border border-[#151515] bg-white ${
            zoom > 1 ? (isDragging ? 'cursor-grabbing select-none' : 'cursor-grab') : ''
          }`}
        >
          <div
            style={{ width: `${zoom * 100}%` }}
            className="m-auto shrink-0 p-6 transition-[width] duration-150 ease-out"
          >
            <img
              src={architectureDiagram}
              alt="CivicScan system architecture diagram"
              draggable={false}
              className="block h-auto w-full"
            />
          </div>
        </div>

        <div className="mt-5 border border-[#151515] bg-[#F5F2EA] p-4">
          <div className="np-annotation">
            Independent Prototype Notice: CivicScan is not affiliated with Government and does not
            transmit reports to government portals.
          </div>
        </div>
      </div>
    </div>
  );
}
