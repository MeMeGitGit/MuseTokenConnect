# Testing / 测试与 CI

## English

### What CI checks (`.github/workflows/ci.yml`)

The Space runs inside Muse, where the platform supplies `@hatch/space-sdk`
and `lucide-react` as `file:` dependencies (see `space/package.json`). Those
packages cannot be installed from npm outside Muse, so CI cannot run the
full platform build or typecheck. CI therefore checks everything that can be
verified honestly outside the platform, on every push and pull request:

1. **Syntax** — transpile `App.tsx`, `main.tsx`, `api.ts`, `actions.ts`,
   `schema.ts` with Bun's transpiler (the platform `macro` import attribute
   is stripped for this syntax-only pass; the real build resolves it).
2. **JSON validity** — `space/package.json`, `space/space.json`, tsconfigs,
   and the drizzle migration journal.
3. **Migrations** — `space/drizzle/*.sql` files match the journal entries
   exactly and in order; no `INSERT INTO` seed data in any migration
   (the open-source package ships with an empty database).
4. **Docs stay in sync** — every action exported from
   `space/server/src/actions.ts` is documented in `PROJECT.md`.
5. **Secret scan** — no token-shaped strings (GitHub/Stripe key patterns)
   anywhere in the repository.

Full build, typecheck, and runtime behavior are verified inside Muse when
the Space is built there. Do not claim CI proves more than the list above.

### Actions smoke-test checklist (run inside Muse)

Run against a throwaway/sandbox copy, never production data. Each step lists
the action, input sketch, and expected result.

**Registration & verification queue**

- [ ] `createConnection` (name/service/target/placement) → `{id}`; connection
      is `pending_registration`; a `verify_connection` op appears in
      `listPendingOps`; `listConnections` shows `pendingVerifySince` and the
      card reads "Waiting for Agent verification · waiting …"
- [ ] `setAuthLink` with a non-https or non-allowlisted URL → rejected;
      with an allowlisted platform URL → card shows the authenticate button;
      empty string clears the link
- [ ] `completeOp` success on the verify op before verification → rejected
      (must go through `markExecutable`)
- [ ] `markExecutable` → `registered`, `executable=true`, `authLink` cleared,
      health `healthy` with `lastCheckedAt`, verify op closed automatically,
      verify-success record in `listExecutionRecords`
- [ ] `updateConnectionStatus` to `invalid` → health `invalid`, back in the
      verification queue; to `registered` → rejected

**Health check**

- [ ] `reportTokenHealth` `invalid` on a verified connection → downgraded:
      `executable=false`, card shows token-invalid + replace prompt, back in
      the verification queue
- [ ] `reportTokenHealth` `healthy` after that → `executable=true` again,
      queue closed; on a never-verified connection it must not mark it
      executable (first verification still goes through `markExecutable`)

**Repo snapshots (multi-repo)**

- [ ] `saveRepoSnapshot` for repo A, then repo B on the same connection →
      `listRepoSnapshots` returns both, sorted by repo name; the Repo files
      dialog shows a tab switcher; each tab shows its own file list and sync
      time; an empty repo shows a single "This repository is empty" line
- [ ] `saveRepoSnapshot` again for repo A with new entries → same snapshot
      id (upsert), list still has exactly one entry per repo
- [ ] `saveRepoSnapshots` with two repos at once → both upserted
- [ ] With only one snapshot synced, no tab switcher is shown
- [ ] Snapshot sync refreshes health to `healthy` / `lastCheckedAt`

**Presets (UI)**

- [ ] New connection → each preset (GitHub / OpenRouter / Notion / Stripe /
      Self-hosted X-API-Key) fills service, target, placement, and required
      header note, and shows permission-granularity + suggested verification
      endpoint; editing a filled field switches back to Custom

**Locking, replacement, deletion**

- [ ] `updateConnection` on a verified connection → rejected;
      `updateRegisteredConnection` changes name/permissions/notes only and
      logs a record; rename propagates to records and snapshots
- [ ] `requestKeyReplacement` → back to `pending_registration`, health
      `unknown`, verification queue op regenerated
- [ ] `deleteConnection` → record gone, snapshots gone, a
      `delete_key_connection` follow-up op exists; `completeOp` closes it
- [ ] Official connections: `syncOfficialConnection` upserts by name,
      `listOfficialConnections` lists only synced ones,
      `removeOfficialConnection` removes by name
- [ ] Non-owner viewer calls are rejected by every action
- [ ] Scan responses and the repo: no token values, no fingerprints, no
      leftover auth link on verified connections, no personal data

## 中文

### CI 检查什么（`.github/workflows/ci.yml`）

Space 在 Muse 内运行，`@hatch/space-sdk` 与 `lucide-react` 是平台提供的
`file:` 依赖（见 `space/package.json`），在 Muse 之外无法从 npm 安装，
所以 CI 跑不了平台完整构建与类型检查。CI 在每次 push / PR 时只检查
平台外能诚实验证的部分：

1. **语法** — 用 Bun transpiler 转译 `App.tsx`、`main.tsx`、`api.ts`、
   `actions.ts`、`schema.ts`（仅语法层剥离平台 `macro` 导入属性，
   真实构建时由平台解析）。
2. **JSON 合法性** — `space/package.json`、`space/space.json`、tsconfig
   与 drizzle 迁移 journal。
3. **迁移** — `space/drizzle/*.sql` 与 journal 条目一一对应且顺序一致；
   任何迁移不含 `INSERT INTO` 种子数据（开源包空库交付）。
4. **文档同步** — `space/server/src/actions.ts` 导出的每个 action
   都在 `PROJECT.md` 有记录。
5. **密钥扫描** — 仓库内无 token 形态字符串（GitHub/Stripe key 模式）。

完整构建、类型检查与运行时行为在 Muse 内构建 Space 时验证。
不要声称 CI 证明了清单之外的东西。

### Actions 冒烟测试清单（在 Muse 内跑）

用一次性/沙箱副本跑，不要碰生产数据。每步含 action、入参轮廓与预期结果。

**登记与自动验证队列**

- [ ] `createConnection`（名称/服务/目标/放置方式）→ `{id}`；状态
      `pending_registration`；`listPendingOps` 出现 `verify_connection`
      待办；`listConnections` 带 `pendingVerifySince`，卡片显示
      「等待 Agent 验证 · 已等待 …」
- [ ] `setAuthLink` 传非 https 或非白名单域名 → 被拒绝；白名单平台链接
      → 卡片出现认证按钮；空字符串清除链接
- [ ] 验证前对验证待办 `completeOp` success → 被拒绝（须走
      `markExecutable`）
- [ ] `markExecutable` → `registered`、`executable=true`、认证链接清空、
      健康 `healthy` 且有 `lastCheckedAt`、验证待办自动关闭、
      `listExecutionRecords` 有 verify success 记录
- [ ] `updateConnectionStatus` 到 `invalid` → 健康 `invalid`、重进验证
      队列；到 `registered` → 被拒绝

**token 健康检查**

- [ ] 已认证连接 `reportTokenHealth` `invalid` → 降级：
      `executable=false`，卡片显示 token 已失效 + 更换提示，重进验证队列
- [ ] 随后 `reportTokenHealth` `healthy` → 恢复 `executable=true`、队列
      关闭；从未验证过的连接报 healthy 不得直接变可执行（首次验证仍走
      `markExecutable`）

**仓库快照（多仓库）**

- [ ] 同一连接先 `saveRepoSnapshot` 仓库 A 再仓库 B →
      `listRepoSnapshots` 返回两个、按仓库名排序；Repo files 弹窗顶部
      标签切换，每仓库独立文件列表与同步时间；空仓库只显示一行
      「仓库为空」
- [ ] 仓库 A 再次 `saveRepoSnapshot` 新清单 → 同一 snapshot id（upsert），
      列表每仓库仍只有一份
- [ ] `saveRepoSnapshots` 一次同步两个仓库 → 两份都 upsert
- [ ] 只同步一个仓库时不显示切换器
- [ ] 快照同步刷新健康为 `healthy` 与 `lastCheckedAt`

**服务预设（UI）**

- [ ] 新增连接逐个选预设（GitHub / OpenRouter / Notion / Stripe /
      自建 X-API-Key）→ 自动填服务、目标、放置方式与必需头说明，并展示
      权限粒度与验证端点建议；改任一已填字段后变回「自定义」

**锁定、更换、删除**

- [ ] 已认证连接 `updateConnection` → 被拒绝；
      `updateRegisteredConnection` 只改名称/权限说明/备注并记记录；
      改名同步到执行记录与快照
- [ ] `requestKeyReplacement` → 回 `pending_registration`、健康
      `unknown`、验证队列待办重新生成
- [ ] `deleteConnection` → 记录与快照删除，生成
      `delete_key_connection` 跟进待办；`completeOp` 关闭它
- [ ] 官方连接：`syncOfficialConnection` 按名称 upsert，
      `listOfficialConnections` 只列已同步的，
      `removeOfficialConnection` 按名称移除
- [ ] 非所有者访客调用任何 action 都被拒绝
- [ ] 扫描接口响应与仓库：无 token 值、无指纹、已认证连接无认证链接
      残留、无个人数据


**审核修正回归（幂等 / 并发 / 降级恢复）**

- [ ] 同名+服务+目标重复 `createConnection` → 返回同一 id，只有一条记录与一条验证待办
- [ ] 重复 `setAuthLink` 同一链接 → 不重复记执行记录
- [ ] `markExecutable` 同证据重复调用 → 只记一条验证成功记录；占位域名（example.com）或身份只有「与登记一致」→ 拒绝
- [ ] 未认证连接 `reportTokenHealth healthy` → 拒绝，提示走 `markExecutable`
- [ ] `markPendingVerification` 重复降级同说明 → 只记一条；认证链接被清，页面显示「已存储 · 待验证」无填写入口
- [ ] 健康 `invalid` 重复上报同说明 → 只记一条；随后 `healthy` 带证据 → 恢复可执行
- [ ] `completeOp` 关闭验证待办报失败且不给新状态 → 自动生成新验证待办，队列不丢
- [ ] `updateConnectionStatus invalid` 后同步新链接，再重复标 `invalid` → 新链接不被清掉
- [ ] 并发 `markExecutable` 与 `markPendingVerification` → 只有一个成功，另一个报并发更新重试
- [ ] `addExecutionRecord` 指向不存在的连接 → 拒绝；同 `executedAt` 完全相同记录重复上报 → 返回同一 id

**三智能体审核回归 / Audit regression**

- [ ] `markExecutable` 证据端点主机与登记 target 不一致（或只写路径）→ 拒绝；正确主机完整 URL → 通过
- [ ] 任一文本字段填入 token 形态（如 `ghp_` 前缀、JWT、`api_key=...`）→ 拒绝保存
- [ ] `reportTokenHealth unknown` → `executable=false` 且重进验证队列；`healthy` 带证据 → 恢复
- [ ] `updateConnectionStatus pending_delete` → 自动生成 `delete_key_connection` 跟进待办
- [ ] invalid 状态 `markExecutable` 不带 `confirmInvalidRecovery` → 拒绝；带 `true` 且证据合格 → 通过
- [ ] 并发重复入队/同步同一仓库快照 → 唯一索引兜底，各只有一行
