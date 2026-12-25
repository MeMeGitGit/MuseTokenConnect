import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// Token 连接的元数据。绝不保存完整 token 值或其片段。
export const connections = sqliteTable("connections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  service: text("service").notNull(),
  target: text("target").notNull(),
  placement: text("placement", {
    enum: ["bearer", "x_api_key", "custom_header", "query_param"],
  }).notNull(),
  placementDetail: text("placement_detail").notNull().default(""),
  // 历史遗留列：指纹功能已删除，值已由迁移清空，不再读写。
  keyPrefix: text("key_prefix").notNull().default(""),
  keySuffix: text("key_suffix").notNull().default(""),
  permissionNote: text("permission_note").notNull().default(""),
  project: text("project").notNull().default(""),
  status: text("status", {
    enum: ["pending_registration", "registered", "invalid", "pending_delete"],
  })
    .notNull()
    .default("pending_registration"),
  note: text("note").notNull().default(""),
  // 认证存储链接：由 Agent 通过 setAuthLink 同步进 Space，用户在页面流程内打开它
  // 填 token 完成认证存储（token 密文存平台安全凭证库，绝不存本数据库）。
  // 完成并实测后由 markExecutable 清空。
  authLink: text("auth_link").notNull().default(""),
  // token 是否已填入并存入平台安全凭证库（只记布尔，不含 token 值）。
  // 已存储但验证证据不足（如后端未开、只拿到网站首页 200）时为 1 且
  // executable=0，页面显示「已存储 · 待验证」，不误导用户重填。
  tokenStored: integer("token_stored").notNull().default(0),
  // 是否已可由 Agent 直接执行：Agent 按验证成功标准实测通过后才标记
  // （验证端点 + JSON 响应 + 身份/权限核对，证据写入执行记录）。
  executable: integer("executable").notNull().default(0),
  executableAt: integer("executable_at", { mode: "timestamp_ms" }),
  // token 健康状态：Agent 实测/健康检查后经 reportTokenHealth 同步；
  // invalid 时降级（暂停可执行）并提示更换，unknown 表示尚未检查。
  healthStatus: text("health_status", {
    enum: ["healthy", "invalid", "unknown"],
  })
    .notNull()
    .default("unknown"),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 待 Agent 执行操作：自动验证队列（verify_connection，连接进入待验证时生成、
// 验证通过自动关闭）、删除跟进（delete_key_connection）；
// create_key_connection 为历史遗留类型，新流程不再生成。
export const pendingOps = sqliteTable("pending_ops", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  type: text("type", {
    enum: ["create_key_connection", "delete_key_connection", "verify_connection"],
  }).notNull(),
  connectionId: integer("connection_id"),
  payload: text("payload").notNull().default("{}"),
  status: text("status", { enum: ["pending", "done", "failed"] })
    .notNull()
    .default("pending"),
  resultNote: text("result_note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
}, (table) => [
  // 幂等兜底：同一连接同类待办同时只能有一条 pending（并发入队不重复）。
  uniqueIndex("pending_ops_pending_unique")
    .on(table.type, table.connectionId)
    .where(sql`${table.status} = 'pending' AND ${table.connectionId} IS NOT NULL`),
]);

// token 的执行记录时间线，由页面操作自动记、或 Agent 同步进来。
export const executionRecords = sqliteTable("execution_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  connectionId: integer("connection_id"),
  connectionName: text("connection_name").notNull(),
  opType: text("op_type", {
    enum: ["registration", "verify", "business", "rotate", "revoke", "delete"],
  }).notNull(),
  result: text("result", { enum: ["success", "failed", "pending"] }).notNull(),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 官方连接（只读展示）：只加入已成功连接的官方服务，由 Agent 核实后同步进来；
// 未连接的官方服务不建记录。Space 内不可编辑/删除，管理去 Muse 设置。
export const officialConnections = sqliteTable("official_connections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  account: text("account").notNull().default(""),
  description: text("description").notNull().default(""),
  // 开通/连接日期，YYYY-MM-DD；未知则为空，不编造具体时间。
  connectedDate: text("connected_date").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 仓库文件清单快照：用 token 直接调 GitHub API 列出的文件清单。
// 只保存清单本身（路径/类型/大小），绝不保存 token。
export const repoSnapshots = sqliteTable("repo_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  connectionId: integer("connection_id").notNull(),
  connectionName: text("connection_name").notNull().default(""),
  repo: text("repo").notNull(),
  defaultBranch: text("default_branch").notNull().default(""),
  fileCount: integer("file_count").notNull().default(0),
  truncated: integer("truncated").notNull().default(0),
  // JSON 数组：[{ path, type: "blob" | "tree", size: number | null }]
  filesJson: text("files_json").notNull().default("[]"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
}, (table) => [
  // 幂等兜底：同一连接同一仓库只保留一份快照（upsert 冲突目标）。
  uniqueIndex("repo_snapshots_connection_repo_unique").on(
    table.connectionId,
    table.repo,
  ),
]);
