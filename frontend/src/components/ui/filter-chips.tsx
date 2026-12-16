export interface FilterChip {
  readonly key: string;
  readonly label: string;
  readonly onRemove: () => void;
}

/** Active filter chips + clear. Accessible; no raw values. */
export function FilterChips({
  chips,
  onClear,
}: {
  readonly chips: readonly FilterChip[];
  readonly onClear?: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="filter-chips" aria-label="Active filters">
      {chips.map((chip) => (
        <span key={chip.key} className="filter-chip">
          {chip.label}
          <button type="button" aria-label={`Remove filter ${chip.label}`} onClick={chip.onRemove}>
            ×
          </button>
        </span>
      ))}
      {onClear && (
        <button type="button" className="filter-chips__clear" onClick={onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}
