# shipquote

- `quote({ weightKg, items })` prices one order.
- Orders of 10 or more items get 10% off.
- `quoteBatch(orders)` prices many orders and lists the ones it cannot price
  under `skipped`.
