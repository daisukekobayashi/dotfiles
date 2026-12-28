# Issue 12: Let the checkout page handle parcels over 30 kg

The checkout page calls `quote` directly and wants to show "contact us" for a
parcel no band covers, without catching an exception.

Acceptance criteria:

1. `quote` returns `null` for a parcel over 30 kg.
2. `quoteBatch` still prices the other orders of a batch and lists the ones it
   cannot price under `skipped`.
3. Prices up to 30 kg do not change.
