# 用户登录

```mermaid
flowchart TD
  A([用户登录]) --> B[输入账号密码]
  B --> C{验证密码}
  C -->|正确| D[生成 Token]
  C -->|错误| E[提示密码错误]
  E --> B
  D --> F([登录成功])
  style A fill:#dbeafe,stroke:#3b82f6,color:#1e40af
  style C fill:#fef3c7,stroke:#d97706,color:#92400e
  style E fill:#fee2e2,stroke:#ef4444,color:#991b1b
  style F fill:#d1fae5,stroke:#059669,color:#065f46
```

验证通过后生成 Token，失败时返回输入步骤。
