# 课件发布与审核

```mermaid
flowchart LR
A[教师生成或编辑课件] --> B[保存课件]
B --> C[正式发布成功]
C --> D[后台提交规划任务]
D --> E[读取最终课件内容]
E --> F[生成主动发言候选]
F --> G[逐条独立审核]
G --> H[整课复核]
H --> I[保存不可变互动计划]
I --> J[供后续学生学习使用]
```

## 服务状态

| 模块 | 服务 | 状态 | 说明 |
| :--- | :--- | :---: | :--- |
| 课件中心 | FastAPI | 正常 | 支持多语言教学课件的编辑、发布和回滚 |
| 存储 | PostgreSQL | 就绪 | 保存课程和学生练习记录 |

> [!WARNING]
> 发布后修改课件，需要重新审核互动计划。

```mermaid
flowchart TD
subgraph Workers[后台任务]
  A[接收课件] --> B{审核通过?}
  B -->|是| C[(归档)]
  B -->|否| D[重新编辑]
end
D --> A
```

```mermaid
sequenceDiagram
participant T as 教师
participant S as 系统
T->>S: 发布课件
S-->>T: 已受理
```

```mermaid
pie title 审核状态
"已通过" : 18
"待修改" : 2
```
