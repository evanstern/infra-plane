# Contract: record-store `where` "any of"

`QueryFilter.where` values widen from `string | number | boolean | null` to also allow
`readonly (string | number | boolean)[]`.

- An array matches a record whose top-level field equals any element.
- An empty array matches nothing.
- Scalar behaviour is unchanged.
- Both `store-memory` and `store-postgres` implement it; the port contract suite gains cases for
  a one-element array, a two-element array, an empty array, and an array combined with a time
  range and a scalar field.
