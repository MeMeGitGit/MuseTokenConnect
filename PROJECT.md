# PROJECT.md — muse-token-connect

最终规格说明。供人类查看整体结构与流程逻辑，供 Agent 按此直接部署执行。不记录过程，只写最终情况。

## 1. 项目定义

muse-token-connect：在 Muse 里用 API Token 连接服务，替代 OAuth 全账号授权。

- 用户在「Muse_Token_Connect」Space 统一管理所有 token 连接：登记、认证、预览、删除、执行记录
- 只填一次 token，Agent 即可安全执行；token 值 Agent 与 Space 永远看不到
- 任意提供 API Token 的服务可加入：GitHub Fine-grained token、OpenRouter token、自建后端 X-API-Key 等

## 2. 核心概念

### 2.1 两种 secret

- **登录型 secret**（账号密码）：只能浏览器自动填充登录，无法注入 API 调用，Agent 不能执行
- **API 连接型 secret**：token 密文存平台安全凭证库，调用时系统注入请求头，Agent 看不到 token 值。本项目只用这一种

### 2.2 平台限制（决定架构）

- Space 没有 API 能写入平台凭证库，token 存储唯一入口是平台认证页（固定模板文案，不可改）
- Space 自存 token（即使加密）等于自建保险库，密钥与密文同系统，禁止
- 凭证库不回传 token 任何片段，不展示指纹
- 分工：Space 管元数据与状态，凭证库管 token 密文，Agent 管验证与执行

## 3. 整体结构

```
┌─────────────────────────────┐
│  用户                        │
│  登记信息 / 填一次 token / 预览删除 │
└──────┬──────────────┬───────┘
       │              │ 跳转填 token
       ▼              ▼
┌──────────────┐  ┌──────────────────┐
│ Muse_Token_Connect │  │ 平台安全凭证库     │
│ Space（WebUI）│  │ token 密文存储       │
│ 元数据/状态/记录│  │ 调用时注入请求头    │
└──────┬───────┘  └────────┬─────────┘
       │ actions 同步       │ 注入
       ▼                   ▼
┌──────────────────────────────────┐
│ Agent                             │
│ 生成认证链接 / 实测验证 / 执行任务   │
│ 写执行记录 / 同步仓库快照            │
└──────────────┬───────────────────┘
               │ HTTPS + token 请求头
               ▼
┌──────────────────────────────────┐
│ 目标服务 API                      │
│ 如 api.github.com / 自建后端       │
└──────────────────────────────────┘
```

### 3.1 Space（Muse_Token_Connect，fullstack）

职责：登记、展示、预览、删除、执行记录。不存 token。

页面结构：

- 顶部：标题 + 计数（共 N 条 / 已认证 N 条）+ 刷新按钮 + 新建按钮
- 工具栏一行：状态筛选（全部 / 待认证 / 已认证 / 验证未通过 / 待删除）在左，搜索框占右侧剩余区域，清除 × 在搜索框内右侧垂直居中
- 连接卡片，每张包含：
  - 标题行：名称（左，可截断）+ 创建时间小标识（右上侧，时钟图标 + `2026/12/25 15:51`，不单独成行）
  - 状态徽标：「已认证」/「待认证」
  - 三步进度：登记信息 → 填写 token 完成认证 → Agent 验证，紧凑横向成组、间隔近，完成步打勾、当前步高亮
  - 元数据：服务、目标地址、token 放置方式、权限说明
  - 操作：预览、删除；待认证显示「填写 token 完成认证」按钮；GitHub 类显示「查看仓库文件」
- 预览弹窗（只读）：完整元数据、三步进度、验证时间、执行记录、仓库快照；已认证锁定不可编辑
- 删除弹窗：确认 + 三处清理提示（Space 记录 / Muse 设置解除自定义连接器关联 / 服务方撤销 token）
- 新建弹窗：服务预设（GitHub / OpenRouter / Notion / Stripe / 自建 X-API-Key / 自定义，按平台差异含必需头、权限粒度提示、验证端点建议，选中自动填充且可改）+ 登记信息表单，不填 token
- 卡片状态行：待验证显示「等待 Agent 验证 · 已等待 X」；token 健康显示健康/失效（失效降级暂停执行并提示更换）与检查时间
- 执行记录时间线：时间、动作、结果、说明；提示句末不加句号

交互与设计：

- 自动刷新：切回页面立即刷新；打开时每 15 秒刷新；手动刷新按钮；弹窗打开或输入中暂停
- 所有弹窗遮罩统一背景模糊（backdrop blur + 半透明暗色）
- toast 固定视口顶部水平居中，图标文字居中对齐
- 输入框 focus：细边框渐变主色 + 低透明度柔和外发光、平滑过渡、搜索图标随 focus 变色、无生硬 outline
- 黑白 shadcn 风格：简约、现代、高级、舒服；大圆角；悬停淡淡色差、无阴影；适中左右边距；不超出屏高时不上下滚动
- 文案精简，只留必要信息

### 3.2 平台安全凭证库

token 密文存储与调用注入。用户在平台认证页填 token 一次；Agent 调用时系统注入。认证链接由 Agent 生成并同步到 Space 卡片，域名白名单校验（仅平台认证域名）。

### 3.3 Agent

- 登记后生成认证链接，同步到卡片
- 用户填 token 后实测调用验证（只读接口优先），成功标记已认证并写记录，失败写真实错误
- 后续任务直接用 token API 执行（不用浏览器登录），重要执行写记录，GitHub 类同步仓库快照
- 处理页面 pending_ops：自动验证队列（连接进入待验证自动生成 `verify_connection` 待办）与删除三处清理跟进，处理后回写；健康检查结果经 `reportTokenHealth` 同步

### 3.4 目标服务

任意 API Token 服务。放置方式四种：Bearer / X-API-Key / 自定义请求头 / 查询参数。token 权限由用户在服务方配置，本项目不放大权限。

## 4. 状态机与流程逻辑

```
新建登记 ──► pending_registration
                │ Agent 同步认证链接
                ▼
             pending_registration + auth_link（卡片显示认证按钮）
                │ 用户跳转认证页填 token（只填一次）
                │ Agent 实测验证
          ┌─────┴─────┐
        成功          失败
          ▼            ▼
  registered+executable   invalid（验证未通过）+ 记录真实错误 + 同步新链接
       （已认证，锁定只读）
          │ 更换 token ──► 回 pending_registration
          │ 删除 ──► 删记录 + pending_op 三处清理提示
```

### 4.1 新建

用户选服务预设（或自定义）填登记信息保存（不填 token）→ 连接进入自动验证队列（生成 `verify_connection` pending_op，卡片显示「等待 Agent 验证」与等待时长）→ Agent 按服务、目标、放置方式生成认证链接同步卡片 → 三步进度停第二步。

### 4.2 认证（只填一次）

用户点认证按钮跳转平台认证页填完整 token → 密文进凭证库 → 切回 Space 自动刷新 → Agent 从验证队列取待办实测验证 → 成功标记「已认证」、三步全打勾、写执行记录并自动关闭验证待办；失败标验证未通过、记录真实错误并同步新链接（如 401、权限不足），修正后重试。

### 4.3 执行

用户聊天交代任务 → Agent 用已存 token 直接调用目标 API → 结果写执行记录，GitHub 类同步仓库快照（一个 token 覆盖多个仓库时每仓库一份独立快照，弹窗顶部标签切换；同步几个展示几个，单个不显示切换器）→ 用户在 Space 查看，页面自动刷新。Agent 定期或执行时健康检查，`reportTokenHealth` 同步 healthy/invalid/unknown 与检查时间；invalid 降级暂停可执行、提示更换并重新进入验证队列。

### 4.4 预览

只读弹窗：元数据、三步进度、验证时间、执行记录、仓库快照。已认证锁定（名称、权限说明、备注可更新），防误改导致状态与凭证不一致。

### 4.5 删除

确认弹窗提示三处清理 → 删 Space 记录 → 生成 pending_op，Agent 处理关联清理并回写 → 服务方 token 撤销由用户手动，Agent 不代撤销、不声称已撤销。

### 4.6 更换 token

已认证点更换 → 回 pending_registration → Agent 生成新认证链接 → 用户填新 token → 重新验证。旧 token 建议服务方撤销。

## 5. 数据模型（字段级规格）

与 `space/server/src/schema.ts` 一一对应。时间字段均为 integer 毫秒时间戳（`timestamp_ms`），接口层转 ISO 字符串。所有表不存 token 值、不存指纹片段。

### 5.1 connections（token 连接元数据）

| 字段 | 类型 | 约束/默认 | 说明 |
|---|---|---|---|
| `id` | integer | PK 自增 | |
| `name` | text | NOT NULL | 展示名称，如 `My_GitHub`；已认证可经「更新」修改 |
| `service` | text | NOT NULL | 服务名，如 `GitHub` |
| `target` | text | NOT NULL | 目标地址 host 或 URL，如 `api.github.com` |
| `placement` | text 枚举 | NOT NULL | `bearer` / `x_api_key` / `custom_header` / `query_param` |
| `placement_detail` | text | NOT NULL，默认 `''` | 放置细节：`custom_header` 时为头名，`query_param` 时为参数名 |
| `key_prefix` / `key_suffix` | text | NOT NULL，默认 `''` | 历史遗留列，指纹功能已删除、值已清空，不再读写 |
| `permission_note` | text | NOT NULL，默认 `''` | 权限说明（范围、过期等）；已认证可更新 |
| `project` | text | NOT NULL，默认 `''` | 内部字段，UI 不展示；GitHub 类可存 `owner/repo` 作快照默认选中仓库（入口只看已认证 GitHub，展示仓库由已同步快照决定） |
| `status` | text 枚举 | NOT NULL，默认 `pending_registration` | `pending_registration` 待认证 / `registered` 已认证 / `invalid` 验证未通过 / `pending_delete` 待删除 |
| `note` | text | NOT NULL，默认 `''` | 备注；已认证可更新 |
| `auth_link` | text | NOT NULL，默认 `''` | 平台认证链接，域名白名单校验；验证成功后清空 |
| `executable` | integer 0/1 | NOT NULL，默认 0 | Agent 实测验证成功后置 1，正常只经 `markExecutable` |
| `executable_at` | integer | 可空 | 首次验证成功时间 |
| `health_status` | text 枚举 | NOT NULL，默认 `unknown` | `healthy` / `invalid` / `unknown`；invalid 降级暂停可执行并提示更换 |
| `last_checked_at` | integer | 可空 | 最近一次健康检查/实测时间 |
| `created_at` / `updated_at` | integer | NOT NULL，默认当前时间 | |

状态判定（UI 文案）：`health_status=invalid` 显示「token 已失效 · 请更换」；`executable=1` 显示「已认证」；`pending_delete` 显示「待删除」；`invalid` 显示「验证未通过 · 待重新认证」；有 `auth_link` 显示「待填写 token 完成认证」；否则「待 Agent 同步认证链接」。绝不出现无下一步的状态。

### 5.2 pending_ops（待 Agent 执行队列）

| 字段 | 类型 | 约束/默认 | 说明 |
|---|---|---|---|
| `id` | integer | PK 自增 | |
| `type` | text 枚举 | NOT NULL | `verify_connection`（自动验证队列，连接进入待验证生成、验证通过自动关闭）/ `delete_key_connection`（删除后三处清理跟进）/ `create_key_connection`（历史登记待办，新流程不再生成） |
| `connection_id` | integer | 可空 | 删除类为 null（记录已删，信息在 payload） |
| `payload` | text | NOT NULL，默认 `'{}'` | JSON，如 `{connectionName, service, target, task}` |
| `status` | text 枚举 | NOT NULL，默认 `pending` | `pending` / `done` / `failed` |
| `result_note` | text | NOT NULL，默认 `''` | Agent 回写说明 |
| `created_at` / `completed_at` | integer | NOT NULL / 可空 | |

### 5.3 execution_records（执行记录时间线）

| 字段 | 类型 | 约束/默认 | 说明 |
|---|---|---|---|
| `id` | integer | PK 自增 | |
| `connection_id` | integer | 可空 | 连接删除后记录保留 |
| `connection_name` | text | NOT NULL | 冗余存名称，改名时同步更新 |
| `op_type` | text 枚举 | NOT NULL | `registration` 登记 / `verify` 验证调用 / `business` 业务调用 / `rotate` 更换 / `revoke` 撤销 / `delete` 删除 |
| `result` | text 枚举 | NOT NULL | `success` / `failed` / `pending` |
| `note` | text | NOT NULL，默认 `''` | 真实结果或真实错误，不编造 |
| `created_at` | integer | NOT NULL，默认当前时间 | |

### 5.4 official_connections（官方连接只读区）

| 字段 | 类型 | 约束/默认 | 说明 |
|---|---|---|---|
| `id` | integer | PK 自增 | |
| `name` | text | NOT NULL，UNIQUE | 官方服务名，按名称 upsert |
| `account` | text | NOT NULL，默认 `''` | 账号标识（无则空） |
| `description` | text | NOT NULL，默认 `''` | 一句说明 |
| `connected_date` | text | NOT NULL，默认 `''` | `YYYY-MM-DD`，未知留空不编造 |
| `created_at` / `updated_at` | integer | NOT NULL，默认当前时间 | |

只加入已成功连接的官方服务；Space 内不可编辑/删除。

### 5.5 repo_snapshots（仓库文件清单快照）

| 字段 | 类型 | 约束/默认 | 说明 |
|---|---|---|---|
| `id` | integer | PK 自增 | |
| `connection_id` | integer | NOT NULL | |
| `connection_name` | text | NOT NULL，默认 `''` | 改名同步更新 |
| `repo` | text | NOT NULL | `owner/repo` |
| `default_branch` | text | NOT NULL，默认 `''` | |
| `file_count` | integer | NOT NULL，默认 0 | `entries` 中 `type=blob` 的数量 |
| `truncated` | integer 0/1 | NOT NULL，默认 0 | 清单过长被截断时置 1 |
| `files_json` | text | NOT NULL，默认 `'[]'` | JSON 数组 `[{path, type: "blob"\|"tree", size: number\|null}]`，上限 5000 条 |
| `created_at` | integer | NOT NULL，默认当前时间 | |

只含文件清单，不含 token；按连接+仓库 upsert，一个 token 多仓库各一份独立快照；同步几个展示几个，多个时弹窗顶部标签切换、单个不显示切换器；0 文件时只显示一行「仓库为空」。`created_at` 为最近一次同步时间，upsert 时刷新。


## 6. 后端 Actions（入参 / 出参规格）

实际发布的 24 个 actions，与 `space/server/src/actions.ts` 一一对应。字符串入参均 `trim` 后校验长度；未标注「必填」的字段有默认值。权限：全部 action 先过所有者校验——页面访客/协作者（非所有者）一律拒绝，所有者本人与 Agent 内部通道（无 viewer）放行（信任边界见第 9 节）。所有文本入参经密钥形态扫描，疑似完整 token/密钥一律拒绝保存。

连接对象（`Connection`）出参字段：`id, name, service, target, placement, placementDetail, permissionNote, project, status, note, authLink, executable(boolean), executableAt(ISO|null), healthStatus, lastCheckedAt(ISO|null), pendingVerifySince(ISO|null，验证队列等待起点), createdAt(ISO), updatedAt(ISO)`。不含 token 值或片段。

| Action | 入参 | 出参 | 关键规则 |
|---|---|---|---|
| `listConnections` | `{}` | `{connections: Connection[], pendingOpCount}` | 按 id 倒序；`pendingOpCount` 为待处理 pending_ops 数 |
| `createConnection` | `name`(必填,≤80), `service`(必填,≤60), `target`(必填,≤200), `placement`(枚举), `placementDetail`(≤80), `permissionNote`(≤500), `project`(≤120), `note`(≤500) | `{id}` | 登记信息不填 token；状态 `pending_registration`；生成验证队列待办；记一条登记 pending 记录 |
| `updateConnection` | `id, name, service, target, placement, placementDetail, permissionNote, project, note`（长度同上） | `{ok}` | 仅待认证/验证未通过可改；`registered`、`pending_delete` 拒绝 |
| `syncConnectionInfo` | `id, name?, project?(≤200), note?, permissionNote?, replaceKeyWording=false, closeHistoricalCreateOps=false, recordNote?` | `{ok}` | Agent 同步展示信息，已认证也可用；改名同步执行记录与快照；记一条 business 记录 |
| `updateRegisteredConnection` | `id, name`(必填,≤80), `permissionNote`(≤500), `note`(≤500) | `{ok}` | 仅 `registered`；只改名称/权限说明/备注；无变化不记记录；改名同步记录与快照 |
| `deleteConnection` | `id` | `{ok, opId}` | 删连接及其 pending_ops、快照；生成 `delete_key_connection` 待办（payload 含名称/服务/目标/三处清理任务）；记删除 pending 记录 |
| `setAuthLink` | `id, authLink`(≤2000，默认 `''`) | `{ok}` | 非空时须 https 且域名在白名单（见 6.1）；`pending_delete`、已可执行时拒绝；空字符串清除；设置时记登记 pending 记录 |
| `markExecutable` | `id, note?`(≤1000), `confirmInvalidRecovery=false` | `{ok}` | Agent 实测成功后调用；note 须含验证证据（完整 URL 端点且主机与登记 target 一致/2xx/JSON/身份核对），缺证据拒绝；验证未通过/token 失效状态须 `confirmInvalidRecovery=true`；`pending_delete` 拒绝；置 `registered`+`executable=1`、清空 `authLink`、健康置 healthy 并关闭验证队列待办；记 verify success 记录 |
| `markPendingVerification` | `id, tokenStored=true, note?`(≤1000) | `{ok}` | token 已存储但证据不足（后端未开等）降级待验证：暂停可执行、健康 unknown、清认证链接、重进验证队列，不让用户重填；`pending_delete` 拒绝 |
| `requestKeyReplacement` | `id` | `{ok}` | 仅 `registered`；重置 `pending_registration`、清可执行标记与认证链接、健康置 unknown、重新进入验证队列；记 rotate pending 记录。内部名保留 Key 兼容旧数据，UI 文案为「更换 token」 |
| `saveRepoSnapshot` | `connectionId, repo`(必填,≤200), `defaultBranch, truncated=false, entries`(≤5000 条 `{path,type,size}`), `note?` | `{ok, snapshotId}` | 仅 `registered` 且可执行；按连接+仓库 upsert（多仓库互不覆盖）；`fileCount` 按 blob 计；刷新健康状态；记 business 记录 |
| `saveRepoSnapshots` | `connectionId, snapshots`(1–50 份，同上字段) | `{ok, count, snapshotIds}` | 一次同步多个仓库快照，各自 upsert |
| `listRepoSnapshots` | `connectionId` | `{snapshots: Snapshot[]}` | 每仓库最新一份，按仓库名排序；同步几个返回几个 |
| `getRepoSnapshot` | `connectionId?` | `{snapshot: Snapshot\|null}` | 最新一份；Snapshot 含 `entries` 数组 |
| `listOfficialConnections` | `{}` | `{connections: Official[]}` | 按 id 正序；Official 为 `id,name,account,description,connectedDate,updatedAt` |
| `syncOfficialConnection` | `name`(必填,≤80), `account`(≤120), `description`(≤300), `connectedDate`(`YYYY-MM-DD` 或空) | `{ok, id}` | 按 `name` upsert；只同步已成功连接的 |
| `syncOfficialConnections` | `connections`(1–50 条，同上) | `{ok, count}` | 批量 upsert |
| `removeOfficialConnection` | `name` | `{ok}` | 官方连接断开后按名称移除 |
| `listExecutionRecords` | `limit`(1–200，默认 100) | `{records: Record[]}` | 按 id 倒序；Record 为 `id,connectionId,connectionName,opType,result,note,createdAt` |
| `listPendingOps` | `{}` | `{ops: Op[]}` | 仅 `pending`，按 id 正序；含验证队列与删除跟进；Op 为 `id,type,connectionId,payload,status,createdAt` |
| `completeOp` | `opId, result(success\|failed), note?, connectionStatus?` | `{ok}` | 已处理拒绝重复；`connectionStatus=registered` 拒绝（已认证只经 `markExecutable`）；验证待办 success 且未标记可执行时拒绝（走 `markExecutable` 自动关闭）；删除待办成功且未传状态时删连接行；记一条记录 |
| `addExecutionRecord` | `connectionId`(可空), `connectionName`(必填,≤120), `opType, result, note?, executedAt?`(ISO datetime) | `{id}` | Agent 同步执行结果到时间线 |
| `reportTokenHealth` | `id, health(healthy\|invalid\|unknown), note?`(≤1000) | `{ok}` | 健康检查同步；invalid 与 unknown 都降级暂停可执行+重进验证队列；healthy 须带验证证据（同 markExecutable 标准）且此前验证过才恢复可执行；记 verify 记录 |
| `updateConnectionStatus` | `id, status, note?` | `{ok}` | Agent 专用，UI 不暴露；`registered` 拒绝；离开已认证清可执行标记与认证链接；`invalid` 健康置 invalid、其余待验证状态重进验证队列；`pending_delete` 自动生成删除跟进待办；`invalid` 记 revoke、其余记 registration |

状态机收口：进入「已认证」（`registered` + `executable=1`）只有 `markExecutable` 一条路；`completeOp`、`updateConnectionStatus` 传 `registered` 均被服务端拒绝。

### 6.1 认证链接生成（Agent 操作细节）

Space 不能写平台凭证库，认证链接由 Agent 生成、经 `setAuthLink` 同步，步骤固定：

1. **登记后生成**：用户在 Space 登记连接（名称/服务/目标/放置方式）后，Agent 用平台的自定义连接器（API-key 型）登记流程生成认证链接。登记参数与连接元数据对应：认证方式为 API key；放置方式映射——`bearer` → `Authorization: Bearer <token>` 头，`x_api_key` → `X-API-Key` 头，`custom_header` → `placementDetail` 指定的头名，`query_param` → `placementDetail` 指定的参数名；允许调用的 host 为 `target` 的 host（如 `api.github.com`）；连接器名称建议与连接 `name` 一致，便于在平台设置里辨认。
2. **同步进 Space**：Agent 调 `setAuthLink({id, authLink})`。服务端校验：必须是 https，域名只能是 `agent.meta.ai`、`muse.ai` 或其子域名（防仿冒收 token 页面）；校验通过后卡片出现「填写 token 完成认证」主按钮。链接有时效/一次性以平台为准，过期或填错时重新生成并再次 `setAuthLink` 覆盖，不要把链接转发到聊天之外。
3. **用户填一次**：用户点按钮在平台认证页填完整 token，密文直接进平台安全凭证库并绑定该连接器，不经过 Space 代码与数据库。切回 Space 自动刷新（切回立即 + 每 15 秒）。
4. **Agent 实测验证**：Agent 用已存凭证调用目标服务的只读端点验证（如 GitHub `GET /user`、`GET /repos/{owner}/{repo}`）。成功调 `markExecutable({id, note})`，note 写真实结果（账号、仓库、权限范围），服务端清空认证链接；失败调 `updateConnectionStatus({id, status:"invalid", note})` 写真实错误（如 401、权限不足），再生成新链接 `setAuthLink` 让用户重新填一次。不假装成功。
5. **更换 token**：用户点「更换 token」（`requestKeyReplacement`）回到待认证，重复第 1–4 步生成新链接；旧 token 建议用户去服务方撤销。
6. **删除**：`deleteConnection` 只删 Space 记录并生成待办；Agent 跟进确认用户已在平台设置解除连接器关联、已去服务方撤销 token，三处清干净才彻底失效，`completeOp` 回写。不声称已代撤销。


## 7. 已验证案例

GitHub（2026-12-25）：Fine-grained token 限定单个私有仓库，Bearer，`api.github.com`。登记 → 认证只填一次 → Agent 实测 `GET /user` 与 `GET /repos/{owner}/{repo}` 成功 → 标记已认证，执行记录与仓库快照同步。token 在目标仓库可读写，看不到其他仓库、无新建仓库权限。

待认证占位案例：自建后端 X-API-Key 连接，API 未开放时只登记、不提前调用。

## 8. Agent 部署执行清单

1. 新建 fullstack Space，把仓库 `space/` 源码原样放入（client/server/drizzle/space.json/tsconfig/package.json/bunfig.toml；`package.json` 中平台 `file:` 依赖为通用占位路径，平台部署时替换并生成 bun.lock）。平台 `file:` 依赖（`@hatch/space-sdk`、`lucide-react`）由平台提供，见 `space/README.md`；不要在 Muse 之外 `bun install`。
2. 迁移无种子数据，首次打开为空列表属正常；不要造假连接、不要假装已认证。官方连接区只同步真实已连接的官方服务。
3. 按第 4、6.1 节走三步流程：登记（可先选服务预设）→ Agent 生成认证链接 `setAuthLink` 同步 → 用户填一次 token → Agent 从验证队列实测验证 `markExecutable`。执行用 token API 直连，重要执行写记录，GitHub 类同步仓库快照（多仓库逐个或批量同步），健康检查经 `reportTokenHealth` 同步。测试与 CI 见 `TESTING.md`。
4. 删除走确认 + 三处清理 + pending_op 回写；更换 token 回待认证重走流程。
5. 逐项跑第 8.1 节验收清单，全过才算部署完成。

### 8.1 验收清单（可执行检查项）

部署与页面：

- [ ] Space 构建成功、无报错，首次打开连接列表为空（无种子数据）
- [ ] 手机与桌面宽度无横向溢出；顶部计数、刷新、新增按钮可用
- [ ] 搜索、状态筛选（全部/待认证/已认证/验证未通过/待删除）结果正确
- [ ] 自动刷新：切回页面立即刷新、每 15 秒刷新、手动刷新有顶部居中 toast；弹窗打开或输入中不打断
- [ ] 弹窗遮罩背景模糊；输入框 focus 为细边框渐变 + 柔和外发光

三步流程与状态机：

- [ ] 新增连接只填信息保存成功，卡片显示待认证下一步，三步进度停第二步，执行记录有登记 pending
- [ ] 必填项（名称/服务/目标地址）为空时有明确提示，不静默失败
- [ ] `setAuthLink` 传非 https 或非白名单域名被服务端拒绝；白名单链接同步后卡片出现「填写 token 完成认证」按钮；传空字符串可清除
- [ ] 用户填 token 后 Agent 实测成功：状态变「已认证」、三步全打勾、认证链接已清空、执行记录有 verify success 且 note 为真实结果
- [ ] 验证失败（如 token 错误）：状态「验证未通过」、记录写真实错误、同步新链接可重新填，不假装成功
- [ ] `completeOp` / `updateConnectionStatus` 传 `registered` 被拒绝，已认证只经 `markExecutable`

锁定、更新与更换：

- [ ] 已认证连接无「编辑信息」入口，直调 `updateConnection` 被拒绝
- [ ] 「更新」只能改名称/权限说明/备注，改名同步到执行记录与仓库快照，并记一条记录
- [ ] 「更换 token」确认后回待认证、可执行标记清除，重新走认证后恢复

执行与快照：

- [ ] 已认证 GitHub 连接有「查看仓库文件」，未认证或非 GitHub 无此入口
- [ ] 快照同步后可预览文件清单；多仓库顶部标签切换、单仓库无切换器；仓库 0 文件时只显示一行「仓库为空」
- [ ] 新增连接选预设自动填充 target/placement/必需头并展示权限粒度与验证端点建议，改字段后变自定义
- [ ] 登记后生成验证队列待办，卡片显示「等待 Agent 验证」与等待时长；验证通过自动关闭待办
- [ ] `reportTokenHealth` invalid/unknown 后降级暂停执行，healthy（带证据）后恢复；证据端点主机与 target 不一致被拒绝；文本字段填入 token 形态被拒绝

官方连接区：

- [ ] `syncOfficialConnection` 后展示带「官方」+「已连接」标识的只读卡片，无编辑/删除入口
- [ ] 未成功连接的官方服务不展示；`removeOfficialConnection` 后卡片消失

删除与安全：

- [ ] 删除确认弹窗提示三处清理；删除后生成 pending_op，Agent 处理后 `completeOp` 回写；不声称已撤销服务方 token
- [ ] 页面、接口响应、仓库全包扫描：无 token 值、无指纹片段、已认证连接无认证链接残留
- [ ] 非所有者访客不可见或不可写（服务端所有者校验生效）


## 9. 安全红线与信任边界

- token 不进 Space 数据库、代码、文件、聊天、日志；不展示指纹
- 所有文本入参经密钥形态扫描（已知 token 前缀、JWT、私钥头、
  Bearer 长串、key/token/secret/password 赋值、超长混合串），
  疑似完整 token 一律拒绝保存
- 不自建 token 存储
- 不用浏览器登录代替 token API；不弹 OAuth Connect 替代 token 流程
- 验证失败如实报告；删除不声称已撤销服务方 token
- 认证链接只接受平台域名白名单（https）
- **viewer 缺席的信任边界**：页面调用带已验证 viewer 时，非所有者
  （协作者/访客）一律拒绝；无 viewer 的调用被视为所有者本人
  Muse 的 Agent 通道（聊天/任务回调）并放行。Space 本身不是
  多租户鉴权边界——能以无 viewer 方式调用 actions 的通道等同
  所有者权限，不要把该通道分享给不受信任的人；协作者只给查看
  权限，不要指望 Space 内部再做细粒度隔离
- 验证证据校验格式与端点主机/target 一致性，实测本身由 Agent
  执行，证据真实性靠 Agent 按标准执行并留痕

## 10. 开源说明

- 项目名 muse-token-connect，轻量模板 + 流程范例，不承诺长期维护，MIT 许可证（仓库含 LICENSE 文件）
- 受众为 Muse 用户；平台原生实现同类功能后本项目即完成使命
- 推送需目标仓库 token 走三步认证后由 Agent 执行

## 11. 官方连接区（最终规格补充）

- Space 含「官方连接」只读区，与 token 连接区分开展示，卡片带「官方」+「已连接」标识、虚线边框
- 只加入已成功连接的官方连接，未连接不加入、不造假；当前案例：Muse Mail、OpenTable（实测 connected）
- 只读：不可编辑删除；连接、断开、改权限在 Muse 设置操作，Space 无管理接口
- 状态变化由 Agent 核实后同步进 / 移除；用户聊天里要求连接官方服务时 Agent 走官方流程，连成功后同步


## 12. 仓库结构（上传清单）

```
muse-token-connect/
├── README.md        对外说明：为什么、怎么用、功能、安全、已验证案例、截图
├── PROJECT.md       最终规格：结构、流程、字段级数据模型、actions 入参出参、认证链接生成、部署与验收清单
├── CHANGELOG.md     版本记录
├── CONTRIBUTING.md  贡献说明
├── SECURITY.md      安全说明
├── LICENSE          MIT
├── .gitignore       排除 .env、token、secret、app.db、构建产物等
├── docs/
│   ├── screenshot.png   英文界面截图（顶部区域裁切，连接卡片含个人数据未展示）
│   └── screenshot.zh-CN.png   中文界面截图（同上）
└── space/           Muse_Token_Connect 完整源码
    ├── README.md        源码说明：平台依赖与部署方式
    ├── package.json     name muse-token-connect / version 1.0.0 / license MIT
    ├── space.json       Space 元数据（slug 为通用名，部署时平台可分配自己的）
    ├── bunfig.toml / tsconfig.base.json
    ├── client/          React 客户端（index.html、build.mjs、tsconfig、src/）
    ├── server/          actions.ts（24 个 actions）+ schema.ts（5 张表）
    └── drizzle/         0001–0010 迁移 + meta/_journal.json（无种子数据）
```

说明：`space/` 为完整源码，连接数据只存在运行数据库中，不进仓库。`@hatch/space-sdk`、`lucide-react` 为平台 `file:` 依赖，Muse 之外无法直接安装，部署方式见 `space/README.md` 与第 8 节。仓库不含 token 值、指纹片段或认证链接。
