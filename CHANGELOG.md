# Changelog

## Unreleased

- 三智能体审核修正：日期格式 `YYYY-MM-DD` 损坏修复；`package.json` 平台依赖改为通用占位路径并移除含机器路径的 bun.lock；验证证据校验端点主机与登记 target 一致（须完整 URL）；所有连接写入统一乐观锁；多步写顺序可重入；pending_ops 部分唯一索引与 repo_snapshots 唯一索引兜底幂等（迁移 0010）；所有文本入参密钥形态扫描拒绝；PROJECT 安全节写明 viewer 缺席信任边界；健康 unknown 暂停可执行、待删除自动生成删除跟进待办、invalid 恢复须 `confirmInvalidRecovery` 确认；中英文截图重截（Agent 文案）；24 个 actions 文档补齐

- 认真审核修正（产品+开发+测试）：状态机边缘收口——重复登记/同步链接/标记/上报幂等去重，并发状态变更乐观锁守卫，验证待办失败关闭自动重新入队，`completeOp` 状态变更统一归一化，健康 `healthy` 不能代替首次验证，已存储待验证清认证链接防误导重填，证据校验拒绝占位域名与只有「与登记一致」的身份；筛选/计数与状态文案一致；服务端错误英译补齐；README 流程图与验证标准；开源包同步最新源码与迁移 0009（无个人数据）

- 多仓库快照：一个 token 覆盖多个仓库时每仓库一份独立快照（upsert），Repo files 弹窗顶部标签切换，单仓库不显示切换器
- 自动验证队列：连接进入待验证自动生成 verify 待办，卡片显示「等待 Agent 验证」与等待时长，验证通过自动关闭
- token 健康检查：`reportTokenHealth` 同步 healthy/invalid/unknown 与检查时间，失效降级暂停执行并提示更换
- 服务预设模板：GitHub / OpenRouter / Notion / Stripe / 自建 X-API-Key / 自定义，按平台差异含必需头、权限粒度提示、验证端点建议，选中自动填充且可改
- 测试与 CI：`TESTING.md` actions 冒烟测试清单（双语）+ GitHub Actions workflow（语法/JSON/迁移/文档同步/密钥扫描）

## 1.0.0 — 2026-12-25

- 首个版本：登记信息 → 填写 token 完成认证 → Agent 验证，只填一次 token
- Space Muse_Token_Connect：连接列表、搜索筛选、三步进度、预览、删除、执行记录、自动刷新
- 官方连接只读区：只加入已成功连接，带「官方」标识，Space 内不可管理
- 已认证锁定只读，展示名称可修改；更换 token 回待认证；删除三处清理提示
- 仓库快照：0 文件只显示「仓库为空」
- GitHub 实测跑通：Fine-grained token 限定仓库，Agent 验证成功
- 开源补齐：`space/` 完整源码、PROJECT 字段级规格与 24 个 actions 入参出参、认证链接生成细节、验收清单、`docs/screenshot.png`
