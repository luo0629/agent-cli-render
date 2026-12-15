# Order fulfillment

```mermaid
flowchart LR
A[Checkout] --> B[Payment] --> C[Reserve] --> D[Ship] --> E[Deliver] --> F[Complete]
```

## Exception handling

| Stage | Trigger | Action | Status |
| :--- | :--- | :--- | :--- |
| Payment | Unpaid ≥ 15 min | Release reserved stock | Canceled |
| Stock | Not enough units | Refund the buyer | Refunding |
| Shipping | No scan for 48 h | Contact the warehouse | In review |

> [!NOTE]
> Deduplicate payment callbacks by transaction ID before shipping.
