# shipquote

- `quote({ weightKg, items })` prices one order, or returns `null` above 30 kg.
- `quoteBatch(orders)` prices many orders and lists the ones it cannot price
  under `skipped`.
