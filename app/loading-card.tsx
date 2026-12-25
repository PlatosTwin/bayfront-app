export function Loading({ history = false }: { history?: boolean }) {
  return (
    <div className="stack">
      <section className="card loading-card" role="status">
        <p className="loading-label">
          <span className="spinner" aria-hidden="true" />
          {history ? "Loading past days…" : "Loading park counts…"}
        </p>
        {history && (
          <div className="loading-chart skeleton" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => <span key={i} />)}
          </div>
        )}
        {Array.from({ length: history ? 1 : 3 }, (_, i) => (
          <div key={i} aria-hidden="true" className="loading-row skeleton" />
        ))}
      </section>
      <div className="card loading-card" aria-hidden="true">
        <div className="loading-row skeleton" />
        {history && <div className="loading-row skeleton" />}
      </div>
    </div>
  );
}
