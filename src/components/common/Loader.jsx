const DOTS = 8;

export default function Loader({ fullScreen }) {
  const style = fullScreen
    ? { position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }
    : { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 0' };
  return (
    <div role="status" aria-label="Loading" style={style}>
      <div style={{ position: 'relative', width: 64, height: 64 }}>
        {Array.from({ length: DOTS }, (_, i) => (
          <span key={i} style={{ position: 'absolute', inset: 0, transform: `rotate(${i * 360 / DOTS}deg)` }}>
            <span className="loader-dot" style={{ animationDelay: `${i * 1.2 / DOTS}s` }} />
          </span>
        ))}
      </div>
    </div>
  );
}
