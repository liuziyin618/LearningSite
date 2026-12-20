// Plain JSX keeps fractions selectable, accessible, and free of injected HTML.
export function MathFractionText({ value }: { value: string | number }) {
  return <>{String(value).split(/(\d+\/\d+)/g).map((part, i) => {
    const match = part.match(/^(\d+)\/(\d+)$/);
    return match ? <span key={i} className="math-stacked-fraction" role="math" aria-label={`${match[2]}分之${match[1]}`}><span>{match[1]}</span><span>{match[2]}</span></span> : part;
  })}</>;
}
