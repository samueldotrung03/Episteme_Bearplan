/** A pale morning sky with slow clouds and a sepia sketch layer along the right edge. */
export function Sky() {
  return (
    <>
      <div className="sky" />
      <div className="sky-haze" />
      <div className="cloud cloud-a" />
      <div className="cloud cloud-b" />
      <div className="cloud cloud-c" />
      <div className="cloud cloud-d" />
      <Sketch />
    </>
  );
}

/** Construction lines and mirror-style notes that lead the eye to the streak card. */
function Sketch() {
  return (
    <svg className="sketch" viewBox="0 0 600 900" preserveAspectRatio="xMaxYMin slice" fill="none" stroke="currentColor">
      <g strokeWidth="0.8" opacity="0.9">
        {/* a compass circle with its spokes, around where the streak card sits */}
        <circle cx="400" cy="230" r="150" />
        <circle cx="400" cy="230" r="96" strokeDasharray="3 5" />
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          return <line key={i} x1={400} y1={230} x2={400 + Math.cos(a) * 150} y2={230 + Math.sin(a) * 150} opacity="0.5" />;
        })}
        {/* a golden rectangle and its spiral */}
        <rect x="250" y="430" width="300" height="185" />
        <line x1="435" y1="430" x2="435" y2="615" />
        <line x1="435" y1="545" x2="550" y2="545" />
        <path d="M550 615 A185 185 0 0 1 365 430 M365 430 A115 115 0 0 1 435 545" />
        {/* long construction lines falling from the upper left light */}
        <line x1="0" y1="40" x2="600" y2="330" opacity="0.5" />
        <line x1="60" y1="0" x2="600" y2="470" opacity="0.35" />
        <line x1="400" y1="380" x2="400" y2="900" strokeDasharray="2 6" opacity="0.6" />
        {/* small measured ticks, a week of seven */}
        {Array.from({ length: 7 }, (_, i) => (
          <line key={i} x1={280 + i * 40} y1={700} x2={280 + i * 40} y2={716} />
        ))}
        <line x1="280" y1="708" x2="520" y2="708" />
      </g>
      <g fill="currentColor" stroke="none" fontFamily="'IM Fell English', Georgia, serif" fontStyle="italic" fontSize="17">
        <text transform="translate(560 112) scale(-1 1)">sette giorni, una linea</text>
        <text transform="translate(560 668) scale(-1 1)">il tempo misurato</text>
        <text transform="translate(540 760) scale(-1 1)" fontSize="14">ombra · luce · quiete</text>
      </g>
    </svg>
  );
}
