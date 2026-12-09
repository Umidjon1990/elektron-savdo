// A small CSS-only 3D book (no WebGL, no images): used in empty states.
export function Book3D({size = 84}: {size?: number}) {
  const w = size, h = Math.round(size * 1.3), d = Math.round(size * 0.22);
  const face = (extra: React.CSSProperties): React.CSSProperties => ({ ...extra });
  return <div className="book3d-scene" style={{width: w, height: h}} aria-hidden="true">
    <div className="book3d" style={{width: w, height: h}}>
      <div style={face({width: w, height: h, transform: `translateZ(${d / 2}px)`, borderRadius: "4px 8px 8px 4px", background: "linear-gradient(135deg,#6366f1,#3b82f6 60%,#38bdf8)", boxShadow: "inset -3px 0 6px rgba(0,0,0,.18)"})}>
        <div style={{margin: "18% 14%", height: "6%", borderRadius: 3, background: "rgba(255,255,255,.85)"}} />
        <div style={{margin: "6% 14%", height: "4%", width: "46%", borderRadius: 3, background: "rgba(255,255,255,.55)"}} />
      </div>
      <div style={face({width: w, height: h, transform: `translateZ(${-d / 2}px) rotateY(180deg)`, background: "#4f46e5", borderRadius: "8px 4px 4px 8px"})} />
      <div style={face({width: d, height: h, left: 0, transform: `rotateY(-90deg) translateZ(${d / 2}px)`, background: "linear-gradient(180deg,#4338ca,#3730a3)"})} />
      <div style={face({width: d, height: h, right: 0, transform: `rotateY(90deg) translateZ(${d / 2}px)`, background: "repeating-linear-gradient(90deg,#f8fafc 0 2px,#e2e8f0 2px 3px)"})} />
      <div style={face({width: w, height: d, top: 0, transform: `rotateX(90deg) translateZ(${d / 2}px)`, background: "repeating-linear-gradient(0deg,#f8fafc 0 2px,#e2e8f0 2px 3px)"})} />
      <div style={face({width: w, height: d, bottom: 0, transform: `rotateX(-90deg) translateZ(${d / 2}px)`, background: "#e2e8f0"})} />
    </div>
  </div>;
}
