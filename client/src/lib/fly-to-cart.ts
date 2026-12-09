// Flying product thumbnail: the added book "jumps" into the cart. Pure Web
// Animations on a single throw-away element (transform/opacity only), so it
// never triggers React renders or layout and cannot make the kassa stutter.
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

let lastCard: { rect: DOMRect; at: number } | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", e => {
    const card = (e.target as HTMLElement | null)?.closest?.("[data-product-card]") as HTMLElement | null;
    lastCard = card ? { rect: card.getBoundingClientRect(), at: Date.now() } : null;
  }, true);
}

function visibleTarget(): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-cart-target]"))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

export function thumbUrl(src: string | null | undefined, width = 160): string | null {
  if (!src) return null;
  return src.startsWith("/r2/") ? `${src}?w=${width}` : src;
}

export function flyToCart(image?: string | null) {
  if (reduced() || typeof document === "undefined") return;
  const target = visibleTarget();
  if (!target) return;
  const t = target.getBoundingClientRect();
  const fromClick = lastCard && Date.now() - lastCard.at < 700 ? lastCard.rect : null;
  // Scanner adds have no click: drop the book from the top-centre of the product area.
  const size = 64;
  const x0 = fromClick ? fromClick.left + fromClick.width / 2 - size / 2 : window.innerWidth * 0.35;
  const y0 = fromClick ? fromClick.top + fromClick.height / 2 - size / 2 : 90;
  const x1 = t.left + t.width / 2 - size / 2;
  const y1 = t.top + t.height / 2 - size / 2;
  const dx = x1 - x0, dy = y1 - y0;

  const el = document.createElement("div");
  const url = thumbUrl(image, 160);
  Object.assign(el.style, {
    position: "fixed", left: "0", top: "0", width: `${size}px`, height: `${size}px`, zIndex: "9999",
    pointerEvents: "none", borderRadius: "14px", willChange: "transform, opacity",
    background: url ? `center / cover no-repeat url("${url}"), linear-gradient(135deg,#6366f1,#3b82f6)` : "linear-gradient(135deg,#6366f1,#3b82f6)",
    boxShadow: "0 14px 30px rgba(59,130,246,.45), 0 2px 6px rgba(0,0,0,.25)", border: "2px solid #fff",
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(el);

  const anim = el.animate([
    { transform: `translate(${x0}px,${y0}px) scale(1) rotate(0deg)`, opacity: 1 },
    { transform: `translate(${x0 + dx * 0.45}px,${y0 + dy * 0.45 - 70}px) scale(.85) rotate(-8deg)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${x1}px,${y1}px) scale(.18) rotate(14deg)`, opacity: 0.35 },
  ], { duration: 620, easing: "cubic-bezier(.45,.05,.55,.95)" });
  const done = () => {
    el.remove();
    target.animate([{ transform: "scale(1)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 320, easing: "ease-out" });
  };
  anim.onfinish = done;
  anim.oncancel = () => el.remove();
}
