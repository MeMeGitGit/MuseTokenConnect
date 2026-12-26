# muse-token-connect

在 Muse 里用 API Token 连接服务，替代 OAuth 全账号授权。只填一次 token，Agent 即可安全执行，token 值 Agent 永远看不到。

[English](README.md)

![Muse_Token_Connect Space](docs/screenshot.zh-CN.png)

*截图为顶部区域裁切，连接卡片含个人数据未展示。*

## 为什么

官方 Connect 是 OAuth / App 预设权限，用户无法按服务、按仓库自己配置。很多服务提供 API Token（GitHub Fine-grained token、OpenRouter token、自建后端 X-API-Key），权限可控、可过期、可撤销，缺的只是一个管理界面和一套流程。

## 怎么用

三步，只填一次 token：

1. **登记信息** — 在「Muse_Token_Connect」Space 新建连接：名称、服务、目标地址、token 放置方式（Bearer / X-API-Key / 自定义头 / 查询参数）、权限说明。此步不填 token。
2. **填写 token 完成认证** — 点卡片认证按钮，跳转平台认证页填完整 token。token 密文存平台安全凭证库，Space 不存 token。
3. **Agent 验证** — Agent 用已存 token 实测调用目标服务，成功标记「已认证」并写执行记录；失败写明真实错误。

**验证标准（服务端强制）**：标记已认证必须三条全过——调用预设验证
端点（非网站首页）、响应为 JSON（首页 200 不算成功）、身份/权限与
登记一致，且证据写进记录说明，缺证据拒绝标记。证据不足降级
「已存储 · 待验证」，不让用户重填。流程图见英文 README，细则见
`PROJECT.md`。所有同步/标记/上报幂等，重复操作不产生重复
记录或待办。

之后聊天交代任务，Agent 直接用 token API 执行，结果同步 Space 执行记录。

## Space 功能

- 连接列表：搜索、按状态筛选，创建时间标识在标题右上侧
- 卡片三步进度：登记信息 → 填写 token 完成认证 → Agent 验证
- 预览（只读）、删除（确认弹窗 + 三处清理提示）、执行记录时间线
- 自动刷新：切回页面立即刷新，每 15 秒刷新，可手动刷新
- 黑白 shadcn 风格，弹窗背景模糊，文案精简
- 英文优先界面，支持 EN / 中文切换，选择会记住
- 多仓库快照：一个 token 覆盖多个仓库时每仓库一份独立文件清单快照，Repo files 弹窗顶部标签切换（只同步一个仓库时不显示切换器）
- 自动验证队列：待验证连接显示「等待 Agent 验证」与等待时长，验证通过自动关闭待办
- token 健康检查：healthy/invalid/unknown 与上次检查时间；失效降级暂停执行并提示更换
- 新增连接服务预设（GitHub / OpenRouter / Notion / Stripe / 自建 X-API-Key / 自定义），按平台差异含必需头、权限粒度提示、验证端点建议
- 测试清单与 CI：见 [TESTING.md](TESTING.md)

## 安全

- token 只进平台凭证库，调用时系统注入，Agent 与 Space 都看不到 token 值
- 不存 token、不展示指纹片段（凭证库不回传片段）
- 已认证锁定只读（名称、权限说明、备注可更新）；更换 token 回待认证重走流程
- 删除需三处清理：Space 记录、平台设置解除关联、服务方撤销 token
- 建议最小权限 token：限定范围、只给所需权限、设过期

## 已验证

GitHub（2026-12-25）：Fine-grained token 限定单个私有仓库，Bearer，`api.github.com`。三步跑通，Agent 实测账号与仓库调用成功，标记已认证，仓库快照同步预览。token 看不到其他仓库、无新建仓库权限。

## 部署

仓库含完整源码（`space/`）与字段级规格。把仓库交给你的 Muse Agent，按 [PROJECT.md](PROJECT.md) 第 8 节部署清单与 8.1 验收清单即可部署同款 Space。注意：`@hatch/space-sdk`、`lucide-react` 为 Muse 平台 `file:` 依赖，Muse 之外无法直接安装，详见 [space/README.md](space/README.md)。

## 常见问题

### token 存在哪里，Agent 能看到吗？

只存在平台安全凭证库里。Space 不存 token，Agent 也永远看不到 token 值：调用时由系统注入，且只用于已登记目标的获批请求。

### 轮换或更换 token 麻烦吗？

不麻烦。在连接卡片走更换流程，连接回到待认证状态；在平台认证页填一次新 token，Agent 会用真实 API 调用重新验证，通过后恢复执行。旧 token 记得在服务方撤销。健康检查发现 token 失效时，执行会暂停并在卡片提示更换。

### 不展示首尾指纹，怎么认哪条连接是哪把 key？

凭证库不回传 token 片段，所以 Space 不展示首尾指纹。靠连接名称、服务、目标地址和权限说明来辨认；建议每条连接起一个区分度高的名字（例如 `GitHub-仓库只读`），一眼就能认出。

## 说明

轻量模板 + 流程范例，不承诺长期维护，欢迎 fork。MIT 许可证，见 [LICENSE](LICENSE)。

## 官方连接

Space 含「官方连接」只读区：只展示已成功连接的官方连接，带「官方」标识。连接与断开在 Muse 设置操作，状态变化由 Agent 核实后同步。
