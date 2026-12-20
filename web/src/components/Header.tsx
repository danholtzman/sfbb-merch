"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cartTotal } from "../features/orders/cart";
import { formatUsd } from "../domain/money";
import type { Role } from "../domain/types";
import { useOptionalBag } from "../features/orders/BagProvider";
import { Brand } from "./Brand";
import { ThemeToggle } from "./ThemeToggle";

export function Header({ role, csrfToken, active }: { role: Role; csrfToken: string; active: "shop" | "find" | "admin" }) {
  const bag = useOptionalBag();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const headerRef = useRef<HTMLElement>(null);
  // The shop's pinned tabs sit just below the pinned header, whose height changes with the screen width.
  useEffect(() => {
    const header = headerRef.current; if (!header) return;
    const update = () => document.documentElement.style.setProperty("--header-height", `${header.offsetHeight}px`);
    update(); const observer = new ResizeObserver(update); observer.observe(header);
    return () => observer.disconnect();
  }, []);
  const count = bag ? bag.state.lines.reduce((sum, l) => sum + l.quantity, 0) : 0;
  let total = ""; try { if (bag && count) total = formatUsd(cartTotal(bag.state.lines)); } catch { /* An invalid bag shows its count only. */ }
  useEffect(() => {
    const checkRestoredPage = (event: PageTransitionEvent) => {
      if (event.persisted) void fetch("/api/auth/session", { cache: "no-store" }).then(response => {
        if (response.status === 401) window.location.replace("/login");
        else if (response.ok && bag?.sessionId) void response.json().then(payload => { if (payload.data.actor.sessionId !== bag.sessionId) window.location.reload(); });
      });
    };
    window.addEventListener("pageshow", checkRestoredPage);
    return () => window.removeEventListener("pageshow", checkRestoredPage);
  }, [bag?.sessionId]);
  async function signOut() {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok && response.status !== 401) throw new Error("Sign out failed");
      // Shared with the member cart/edit implementation in Stage 8.
      for (const key of ["sfbb:cart", "sfbb:editing-order"]) {
        try { sessionStorage.removeItem(key); } catch { /* Storage may be disabled. The server session is already revoked. */ }
        try { localStorage.removeItem(key); } catch { /* Full navigation also discards in-memory member state. */ }
      }
      window.dispatchEvent(new Event("sfbb:signout"));
      window.location.replace("/login");
    } catch { setError("Unable to sign out. Please try again."); setPending(false); }
  }
  return <>
    <header ref={headerRef} className="site-header" data-active={active}>
      <Brand />
      <nav aria-label="Member navigation">
        <Link className={`nav-link shop-link${active === "shop" ? " active" : ""}`} href="/shop" aria-current={active === "shop" ? "page" : undefined}>Season shop</Link>
        <Link className={`nav-link${active === "find" ? " active" : ""}`} href="/find-order" aria-current={active === "find" ? "page" : undefined}>Find my order</Link>
      </nav>
      <div className="header-actions">
        {role === "admin" && <Link className="admin-link" href="/admin" aria-current={active === "admin" ? "page" : undefined}>Admin</Link>}
        <ThemeToggle />
        <button type="button" className="text-button" onClick={signOut} disabled={pending}>{pending ? "Signing out…" : "Sign out"}</button>
        {bag && <button className={`cart-button${count ? " has-items" : ""}`} type="button" onClick={bag.openBag}>Bag <span>{count}</span>{total && <b className="cart-total">{total}</b>}</button>}
      </div>
    </header>
    {bag && count > 0 && active !== "admin" && <button className="bag-bar" type="button" onClick={bag.openBag}><span>Bag <span className="bag-bar-count">{count}</span></span>{total && <span>{total} ›</span>}</button>}
    {error && <p className="header-error" role="alert">{error}</p>}
  </>;
}
