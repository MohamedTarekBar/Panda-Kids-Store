# State machines

Two machines, both pure functions in `apps/api/src/domain/`, both covered by
`apps/api/test/domain/lifecycle.test.ts`.

A status is never written by hand. A route calls a service, the service calls `assertTransition`,
and the change is written together with an `OrderEvent` (order) or a timestamped field plus a
`fulfillment_events` entry (supplier work), carrying who did it and when.

## 1. Order lifecycle

States: `new`, `pending_confirmation`, `confirmed`, `assignment_pending`, `assigned`,
`supplier_accepted`, `preparing`, `ready_for_pickup`, `shipped`, `out_for_delivery`, `delivered`,
`completed`, `customer_cancelled`, `supplier_rejected`, `out_of_stock`, `delivery_failed`,
`customer_unreachable`, `returned`, `partially_returned`, `refunded`.

| From | Allowed next |
| --- | --- |
| `new` | `pending_confirmation`, `confirmed`, `customer_cancelled`, `out_of_stock` |
| `pending_confirmation` | `confirmed`, `customer_unreachable`, `customer_cancelled` |
| `confirmed` | `assignment_pending`, `customer_cancelled`, `out_of_stock` |
| `assignment_pending` | `assigned`, `out_of_stock`, `customer_cancelled` |
| `assigned` | `supplier_accepted`, `supplier_rejected`, `customer_cancelled` |
| `supplier_rejected` | `assignment_pending`, `out_of_stock`, `customer_cancelled` |
| `supplier_accepted` | `preparing`, `out_of_stock` |
| `preparing` | `ready_for_pickup`, `out_of_stock` |
| `ready_for_pickup` | `shipped`, `out_of_stock` |
| `shipped` | `out_for_delivery`, `delivery_failed`, `customer_unreachable` |
| `out_for_delivery` | `delivered`, `delivery_failed`, `customer_unreachable` |
| `delivery_failed` | `shipped`, `customer_unreachable`, `returned` |
| `customer_unreachable` | `shipped`, `returned` |
| `delivered` | `completed`, `returned`, `partially_returned` |
| `returned` | `refunded`, `completed` |
| `partially_returned` | `refunded`, `completed` |
| `out_of_stock` | `assignment_pending`, `customer_cancelled` |
| `completed`, `refunded`, `customer_cancelled` | none, finished |

Guards:

- `canAssignToSupplier(state)` is true only in `confirmed` and `assignment_pending`. An order that
  the customer has not confirmed can never reach a supplier.
- `isRevenueRealized(state, paymentStatus)` is true only when the state is `delivered` or `completed`
  and payment is `paid`. Nothing counts as revenue before that.
- `AGENT_OVERRIDABLE` lists what a customer service agent may set by hand; anything else needs the
  supplier or the courier to act first.
- Every manual override writes an `OrderEvent` with `by = <staff username>` and a reason.

Legacy projection: the admin console and the storefront read `new`, `confirmed`, `shipped`,
`delivered`, `returned*`, `canceled`. `legacyStatus(state)` maps the rich state to that value, for
example `assigned -> confirmed`, `out_for_delivery -> shipped`, `completed -> delivered`,
`customer_cancelled -> canceled`. Nothing on screen breaks while the richer states come online.

## 2. Supplier fulfillment lifecycle

States: `pending`, `assigned`, `accepted`, `rejected`, `preparing`, `ready_for_pickup`, `shipped`,
`delivered`, `out_of_stock`, `cancelled`.

| From | Allowed next |
| --- | --- |
| `pending` | `assigned`, `cancelled` |
| `assigned` | `accepted`, `rejected`, `out_of_stock`, `cancelled` |
| `accepted` | `preparing`, `out_of_stock`, `cancelled` |
| `preparing` | `ready_for_pickup`, `out_of_stock` |
| `ready_for_pickup` | `shipped`, `out_of_stock` |
| `shipped` | `delivered`, `cancelled` |
| `delivered`, `rejected`, `out_of_stock`, `cancelled` | none, finished |

Rules:

- A supplier only moves its own request. The portal scopes every query by the signed-in supplier.
- `needsReassignment(state)` is true for `rejected` and `out_of_stock`: the order goes back to
  `assignment_pending` and the assignment engine picks the next supplier (backup first).
- A supplier never sees customer contact details in the portal, only the lines it must prepare and
  the delivery governorate.
- Legacy projection: the existing portal uses `new`, `accepted`, `ready`, `picked_up`,
  `oos_flagged`. `legacySubStatus(state)` maps to those, or returns `null` for the new `rejected`
  and `cancelled` states.

## How the two machines meet

```
customer confirms ──> order: confirmed
                        │  assignment engine picks suppliers per line
                        ▼
                 order: assignment_pending ──> assigned
                        │                        │  fulfillment_requests created per supplier
                        │                        ▼
                        │            supplier accepts  ──> order: supplier_accepted
                        │            supplier prepares ──> order: preparing
                        │            supplier ready   ──> order: ready_for_pickup
                        │            courier picks up ──> order: shipped
                        ▼
              any supplier rejects / reports out of stock ──> order: assignment_pending (retry)
```

An order with lines from two suppliers is `assigned` only when every line has a supplier. Its state
then follows the slowest request; a single supplier's `delivered` does not complete the order.

## Audit trail

Every transition writes one row: `order_id`, `kind` (`status`, `assign`, `cancel`, `note`), the new
state, `by` (staff username, `system`, `customer:<phone>`, or `supplier:<id>`), the reason when one is
given, and `created_at`. The admin timeline and the acceptance scenario read from this table only, so
what the dashboard shows is what actually happened.
