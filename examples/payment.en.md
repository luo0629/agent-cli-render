```mermaid
flowchart TD
  A[Checkout] --> B{Paid?}
  B -->|Yes| C([Ship order])
  B -->|No| D[Send reminder]
```
