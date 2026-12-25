# Muse_Token_Connect — 项目说明 / Project Guide

Token 连接管理 Space：用户只填一次 token，密文存平台安全凭证库，
Space 只存元数据与执行记录，绝不接收、绝不保存完整 token 或其片段。

Token connection manager Space: the user enters a token once; the secret
lives in the platform credential vault. The Space stores metadata and an
execution log only — never the token value or any fragment of it.

## 流程 / Flow

1. **登记信息 Register** — 用户在 Space 填连接信息（不填 token），
   生成「待认证」记录并进入自动验证队列。
2. **填写 token 完成认证 Authenticate** — MM 经 `setAuthLink` 同步平台
   认证链接，用户在平台认证页填一次 token，密文直接进凭证库。
3. **MM 验证 Verify** — MM 用已存 token 按下方验证标准实测，
   通过后经 `markExecutable` 标记「已认证 · 可执行」；
   之后 MM 可随时直接执行，结果同步回 Space。

## 验证标准 / Verification Standard

**这是写死的成功判定，任何 Muse 都必须照此执行，不得凭感觉放宽。**
Space 本身没有能力验证 token，`markExecutable` 是 MM 实测后的标记动作，
系统信任 MM 的判断——所以判断标准必须明确，且证据必须留痕。
服务端已强制校验：`markExecutable` 与健康检查 `healthy` 的 `note`
缺验证证据会被拒绝标记。

**This is the fixed definition of success. Every Muse must follow it;
do not loosen it by feel.** The Space cannot verify a token itself —
`markExecutable` records MM's judgement after a live test, so the
standard must be explicit and the evidence must be on record. The server
enforces it: `markExecutable` and a `healthy` health report are rejected
when the `note` lacks verification evidence.

### 三条标准 / The three criteria

1. **调用预设/登记的验证端点，不是网站首页。**
   Call the preset/registered verification endpoint, not the website
   homepage. 例 / e.g. GitHub `GET /user`（或限定仓库
   `GET /repos/{owner}/{repo}`）、OpenRouter `GET /auth/key`、
   Notion `GET /users/me`（带 `Notion-Version` 头）、
   Stripe `GET /balance`、自建服务用登记时约定的健康检查端点。
2. **响应为 API 格式 JSON，不是 HTML 网页。**
   The response must be a JSON API response, not an HTML page.
   网站首页返回 200 只证明网站活着，**不算验证成功**。
   A homepage 200 only proves the website is up — it is **not** success.
3. **身份/权限与登记信息一致。**
   The returned identity/permissions must match the registration
   （账号、仓库范围、额度/模式等与登记的权限说明对得上）。

### 证据格式 / Evidence format

`markExecutable`（及 `reportTokenHealth` 报 `healthy`）的 `note` 必须
包含四项证据，缺一拒绝：

The `note` must carry all four evidence items, or the call is rejected:

```text
验证证据：端点 GET https://api.github.com/user；状态 200；格式 JSON；身份 <账号>，与登记一致
```

- 端点 endpoint：方法 + 路径或完整 URL，路径不能是 `/`（首页）；
- 状态 status：2xx 状态码；
- 格式 format：明确写 `JSON`；
- 身份/权限 identity/permissions：核对结果（账号/权限范围 + 与登记一致）。

英文标签 `endpoint / status / format / identity|permission` 同样接受。

### 证据不足怎么办 / When evidence is insufficient

token 已存储、但后端未开、验证端点不存在、或只能拿到网站首页 200 时，
**不得标已认证**，经 `markPendingVerification` 降级为
「已存储 · 待验证」（暂停可执行、`health=unknown`、重新进入验证队列），
页面明确提示无需重填 token。等服务可验证且三条标准全过，
再经 `markExecutable`（带证据）标记已认证。
此前误标已认证的，同样用 `markPendingVerification` 纠正。

If the token is stored but the backend is not up, the verification
endpoint does not exist, or only a homepage 200 is available, **do not
mark it verified**. Downgrade with `markPendingVerification`
("Stored · awaiting verification", execution paused, `health=unknown`,
back in the verification queue); the user must not be asked to re-enter
the token. Mark verified only once all three criteria pass, with
evidence. Use the same action to correct a mistaken verified mark.

### 其他判定 / Related rules

- token 确实无效（验证端点返回 401/403 等）：`updateConnectionStatus`
  标 `invalid`，同步新认证链接让用户重新填一次。
- 健康检查 `healthy` 与首次验证同一标准（证据必填）；
  证据不足报 `unknown`，不要报 `healthy`；`invalid` 自动降级暂停执行。
- 执行记录说明里只写证据与结果，绝不写 token 值或片段。

## 状态一览 / States

| 状态 State | 含义 Meaning | 下一步 Next |
|---|---|---|
| 待 MM 同步认证链接 Awaiting MM auth link | 已登记，链接未同步 | MM 同步链接 |
| 待填写 token 完成认证 Awaiting token | 链接已同步 | 用户填一次 token |
| 已存储 · 待验证 Stored · awaiting verification | token 已存，证据不足/后端未开 | MM 按标准实测 |
| 已认证 Verified | 三条标准全过，证据留痕 | MM 直接执行 |
| 验证未通过 / token 失效 Failed / invalid | token 无效 | 更换 token |
| 待删除 Pending delete | 删除跟进中 | 三处清干净 |

## 幂等与状态归一化 / Idempotency and state normalization

重复调用不会产生重复数据，重试/双发安全：

- 重复登记（名称+服务+目标相同且待认证）返回既有记录；
- 重复同步同一认证链接、同一仓库快照、同一官方连接只更新不新增；
- 重复 `markExecutable` / `markPendingVerification` /
  `reportTokenHealth` / `updateConnectionStatus`（同状态同说明）
  不重复记执行记录；`invalid` 后已同步的新链接不会被重复标记清掉；
- `addExecutionRecord` 带相同 `executedAt` 的完全相同记录去重，
  且 `connectionId` 必须指向存在的连接；
- 进入非已认证状态（待认证/验证未通过/待删除）统一归一化：
  暂停可执行、清认证链接；验证未通过视为需重新填 token；
  已存储待验证清认证链接，页面不再露出填写入口；
- 验证待办失败关闭但未给新状态时自动重新进入验证队列，
  不会出现无人跟进的无下一步状态；
- 并发同步以 `updatedAt` 乐观锁守卫：同时到达的状态变更只有一个
  写成功，另一个明确报错重试，不互相覆盖、不重复记记录；
- 健康 `healthy` 只适用于已认证连接，首次验证必须走
  `markExecutable`，不能借健康检查绕过。

All sync/mark/report actions are idempotent: retries and double-sends
never create duplicate records or queue items, and every transition out
of "verified" normalizes executable/link/health consistently.

## 给其他 Muse 的执行清单 / Checklist for other Muses

1. 读 `listPendingOps` 处理验证队列，不要等用户催。
2. 用已存 token 调预设验证端点（见登记信息与服务预设），
   核对 JSON 响应与身份/权限。
3. 三条全过 → `markExecutable`，`note` 按证据格式填写。
4. 证据不足 → `markPendingVerification` 并在 `note` 写清原因
   （如「后端未开，上传接口未验证；首页 200 不算成功」）。
5. token 无效 → 标 `invalid` + 同步新链接。
6. 定期健康检查：`healthy` 带证据，`invalid` 降级提醒更换。
