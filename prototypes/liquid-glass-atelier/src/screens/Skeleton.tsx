export function Skeleton() {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">Loading</span>
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span aria-hidden="true" />
    </div>
  );
}
