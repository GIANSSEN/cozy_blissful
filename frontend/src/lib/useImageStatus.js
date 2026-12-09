import { useCallback, useEffect, useRef, useState } from "react";

const RETRY_DELAYS_MS = [1200, 3500];

/**
 * Tracks whether an <img> has loaded, so it can fade in without ever getting
 * stuck invisible, and retries a failed photo before giving up.
 *
 *  - An image already in the browser cache can finish loading before React
 *    attaches `onLoad`; on mount and on every src change we also read
 *    `img.complete` (complete + naturalWidth 0 → treated as a failure).
 *  - A failed load (network hiccup, CDN timeout) is retried up to twice with a
 *    cache-busting `retry` query param, and once more whenever the browser
 *    comes back online. Only then does the caller show its fallback.
 *
 * Usage:
 *   const { ref, src, status, onLoad, onError } = useImageStatus(url);
 *   {status !== 'error' && <img ref={ref} src={src} onLoad={onLoad} onError={onError} />}
 */
export default function useImageStatus(rawSrc) {
  const ref = useRef(null);
  const [state, setState] = useState({ src: rawSrc, status: rawSrc ? "loading" : "error", attempt: 0, retrying: false });

  // Reset synchronously when the source changes (no flash of the previous status).
  let current = state;
  if (state.src !== rawSrc) {
    current = { src: rawSrc, status: rawSrc ? "loading" : "error", attempt: 0, retrying: false };
    setState(current);
  }

  const src = rawSrc && current.attempt > 0
    ? `${rawSrc}${rawSrc.includes("?") ? "&" : "?"}retry=${current.attempt}`
    : rawSrc;

  const fail = useCallback(() => {
    setState((prev) => (prev.attempt < RETRY_DELAYS_MS.length
      ? { ...prev, retrying: true }
      : { ...prev, status: "error", retrying: false }));
  }, []);

  // Detect images that completed before React attached its handlers.
  useEffect(() => {
    const img = ref.current;
    if (!src || !img || !img.complete) return;
    if (img.naturalWidth > 0) setState((prev) => (prev.status === "ok" ? prev : { ...prev, status: "ok" }));
    else fail();
  }, [src, fail]);

  // Scheduled retry after a failure.
  useEffect(() => {
    if (!current.retrying) return undefined;
    const t = setTimeout(() => {
      setState((prev) => ({ ...prev, attempt: prev.attempt + 1, status: "loading", retrying: false }));
    }, RETRY_DELAYS_MS[current.attempt] ?? 3500);
    return () => clearTimeout(t);
  }, [current.retrying, current.attempt]);

  // Give failed photos one more chance when the connection comes back.
  useEffect(() => {
    if (current.status !== "error" || !rawSrc) return undefined;
    const onOnline = () => setState((prev) => ({ ...prev, status: "loading", attempt: prev.attempt + 1, retrying: false }));
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [current.status, rawSrc]);

  const onLoad = useCallback((e) => {
    if (e?.currentTarget && e.currentTarget.naturalWidth === 0) { fail(); return; }
    setState((prev) => ({ ...prev, status: "ok", retrying: false }));
  }, [fail]);

  return { ref, src, status: current.status, onLoad, onError: fail };
}
