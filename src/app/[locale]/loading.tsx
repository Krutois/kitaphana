export default function Loading() {
  return (
    <div className="container" aria-busy="true" style={{ paddingBlock: 60 }}>
      <div className="skeleton-grid">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="skeleton-book" />
        ))}
      </div>
    </div>
  );
}
