```mermaid
flowchart TD
  A[提交订单] --> B{已付款?}
  B -->|是| C([安排发货])
  B -->|否| D[提醒付款]
```
