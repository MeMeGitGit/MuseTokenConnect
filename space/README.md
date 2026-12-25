# space/ — Muse_Token_Connect 源码

这是 Muse 平台 fullstack Space 的完整源码（React 客户端 + server actions + Drizzle 迁移），
与定版 Space 一致，仅做开源化处理：

- `package.json`：name `muse-token-connect`、version `1.0.0`、license `MIT`、去掉 `private` 与未用依赖 `recharts`
- `drizzle/0002_*.sql`：去掉个人种子数据，首次打开为空列表，登记自己的连接即可
- `space.json`：slug 改为通用名 `muse-token-connect`（部署时平台可能分配自己的 slug）
- 不含：`app.db`（运行数据）、构建产物 `dist/`、审计记录、平台内部文件、图标（平台托管）

## 平台依赖（重要）

`@hatch/space-sdk` 与 `lucide-react` 在 `package.json` 里是 `file:` 路径，
由 Muse 平台在构建 Space 时提供，Muse 之外无法从 npm 安装。
其余依赖均为 npm 固定版本。`bun.lock` 为参考快照，平台安装时会重新生成。

## 部署

把整个仓库（或本目录 + `../PROJECT.md`）交给你的 Muse Agent，
按 `../PROJECT.md` 第 8 节部署清单新建 fullstack Space 并放入本目录源码构建。
不要在 Muse 之外直接 `bun install` 本目录，平台 `file:` 依赖会失败，属预期行为。

## 安全

源码与迁移不含任何 token 值、指纹或认证链接。token 只进平台安全凭证库，
Space 只存元数据与执行记录，详见 `../PROJECT.md` 第 2、9 节。

## 验证标准与幂等

标记「已认证」必须三条全过且 `note` 写明验证证据（验证端点非首页、
JSON 响应、身份/权限与登记一致），缺证据服务端拒绝；证据不足降级
「已存储 · 待验证」，不让用户重填。所有同步/标记/上报动作幂等，
并发状态变更有乐观锁守卫。详见本目录 `PROJECT.md`「验证标准」与
「幂等与状态归一化」。
