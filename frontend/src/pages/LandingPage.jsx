import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  motion,
  AnimatePresence,
  MotionConfig,
  animate,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  ArrowRight,
  ArrowUp,
  Calendar,
  CalendarCheck,
  ChevronDown,
  CircleCheck,
  Clock,
  HeartHandshake,
  Leaf,
  LoaderCircle,
  MapPin,
  Menu,
  MessageCircle,
  Minus,
  Plus,
  Quote,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Star,
  UserCheck,
  X,
} from "lucide-react";
import { useToast } from "../context/ToastContext";
import { useCart, peso, MAX_QTY } from "../context/CartContext";
import CartSidebar from "../components/Cart/CartSidebar";
import { SERVICE_CATALOG, ALL_CATALOG_SERVICES, CATEGORY_KEYS, LANDING_PHOTOS } from "../lib/serviceCatalog";
import { serviceTheme } from "../lib/serviceImage";
import useImageStatus from "../lib/useImageStatus";

/* ── Brand tokens ─────────────────────────────────────────────────── */
const EASE = [0.22, 1, 0.36, 1];
const C = {
  forest: "#062c22",
  emerald: "#0a3d30",
  gold: "#bfa15f",
  goldLight: "#d4b87a",
  cream: "#faf8f4",
  sand: "#f3ede3",
};
const SERIF = { fontFamily: "'Playfair Display', serif" };
const WHATSAPP = "639995435913";

/* ── Photography (Unsplash, see lib/serviceCatalog.js) ────────────── */
const IMG = LANDING_PHOTOS;

/* ── Social icons ─────────────────────────────────────────────────── */
const FacebookIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" /></svg>;
const InstagramIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" /></svg>;
const TikTokIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.430.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" /></svg>;
const WhatsAppIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" /></svg>;

const SOCIAL = [
  { I: FacebookIcon, label: "Facebook", href: "https://facebook.com/cozyblissful" },
  { I: InstagramIcon, label: "Instagram", href: "https://instagram.com/cozyblissful" },
  { I: TikTokIcon, label: "TikTok", href: "https://tiktok.com/@cozyblissful" },
  { I: WhatsAppIcon, label: "WhatsApp", href: `https://wa.me/${WHATSAPP}` },
];

/* ── Service catalogue: shared with the cart/booking (lib/serviceCatalog.js) ── */
const SVCS = SERVICE_CATALOG;
const ALL_SERVICES = ALL_CATALOG_SERVICES;
const TOTAL_TREATMENTS = ALL_SERVICES.length;

const NAV_LINKS = [
  { id: "services", label: "Services" },
  { id: "how-it-works", label: "How It Works" },
  { id: "story", label: "Our Story" },
  { id: "reviews", label: "Reviews" },
  { id: "faq", label: "FAQ" },
];

const scrollToId = (id) => {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 68;
  window.scrollTo({ top, behavior: "smooth" });
};

/* ── Opening-hours status (Asia/Manila, 9 AM – 9 PM daily) ─────────── */
const OPEN_MIN = 9 * 60;
const CLOSE_MIN = 21 * 60;
const getOpenStatus = () => {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    const mins = h * 60 + m;
    if (mins >= OPEN_MIN && mins < CLOSE_MIN) return { open: true, label: "Open now · until 9:00 PM" };
    return { open: false, label: mins < OPEN_MIN ? "Closed · opens 9:00 AM today" : "Closed · opens 9:00 AM tomorrow" };
  } catch {
    return { open: true, label: "Open daily · 9:00 AM – 9:00 PM" };
  }
};
function useOpenStatus() {
  const [status, setStatus] = useState(getOpenStatus);
  useEffect(() => {
    const t = setInterval(() => setStatus(getOpenStatus()), 60_000);
    return () => clearInterval(t);
  }, []);
  return status;
}

/* ══════════════════════════════════════════════════════════════════
   SMALL BUILDING BLOCKS
══════════════════════════════════════════════════════════════════ */

/** Fades content in once when it scrolls into view. */
const Reveal = ({ children, delay = 0, y = 24, className = "" }) => (
  <motion.div
    className={className}
    initial={{ opacity: 0, y }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, margin: "-60px" }}
    transition={{ duration: 0.7, ease: EASE, delay }}
  >
    {children}
  </motion.div>
);

/**
 * Photo with skeleton, cached-image detection and a themed fallback.
 * `fill` makes the frame cover its (positioned) parent; otherwise the frame
 * is sized by `className` (e.g. an aspect ratio or fixed h/w).
 * `category` picks the fallback gradient + emoji when the photo fails.
 */
const SmartImg = ({ src, alt, className = "", imgClassName = "", eager = false, fill = false, category }) => {
  const { ref, src: imgSrc, status, onLoad, onError } = useImageStatus(src);
  const theme = serviceTheme(category);
  return (
    <div className={`${fill ? "absolute inset-0" : "relative"} overflow-hidden ${className}`} style={{ background: `linear-gradient(135deg, ${theme.from}, ${theme.to})` }}>
      {status !== "error" && (
        <img
          ref={ref}
          src={imgSrc}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : "auto"}
          decoding="async"
          onLoad={onLoad}
          onError={onError}
          className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-700 ease-out ${status === "ok" ? "opacity-100" : "opacity-0"} ${imgClassName}`}
        />
      )}
      {status === "loading" && <div className="absolute inset-0 animate-pulse bg-[#efe8dc]/70" aria-hidden />}
      {status === "error" && (
        <div className="absolute inset-0 flex items-center justify-center" aria-hidden>
          {category ? <span className="select-none text-3xl drop-shadow">{theme.emoji}</span> : <Leaf className="h-8 w-8 text-[#d4b87a]/70" />}
        </div>
      )}
    </div>
  );
};

const Counter = ({ target, suffix = "", decimals = 0 }) => {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const [val, setVal] = useState("0");
  useEffect(() => {
    if (!inView) return undefined;
    const ctrl = animate(mv, target, {
      duration: 1.6,
      ease: "easeOut",
      onUpdate: (v) => setVal(decimals ? v.toFixed(decimals) : Math.round(v).toLocaleString()),
    });
    return ctrl.stop;
  }, [inView, target, decimals, mv]);
  return <span ref={ref}>{val}{suffix}</span>;
};

const SectionHead = ({ eyebrow, title, accent, sub, align = "center", dark = false }) => (
  <Reveal className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
    <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: C.gold }}>{eyebrow}</p>
    <h2 className={`text-3xl font-semibold leading-[1.15] sm:text-4xl md:text-[2.75rem] ${dark ? "text-white" : "text-slate-900"}`} style={SERIF}>
      {title} {accent && <em className="font-medium" style={{ color: dark ? C.goldLight : C.emerald }}>{accent}</em>}
    </h2>
    {sub && <p className={`mt-4 text-[15px] leading-relaxed ${dark ? "text-white/60" : "text-slate-500"}`}>{sub}</p>}
  </Reveal>
);

const GoldButton = ({ children, className = "", ...props }) => (
  <motion.button
    type="button"
    whileHover={{ y: -2 }}
    whileTap={{ scale: 0.97 }}
    className={`inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-sm font-semibold text-[#062c22] shadow-[0_10px_30px_-10px_rgba(191,161,95,0.8)] transition-[filter] hover:brightness-105 ${className}`}
    style={{ background: `linear-gradient(135deg, ${C.gold}, ${C.goldLight})` }}
    {...props}
  >
    {children}
  </motion.button>
);

/* ══════════════════════════════════════════════════════════════════
   NAVBAR + MOBILE DRAWER
══════════════════════════════════════════════════════════════════ */
function Navbar({ active, onNav }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const { count, subtotal, openCart } = useCart();

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        setScrolled(window.scrollY > 24);
        ticking = false;
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e) => e.matches && setOpen(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const go = (id) => {
    setOpen(false);
    onNav(id);
  };

  return (
    <>
      <motion.header
        initial={{ y: -40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: EASE }}
        className={`fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow,backdrop-filter] duration-300 ${scrolled ? "bg-[#062c22]/90 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.5)] backdrop-blur-xl" : "bg-transparent"}`}
      >
        <div className={`mx-auto flex max-w-7xl items-center justify-between px-4 transition-[padding] duration-300 sm:px-6 lg:px-8 ${scrolled ? "py-2.5" : "py-4"}`}>
          <Link to="/" aria-label="Cozy Blissful Salon & Spa — home" className="flex min-h-11 items-center gap-2.5 rounded-full">
            <img src="/cb-logo.jpg" alt="" className="h-9 w-9 rounded-full object-cover ring-1 ring-[#bfa15f]/50" />
            <span className="leading-none">
              <span className="block text-[15px] font-semibold text-white" style={SERIF}>Cozy Blissful</span>
              <span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.22em] text-[#d4b87a]">Salon &amp; Spa</span>
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map(({ id, label }) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={(e) => { e.preventDefault(); go(id); }}
                aria-current={active === id ? "true" : undefined}
                className={`relative whitespace-nowrap rounded-full px-3 py-2 text-[13px] font-medium transition-colors xl:px-4 ${active === id ? "text-white" : "text-white/65 hover:text-white"}`}
              >
                {active === id && (
                  <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-white/10" transition={{ type: "spring", stiffness: 380, damping: 32 }} />
                )}
                <span className="relative">{label}</span>
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={openCart}
              aria-label={`Open cart${count ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}`}
              className="relative flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition hover:bg-white/10 hover:text-white active:scale-90"
            >
              <ShoppingCart className="h-[18px] w-[18px]" />
              <AnimatePresence>
                {count > 0 && (
                  <motion.span
                    key={count}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 22 }}
                    className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-[#062c22]"
                    style={{ background: C.goldLight }}
                  >
                    {count > 99 ? "99+" : count}
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            <Link to="/login" className="hidden items-center rounded-full px-4 py-2 text-[13px] font-medium text-white/80 transition hover:bg-white/10 hover:text-white pointer-coarse:min-h-11 lg:inline-flex">
              Log in
            </Link>
            <Link
              to="/register"
              className="hidden items-center whitespace-nowrap rounded-full px-5 py-2 text-[13px] font-semibold text-[#062c22] transition hover:brightness-105 pointer-coarse:min-h-11 sm:inline-flex"
              style={{ background: `linear-gradient(135deg, ${C.gold}, ${C.goldLight})` }}
            >
              Book now
            </Link>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              aria-controls="mobile-nav"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white transition hover:bg-white/10 active:scale-90 lg:hidden"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </motion.header>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              aria-hidden
              className="fixed inset-0 z-[54] bg-black/50 backdrop-blur-sm lg:hidden"
            />
            <motion.aside
              key="drawer"
              id="mobile-nav"
              role="dialog"
              aria-modal="true"
              aria-label="Site navigation"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.35, ease: EASE }}
              className="fixed inset-y-0 right-0 z-[55] flex w-[84%] max-w-xs flex-col bg-[#062c22] lg:hidden"
            >
              <div className="flex items-center justify-between px-5 py-4">
                <span className="text-base font-semibold text-white" style={SERIF}>Menu</span>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="flex h-11 w-11 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-3">
                {NAV_LINKS.map(({ id, label }, i) => (
                  <motion.a
                    key={id}
                    href={`#${id}`}
                    onClick={(e) => { e.preventDefault(); go(id); }}
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.06 * i + 0.1, duration: 0.35, ease: EASE }}
                    className={`flex items-center justify-between rounded-xl px-4 py-3.5 text-[15px] font-medium transition-colors ${active === id ? "bg-white/[0.07] text-[#d4b87a]" : "text-white/80 active:bg-white/5"}`}
                  >
                    {label}
                    <ArrowRight className="h-4 w-4 opacity-40" />
                  </motion.a>
                ))}
              </nav>
              <div className="space-y-2.5 border-t border-white/10 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
                {count > 0 && (
                  <button type="button" onClick={() => { setOpen(false); openCart(); }} className="flex w-full items-center justify-between rounded-xl bg-white/[0.06] px-4 py-3 text-sm text-white/85">
                    <span className="flex items-center gap-2"><ShoppingCart className="h-4 w-4 text-[#d4b87a]" /> Cart ({count})</span>
                    <span className="font-semibold text-[#d4b87a]">{peso(subtotal)}</span>
                  </button>
                )}
                <div className="flex gap-2.5">
                  <Link to="/login" onClick={() => setOpen(false)} className="flex-1 rounded-full border border-white/15 py-3 text-center text-sm font-medium text-white/85">Log in</Link>
                  <Link to="/register" onClick={() => setOpen(false)} className="flex-1 rounded-full py-3 text-center text-sm font-semibold text-[#062c22]" style={{ background: `linear-gradient(135deg, ${C.gold}, ${C.goldLight})` }}>Book now</Link>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

/* ══════════════════════════════════════════════════════════════════
   HERO
══════════════════════════════════════════════════════════════════ */
function Hero({ onExplore, onPick }) {
  const ref = useRef(null);
  const status = useOpenStatus();
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const imgY = useTransform(scrollYProgress, [0, 1], ["0%", "12%"]);
  const contentY = useTransform(scrollYProgress, [0, 1], ["0%", "18%"]);
  const fade = useTransform(scrollYProgress, [0, 0.8], [1, 0]);
  const picks = ALL_SERVICES.filter(({ s }) => s.popular && s.price).slice(0, 4);

  return (
    <section ref={ref} className="relative flex min-h-[100svh] items-center overflow-hidden" style={{ background: C.forest }}>
      <motion.div className="absolute inset-0" style={reduce ? undefined : { y: imgY }} aria-hidden>
        <motion.div className="h-full w-full" initial={{ scale: 1.08 }} animate={{ scale: 1 }} transition={{ duration: 2.4, ease: EASE }}>
          <SmartImg src={IMG.hero} alt="" eager fill />
        </motion.div>
        <div className="absolute inset-0" style={{ background: "linear-gradient(100deg, rgba(6,44,34,0.94) 0%, rgba(6,44,34,0.78) 45%, rgba(6,44,34,0.35) 100%)" }} />
        <div className="absolute inset-x-0 bottom-0 h-40" style={{ background: `linear-gradient(to top, ${C.forest}, transparent)` }} />
      </motion.div>

      <motion.div style={reduce ? undefined : { y: contentY, opacity: fade }} className="relative mx-auto grid w-full max-w-7xl items-center gap-12 px-4 pb-20 pt-28 sm:px-6 lg:grid-cols-[1.25fr_1fr] lg:px-8 lg:pt-32">
        <div className="text-center lg:text-left">
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.15 }}
            className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-white/80 backdrop-blur"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status.open ? "bg-emerald-400" : "bg-amber-400"}`} />
            {status.label}
          </motion.p>

          <h1 className="text-[2.6rem] font-semibold leading-[1.05] text-white sm:text-6xl lg:text-[4.2rem]" style={SERIF}>
            {["Step into", "your sanctuary."].map((line, i) => (
              <span key={line} className="block overflow-hidden pb-1">
                <motion.span
                  className={`block ${i === 1 ? "italic text-[#d4b87a]" : ""}`}
                  initial={{ y: "105%" }}
                  animate={{ y: 0 }}
                  transition={{ duration: 0.9, delay: 0.25 + i * 0.12, ease: EASE }}
                >
                  {line}
                </motion.span>
              </span>
            ))}
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.55 }}
            className="mx-auto mt-6 max-w-md text-[15px] leading-relaxed text-white/70 sm:text-base lg:mx-0"
          >
            Massage, spa facials, nail care and beauty treatments by certified specialists — in our private suites or at your home.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.7 }}
            className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center lg:justify-start"
          >
            <GoldButton onClick={onExplore} className="group">
              Explore services <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </GoldButton>
            <Link to="/register" className="inline-flex items-center justify-center rounded-full border border-white/25 px-7 py-3.5 text-sm font-medium text-white transition hover:bg-white/10">
              Book a session
            </Link>
          </motion.div>

          <motion.ul
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.95, duration: 0.6 }}
            className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12px] text-white/60 lg:justify-start"
          >
            <li className="flex items-center gap-1.5"><Star className="h-3.5 w-3.5 fill-[#d4b87a] text-[#d4b87a]" /> 4.9 average rating</li>
            <li className="flex items-center gap-1.5"><UserCheck className="h-3.5 w-3.5 text-[#d4b87a]" /> Certified therapists</li>
            <li className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-[#d4b87a]" /> 9 AM – 9 PM daily</li>
          </motion.ul>
        </div>

        {/* Quick-pick card: jump straight to a popular service */}
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.5, ease: EASE }}
          className="hidden rounded-3xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-xl lg:block"
        >
          <p className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#d4b87a]">
            <Sparkles className="h-3.5 w-3.5" /> Most booked
          </p>
          <ul className="space-y-2">
            {picks.map(({ s, key }) => (
              <li key={s.name}>
                <button
                  type="button"
                  onClick={() => onPick(key)}
                  className="group flex w-full items-center gap-3.5 rounded-2xl p-2 text-left transition hover:bg-white/[0.07]"
                >
                  <SmartImg src={s.thumb} alt="" category={SVCS[key].dbCategory} className="h-14 w-14 flex-shrink-0 rounded-xl" imgClassName="group-hover:scale-110" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{s.name}</span>
                    <span className="mt-0.5 block text-xs text-white/50">{s.dur}{s.price ? ` · ${peso(s.price)}` : " · price on request"}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-white/30 transition group-hover:translate-x-0.5 group-hover:text-[#d4b87a]" />
                </button>
              </li>
            ))}
          </ul>
        </motion.div>
      </motion.div>

      <motion.button
        type="button"
        onClick={onExplore}
        aria-label="Scroll to services"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.4 }}
        className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 text-white/40 transition hover:text-white/80 sm:block"
      >
        <ChevronDown className="h-6 w-6" />
      </motion.button>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   STATS
══════════════════════════════════════════════════════════════════ */
function Stats() {
  const items = [
    { v: 2500, s: "+", l: "Happy guests" },
    { v: 4.9, s: "", l: "Average rating", d: 1 },
    { v: TOTAL_TREATMENTS, s: "", l: "Treatments" },
    { v: 7, s: " days", l: "Open every week" },
  ];
  return (
    <section style={{ background: C.forest }} className="border-t border-white/5">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-y-8 px-4 py-12 sm:px-6 md:grid-cols-4">
        {items.map((st, i) => (
          <Reveal key={st.l} delay={i * 0.08} className="text-center">
            <p className="text-3xl font-semibold text-white md:text-4xl" style={SERIF}>
              <Counter target={st.v} suffix={st.s} decimals={st.d || 0} />
            </p>
            <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-white/45">{st.l}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   SERVICES
══════════════════════════════════════════════════════════════════ */
function ServiceCard({ s, catKey, showCategory }) {
  const cat = SVCS[catKey];
  const { addItem, updateQty, items } = useCart();
  const { toast } = useToast();
  const id = `${catKey}:${s.name}`;
  const qty = Number(items.find((it) => it.id === id)?.qty || 0);
  const atMax = qty >= MAX_QTY;

  const add = () => {
    addItem(
      { id, name: s.name, price: s.price, dur: s.dur, img: s.img, desc: s.desc },
      { key: catKey, label: cat.label, icon: cat.icon }
    );
    toast.success(`${s.name} added to your cart`, { title: "Added to cart" });
  };
  const inc = () => {
    if (atMax) {
      toast.warning(`You can book up to ${MAX_QTY} of the same service per visit.`, { title: "Limit reached" });
      return;
    }
    updateQty(id, qty + 1);
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.4, ease: EASE }}
      className="group flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-black/[0.06] transition-shadow duration-300 hover:shadow-[0_22px_45px_-24px_rgba(6,44,34,0.45)]"
    >
      <div className="relative aspect-[4/3]">
        <SmartImg src={s.img} alt={s.name} fill category={cat.dbCategory} imgClassName="group-hover:scale-[1.05]" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
        <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 backdrop-blur">
          <Clock className="h-3 w-3" /> {s.dur}
        </span>
        {showCategory && (
          <span className="absolute left-3 top-3 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur">{cat.short}</span>
        )}
        {s.popular && !showCategory && (
          <span className="absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-semibold text-[#062c22]" style={{ background: C.goldLight }}>Popular</span>
        )}
        <AnimatePresence>
          {qty > 0 && (
            <motion.span
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white"
            >
              <CircleCheck className="h-3 w-3" /> In cart
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-[15px] font-semibold leading-snug text-slate-900">{s.name}</h3>
        <p className="mt-1.5 flex-1 text-[13px] leading-relaxed text-slate-500">{s.desc}</p>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
          {s.price ? (
            <p className="text-lg font-semibold text-slate-900">{peso(s.price)}</p>
          ) : (
            <p className="text-[13px] text-slate-400">Price on request</p>
          )}

          {!s.price ? (
            <a
              href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hello Cozy Blissful! May I ask the price and availability of "${s.name}"?`)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Ask about ${s.name} on WhatsApp`}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-[12px] font-medium text-slate-700 transition hover:border-[#0a3d30] hover:text-[#0a3d30] active:scale-95 pointer-coarse:min-h-11"
            >
              <MessageCircle className="h-3.5 w-3.5" /> Ask price
            </a>
          ) : qty === 0 ? (
            <motion.button
              type="button"
              onClick={add}
              whileTap={{ scale: 0.94 }}
              aria-label={`Add ${s.name} to cart`}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-semibold text-white transition hover:brightness-110 pointer-coarse:min-h-11"
              style={{ background: C.emerald }}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </motion.button>
          ) : (
            <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1" role="group" aria-label={`${s.name} quantity`}>
              <button type="button" onClick={() => updateQty(id, qty - 1)} aria-label={`Remove one ${s.name}`} className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm transition active:scale-90 pointer-coarse:h-11 pointer-coarse:w-11">
                <Minus className="h-3.5 w-3.5" />
              </button>
              <motion.span key={qty} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="w-6 text-center text-sm font-semibold tabular-nums text-slate-900" aria-live="polite">
                {qty}
              </motion.span>
              <button type="button" onClick={inc} disabled={atMax} aria-label={`Add another ${s.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-white shadow-sm transition active:scale-90 disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11" style={{ background: C.emerald }}>
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </motion.article>
  );
}

const SORTS = [
  { id: "featured", label: "Featured" },
  { id: "price-asc", label: "Price: low to high" },
  { id: "price-desc", label: "Price: high to low" },
  { id: "duration", label: "Shortest first" },
];
const QUERY_MAX = 40;
/* Letters, numbers, spaces and basic punctuation only. */
const QUERY_ALLOWED = /^[\p{L}\p{N}\s&'.,/()-]*$/u;
const sanitizeQuery = (q) => q.replace(/[^\p{L}\p{N}\s&'.,/()-]/gu, "").replace(/\s+/g, " ").trim().toLowerCase();

function Services({ tab, setTab, query, setQuery }) {
  const [sort, setSort] = useState("featured");
  const [showAll, setShowAll] = useState(false);
  const { count, subtotal, openCart } = useCart();
  const searchId = useId();
  const tabKeys = CATEGORY_KEYS;
  const tabBarRef = useRef(null);
  const reduce = useReducedMotion();

  const clean = sanitizeQuery(query);
  const invalidChars = query.trim().length > 0 && !QUERY_ALLOWED.test(query);
  const searching = clean.length > 0;

  /* Keep the active tab visible in the horizontally scrolling tab bar (mobile).
     Scrolls only the bar itself, never the page. */
  useEffect(() => {
    const bar = tabBarRef.current;
    const btn = document.getElementById(`svc-tab-${tab}`);
    if (!bar || !btn || bar.scrollWidth <= bar.clientWidth) return;
    const left = btn.offsetLeft - (bar.clientWidth - btn.offsetWidth) / 2;
    bar.scrollTo({ left: Math.max(0, left), behavior: reduce ? "auto" : "smooth" });
  }, [tab, reduce]);

  const results = useMemo(() => {
    let pool = searching ? ALL_SERVICES : SVCS[tab].list.map((s) => ({ s, key: tab }));
    if (searching) pool = pool.filter(({ s }) => `${s.name} ${s.desc}`.toLowerCase().includes(clean));
    const byPrice = (a, b, dir) => {
      const pa = a.s.price ?? (dir > 0 ? Infinity : -Infinity);
      const pb = b.s.price ?? (dir > 0 ? Infinity : -Infinity);
      return dir * (pa - pb);
    };
    if (sort === "price-asc") pool = [...pool].sort((a, b) => byPrice(a, b, 1));
    else if (sort === "price-desc") pool = [...pool].sort((a, b) => byPrice(a, b, -1));
    else if (sort === "duration") pool = [...pool].sort((a, b) => a.s.minutes - b.s.minutes);
    return pool;
  }, [searching, clean, tab, sort]);

  const visible = showAll || searching ? results : results.slice(0, 6);

  const onTabKey = (e, idx) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = tabKeys[(idx + (e.key === "ArrowRight" ? 1 : -1) + tabKeys.length) % tabKeys.length];
    setTab(next);
    setShowAll(false);
    document.getElementById(`svc-tab-${next}`)?.focus();
  };

  return (
    <section id="services" className="scroll-mt-16 px-4 py-20 sm:px-6 md:py-28" style={{ background: C.cream }}>
      <div className="mx-auto max-w-7xl">
        <SectionHead eyebrow={`Our menu · ${TOTAL_TREATMENTS} treatments`} title="Treatments made" accent="for you" sub="Browse by category or search the full menu. Add what you love to your cart and book in one go." />

        {/* Controls */}
        <Reveal delay={0.1} className="mt-10 flex flex-col items-center gap-4 lg:flex-row lg:justify-between">
          <div ref={tabBarRef} role="tablist" aria-label="Service categories" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1 ring-1 ring-black/[0.06]">
            {tabKeys.map((k, idx) => {
              const c = SVCS[k];
              const active = !searching && tab === k;
              return (
                <button
                  key={k}
                  id={`svc-tab-${k}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="svc-panel"
                  tabIndex={tab === k ? 0 : -1}
                  onKeyDown={(e) => onTabKey(e, idx)}
                  onClick={() => { setTab(k); setShowAll(false); setQuery(""); }}
                  className="relative flex-shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-medium pointer-coarse:min-h-11 sm:px-5"
                >
                  {active && <motion.span layoutId="svc-tab" className="absolute inset-0 rounded-full" style={{ background: C.emerald }} transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                  <span className={`relative transition-colors ${active ? "text-white" : "text-slate-600 hover:text-slate-900"}`}>
                    {c.label} <span className="ml-0.5 opacity-55">{c.list.length}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex w-full flex-col gap-2.5 sm:flex-row lg:w-auto">
            <div className="relative sm:flex-1 lg:w-72">
              <label htmlFor={searchId} className="sr-only">Search services</label>
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id={searchId}
                type="search"
                value={query}
                maxLength={QUERY_MAX}
                onChange={(e) => { setQuery(e.target.value.slice(0, QUERY_MAX)); setShowAll(false); }}
                onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setQuery(""); } }}
                placeholder="Search e.g. facial, gel, lashes"
                autoComplete="off"
                enterKeyHint="search"
                aria-invalid={invalidChars}
                aria-describedby={`${searchId}-hint`}
                className={`w-full rounded-full border bg-white py-2.5 pl-10 pr-10 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:ring-4 pointer-coarse:min-h-11 [&::-webkit-search-cancel-button]:hidden ${invalidChars ? "border-red-300 focus:ring-red-100" : "border-slate-200 focus:border-[#0a3d30]/40 focus:ring-[#0a3d30]/10"}`}
              />
              {query && (
                <button type="button" onClick={() => { setQuery(""); document.getElementById(searchId)?.focus(); }} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <label className="sr-only" htmlFor={`${searchId}-sort`}>Sort services</label>
            <div className="relative">
              <select
                id={`${searchId}-sort`}
                value={sort}
                onChange={(e) => setSort(SORTS.some((o) => o.id === e.target.value) ? e.target.value : "featured")}
                className="w-full appearance-none rounded-full border border-slate-200 bg-white py-2.5 pl-4 pr-10 text-sm text-slate-700 outline-none transition focus:border-[#0a3d30]/40 focus:ring-4 focus:ring-[#0a3d30]/10 pointer-coarse:min-h-11 sm:w-auto"
              >
                {SORTS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>
        </Reveal>

        <div className="mt-5 flex min-h-[28px] flex-wrap items-center justify-between gap-3">
          <p id={`${searchId}-hint`} className={`text-[13px] ${invalidChars ? "text-red-500" : "text-slate-500"}`} aria-live="polite">
            {invalidChars
              ? "Use letters, numbers and basic punctuation only."
              : searching
                ? `${results.length} ${results.length === 1 ? "treatment" : "treatments"} found for “${clean}” across all categories`
                : `${SVCS[tab].list.length} ${SVCS[tab].short.toLowerCase()} treatments · ${SVCS[tab].note}`}
          </p>
          <AnimatePresence>
            {count > 0 && (
              <motion.button
                type="button"
                onClick={openCart}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="inline-flex items-center gap-2 rounded-full bg-[#0a3d30]/[0.07] px-4 py-1.5 text-[13px] font-medium text-[#0a3d30] transition hover:bg-[#0a3d30]/[0.12] pointer-coarse:min-h-11"
              >
                <ShoppingCart className="h-3.5 w-3.5" /> {count} in cart · {peso(subtotal)} <ArrowRight className="h-3.5 w-3.5" />
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        <div id="svc-panel" role="tabpanel" aria-labelledby={searching ? undefined : `svc-tab-${tab}`} className="mt-6">
          {visible.length > 0 ? (
            <motion.div layout className="grid grid-cols-1 gap-5 min-[540px]:grid-cols-2 lg:grid-cols-3 md:gap-6">
              <AnimatePresence mode="popLayout" initial={false}>
                {visible.map(({ s, key }) => (
                  <ServiceCard key={`${key}:${s.name}`} s={s} catKey={key} showCategory={searching} />
                ))}
              </AnimatePresence>
            </motion.div>
          ) : (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 font-medium text-slate-700">No treatments match your search.</p>
              <p className="mt-1 text-sm text-slate-500">Try “massage”, “facial” or “nails” — or message us and we'll help.</p>
              <button type="button" onClick={() => setQuery("")} className="mt-5 rounded-full border border-slate-200 px-5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Clear search</button>
            </motion.div>
          )}
        </div>

        {!searching && results.length > 6 && (
          <div className="mt-10 text-center">
            <motion.button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              whileTap={{ scale: 0.97 }}
              aria-expanded={showAll}
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-medium text-slate-700 transition hover:border-[#0a3d30] hover:text-[#0a3d30]"
            >
              {showAll ? "Show less" : `View all ${results.length} ${SVCS[tab].short.toLowerCase()} services`}
              <motion.span animate={{ rotate: showAll ? 180 : 0 }} transition={{ duration: 0.3 }}><ChevronDown className="h-4 w-4" /></motion.span>
            </motion.button>
          </div>
        )}
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   HOW IT WORKS
══════════════════════════════════════════════════════════════════ */
const STEPS = [
  { icon: CalendarCheck, img: IMG.stepBook, title: "Book your visit", alt: "Booking a spa appointment", desc: "Add treatments to your cart, then pick a date and time online — in our suites or at home." },
  { icon: UserCheck, img: IMG.stepSpecialist, title: "Meet your specialist", alt: "A therapist preparing a treatment", desc: "We match you with a certified specialist — or name a favourite therapist in your booking notes." },
  { icon: HeartHandshake, img: IMG.stepUnwind, title: "Relax & unwind", alt: "A guest in a robe relaxing after a treatment", desc: "Enjoy your treatment, then pay in cash after your session or by GCash / Maya QR." },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-16 px-4 py-20 sm:px-6 md:py-28" style={{ background: C.sand }}>
      <div className="mx-auto max-w-6xl">
        <SectionHead eyebrow="Simple process" title="Three steps to" accent="feeling better" />
        <div className="relative mt-14">
          <motion.div
            aria-hidden
            className="absolute left-[16.6%] right-[16.6%] top-[34%] hidden h-px origin-left md:block"
            style={{ background: `linear-gradient(90deg, ${C.gold}55, ${C.gold}, ${C.gold}55)` }}
            initial={{ scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true, margin: "-100px" }}
            transition={{ duration: 1.2, ease: EASE, delay: 0.3 }}
          />
          <ol className="relative grid gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map((st, i) => {
              const Icon = st.icon;
              return (
                <Reveal key={st.title} delay={i * 0.12}>
                  <li className="group list-none">
                    <div className="relative">
                      <SmartImg src={st.img} alt={st.alt} className="aspect-[4/3] rounded-2xl" imgClassName="group-hover:scale-[1.04]" />
                      <span className="absolute -bottom-5 left-5 flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-white ring-4 ring-[#f3ede3]" style={{ background: C.emerald }}>
                        {i + 1}
                      </span>
                    </div>
                    <div className="mt-9 flex items-start gap-3 px-1">
                      <Icon className="mt-0.5 h-5 w-5 flex-shrink-0" style={{ color: C.gold }} />
                      <div>
                        <h3 className="text-lg font-semibold text-slate-900">{st.title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{st.desc}</p>
                      </div>
                    </div>
                  </li>
                </Reveal>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   STORY
══════════════════════════════════════════════════════════════════ */
const PILLARS = [
  { icon: Leaf, title: "Tailored to you", sub: "Pressure, oils and focus areas set to how you feel." },
  { icon: ShieldCheck, title: "Certified specialists", sub: "Trained, background-checked therapists." },
  { icon: MapPin, title: "Private suites", sub: "Quiet rooms — or we come to your home." },
  { icon: Sparkles, title: "Clean & safe", sub: "Fresh linens and sanitised tools, always." },
];

function Story() {
  return (
    <section id="story" className="scroll-mt-16 px-4 py-20 sm:px-6 md:py-28" style={{ background: C.cream }}>
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <Reveal y={30} className="relative">
          <SmartImg src={IMG.story} alt="Rolled towels, massage oil and fresh flowers ready for a treatment" className="aspect-[4/5] rounded-3xl sm:aspect-[5/4] lg:aspect-[4/5]" />
          <motion.figure
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.4, duration: 0.7, ease: EASE }}
            className="absolute -bottom-6 left-4 right-4 rounded-2xl bg-white p-5 shadow-[0_20px_50px_-20px_rgba(6,44,34,0.4)] sm:left-auto sm:right-6 sm:max-w-xs"
          >
            <Quote className="h-5 w-5" style={{ color: C.gold }} />
            <blockquote className="mt-2 text-[15px] italic leading-relaxed text-slate-700" style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 17 }}>
              “We built a space where every visit feels like an escape.”
            </blockquote>
            <figcaption className="mt-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">Founder, Cozy Blissful</figcaption>
          </motion.figure>
        </Reveal>

        <div className="pt-6 lg:pt-0">
          <SectionHead align="left" eyebrow="Our story · since 2019" title="Where calm meets" accent="real care" />
          <Reveal delay={0.1}>
            <p className="mt-5 text-[15px] leading-relaxed text-slate-600">
              Cozy Blissful began with a simple idea: everyone deserves an hour that is truly theirs. Today our certified team offers <strong className="font-semibold text-slate-800">massage therapy, spa facials, nail care and beauty treatments</strong> — in our quiet suites or in the comfort of your home, delivered by people who genuinely love what they do.
            </p>
          </Reveal>
          <ul className="mt-8 grid gap-5 sm:grid-cols-2">
            {PILLARS.map(({ icon: Icon, title, sub }, i) => (
              <Reveal key={title} delay={0.15 + i * 0.07}>
                <li className="flex list-none gap-3.5">
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#0a3d30]/[0.07]">
                    <Icon className="h-[18px] w-[18px]" style={{ color: C.emerald }} />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{title}</span>
                    <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-500">{sub}</span>
                  </span>
                </li>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   PROMISE (quiet parallax banner)
══════════════════════════════════════════════════════════════════ */
function PromiseBanner() {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], ["-8%", "8%"]);
  return (
    <section ref={ref} aria-labelledby="promise-title" className="relative overflow-hidden" style={{ background: C.forest }}>
      <motion.div aria-hidden className="absolute inset-x-0 -inset-y-[10%]" style={reduce ? undefined : { y }}>
        <SmartImg src={IMG.promise} alt="" fill />
      </motion.div>
      <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(90deg, rgba(6,44,34,0.92) 0%, rgba(6,44,34,0.72) 55%, rgba(6,44,34,0.45) 100%)" }} />
      <div className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-28">
        <Reveal className="max-w-xl">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: C.goldLight }}>Our promise</p>
          <h2 id="promise-title" className="text-3xl font-semibold leading-[1.15] text-white sm:text-4xl" style={SERIF}>
            Unhurried care, <em className="font-medium text-[#d4b87a]">every visit.</em>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70">
            Fresh linens, sanitised tools and a certified therapist who listens — whether you visit our suites or we come to you.
          </p>
          <Link to="/register" className="group mt-8 inline-flex min-h-11 items-center gap-2 rounded-full border border-white/25 px-6 py-3 text-sm font-medium text-white transition hover:bg-white/10">
            Book a session <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   REVIEWS
══════════════════════════════════════════════════════════════════ */
const REVIEWS = [
  { name: "Sarah M.", role: "Regular guest", text: "The suite alone melted my stress away, and the Swedish massage was world-class. I'm back every week." },
  { name: "James T.", role: "Corporate client", text: "We book our team here for mid-week unwinding. Spotless rooms, and the therapists are always on time." },
  { name: "Alicia R.", role: "First-time guest", text: "Beautiful space, a perfectly matched therapist, and honestly the best hot stone massage I've ever had." },
];

function Reviews() {
  return (
    <section id="reviews" className="scroll-mt-16 px-4 py-20 sm:px-6 md:py-28" style={{ background: C.sand }}>
      <div className="mx-auto max-w-6xl">
        <SectionHead eyebrow="Guest reviews" title="Loved by" accent="our guests" />
        <Reveal delay={0.05} className="mt-4 flex items-center justify-center gap-1.5 text-sm text-slate-600">
          {[0, 1, 2, 3, 4].map((i) => <Star key={i} className="h-4 w-4 fill-[#bfa15f] text-[#bfa15f]" />)}
          <span className="ml-1.5">4.9 out of 5</span>
        </Reveal>
        <div className="no-scrollbar -mx-4 mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0">
          {REVIEWS.map((r, i) => (
            <Reveal key={r.name} delay={i * 0.1} className="w-[85%] flex-shrink-0 snap-center sm:w-[60%] md:w-auto">
              <motion.figure whileHover={{ y: -4 }} transition={{ duration: 0.25 }} className="flex h-full flex-col rounded-2xl bg-white p-7 ring-1 ring-black/[0.05]">
                <div className="flex gap-0.5">{[0, 1, 2, 3, 4].map((j) => <Star key={j} className="h-3.5 w-3.5 fill-[#bfa15f] text-[#bfa15f]" />)}</div>
                <blockquote className="mt-4 flex-1 text-[15px] leading-relaxed text-slate-600">“{r.text}”</blockquote>
                <figcaption className="mt-6 flex items-center gap-3 border-t border-slate-100 pt-5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold text-white" style={{ background: C.emerald }}>{r.name.charAt(0)}</span>
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{r.name}</span>
                    <span className="block text-xs text-slate-400">{r.role}</span>
                  </span>
                </figcaption>
              </motion.figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   FAQ
══════════════════════════════════════════════════════════════════ */
const FAQS = [
  { q: "What are your opening hours?", a: "We're open every day, 9:00 AM to 9:00 PM." },
  { q: "Do you accept walk-ins?", a: "Yes, walk-ins are welcome. Booking online holds your time and your therapist, so there's no waiting when you arrive." },
  { q: "Do you offer home service?", a: "Yes. When you book, choose “Home Service” and enter your complete address so your therapist can find you." },
  { q: "Can I book several treatments in one visit?", a: "Yes. Add the treatments you want to your cart, then book them together in one go (up to 10 per booking)." },
  { q: "Can I choose my therapist?", a: "We match you with a certified specialist for your treatment. Have a favourite therapist? Mention them in the booking notes and we'll do our best to arrange it." },
  { q: "How do I pay?", a: "Pay in cash after your session, or by GCash / Maya QR. If you start an online payment but don't finish it, nothing is charged — your booking stays and you can pay again or pay at the counter." },
  { q: "Can I cancel or reschedule?", a: "You can cancel a pending or confirmed booking from your account. To reschedule, message us and we'll find a new time with you." },
  {
    q: "Which facial is right for me?",
    a: "Classic Facial is a gentle cleanse, exfoliation, mask and moisturiser for regular upkeep. Detox Clay Facial uses a clay mask that draws out oil, good for oily or congested skin. Deep Cleansing Facial adds steam and extractions to unclog pores. Vitamin C Brightening Facial is for skin that looks dull or uneven. Not sure? Ask us and we'll help you choose.",
  },
];

function FaqItem({ item, open, onToggle, onKeyNav, idx }) {
  const panelId = `faq-panel-${idx}`;
  const buttonId = `faq-button-${idx}`;
  return (
    <div className="border-b border-slate-200 last:border-0">
      <h3>
        <button
          id={buttonId}
          type="button"
          data-faq-button
          onClick={onToggle}
          onKeyDown={onKeyNav}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-11 w-full items-center justify-between gap-4 rounded-lg py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a3d30]/40"
        >
          <span className={`text-[15px] font-medium transition-colors ${open ? "text-[#0a3d30]" : "text-slate-800"}`}>{item.q}</span>
          <motion.span aria-hidden animate={{ rotate: open ? 45 : 0 }} transition={{ duration: 0.25 }} className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors ${open ? "bg-[#0a3d30] text-white" : "bg-slate-100 text-slate-600"}`}>
            <Plus className="h-4 w-4" />
          </motion.span>
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="panel"
            id={panelId}
            role="region"
            aria-labelledby={buttonId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="overflow-hidden"
          >
            <p className="pb-5 pr-2 text-sm leading-relaxed text-slate-500 sm:pr-12">{item.a}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Faq() {
  const [open, setOpen] = useState(0);
  const listRef = useRef(null);

  /* Arrow Up/Down, Home and End move focus between questions. */
  const onKeyNav = (e) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(listRef.current?.querySelectorAll("[data-faq-button]") || []);
    const i = buttons.indexOf(e.currentTarget);
    if (i < 0) return;
    e.preventDefault();
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <section id="faq" className="scroll-mt-16 px-4 py-20 sm:px-6 md:py-28" style={{ background: C.cream }}>
      <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
        <div>
          <SectionHead align="left" eyebrow="Good to know" title="Questions," accent="answered" sub="Quick answers about booking, payment and our treatments. Still unsure? Message us — we reply during opening hours." />
          <Reveal delay={0.1} className="mt-8">
            <a
              href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Hello Cozy Blissful! I have a question.")}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold text-white transition hover:brightness-110"
              style={{ background: C.emerald }}
            >
              <WhatsAppIcon /> Ask us on WhatsApp
            </a>
          </Reveal>
          <Reveal delay={0.15} className="mt-10 hidden lg:block">
            <SmartImg src={IMG.faq} alt="A calm, private treatment room" className="aspect-[4/3] rounded-3xl" />
          </Reveal>
        </div>
        <Reveal delay={0.1}>
          <div ref={listRef} className="rounded-2xl bg-white px-5 ring-1 ring-black/[0.05] sm:px-8">
            {FAQS.map((f, i) => (
              <FaqItem key={f.q} item={f} idx={i} open={open === i} onKeyNav={onKeyNav} onToggle={() => setOpen(open === i ? -1 : i)} />
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   CONTACT / INQUIRY (validated → WhatsApp)
══════════════════════════════════════════════════════════════════ */
const NAME_RE = /^[\p{L}][\p{L}.'\- ]{1,59}$/u;
const PH_MOBILE_RE = /^(\+639|09)\d{9}$/;
const todayLocalISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const EMPTY_INQUIRY = { name: "", phone: "", service: "", date: "", message: "", website: "" };
const COOLDOWN_MS = 30_000;

const validateInquiry = (f) => {
  const e = {};
  const name = f.name.trim();
  if (!name) e.name = "Please enter your name.";
  else if (!NAME_RE.test(name)) e.name = "Use letters only (2–60 characters).";
  const phone = f.phone.replace(/[\s()-]/g, "");
  if (!phone) e.phone = "Please enter your mobile number.";
  else if (!PH_MOBILE_RE.test(phone)) e.phone = "Use a PH mobile number, e.g. 0917 123 4567.";
  if (!f.service) e.service = "Choose a service or “General question”.";
  else if (f.service !== "General question" && !ALL_SERVICES.some(({ s }) => s.name === f.service)) e.service = "Please choose from the list.";
  if (f.date && f.date < todayLocalISO()) e.date = "Date can't be in the past.";
  const msg = f.message.trim();
  if (msg.length > 300) e.message = "Keep it under 300 characters.";
  else if (/<[^>]*>|https?:\/\//i.test(msg)) e.message = "Links and HTML aren't allowed.";
  return e;
};

const Field = ({ id, label, error, optional, children }) => (
  <div>
    <label htmlFor={id} className="mb-1.5 flex items-center justify-between text-[13px] font-medium text-white/80">
      {label}
      {optional && <span className="text-[11px] font-normal text-white/40">Optional</span>}
    </label>
    {children}
    <AnimatePresence>
      {error && (
        <motion.p id={`${id}-err`} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-1.5 text-[12px] text-red-300">
          {error}
        </motion.p>
      )}
    </AnimatePresence>
  </div>
);

const fieldCls = (err) =>
  `w-full rounded-xl border bg-white/[0.06] px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/35 focus:bg-white/[0.09] focus:ring-4 ${err ? "border-red-400/70 focus:ring-red-400/15" : "border-white/15 focus:border-[#d4b87a]/70 focus:ring-[#d4b87a]/15"}`;

function Contact() {
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY_INQUIRY);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const lastSent = useRef(0);
  const uid = useId();

  const set = (k, v) => {
    const next = { ...form, [k]: v };
    setForm(next);
    if (touched[k]) setErrors((prev) => ({ ...prev, [k]: validateInquiry(next)[k] }));
  };
  const blur = (k) => {
    setTouched((t) => ({ ...t, [k]: true }));
    setErrors((prev) => ({ ...prev, [k]: validateInquiry(form)[k] }));
  };

  const submit = (e) => {
    e.preventDefault();
    if (sending) return;
    if (form.website) return; // honeypot: silently drop bots
    const errs = validateInquiry(form);
    setErrors(errs);
    setTouched({ name: true, phone: true, service: true, date: true, message: true });
    if (Object.values(errs).some(Boolean)) {
      toast.warning("Please check the highlighted fields.", { title: "Almost there" });
      document.getElementById(`${uid}-${Object.keys(errs).find((k) => errs[k])}`)?.focus();
      return;
    }
    const wait = COOLDOWN_MS - (Date.now() - lastSent.current);
    if (wait > 0) {
      toast.info(`Please wait ${Math.ceil(wait / 1000)}s before sending another message.`, { title: "Just a moment" });
      return;
    }
    setSending(true);
    const lines = [
      "Hello Cozy Blissful! 🌿",
      `Name: ${form.name.trim()}`,
      `Mobile: ${form.phone.replace(/[\s()-]/g, "")}`,
      `Service: ${form.service}`,
      form.date ? `Preferred date: ${form.date}` : null,
      form.message.trim() ? `Message: ${form.message.trim()}` : null,
    ].filter(Boolean);
    const win = window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank", "noopener,noreferrer");
    lastSent.current = Date.now();
    setTimeout(() => {
      setSending(false);
      setSent(true);
      setForm(EMPTY_INQUIRY);
      setTouched({});
      setErrors({});
      if (!win) toast.info("Your browser blocked the pop-up. Please allow pop-ups or message us on WhatsApp directly.", { title: "Pop-up blocked" });
      else toast.success("We opened WhatsApp with your message ready to send.", { title: "Message ready" });
    }, 500);
  };

  const describe = (k) => (errors[k] ? `${uid}-${k}-err` : undefined);

  return (
    <section id="contact" className="relative scroll-mt-16 overflow-hidden px-4 py-20 sm:px-6 md:py-28" style={{ background: C.forest }}>
      <div className="pointer-events-none absolute -right-40 -top-40 h-[480px] w-[480px] rounded-full opacity-[0.12] blur-3xl" style={{ background: C.gold }} aria-hidden />
      <div className="relative mx-auto grid max-w-6xl gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHead dark align="left" eyebrow="Book or ask" title="Your sanctuary" accent="awaits." sub="Create an account to book online in minutes, or send us a quick message and our front desk will get back to you." />
          <Reveal delay={0.1} className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to="/register" className="group inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-sm font-semibold text-[#062c22] transition hover:brightness-105" style={{ background: `linear-gradient(135deg, ${C.gold}, ${C.goldLight})` }}>
              Book a treatment <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
            <Link to="/login" className="inline-flex items-center justify-center rounded-full border border-white/20 px-7 py-3.5 text-sm font-medium text-white transition hover:bg-white/10">
              Sign in
            </Link>
          </Reveal>
          <Reveal delay={0.15}>
            <ul className="mt-10 space-y-3 text-sm text-white/65">
              <li className="flex items-center gap-3"><Clock className="h-4 w-4 text-[#d4b87a]" /> Open daily, 9:00 AM – 9:00 PM</li>
              <li className="flex items-center gap-3"><MapPin className="h-4 w-4 text-[#d4b87a]" /> Laguna &amp; Metro Manila · home service available</li>
              <li className="flex items-center gap-3"><Calendar className="h-4 w-4 text-[#d4b87a]" /> Pay cash after your session, or GCash / Maya QR</li>
            </ul>
          </Reveal>
        </div>

        <Reveal delay={0.1}>
          <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur sm:p-8">
            <AnimatePresence mode="wait">
              {sent ? (
                <motion.div key="sent" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="py-10 text-center">
                  <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }} className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15">
                    <CircleCheck className="h-7 w-7 text-emerald-300" />
                  </motion.span>
                  <h3 className="mt-5 text-xl font-semibold text-white" style={SERIF}>Salamat! Message ready.</h3>
                  <p className="mx-auto mt-2 max-w-xs text-sm text-white/60">Tap send in WhatsApp and our team will reply during opening hours.</p>
                  <button type="button" onClick={() => setSent(false)} className="mt-6 rounded-full border border-white/20 px-5 py-2 text-sm text-white/80 hover:bg-white/10">Send another message</button>
                </motion.div>
              ) : (
                <motion.form key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={submit} noValidate className="space-y-4">
                  <h3 className="text-lg font-semibold text-white" style={SERIF}>Send a quick message</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id={`${uid}-name`} label="Your name" error={errors.name}>
                      <input id={`${uid}-name`} type="text" autoComplete="name" maxLength={60} value={form.name} onChange={(e) => set("name", e.target.value)} onBlur={() => blur("name")} aria-invalid={!!errors.name} aria-describedby={describe("name")} placeholder="Juan Dela Cruz" className={fieldCls(errors.name)} />
                    </Field>
                    <Field id={`${uid}-phone`} label="Mobile number" error={errors.phone}>
                      <input id={`${uid}-phone`} type="tel" inputMode="tel" autoComplete="tel" maxLength={16} value={form.phone} onChange={(e) => set("phone", e.target.value.replace(/[^\d+\s()-]/g, ""))} onBlur={() => blur("phone")} aria-invalid={!!errors.phone} aria-describedby={describe("phone")} placeholder="0917 123 4567" className={fieldCls(errors.phone)} />
                    </Field>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id={`${uid}-service`} label="Service" error={errors.service}>
                      <div className="relative">
                        <select id={`${uid}-service`} value={form.service} onChange={(e) => set("service", e.target.value)} onBlur={() => blur("service")} aria-invalid={!!errors.service} aria-describedby={describe("service")} className={`${fieldCls(errors.service)} appearance-none pr-10 ${form.service ? "" : "text-white/40"}`}>
                          <option value="" className="text-slate-800">Select a service</option>
                          <option value="General question" className="text-slate-800">General question</option>
                          {Object.values(SVCS).map((c) => (
                            <optgroup key={c.label} label={c.label} className="text-slate-800">
                              {c.list.map((s) => <option key={s.name} value={s.name} className="text-slate-800">{s.name}</option>)}
                            </optgroup>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
                      </div>
                    </Field>
                    <Field id={`${uid}-date`} label="Preferred date" optional error={errors.date}>
                      <input id={`${uid}-date`} type="date" min={todayLocalISO()} value={form.date} onChange={(e) => set("date", e.target.value)} onBlur={() => blur("date")} aria-invalid={!!errors.date} aria-describedby={describe("date")} className={`${fieldCls(errors.date)} [color-scheme:dark]`} />
                    </Field>
                  </div>
                  <Field id={`${uid}-message`} label="Message" optional error={errors.message}>
                    <textarea id={`${uid}-message`} rows={3} maxLength={320} value={form.message} onChange={(e) => set("message", e.target.value)} onBlur={() => blur("message")} aria-invalid={!!errors.message} aria-describedby={describe("message")} placeholder="Anything we should know? (e.g. pregnant, preferred time)" className={`${fieldCls(errors.message)} resize-none`} />
                    <p className={`mt-1 text-right text-[11px] ${form.message.length > 300 ? "text-red-300" : "text-white/35"}`}>{form.message.length}/300</p>
                  </Field>
                  {/* Honeypot — hidden from people, tempting to bots */}
                  <input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set("website", e.target.value)} className="hidden" aria-hidden />
                  <motion.button
                    type="submit"
                    disabled={sending}
                    whileTap={sending ? undefined : { scale: 0.98 }}
                    className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-semibold text-[#062c22] transition enabled:hover:brightness-105 disabled:opacity-70"
                    style={{ background: `linear-gradient(135deg, ${C.gold}, ${C.goldLight})` }}
                  >
                    {sending ? <><LoaderCircle className="h-4 w-4 animate-spin" /> Opening WhatsApp…</> : <><Send className="h-4 w-4" /> Send via WhatsApp</>}
                  </motion.button>
                  <p className="text-center text-[11px] text-white/40">We only use your details to reply to this message.</p>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════
   FOOTER
══════════════════════════════════════════════════════════════════ */
function Footer({ onNav }) {
  return (
    <footer className="border-t border-white/5 px-4 sm:px-6" style={{ background: "#03170f" }}>
      <div className="mx-auto grid max-w-6xl gap-10 py-14 sm:grid-cols-2 md:grid-cols-4">
        <div className="md:col-span-2">
          <div className="flex items-center gap-3">
            <img src="/cb-logo.jpg" alt="" className="h-10 w-10 rounded-full object-cover ring-1 ring-[#bfa15f]/40" />
            <p className="text-base font-semibold text-white" style={SERIF}>Cozy Blissful Salon &amp; Spa</p>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/45">Massage therapy, nail care and beauty treatments by certified specialists — in our private suites or at your home.</p>
          <div className="mt-6 flex gap-2">
            {SOCIAL.map(({ I, label, href }) => (
              <motion.a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} whileHover={{ y: -2 }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] text-white/55 transition-colors hover:bg-[#bfa15f] hover:text-[#062c22] pointer-coarse:h-11 pointer-coarse:w-11">
                <I />
              </motion.a>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">Explore</p>
          <ul className="space-y-2.5">
            {NAV_LINKS.map(({ id, label }) => (
              <li key={id}><a href={`#${id}`} onClick={(e) => { e.preventDefault(); onNav(id); }} className="text-sm text-white/55 transition hover:text-[#d4b87a]">{label}</a></li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">Account</p>
          <ul className="space-y-2.5">
            {[["Sign in", "/login"], ["Create account", "/register"], ["Privacy policy", "/privacy-policy"]].map(([label, to]) => (
              <li key={label}><Link to={to} className="text-sm text-white/55 transition hover:text-[#d4b87a]">{label}</Link></li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 border-t border-white/5 py-6 text-xs text-white/30 sm:flex-row">
        <p>© {new Date().getFullYear()} Cozy Blissful Salon &amp; Spa. All rights reserved.</p>
        <p>Open daily · 9:00 AM – 9:00 PM</p>
      </div>
    </footer>
  );
}

/* ══════════════════════════════════════════════════════════════════
   FLOATING ACTION (back to top; the cart lives in the navbar)
══════════════════════════════════════════════════════════════════ */
function FloatingActions() {
  const { isOpen } = useCart();
  const [showTop, setShowTop] = useState(false);
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 900);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (isOpen) return null;
  return (
    <div className="fixed bottom-5 right-4 z-[70] flex flex-col items-center gap-2.5 sm:bottom-7 sm:right-7" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <AnimatePresence>
        {showTop && (
          <motion.button
            key="top"
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            aria-label="Back to top"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            whileTap={{ scale: 0.9 }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-700 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.35)] ring-1 ring-black/5 transition hover:text-[#0a3d30]"
          >
            <ArrowUp className="h-4 w-4" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════
   PAGE
══════════════════════════════════════════════════════════════════ */
export default function LandingPage() {
  const [active, setActive] = useState("");
  const [tab, setTab] = useState("massage");
  const [query, setQuery] = useState("");
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.3 });

  /* Highlight the nav link of the section currently in view. */
  useEffect(() => {
    const els = NAV_LINKS.map(({ id }) => document.getElementById(id)).filter(Boolean);
    if (!els.length) return undefined;
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((en) => en.isIntersecting && setActive(en.target.id)),
      { rootMargin: "-45% 0px -50% 0px" }
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  const onNav = useCallback((id) => {
    setActive(id);
    scrollToId(id);
  }, []);

  /* Hero chips / quick picks: show that category (clearing any search). */
  const pickCategory = useCallback((key) => {
    if (SVCS[key]) setTab(key);
    setQuery("");
    setActive("services");
    scrollToId("services");
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen overflow-x-clip antialiased selection:bg-emerald-200 selection:text-emerald-950" style={{ fontFamily: "'Inter', sans-serif", background: C.cream }}>
        <motion.div aria-hidden className="fixed inset-x-0 top-0 z-[60] h-[2px] origin-left" style={{ scaleX: progress, background: `linear-gradient(90deg, ${C.gold}, ${C.goldLight})` }} />
        <a href="#services" onClick={(e) => { e.preventDefault(); onNav("services"); }} className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:text-slate-900">
          Skip to services
        </a>

        <Navbar active={active} onNav={onNav} />
        <main>
          <Hero onExplore={() => onNav("services")} onPick={pickCategory} />
          <Stats />
          <Services tab={tab} setTab={setTab} query={query} setQuery={setQuery} />
          <HowItWorks />
          <Story />
          <PromiseBanner />
          <Reviews />
          <Faq />
          <Contact />
        </main>
        <Footer onNav={onNav} />

        <FloatingActions />
        <CartSidebar />
      </div>
    </MotionConfig>
  );
}
