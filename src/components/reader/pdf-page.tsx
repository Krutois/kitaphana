"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask, TextLayer } from "pdfjs-dist";

export function PdfPage({
  document: pdf,
  page,
  zoom,
  background,
  foreground,
  originalColors,
  label,
  textLabel,
  noText,
  onError,
  onFitZoom,
}: {
  document: PDFDocumentProxy;
  page: number;
  zoom: number | null;
  background: string;
  foreground: string;
  originalColors: boolean;
  label: string;
  textLabel: string;
  noText: string;
  onError: () => void;
  onFitZoom: (percent: number) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const task = useRef<RenderTask | null>(null);
  const [available, setAvailable] = useState(640);
  const [text, setText] = useState<string[]>([]);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [rendered, setRendered] = useState<{
    document: PDFDocumentProxy;
    signature: string;
  } | null>(null);
  const signature = `${page}:${available}:${zoom}:${background}:${foreground}:${originalColors}`;
  const pending =
    rendered?.document !== pdf || rendered.signature !== signature;

  // A different page starts at its beginning. Zoom/theme changes keep the
  // current scroll position so adjusting reading preferences does not jump.
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0, left: 0 });
  }, [pdf, page]);

  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setAvailable(Math.max(160, element.clientWidth - 24)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = canvas.current,
      textContainer = layer.current;
    if (!target || !textContainer) return;
    let disposed = false;
    let textLayer: TextLayer | undefined;
    const previous = task.current;
    previous?.cancel();
    async function render() {
      await previous?.promise.catch(() => {});
      const documentPage = await pdf.getPage(page);
      if (disposed) return;
      const base = documentPage.getViewport({ scale: 1 });
      onFitZoom(Math.round((available / base.width) * 100));
      const scale = zoom === null ? available / base.width : zoom / 100;
      const viewport = documentPage.getViewport({ scale });
      // Bound raster allocation even for unusually large source page dimensions.
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(16_000_000 / (viewport.width * viewport.height)),
        8192 / Math.max(viewport.width, viewport.height),
      );
      const raster = documentPage.getViewport({ scale: scale * ratio });
      target!.width = Math.max(1, Math.ceil(raster.width));
      target!.height = Math.max(1, Math.ceil(raster.height));
      target!.style.width = `${viewport.width}px`;
      target!.style.height = `${viewport.height}px`;
      setDimensions({ width: viewport.width, height: viewport.height });
      textContainer!.replaceChildren();
      textContainer!.style.setProperty("--total-scale-factor", String(scale));
      const context = target!.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      const rendering = documentPage.render({
        canvasContext: context,
        canvas: target!,
        viewport: raster,
        // PDF.js applies pageColors to the completed raster. Start with the
        // original white paper so a themed background is not tinted twice.
        background: "#ffffff",
        pageColors: originalColors ? undefined : { background, foreground },
      });
      task.current = rendering;
      await rendering.promise;
      if (disposed) return;
      const content = await documentPage.getTextContent();
      if (disposed) return;
      setText(
        content.items.flatMap((item) => ("str" in item ? [item.str] : [])),
      );
      const { TextLayer: Layer } = await import("pdfjs-dist");
      if (disposed) return;
      textLayer = new Layer({
        container: textContainer!,
        viewport,
        textContentSource: content,
      });
      await textLayer.render();
      if (!disposed) setRendered({ document: pdf, signature });
    }
    void render().catch((error: Error) => {
      if (
        !disposed &&
        error.name !== "RenderingCancelledException" &&
        error.name !== "AbortException"
      )
        onError();
    });
    return () => {
      disposed = true;
      textLayer?.cancel();
      task.current?.cancel();
    };
  }, [
    pdf,
    page,
    available,
    zoom,
    background,
    foreground,
    originalColors,
    signature,
    onError,
    onFitZoom,
  ]);

  return (
    <>
      <div
        className="reader-pdf-scroll"
        ref={scroll}
        role="region"
        aria-label={label}
        aria-busy={pending}
        data-rendered-page={pending ? undefined : page}
        tabIndex={0}
      >
        <div
          className="reader-pdf-page"
          style={{
            width: dimensions.width || "100%",
            height: dimensions.height || 300,
            background,
          }}
        >
          <canvas ref={canvas} className="reader-pdf" aria-hidden="true" />
          <div ref={layer} className="reader-pdf-text" aria-hidden="true" />
        </div>
      </div>
      <details className="reader-pdf-transcript">
        <summary>{textLabel}</summary>
        <div aria-busy={pending}>
          {text.length ? (
            text.map((line, index) => <p key={index}>{line}</p>)
          ) : (
            <p>{noText}</p>
          )}
        </div>
      </details>
    </>
  );
}
