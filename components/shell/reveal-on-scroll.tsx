"use client";

import { useEffect } from "react";

// Blur-in on scroll. Mount once on a page; it watches every
// [data-reveal-stagger] container and blurs its card-children into focus as
// they scroll into view. Progressive enhancement: cards already on screen (and
// everything, if this never runs or reduced-motion is on) stay crisp.
export function RevealOnScroll() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("sg-in");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -6% 0px" }
    );

    // Arm a single card: only if it is off-screen (so no load flash) and not a
    // nested stagger container (those are armed through their own children).
    const arm = (el: HTMLElement, i: number) => {
      if (el.dataset.sgArmed || el.hasAttribute("data-reveal-stagger")) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return; // not laid out yet
      if (r.top < window.innerHeight * 0.92 && r.bottom > 0) {
        el.dataset.sgArmed = "skip"; // already visible — leave it be
        return;
      }
      el.dataset.sgArmed = "1";
      el.style.setProperty("--sg-bd", `${(i % 4) * 55}ms`);
      el.classList.add("sg-blur");
      io.observe(el);
    };

    const armChildren = (container: HTMLElement) => {
      Array.from(container.children).forEach((c, i) => {
        if (c instanceof HTMLElement) arm(c, i);
      });
    };

    const containers = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal-stagger]"));
    containers.forEach(armChildren);

    // Cards streamed in by Suspense after first paint.
    const mos = containers.map((container) => {
      const mo = new MutationObserver((muts) => {
        for (const m of muts) {
          m.addedNodes.forEach((node) => {
            if (node instanceof HTMLElement) arm(node, Array.from(container.children).indexOf(node));
          });
        }
      });
      mo.observe(container, { childList: true });
      return mo;
    });

    return () => {
      io.disconnect();
      mos.forEach((m) => m.disconnect());
    };
  }, []);

  return null;
}
