# Changelog

## Unreleased

- 多仓库快照：一个 token 覆盖多个仓库时每仓库一份独立快照（upsert），Repo files 弹窗顶部标签切换，单仓库不显示切换器
- 自动验证队列：连接进入待验证自动生成 verify 待办，卡片显示「等待 MM 验证」与等待时长，验证通过自动关闭
- token 健康检查：`reportTokenHealth` 同步 healthy/invalid/unknown 与检查时间，失效降级暂停执行并提示更换
- 服务预设模板：GitHub / OpenRouter / Notion / Stripe / 自建 X-API-Key / 自定义，按平台差异含必需头、权限粒度提示、验证端点建议，选中自动填充且可改
- 测试与 CI：`TESTING.md` actions 冒烟测试清单（双语）+ GitHub Actions workflow（语法/JSON/迁移/文档同步/密钥扫描）

## 1.0.0 — 2026-12-25

- 首个定版：登记信息 → 填写 token 完成认证 → Agent 验证，只填一次 token
- Space Muse_Token_Connect：连接列表、搜索筛选、三步进度、预览、删除、执行记录、自动刷新
- 官方连接只读区：只加入已成功连接，带「官方」标识，Space 内不可管理
- 已认证锁定只读，展示名称可修改；更换 token 回待认证；删除三处清理提示
- 仓库快照：0 文件只显示「仓库为空」
- GitHub 实测跑通：Fine-grained token 限定仓库，Agent 验证成功
- 开源补齐：`space/` 完整源码（清理版，无种子数据）、PROJECT 字段级规格与 20 个 actions 入参出参、认证链接生成细节、验收清单、`docs/screenshot.png`
