// Token Auth 管理：以 Space 为主的 connect 管理操作台，token 只填一次，流程一条线——
// ① 登记信息：用户在 Space 只填连接信息，不填 token，生成「待认证」记录；
// ② 填写 token 完成认证：Agent 经 setAuthLink 把平台认证链接同步进 Space，用户点
//    「填写 token 完成认证」在平台认证页填一次 token，密文直接存平台安全凭证库，
//    不经过 Space 代码与数据库（Space 没有、也不应有写凭证库的接口）；
// ③ Agent 验证：连接进入待验证（登记/同步链接/更换/验证未通过）时自动生成
//    verify_connection 待办进入验证队列，页面显示「等待 Agent 验证」与等待时长；
//    Agent 用已存 token 实测调用验证，成功后经 markExecutable 同步执行记录、
//    标记可执行并自动关闭验证待办，之后 Agent 可随时直接执行、结果同步回 Space，
//    用户不用再填 token。验证失败 Agent 经 updateConnectionStatus
//    标「验证未通过」并同步新链接，用户重新填一次。
// 验证成功标准（写死，markExecutable / 健康检查 healthy 强制校验证据，
// 缺证据拒绝标记；详见 PROJECT.md「验证标准」）：
//    1. 调用预设/登记的验证端点（如 GitHub GET /user），不是网站首页；
//    2. 响应为 API 格式 JSON，不是 HTML 网页（首页 200 不算成功）；
//    3. 返回的身份/权限与登记信息一致。
//    证据格式（note 必填）：「验证证据：端点 GET https://api.github.com/user；
//    状态 200；格式 JSON；身份 <账号>，与登记一致」。
//    token 已存储但证据不足（后端未开、端点不存在等）经
//    markPendingVerification 降级为「已存储 · 待验证」，health=unknown，
//    不得标已认证、不得让用户重填 token。
// token 健康检查：Agent 实测后经 reportTokenHealth 同步 healthy/invalid/unknown
// 与检查时间；invalid 时降级暂停可执行并提示更换。
// 安全边界：Space 绝不接收、绝不保存完整 token 或其片段；只存元数据与执行记录。
// 已认证（registered）记录可更新名称/权限说明/备注（updateRegisteredConnection），其余锁定只读；
// 更换 token 经 requestKeyReplacement 回到
// 待认证，重新走第 ②③ 步。绝不出现无下一步的状态：待认证时卡片明确显示
// 「待 Agent 同步认证链接」或「填写 token 完成认证」主按钮。

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import * as schema from "./schema";

const placementSchema = z.enum(["bearer", "x_api_key", "custom_header", "query_param"]);
const statusSchema = z.enum(["pending_registration", "registered", "invalid", "pending_delete"]);
const opTypeSchema = z.enum(["registration", "verify", "business", "rotate", "revoke", "delete"]);
const resultSchema = z.enum(["success", "failed", "pending"]);
const healthSchema = z.enum(["healthy", "invalid", "unknown"]);
const connectionShape = z.object({
  id: z.number(),
  name: z.string(),
  service: z.string(),
  target: z.string(),
  placement: placementSchema,
  placementDetail: z.string(),
  permissionNote: z.string(),
  project: z.string(),
  status: statusSchema,
  note: z.string(),
  authLink: z.string(),
  tokenStored: z.boolean(),
  executable: z.boolean(),
  executableAt: z.string().nullable(),
  healthStatus: healthSchema,
  lastCheckedAt: z.string().nullable(),
  // 进入验证队列的时间（pending verify 待办的创建时间）；不在队列中为 null，
  // 页面据此显示「等待 Agent 验证」时长。
  pendingVerifySince: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type ConnectionRow = typeof schema.connections.$inferSelect;

function toConnection(
  row: ConnectionRow,
  pendingVerifySince: Date | null = null,
): z.infer<typeof connectionShape> {
  return {
    id: row.id,
    name: row.name,
    service: row.service,
    target: row.target,
    placement: row.placement,
    placementDetail: row.placementDetail,
    permissionNote: row.permissionNote,
    project: row.project,
    status: row.status,
    note: row.note,
    authLink: row.authLink,
    tokenStored: row.tokenStored !== 0,
    executable: row.executable !== 0,
    executableAt: row.executableAt ? row.executableAt.toISOString() : null,
    healthStatus: row.healthStatus,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    pendingVerifySince: pendingVerifySince ? pendingVerifySince.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function addRecord(
  ctx: Ctx,
  args: {
    connectionId: number | null;
    connectionName: string;
    opType: z.infer<typeof opTypeSchema>;
    result: z.infer<typeof resultSchema>;
    note: string;
    createdAt?: Date;
  },
) {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.executionRecords).values({
    connectionId: args.connectionId,
    connectionName: args.connectionName,
    opType: args.opType,
    result: args.result,
    note: args.note,
    ...(args.createdAt ? { createdAt: args.createdAt } : {}),
  });
}

/**
 * Agent 专用动作（同步认证链接/标记可执行/同步执行结果）的权限：
 * 页面调用必带已验证 viewer——协作者/访客（isOwner=false）一律拒绝；
 * 本人（isOwner=true）放行。无 viewer 的调用来自本人 Muse 的 agent 通道
 * （chat/任务回调），同样放行，Agent 经此同步链接与执行结果。
 */
function requireOwner(ctx: Ctx) {
  if (ctx.viewer && !ctx.viewer.isOwner) {
    throw new Error("这个操作只能由 Space 本人或 Agent 执行");
  }
}

/**
 * 密钥形态扫描（写死）：Space 只存元数据，任何文本入参出现疑似完整
 * token/密钥形态一律拒绝保存，防止把 token 误填进名称/备注/说明等字段
 * 落库。只匹配高置信形态（已知前缀、JWT、私钥头、Bearer 长串、
 * key/token/secret/password 赋值、超长字母数字混合串），普通说明文字
 * （如「Bearer token」「token 已填」）不受影响。
 */
const SECRET_PATTERNS: RegExp[] = [
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_\-]{20,}\b/,
  /\b(?:sk|rk|pk)_live_[A-Za-z0-9]{8,}\b/,
  /\bwhsec_[A-Za-z0-9]{16,}\b/,
  /\bxox[baprs]-[A-Za-z0-9\-]{10,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[A-Za-z0-9_\-]{20,}\b/,
  /\bglpat-[A-Za-z0-9_\-]{16,}\b/,
  /\bhf_[A-Za-z0-9]{20,}\b/,
  /\bnpm_[A-Za-z0-9]{20,}\b/,
  /\bshpat_[A-Za-z0-9]{16,}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}\b/,
  /\bBearer\s+[A-Za-z0-9_\-.]{16,}\b/i,
  /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|passwd)\s*[:=]\s*['"]?[A-Za-z0-9_\-.]{8,}/i,
];
const GENERIC_SECRET = /\b(?=[A-Za-z0-9_\-]*[A-Za-z])(?=[A-Za-z0-9_\-]*\d)[A-Za-z0-9_\-]{48,}\b/;

function rejectSecrets(
  values: Array<string | undefined>,
  opts: { generic?: boolean } = {},
) {
  for (const value of values) {
    if (!value) continue;
    const hit =
      SECRET_PATTERNS.some((pattern) => pattern.test(value)) ||
      (opts.generic !== false && GENERIC_SECRET.test(value));
    if (hit) {
      throw new Error(
        "检测到疑似 token/密钥内容，已拒绝保存；Space 只存元数据，请勿把完整 token 填进任何字段",
      );
    }
  }
}

/** 从登记 target 提取主机名（target 形如 api.github.com 或 https://host/path）。 */
function targetHostOf(target: string): string {
  const host = target
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .split(/[/?#]/)[0]
    ?.split("@")
    .pop()
    ?.split(":")[0]
    ?.toLowerCase() ?? "";
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) ||
    host === "localhost"
    ? host
    : "";
}

/**
 * 验证成功标准（写死）：标记可执行 / 健康 healthy 前，note 必须包含
 * 可核查的验证证据，缺任何一项拒绝标记——防止拿网站首页 200 当成功。
 *   1. 端点：调用预设/登记的验证端点（方法 + 路径或完整 URL），
 *      路径不能是网站首页「/」；
 *   2. 状态与格式：响应状态为 2xx，且明确为 JSON（非 HTML 网页）；
 *   3. 身份/权限：写明核对结果（账号/权限范围与登记信息一致）。
 * 标准格式：「验证证据：端点 GET https://api.github.com/user；状态 200；
 * 格式 JSON；身份 <账号>，与登记一致」。英文标签
 * endpoint/status/format/identity|permission 同样接受。
 */
const EVIDENCE_TEMPLATE =
  "验证证据：端点 GET https://api.github.com/user；状态 200；格式 JSON；身份 <账号/权限核对结果>，与登记一致";

function requireVerificationEvidence(note: string, target = "") {
  const fail = (missing: string): never => {
    throw new Error(
      `缺少验证证据（${missing}），拒绝标记成功。验证成功标准：1 调用预设验证端点（非网站首页）；2 响应为 JSON 非 HTML 网页；3 身份/权限与登记一致。note 请按此格式填写：${EVIDENCE_TEMPLATE}`,
    );
  };
  const text = note.trim();
  if (!text) fail("note 为空");
  // 按中英文分号/换行切段，逐段找带标签的证据项。
  const segments = text.split(/[；;\n]+/).map((s) => s.trim()).filter(Boolean);
  const findSegment = (labels: RegExp) => segments.find((s) => labels.test(s)) ?? "";

  const endpointSegment = findSegment(/端点|endpoint/i);
  const endpointMatch = endpointSegment.match(
    /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(\S+)/i,
  );
  if (!endpointMatch) fail("验证端点（方法 + 路径/URL）");
  const endpointTarget = (endpointMatch?.[2] ?? "").replace(/[，。,]+$/, "");
  // 端点必须是完整 URL：只写路径无法核对主机与登记 target 是否一致。
  let endpointUrl: URL | null = null;
  try {
    endpointUrl = new URL(endpointTarget);
  } catch {
    endpointUrl = null;
  }
  if (!endpointUrl) {
    fail("验证端点须为完整 URL（方法 + https://主机/路径），以便核对主机与登记 target 一致");
  }
  const endpointPath = endpointUrl?.pathname ?? "";
  const endpointHost = (endpointUrl?.hostname ?? "").toLowerCase();
  const targetHost = targetHostOf(target);
  if (
    targetHost &&
    endpointHost !== targetHost &&
    !endpointHost.endsWith(`.${targetHost}`)
  ) {
    fail(
      `验证端点主机 ${endpointHost} 与登记 target 主机 ${targetHost} 不一致`,
    );
  }
  if (!endpointPath || endpointPath === "/") {
    fail("验证端点不能是网站首页");
  }
  if (/example\.(com|org|net)/i.test(endpointTarget) || /<[^>]+>/.test(endpointTarget)) {
    fail("验证端点不能是占位地址");
  }

  const statusSegment = findSegment(/状态|status/i);
  const statusMatch = statusSegment.match(/\b([1-5]\d{2})\b/);
  if (!statusMatch) fail("响应状态码");
  const statusCode = Number(statusMatch?.[1]);
  if (statusCode < 200 || statusCode > 299) {
    fail(`响应状态 ${statusCode} 不是成功状态`);
  }

  if (!/\bjson\b/i.test(text)) fail("响应格式 JSON（非 HTML 网页）");
  if (
    /html|网页首页|网站首页/i.test(text) &&
    !/(非|不是|not)\s*(html|网页首页|网站首页)/i.test(text)
  ) {
    fail("响应是 HTML 网页，不是 API 响应");
  }

  const identitySegment = findSegment(/身份|权限|identity|permission/i);
  const identityValue = identitySegment
    .replace(/^.*?(身份|权限|identity|permission)\s*[:：]?\s*/i, "")
    .trim();
  // 只写「与登记一致」不算核对结果，必须写明核对到的账号/权限本身。
  const identityCore = identityValue
    .replace(/与登记(信息)?一致/g, "")
    .replace(/matches? the registration/gi, "")
    .replace(/[，。,;；、\s]/g, "");
  if (identityCore.length < 2) fail("身份/权限核对结果（须写明账号/权限本身）");
}

/**
 * 自动验证队列：连接进入待验证状态时生成一条 verify_connection 待办，
 * Agent 经 listPendingOps 读取处理；已有待处理验证待办时不重复生成，
 * 等待时长从首次进入队列起算。验证通过（markExecutable）自动关闭。
 */
async function ensureVerifyOp(
  ctx: Ctx,
  connection: ConnectionRow,
  excludeOpId?: number,
) {
  const db = ctx.db<typeof schema>();
  const pending = await db
    .select()
    .from(schema.pendingOps)
    .where(
      and(
        eq(schema.pendingOps.type, "verify_connection"),
        eq(schema.pendingOps.connectionId, connection.id),
        eq(schema.pendingOps.status, "pending"),
        ...(excludeOpId !== undefined
          ? [ne(schema.pendingOps.id, excludeOpId)]
          : []),
      ),
    );
  if (pending.length > 0) return;
  try {
    await db.insert(schema.pendingOps).values({
    type: "verify_connection",
    connectionId: connection.id,
    payload: JSON.stringify({
      connectionName: connection.name,
      service: connection.service,
      target: connection.target,
      task: "用户填 token 完成认证后，用已存 token 按验证成功标准实测：1 调用预设验证端点（非网站首页）；2 响应为 JSON 非 HTML；3 身份/权限与登记一致。三条全过才经 markExecutable 标记可执行，note 必须写验证证据（端点/状态/格式 JSON/身份核对），缺证据会被拒绝；token 已存储但后端未开或证据不足经 markPendingVerification 降级待验证（不要标已认证、不要让用户重填）；token 确实无效经 updateConnectionStatus 标验证未通过并同步新链接",
        verificationStandard:
          "1 preset verification endpoint (not the website homepage); 2 JSON API response (not HTML); 3 identity/permissions match the registration. Evidence in note is required; homepage 200 is not success.",
      }),
      status: "pending",
    });
  } catch {
    // 部分唯一索引兜底：并发下另一条验证待办已先入队，视为已确保。
  }
}

/**
 * 删除跟进待办：连接进入待删除或被删除时生成 delete_key_connection，
 * 跟进三处清理（Space 记录 / Muse 设置解除关联 / 服务方撤销 token）。
 * 已有待处理删除待办时不重复生成；返回待办 id。
 */
async function ensureDeleteOp(
  ctx: Ctx,
  connection: Pick<ConnectionRow, "id" | "name" | "service" | "target">,
  excludeOpId?: number,
): Promise<number> {
  const db = ctx.db<typeof schema>();
  const [existing] = await db
    .select()
    .from(schema.pendingOps)
    .where(
      and(
        eq(schema.pendingOps.type, "delete_key_connection"),
        eq(schema.pendingOps.connectionId, connection.id),
        eq(schema.pendingOps.status, "pending"),
        ...(excludeOpId !== undefined
          ? [ne(schema.pendingOps.id, excludeOpId)]
          : []),
      ),
    )
    .limit(1);
  if (existing) return existing.id;
  try {
    const [op] = await db
      .insert(schema.pendingOps)
      .values({
        type: "delete_key_connection",
        connectionId: connection.id,
        payload: JSON.stringify({
          connectionName: connection.name,
          service: connection.service,
          target: connection.target,
          task: "确认三处清干净：Space 记录删除；提醒并确认用户已在 Muse 设置解除自定义连接器关联、已去服务方撤销 token",
        }),
        status: "pending",
      })
      .returning();
    return op?.id ?? 0;
  } catch {
    // 部分唯一索引兜底：并发下删除待办已先入队，读回其 id。
    const [raced] = await db
      .select()
      .from(schema.pendingOps)
      .where(
        and(
          eq(schema.pendingOps.type, "delete_key_connection"),
          eq(schema.pendingOps.connectionId, connection.id),
          eq(schema.pendingOps.status, "pending"),
        ),
      )
      .limit(1);
    return raced?.id ?? 0;
  }
}

/** 取一条连接，不存在统一报错（错误文案统一，客户端有英译表）。 */
async function getConnectionOrThrow(ctx: Ctx, id: number): Promise<ConnectionRow> {
  const db = ctx.db<typeof schema>();
  const [row] = await db
    .select()
    .from(schema.connections)
    .where(eq(schema.connections.id, id));
  if (!row) throw new Error("这条连接记录不存在，可能已被删除");
  return row;
}

/**
 * 进入非「已认证」状态的统一归一化（updateConnectionStatus 与 completeOp 共用，
 * 防止两条路径状态不一致）：一律暂停可执行、清可执行时间与认证链接；
 * invalid 视为需重新填 token（tokenStored 清零、健康 invalid）；
 * pending_registration 健康未知、tokenStored 清零（已存储待验证走
 * markPendingVerification，不走这里）；pending_delete 保留原健康记录。
 * 队列：待删除关闭验证待办，其余重新进入验证队列。
 */
async function applyNonRegisteredStatus(
  ctx: Ctx,
  row: ConnectionRow,
  status: "pending_registration" | "invalid" | "pending_delete",
  excludeOpId?: number,
) {
  const now = new Date();
  await updateConnectionGuarded(ctx, row, {
    status,
    executable: 0,
    executableAt: null,
    authLink: "",
    ...(status === "invalid"
      ? { healthStatus: "invalid" as const, lastCheckedAt: now, tokenStored: 0 }
      : status === "pending_registration"
        ? { healthStatus: "unknown" as const, tokenStored: 0 }
        : {}),
  });
  if (status === "pending_delete") {
    await closeVerifyOps(ctx, row.id, "连接待删除，验证队列待办关闭");
    // 待删除必须有删除跟进待办，否则无人跟进三处清理。
    await ensureDeleteOp(ctx, row, excludeOpId);
  } else {
    await ensureVerifyOp(ctx, row, excludeOpId);
  }
}

/**
 * 重复上报去重：同一连接最近一条同类记录的说明与本次完全相同时，
 * 视为重复上报（重试/双发），调用方据此跳过重复记记录。
 */
async function isDuplicateReport(
  ctx: Ctx,
  connectionId: number,
  opType: z.infer<typeof opTypeSchema>,
  result: z.infer<typeof resultSchema>,
  note: string,
): Promise<boolean> {
  if (!note) return false;
  const db = ctx.db<typeof schema>();
  const [latest] = await db
    .select()
    .from(schema.executionRecords)
    .where(
      and(
        eq(schema.executionRecords.connectionId, connectionId),
        eq(schema.executionRecords.opType, opType),
        eq(schema.executionRecords.result, result),
      ),
    )
    .orderBy(desc(schema.executionRecords.id))
    .limit(1);
  return latest?.note === note;
}

/**
 * 并发守卫：状态变更以读取时的 updatedAt 为乐观锁条件更新。
 * 两个同步并发到达（如 markExecutable 与 markPendingVerification 同时）时
 * 只有一个能写成功，另一个明确报错重试，不会互相覆盖、不会重复记记录。
 * 新 updatedAt 保证严格递增，避免同毫秒写入让守卫失效。
 */
function nextVersion(row: ConnectionRow): Date {
  return new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));
}
async function updateConnectionGuarded(
  ctx: Ctx,
  row: ConnectionRow,
  set: Partial<ConnectionRow>,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const updated = await db
    .update(schema.connections)
    .set({ ...set, updatedAt: nextVersion(row) })
    .where(
      and(
        eq(schema.connections.id, row.id),
        eq(schema.connections.updatedAt, row.updatedAt),
      ),
    )
    .returning();
  if (updated.length === 0) {
    throw new Error("这条连接的状态刚被并发更新，请重新读取后再重试");
  }
}

/** 关闭一条连接的待处理验证待办（验证通过/待删除时）。 */
async function closeVerifyOps(ctx: Ctx, connectionId: number, resultNote: string) {
  const db = ctx.db<typeof schema>();
  const pending = await db
    .select()
    .from(schema.pendingOps)
    .where(
      and(
        eq(schema.pendingOps.type, "verify_connection"),
        eq(schema.pendingOps.connectionId, connectionId),
        eq(schema.pendingOps.status, "pending"),
      ),
    );
  for (const op of pending) {
    await db
      .update(schema.pendingOps)
      .set({ status: "done", resultNote, completedAt: new Date() })
      .where(eq(schema.pendingOps.id, op.id));
  }
}

// ---------- 用 token 直接执行：查看 GitHub 仓库文件（不用浏览器） ----------

const repoEntryShape = z.object({
  path: z.string(),
  type: z.enum(["blob", "tree"]),
  size: z.number().nullable(),
});

type RepoEntry = z.infer<typeof repoEntryShape>;

const repoSnapshotShape = z.object({
  id: z.number(),
  connectionId: z.number(),
  connectionName: z.string(),
  repo: z.string(),
  defaultBranch: z.string(),
  fileCount: z.number(),
  truncated: z.boolean(),
  entries: z.array(repoEntryShape),
  createdAt: z.string(),
});

function parseSnapshotEntries(filesJson: string): RepoEntry[] {
  try {
    const parsed: unknown = JSON.parse(filesJson);
    if (!Array.isArray(parsed)) return [];
    const entries: RepoEntry[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const path = typeof record.path === "string" ? record.path : "";
      const type = record.type === "tree" ? "tree" : "blob";
      const size = typeof record.size === "number" ? record.size : null;
      if (path) entries.push({ path, type, size });
    }
    return entries;
  } catch {
    return [];
  }
}

function toRepoSnapshot(
  row: typeof schema.repoSnapshots.$inferSelect,
): z.infer<typeof repoSnapshotShape> {
  return {
    id: row.id,
    connectionId: row.connectionId,
    connectionName: row.connectionName,
    repo: row.repo,
    defaultBranch: row.defaultBranch,
    fileCount: row.fileCount,
    truncated: row.truncated !== 0,
    entries: parseSnapshotEntries(row.filesJson),
    createdAt: row.createdAt.toISOString(),
  };
}

const MAX_REPO_ENTRIES = 5000;

// 一份仓库清单快照的同步入参：一个 token 可覆盖多个仓库，
// 每个仓库一份独立快照（按连接 + 仓库名 upsert，互不覆盖）。
const repoSnapshotInput = z.object({
  repo: z.string().trim().min(1).max(200),
  defaultBranch: z.string().trim().max(200).default(""),
  truncated: z.boolean().default(false),
  entries: z.array(repoEntryShape).max(MAX_REPO_ENTRIES),
  note: z.string().trim().max(500).default(""),
});

/**
 * 把一份仓库清单快照 upsert 进 Space：同一连接同一仓库只保留最新一份
 * （更新既有行并清掉历史重复行），不同仓库各存一份、互不影响。
 * 调用前须已确认连接存在且已认证可执行。
 */
async function upsertRepoSnapshot(
  ctx: Ctx,
  connection: ConnectionRow,
  args: z.infer<typeof repoSnapshotInput>,
): Promise<number> {
  rejectSecrets([args.repo, args.defaultBranch, args.note]);
  rejectSecrets(
    args.entries.map((e) => e.path),
    { generic: false },
  );
  const db = ctx.db<typeof schema>();
  const fileCount = args.entries.filter((e) => e.type === "blob").length;
  const values = {
    connectionId: connection.id,
    connectionName: connection.name,
    repo: args.repo,
    defaultBranch: args.defaultBranch,
    fileCount,
    truncated: args.truncated ? 1 : 0,
    filesJson: JSON.stringify(args.entries),
    // createdAt 在这里是「最近一次同步时间」，upsert 时刷新。
    createdAt: new Date(),
  };
  // (connection_id, repo) 唯一索引兜底：并发同步同一仓库也只留一份。
  const [snapshot] = await db
    .insert(schema.repoSnapshots)
    .values(values)
    .onConflictDoUpdate({
      target: [schema.repoSnapshots.connectionId, schema.repoSnapshots.repo],
      set: values,
    })
    .returning();
  if (!snapshot) throw new Error("保存清单快照失败，请重试");
  const snapshotId = snapshot.id;
  // 快照同步成功说明 token 刚实测可用，顺带刷新健康状态与检查时间。
  // 健康写走统一乐观锁（重读最新行再守卫更新，不覆盖并发状态变更）；
  // 若连接已被并发降级/删除，快照已存但健康不强行改回。
  const [fresh] = await db
    .select()
    .from(schema.connections)
    .where(eq(schema.connections.id, connection.id));
  if (fresh && fresh.status === "registered" && fresh.executable !== 0) {
    await updateConnectionGuarded(ctx, fresh, {
      healthStatus: "healthy",
      lastCheckedAt: new Date(),
    });
  }
  await addRecord(ctx, {
    connectionId: connection.id,
    connectionName: connection.name,
    opType: "business",
    result: "success",
    note:
      args.note ||
      `Agent 已用已存 token 直接执行查看仓库文件：仓库 ${args.repo}，默认分支 ${args.defaultBranch || "—"}，共 ${fileCount} 个文件${args.truncated ? "（清单过长已被截断）" : ""}，清单快照已同步到 Space`,
  });
  return snapshotId;
}

/** 取一条已认证可执行的连接，供同步仓库快照前校验。 */
async function requireExecutableConnection(
  ctx: Ctx,
  connectionId: number,
): Promise<ConnectionRow> {
  const db = ctx.db<typeof schema>();
  const [row] = await db
    .select()
    .from(schema.connections)
    .where(eq(schema.connections.id, connectionId));
  if (!row) throw new Error("这条连接记录不存在，可能已被删除");
  if (row.status !== "registered" || row.executable === 0) {
    throw new Error("这条连接尚未认证，不能同步执行结果；请先完成认证并 markExecutable");
  }
  return row;
}

// ---------- 官方连接（只读）：只加入已成功连接的，未连接的不建记录 ----------

const officialConnectionShape = z.object({
  id: z.number(),
  name: z.string(),
  account: z.string(),
  description: z.string(),
  connectedDate: z.string(),
  updatedAt: z.string(),
});

const officialConnectionInput = z.object({
  name: z.string().trim().min(1, "请填写名称").max(80),
  account: z.string().trim().max(120).default(""),
  description: z.string().trim().max(300).default(""),
  connectedDate: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "连接日期格式应为 YYYY-MM-DD")
    .default(""),
});

async function upsertOfficialConnection(
  ctx: Ctx,
  args: z.infer<typeof officialConnectionInput>,
): Promise<number> {
  rejectSecrets([args.name, args.account, args.description]);
  const db = ctx.db<typeof schema>();
  // name 唯一索引兜底：并发同步同一官方连接只留一行。
  const [inserted] = await db
    .insert(schema.officialConnections)
    .values(args)
    .onConflictDoUpdate({
      target: schema.officialConnections.name,
      set: { ...args, updatedAt: new Date() },
    })
    .returning();
  if (!inserted) throw new Error("同步官方连接失败，请重试");
  return inserted.id;
}

function toOfficialConnection(
  row: typeof schema.officialConnections.$inferSelect,
): z.infer<typeof officialConnectionShape> {
  return {
    id: row.id,
    name: row.name,
    account: row.account,
    description: row.description,
    connectedDate: row.connectedDate,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const Actions = {
  listConnections: defineAction({
    description: "列出全部 token 连接记录（仅元数据，不含 token 值或片段）。",
    request: z.object({}),
    response: z.object({
      connections: z.array(connectionShape),
      pendingOpCount: z.number(),
    }),
    async handler(ctx) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.connections).orderBy(desc(schema.connections.id));
      const ops = await db
        .select()
        .from(schema.pendingOps)
        .where(eq(schema.pendingOps.status, "pending"));
      const verifySinceByConnection = new Map<number, Date>();
      for (const op of ops) {
        if (op.type !== "verify_connection" || op.connectionId == null) continue;
        const existing = verifySinceByConnection.get(op.connectionId);
        if (!existing || op.createdAt < existing) {
          verifySinceByConnection.set(op.connectionId, op.createdAt);
        }
      }
      return {
        connections: rows.map((row) =>
          toConnection(row, verifySinceByConnection.get(row.id) ?? null),
        ),
        pendingOpCount: ops.length,
      };
    },
  }),

  createConnection: defineAction({
    description:
      "登记信息（第 1 步）：只登记连接信息、不填 token，生成「待认证」记录；之后 Agent 同步认证链接，用户在平台认证页填一次 token 完成认证。",
    request: z.object({
      name: z.string().trim().min(1, "请填写名称").max(80),
      service: z.string().trim().min(1, "请填写服务").max(60),
      target: z.string().trim().min(1, "请填写目标地址").max(200),
      placement: placementSchema,
      placementDetail: z.string().trim().max(80).default(""),
      permissionNote: z.string().trim().max(500).default(""),
      project: z.string().trim().max(120).default(""),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([
        args.name, args.service, args.target, args.placementDetail,
        args.permissionNote, args.project, args.note,
      ]);
      const db = ctx.db<typeof schema>();
      // 幂等：双击/重试重复登记同一条待认证连接（名称+服务+目标完全相同）
      // 返回既有记录，不生成第二条、不重复进队列。
      const [duplicate] = await db
        .select()
        .from(schema.connections)
        .where(
          and(
            eq(schema.connections.name, args.name),
            eq(schema.connections.service, args.service),
            eq(schema.connections.target, args.target),
            eq(schema.connections.status, "pending_registration"),
          ),
        )
        .orderBy(asc(schema.connections.id))
        .limit(1);
      if (duplicate) {
        // 可重入：上次登记若在建队列前中断，重试时补齐验证待办。
        await ensureVerifyOp(ctx, duplicate);
        return { id: duplicate.id };
      }
      const [inserted] = await db
        .insert(schema.connections)
        .values({ ...args, status: "pending_registration" })
        .returning();
      if (!inserted) throw new Error("创建连接记录失败，请重试");
      await ensureVerifyOp(ctx, inserted);
      await addRecord(ctx, {
        connectionId: inserted.id,
        connectionName: inserted.name,
        opType: "registration",
        result: "pending",
        note: "已登记，等待 Agent 同步认证链接",
      });
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateConnection: defineAction({
    description:
      "修改一条待认证连接的信息（名称、服务、目标地址、放置方式、权限说明、关联项目、备注）；已认证记录用「更新」改名称/权限说明/备注，其余锁定只读，token 不在这里填。",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "请填写名称").max(80),
      service: z.string().trim().min(1, "请填写服务").max(60),
      target: z.string().trim().min(1, "请填写目标地址").max(200),
      placement: placementSchema,
      placementDetail: z.string().trim().max(80).default(""),
      permissionNote: z.string().trim().max(500),
      project: z.string().trim().max(120),
      note: z.string().trim().max(500),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([
        args.name, args.service, args.target, args.placementDetail,
        args.permissionNote, args.project, args.note,
      ]);
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!existing) throw new Error("这条连接记录不存在，可能已被删除");
      if (existing.status === "registered") {
        throw new Error("已认证的连接请用「更新」改名称/权限说明/备注，其余信息锁定只读；更换 token 请用「更换 token」");
      }
      if (existing.status === "pending_delete") {
        throw new Error("这条连接处于待删除状态，不能编辑；请完成删除后重新登记");
      }
      const { id: _id, ...fields } = args;
      await updateConnectionGuarded(ctx, existing, fields);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  syncConnectionInfo: defineAction({
    description:
      "供 Agent 同步一条连接的展示信息（名称、关联项目、备注、权限说明），已认证连接也可用；改名会同步到该连接的执行记录与仓库快照，replaceKeyWording 为真时把历史记录说明中的 key 措辞统一改为 token，closeHistoricalCreateOps 为真时关闭历史残留的登记待办（不改变连接状态）。",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "请填写名称").max(80).optional(),
      project: z.string().trim().max(200).optional(),
      note: z.string().trim().max(500).optional(),
      permissionNote: z.string().trim().max(500).optional(),
      replaceKeyWording: z.boolean().default(false),
      // 清理历史残留的登记待办（create op）：新流程登记即闭环、不再生成此类待办；
      // 关闭它们不改变任何连接状态，删除类待办不受影响。
      closeHistoricalCreateOps: z.boolean().default(false),
      recordNote: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.name, args.project, args.note, args.permissionNote, args.recordNote]);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      const nextName = args.name ?? row.name;
      await updateConnectionGuarded(ctx, row, {
        name: nextName,
        project: args.project ?? row.project,
        note: args.note ?? row.note,
        permissionNote: args.permissionNote ?? row.permissionNote,
      });
      // 改名传播无条件执行（幂等）：上次若在传播中途中断，重试可补齐。
      if (args.name !== undefined) {
        await db
          .update(schema.executionRecords)
          .set({ connectionName: nextName })
          .where(eq(schema.executionRecords.connectionId, args.id));
        await db
          .update(schema.repoSnapshots)
          .set({ connectionName: nextName })
          .where(eq(schema.repoSnapshots.connectionId, args.id));
      }
      if (args.replaceKeyWording) {
        const records = await db
          .select()
          .from(schema.executionRecords)
          .where(eq(schema.executionRecords.connectionId, args.id));
        for (const record of records) {
          const note = record.note
            .replace(/(?<![A-Za-z0-9_-])Key(?![A-Za-z0-9_-])/g, "Token")
            .replace(/(?<![A-Za-z0-9_-])key(?![A-Za-z0-9_-])/g, "token");
          if (note !== record.note) {
            await db
              .update(schema.executionRecords)
              .set({ note })
              .where(eq(schema.executionRecords.id, record.id));
          }
        }
      }
      if (args.closeHistoricalCreateOps) {
        const staleOps = await db
          .select()
          .from(schema.pendingOps)
          .where(eq(schema.pendingOps.status, "pending"));
        for (const op of staleOps) {
          if (op.type !== "create_key_connection") continue;
          await db
            .update(schema.pendingOps)
            .set({
              status: "done",
              resultNote: "历史残留清理：新流程登记即闭环，不再生成登记待办；连接状态不变",
              completedAt: new Date(),
            })
            .where(eq(schema.pendingOps.id, op.id));
        }
      }
      const infoChanged =
        nextName !== row.name ||
        (args.project !== undefined && args.project !== row.project) ||
        (args.note !== undefined && args.note !== row.note) ||
        (args.permissionNote !== undefined &&
          args.permissionNote !== row.permissionNote);
      // 无任何变化且未要求记说明时幂等返回，不刷执行记录。
      if (infoChanged || args.replaceKeyWording || args.closeHistoricalCreateOps || args.recordNote) {
        await addRecord(ctx, {
          connectionId: row.id,
          connectionName: nextName,
          opType: "business",
          result: "success",
          note: args.recordNote || "Agent 已同步连接信息",
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateRegisteredConnection: defineAction({
    description:
      "更新一条已认证连接的名称、权限说明、备注三项（其余元数据锁定只读），改名同步到执行记录与仓库快照，更新记一条执行记录。",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "请填写名称").max(80),
      permissionNote: z.string().trim().max(500),
      note: z.string().trim().max(500),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.name, args.permissionNote, args.note]);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status !== "registered") {
        throw new Error("只有已认证连接走「更新」；未认证连接请用「编辑信息」修改");
      }
      const changed: string[] = [];
      if (args.name !== row.name) changed.push("名称");
      if (args.permissionNote !== row.permissionNote) changed.push("权限说明");
      if (args.note !== row.note) changed.push("备注");
      if (changed.length === 0) {
        // 可重入：无变化时仍补齐改名传播（上次中断的残留），不重复记记录。
        await db
          .update(schema.executionRecords)
          .set({ connectionName: args.name })
          .where(eq(schema.executionRecords.connectionId, args.id));
        await db
          .update(schema.repoSnapshots)
          .set({ connectionName: args.name })
          .where(eq(schema.repoSnapshots.connectionId, args.id));
        return { ok: true };
      }
      await updateConnectionGuarded(ctx, row, {
        name: args.name,
        permissionNote: args.permissionNote,
        note: args.note,
      });
      if (args.name !== row.name) {
        await db
          .update(schema.executionRecords)
          .set({ connectionName: args.name })
          .where(eq(schema.executionRecords.connectionId, args.id));
        await db
          .update(schema.repoSnapshots)
          .set({ connectionName: args.name })
          .where(eq(schema.repoSnapshots.connectionId, args.id));
      }
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: args.name,
        opType: "business",
        result: "success",
        note: `已更新连接信息（${changed.join("、")}）`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteConnection: defineAction({
    description: "在 Space 内删除一条连接记录，生成待 Agent 执行操作（跟进 Muse 设置解除自定义连接器关联 + 服务方撤销 token，三处清干净才彻底失效），并记执行记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), opId: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      // 顺序可重入：先确保删除跟进待办与执行记录落库，再删数据；
      // 中途失败重试不会重复生成待办/记录，也不会出现记录已删但无人跟进。
      const opId = await ensureDeleteOp(ctx, row);
      const deleteNote =
        "已删除 Space 记录，待 Agent 跟进：Muse 设置解除关联 + 服务方撤销 token";
      if (!(await isDuplicateReport(ctx, row.id, "delete", "pending", deleteNote))) {
        await addRecord(ctx, {
          connectionId: row.id,
          connectionName: row.name,
          opType: "delete",
          result: "pending",
          note: deleteNote,
        });
      }
      // 清掉该连接的验证/历史待办，保留删除跟进待办本身。
      const ops = await db
        .select()
        .from(schema.pendingOps)
        .where(eq(schema.pendingOps.connectionId, row.id));
      for (const op of ops) {
        if (op.id === opId) continue;
        await db
          .delete(schema.pendingOps)
          .where(eq(schema.pendingOps.id, op.id));
      }
      await db.delete(schema.repoSnapshots).where(eq(schema.repoSnapshots.connectionId, row.id));
      const deleted = await db
        .delete(schema.connections)
        .where(
          and(
            eq(schema.connections.id, row.id),
            eq(schema.connections.updatedAt, row.updatedAt),
          ),
        )
        .returning();
      if (deleted.length === 0) {
        throw new Error("这条连接的状态刚被并发更新，请重新读取后再重试");
      }
      ctx.invalidateQueries();
      return { ok: true, opId };
    },
  }),

  setAuthLink: defineAction({
    description:
      "供 Agent 把平台认证链接同步进 Space（第 2 步）：用户点卡片上的「填写 token 完成认证」打开它填一次 token，密文直接存平台安全凭证库；传空字符串可清除链接。",
    request: z.object({
      id: z.number().int().positive(),
      authLink: z.string().trim().max(2000).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.authLink], { generic: false });
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (args.authLink) {
        let url: URL;
        try {
          url = new URL(args.authLink);
        } catch {
          throw new Error("认证链接不是有效地址");
        }
        if (url.protocol !== "https:") {
          throw new Error("认证链接必须是 https 地址");
        }
        // 只接受平台凭证服务的域名，防止把「填写 token 完成认证」按钮指向仿冒的收 token 页面。
        // 平台真实链接域名为 agent.meta.ai（路径 /connect/api-key）；同时保留 muse.ai 及其子域名。
        const host = url.hostname.toLowerCase();
        const isAllowedHost =
          host === "agent.meta.ai" || host === "muse.ai" || host.endsWith(".muse.ai");
        if (!isAllowedHost) {
          throw new Error(
            "认证链接必须是平台凭证服务（agent.meta.ai 或 muse.ai 域名）的地址",
          );
        }
        if (row.status === "pending_delete") {
          throw new Error("这条连接处于待删除状态，不能同步认证链接");
        }
        if (row.executable !== 0) {
          throw new Error("这条连接已认证，无需再同步认证链接；更换 token 后再同步");
        }
      }
      if (args.authLink === row.authLink) {
        // 重复同步同一链接（或重复清除）：幂等，只确保验证待办在队列中。
        if (args.authLink) await ensureVerifyOp(ctx, row);
        ctx.invalidateQueries();
        return { ok: true };
      }
      await updateConnectionGuarded(ctx, row, { authLink: args.authLink });
      if (args.authLink) {
        await ensureVerifyOp(ctx, row);
        await addRecord(ctx, {
          connectionId: row.id,
          connectionName: row.name,
          opType: "registration",
          result: "pending",
          note: "Agent 已同步认证链接：点「填写 token 完成认证」填一次 token",
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markExecutable: defineAction({
    description:
      "供 Agent 在用户填 token 完成认证后，用已存 token 按验证成功标准实测通过时调用（第 3 步）：1 调用预设验证端点（非网站首页，完整 URL 且主机与登记 target 一致）；2 响应为 JSON 非 HTML 网页（首页 200 不算成功）；3 身份/权限与登记一致。note 必须包含验证证据（端点/状态/格式 JSON/身份核对），缺证据拒绝标记。连接处于验证未通过/token 失效状态时须传 confirmInvalidRecovery=true 明确确认已更换并重新实测。成功后同步执行记录，标记「已认证」并清空认证链接；证据不足（如后端未开）改用 markPendingVerification 降级待验证。",
    request: z.object({
      id: z.number().int().positive(),
      note: z.string().trim().max(1000).default(""),
      confirmInvalidRecovery: z.boolean().default(false),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.note]);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status === "pending_delete") {
        throw new Error("这条连接处于待删除状态，不能标记为已认证");
      }
      // invalid 恢复需明确确认：防止把失效连接凭旧证据直接标回已认证。
      const alreadyVerified =
        row.status === "registered" &&
        row.executable !== 0 &&
        row.healthStatus === "healthy";
      if (
        !alreadyVerified &&
        (row.status === "invalid" || row.healthStatus === "invalid") &&
        !args.confirmInvalidRecovery
      ) {
        throw new Error(
          "这条连接处于验证未通过/token 失效状态，标记已认证前须确认已更换 token 并重新实测：请传 confirmInvalidRecovery: true",
        );
      }
      // 先校验证据（含端点主机与登记 target 一致）再动状态。
      requireVerificationEvidence(args.note, row.target);
      const now = new Date();
      if (
        row.status === "registered" &&
        row.executable !== 0 &&
        row.healthStatus === "healthy" &&
        (await isDuplicateReport(ctx, row.id, "verify", "success", args.note))
      ) {
        await closeVerifyOps(ctx, row.id, "Agent 按验证成功标准实测通过，已标记可执行");
        ctx.invalidateQueries();
        return { ok: true };
      }
      await updateConnectionGuarded(ctx, row, {
        status: "registered",
        tokenStored: 1,
        executable: 1,
        executableAt: row.executableAt ?? now,
        authLink: "",
        healthStatus: "healthy",
        lastCheckedAt: now,
      });
      await closeVerifyOps(ctx, row.id, "Agent 按验证成功标准实测通过，已标记可执行");
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "verify",
        result: "success",
        note: args.note,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markPendingVerification: defineAction({
    description:
      "供 Agent 降级一条连接为待验证：token 已存储但验证证据不足（后端未开、验证端点不存在、只拿到网站首页 200 等），或此前误标已认证需要纠正时调用。暂停可执行、health 置 unknown、重新进入验证队列，页面显示「已存储 · 待验证」；不让用户重填 token。等服务可验证且三条标准全过后，再经 markExecutable（带证据）标记已认证。",
    request: z.object({
      id: z.number().int().positive(),
      tokenStored: z.boolean().default(true),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.note]);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status === "pending_delete") {
        throw new Error("这条连接处于待删除状态，不能降级为待验证");
      }
      const now = new Date();
      const note =
        args.note ||
        "已降级为待验证：token 已存储，但验证证据不足（未按验证成功标准实测通过），暂停执行";
      const alreadyPending =
        row.status === "pending_registration" &&
        row.executable === 0 &&
        row.healthStatus === "unknown" &&
        (row.tokenStored !== 0) === args.tokenStored;
      await updateConnectionGuarded(ctx, row, {
        status: "pending_registration",
        tokenStored: args.tokenStored ? 1 : 0,
        executable: 0,
        executableAt: null,
        // token 已存储就清掉认证链接：页面显示「已存储 · 待验证」，
        // 不再露出「填写 token」入口误导用户重填。
        ...(args.tokenStored ? { authLink: "" } : {}),
        healthStatus: "unknown",
        lastCheckedAt: now,
      });
      await ensureVerifyOp(ctx, row);
      // 重复降级且说明相同：状态已对齐，不重复记记录。
      if (
        !alreadyPending ||
        !(await isDuplicateReport(ctx, row.id, "verify", "pending", note))
      ) {
        await addRecord(ctx, {
          connectionId: row.id,
          connectionName: row.name,
          opType: "verify",
          result: "pending",
          note,
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  requestKeyReplacement: defineAction({
    description:
      "发起更换 token：把已认证连接重置为待认证（清除可执行标记与认证链接）并记执行记录；之后 Agent 同步新认证链接，用户在平台认证页填一次新 token，Agent 验证通过后恢复可执行。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status !== "registered" && row.status !== "invalid") {
        throw new Error("这条连接尚未完成认证，无需更换 token；直接点「填写 token 完成认证」即可");
      }
      await updateConnectionGuarded(ctx, row, {
        status: "pending_registration",
        tokenStored: 0,
        executable: 0,
        executableAt: null,
        authLink: "",
        keyPrefix: "",
        keySuffix: "",
        healthStatus: "unknown",
      });
      await ensureVerifyOp(ctx, row);
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "rotate",
        result: "pending",
        note: "已发起更换 token，等待 Agent 同步新认证链接",
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveRepoSnapshot: defineAction({
    description:
      "供 Agent 执行「查看仓库文件」后把一个仓库的文件清单快照同步回 Space（Agent 用已存 token 直接调用，用户不用填 token）；按连接+仓库 upsert，一个 token 覆盖多个仓库时每个仓库一份独立快照、互不覆盖；只含清单，不含 token。",
    request: z.object({
      connectionId: z.number().int().positive(),
      ...repoSnapshotInput.shape,
    }),
    response: z.object({ ok: z.boolean(), snapshotId: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const row = await requireExecutableConnection(ctx, args.connectionId);
      const snapshotId = await upsertRepoSnapshot(ctx, row, args);
      ctx.invalidateQueries();
      return { ok: true, snapshotId };
    },
  }),

  saveRepoSnapshots: defineAction({
    description:
      "供 Agent 一次把多个仓库的文件清单快照同步回 Space（每个仓库按连接+仓库 upsert、独立保存）；只含清单，不含 token。",
    request: z.object({
      connectionId: z.number().int().positive(),
      snapshots: z.array(repoSnapshotInput).min(1).max(50),
    }),
    response: z.object({
      ok: z.boolean(),
      count: z.number(),
      snapshotIds: z.array(z.number()),
    }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const row = await requireExecutableConnection(ctx, args.connectionId);
      // 同批同一仓库重复上报只保留最后一份，不重复记执行记录。
      const uniqueByRepo = new Map<string, (typeof args.snapshots)[number]>();
      for (const snapshot of args.snapshots) uniqueByRepo.set(snapshot.repo, snapshot);
      const snapshotIds: number[] = [];
      for (const snapshot of uniqueByRepo.values()) {
        snapshotIds.push(await upsertRepoSnapshot(ctx, row, snapshot));
      }
      ctx.invalidateQueries();
      return { ok: true, count: snapshotIds.length, snapshotIds };
    },
  }),

  listRepoSnapshots: defineAction({
    description:
      "列出一条连接的全部仓库文件清单快照（每个仓库最新一份，按仓库名排序；同步了几个仓库就返回几个）；只含文件清单，不含 token。",
    request: z.object({
      connectionId: z.number().int().positive(),
    }),
    response: z.object({ snapshots: z.array(repoSnapshotShape) }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.repoSnapshots)
        .where(eq(schema.repoSnapshots.connectionId, args.connectionId))
        .orderBy(desc(schema.repoSnapshots.id));
      // 历史数据可能同一仓库有多份：只保留最新一份。
      const latestByRepo = new Map<string, (typeof rows)[number]>();
      for (const row of rows) {
        if (!latestByRepo.has(row.repo)) latestByRepo.set(row.repo, row);
      }
      const snapshots = [...latestByRepo.values()]
        .sort((a, b) => a.repo.localeCompare(b.repo))
        .map(toRepoSnapshot);
      return { snapshots };
    },
  }),

  getRepoSnapshot: defineAction({
    description:
      "读取最新一份仓库文件清单快照（可按连接 id 指定，不传则取全部最新）；多仓库请用 listRepoSnapshots；只含文件清单，不含 token。",
    request: z.object({
      connectionId: z.number().int().positive().optional(),
    }),
    response: z.object({ snapshot: repoSnapshotShape.nullable() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const query = db.select().from(schema.repoSnapshots);
      const rows =
        args.connectionId !== undefined
          ? await query
              .where(eq(schema.repoSnapshots.connectionId, args.connectionId))
              .orderBy(desc(schema.repoSnapshots.createdAt), desc(schema.repoSnapshots.id))
              .limit(1)
          : await query
              .orderBy(desc(schema.repoSnapshots.createdAt), desc(schema.repoSnapshots.id))
              .limit(1);
      const [row] = rows;
      return { snapshot: row ? toRepoSnapshot(row) : null };
    },
  }),

  listOfficialConnections: defineAction({
    description: "列出已成功连接的官方连接（只读展示，未连接的官方服务不在其中）。",
    request: z.object({}),
    response: z.object({ connections: z.array(officialConnectionShape) }),
    async handler(ctx) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.officialConnections)
        .orderBy(asc(schema.officialConnections.id));
      return { connections: rows.map(toOfficialConnection) };
    },
  }),

  syncOfficialConnection: defineAction({
    description:
      "供 Agent 核实官方连接已成功连接后同步进 Space 只读展示（按名称新增或更新）；未成功连接的不要同步，断开后用 removeOfficialConnection 移除。",
    request: officialConnectionInput,
    response: z.object({ ok: z.boolean(), id: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const id = await upsertOfficialConnection(ctx, args);
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  syncOfficialConnections: defineAction({
    description:
      "供 Agent 一次同步多条已成功连接的官方连接进 Space 只读展示（按名称新增或更新）；未成功连接的不要同步。",
    request: z.object({
      connections: z.array(officialConnectionInput).min(1).max(50),
    }),
    response: z.object({ ok: z.boolean(), count: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const uniqueByName = new Map<string, (typeof args.connections)[number]>();
      for (const connection of args.connections) {
        uniqueByName.set(connection.name, connection);
      }
      for (const connection of uniqueByName.values()) {
        await upsertOfficialConnection(ctx, connection);
      }
      ctx.invalidateQueries();
      return { ok: true, count: uniqueByName.size };
    },
  }),

  removeOfficialConnection: defineAction({
    description: "供 Agent 在官方连接已断开后，把它从 Space 只读区移除（按名称）。",
    request: z.object({ name: z.string().trim().min(1).max(80) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.name]);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.officialConnections)
        .where(eq(schema.officialConnections.name, args.name));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listExecutionRecords: defineAction({
    description: "列出 token 执行记录时间线，最新在前。",
    request: z.object({ limit: z.number().int().positive().max(200).default(100) }),
    response: z.object({
      records: z.array(
        z.object({
          id: z.number(),
          connectionId: z.number().nullable(),
          connectionName: z.string(),
          opType: opTypeSchema,
          result: resultSchema,
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.executionRecords)
        .orderBy(desc(schema.executionRecords.id))
        .limit(args.limit);
      return {
        records: rows.map((r) => ({
          id: r.id,
          connectionId: r.connectionId,
          connectionName: r.connectionName,
          opType: r.opType,
          result: r.result,
          note: r.note,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  listPendingOps: defineAction({
    description: "供 Agent 读取待执行操作：自动验证队列（verify_connection，连接待验证时生成）与删除跟进项（确认 Muse 设置解除关联 + 服务方撤销 token）；验证成功经 markExecutable 自动关闭验证待办，其余处理完经 completeOp 回写。",
    request: z.object({}),
    response: z.object({
      ops: z.array(
        z.object({
          id: z.number(),
          type: z.enum(["create_key_connection", "delete_key_connection", "verify_connection"]),
          connectionId: z.number().nullable(),
          payload: z.string(),
          status: z.enum(["pending", "done", "failed"]),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.pendingOps)
        .where(eq(schema.pendingOps.status, "pending"))
        .orderBy(asc(schema.pendingOps.id));
      return {
        ops: rows.map((r) => ({
          id: r.id,
          type: r.type,
          connectionId: r.connectionId,
          payload: r.payload,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  completeOp: defineAction({
    description: "供 Agent 回写待执行操作的结果并记一条执行记录（如删除后三处解除已确认完成）。",
    request: z.object({
      opId: z.number().int().positive(),
      result: z.enum(["success", "failed"]),
      note: z.string().trim().max(500).default(""),
      connectionStatus: statusSchema.optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.note]);
      const db = ctx.db<typeof schema>();
      const [op] = await db
        .select()
        .from(schema.pendingOps)
        .where(eq(schema.pendingOps.id, args.opId));
      if (!op) throw new Error("这条待执行操作不存在");
      if (op.status !== "pending") throw new Error("这条操作已处理过，不重复执行");
      if (args.connectionStatus === "registered") {
        throw new Error(
          "已认证状态只能经 markExecutable 进入（Agent 按验证成功标准实测通过并在 note 写明验证证据后标记）",
        );
      }
      if (op.type === "verify_connection" && args.result === "success") {
        const [target] =
          op.connectionId != null
            ? await db
                .select()
                .from(schema.connections)
                .where(eq(schema.connections.id, op.connectionId))
            : [];
        if (!target || target.executable === 0) {
          throw new Error(
            "验证成功请经 markExecutable 标记可执行（note 须含验证证据，会自动关闭验证队列待办），不要直接关闭待办",
          );
        }
      }
      let connectionName = "未知连接";
      try {
        const payload: unknown = JSON.parse(op.payload);
        if (typeof payload === "object" && payload !== null) {
          const name = (payload as Record<string, unknown>).connectionName;
          if (typeof name === "string" && name) connectionName = name;
        }
      } catch {
        // payload 不是 JSON 时保持默认名称。
      }
      if (op.connectionId != null) {
        const [row] = await db
          .select()
          .from(schema.connections)
          .where(eq(schema.connections.id, op.connectionId));
        if (row) connectionName = row.name;
      }
      // 顺序可重入：先做连接侧变更（幂等归一化/删除/重新入队），
      // 成功后才关闭待办；连接侧失败时待办仍在队列，可直接重试，
      // 不会出现待办已关但状态没变、无人跟进。
      if (op.connectionId != null) {
        const [target] = await db
          .select()
          .from(schema.connections)
          .where(eq(schema.connections.id, op.connectionId));
        if (target) {
          if (
            args.result === "success" &&
            op.type === "delete_key_connection" &&
            !args.connectionStatus
          ) {
            const deleted = await db
              .delete(schema.connections)
              .where(
                and(
                  eq(schema.connections.id, target.id),
                  eq(schema.connections.updatedAt, target.updatedAt),
                ),
              )
              .returning();
            if (deleted.length === 0) {
              throw new Error("这条连接的状态刚被并发更新，请重新读取后再重试");
            }
          } else if (args.connectionStatus) {
            // registered 已在上方拒绝，此处只剩非已认证状态。
            // 状态机收口：关闭待办不自动进入已认证，
            // 其余状态走与 updateConnectionStatus 相同的归一化，
            // 避免 executable/authLink/health 与状态不一致。
            // excludeOpId：本待办关闭前不算既有队列项，确保新待办生成。
            await applyNonRegisteredStatus(
              ctx,
              target,
              args.connectionStatus,
              op.id,
            );
          } else if (
            op.type === "verify_connection" &&
            args.result === "failed" &&
            target.status !== "pending_delete" &&
            target.executable === 0
          ) {
            // 验证失败但未给出新状态：连接仍未验证，重新进入验证队列，
            // 不能关掉待办就无人跟进（无下一步状态）。
            await ensureVerifyOp(ctx, target, op.id);
          }
        }
      }
      const closed = await db
        .update(schema.pendingOps)
        .set({
          status: args.result === "success" ? "done" : "failed",
          resultNote: args.note,
          completedAt: new Date(),
        })
        .where(
          and(
            eq(schema.pendingOps.id, args.opId),
            eq(schema.pendingOps.status, "pending"),
          ),
        )
        .returning();
      if (closed.length === 0) {
        throw new Error("这条操作已处理过，不重复执行");
      }
      await addRecord(ctx, {
        connectionId: op.connectionId,
        connectionName,
        opType:
          op.type === "create_key_connection"
            ? "registration"
            : op.type === "verify_connection"
              ? "verify"
              : "delete",
        result: args.result,
        note:
          args.note ||
          (op.type === "create_key_connection"
            ? args.result === "success"
              ? "Agent 已完成登记处理"
              : "登记处理失败"
            : op.type === "verify_connection"
              ? args.result === "success"
                ? "Agent 已完成验证处理"
                : "验证处理失败"
              : args.result === "success"
                ? "Agent 已完成删除处理；token 失效以服务方撤销为准"
                : "删除处理失败"),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addExecutionRecord: defineAction({
    description: "供 Agent 同步一条 token 执行记录（登记/验证调用/业务调用/更换/撤销/删除）到时间线。",
    request: z.object({
      connectionId: z.number().int().positive().nullable().default(null),
      connectionName: z.string().trim().min(1).max(120),
      opType: opTypeSchema,
      result: resultSchema,
      note: z.string().trim().max(500).default(""),
      executedAt: z.string().datetime().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.connectionName, args.note]);
      const db = ctx.db<typeof schema>();
      if (args.connectionId != null) {
        // 记录必须挂在真实存在的连接上，防止给已删除/不存在的连接刷记录。
        await getConnectionOrThrow(ctx, args.connectionId);
      }
      if (args.executedAt) {
        // 重复上报去重：连接+类型+结果+说明+执行时间完全相同视为同一条。
        const [existing] = await db
          .select()
          .from(schema.executionRecords)
          .where(
            and(
              eq(schema.executionRecords.opType, args.opType),
              eq(schema.executionRecords.result, args.result),
              eq(schema.executionRecords.note, args.note),
              eq(
                schema.executionRecords.createdAt,
                new Date(args.executedAt),
              ),
            ),
          )
          .limit(1);
        if (existing && existing.connectionId === args.connectionId) {
          return { id: existing.id };
        }
      }
      const [inserted] = await db
        .insert(schema.executionRecords)
        .values({
          connectionId: args.connectionId,
          connectionName: args.connectionName,
          opType: args.opType,
          result: args.result,
          note: args.note,
          ...(args.executedAt ? { createdAt: new Date(args.executedAt) } : {}),
        })
        .returning();
      if (!inserted) throw new Error("同步执行记录失败，请重试");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  reportTokenHealth: defineAction({
    description:
      "供 Agent 健康检查后同步 token 健康状态（healthy/invalid/unknown）与检查时间：invalid 时降级暂停可执行、页面提示更换并重新进入验证队列，unknown 同样暂停可执行并重新进入验证队列（未能确认可用不继续执行）；healthy 须按验证成功标准实测（验证端点 + JSON 响应 + 身份/权限核对），note 必须包含验证证据、缺证据拒绝，且仅此前已验证过的恢复可执行；证据不足报 unknown，不要报 healthy。只记状态，不含 token。",
    request: z.object({
      id: z.number().int().positive(),
      health: healthSchema,
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.note]);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status === "pending_delete") {
        throw new Error("这条连接处于待删除状态，不能同步健康状态");
      }
      // healthy 与 markExecutable 同一标准（含端点主机与 target 一致）。
      if (args.health === "healthy") {
        requireVerificationEvidence(args.note, row.target);
      }
      if (args.health === "healthy" && row.status !== "registered") {
        // 未注册连接报 healthy 会出现「健康但未认证」的矛盾状态；
        // 首次验证通过请走 markExecutable，验证未通过的请更换 token 后再验证。
        throw new Error(
          "这条连接尚未认证，健康检查 healthy 不能代替首次验证；请经 markExecutable 标记已认证（note 须含验证证据）",
        );
      }
      const now = new Date();
      // invalid / unknown 降级：暂停可执行（unknown 表示未能确认可用，
      // 不能继续当可执行；状态保持 registered，重新进入验证队列）。
      // healthy 恢复：仅此前验证通过（executableAt 有值）且已注册的连接
      // 恢复可执行，首次验证仍走 markExecutable，不借健康检查绕过状态机。
      const executable =
        args.health === "healthy" &&
        row.status === "registered" &&
        row.executableAt !== null
          ? 1
          : 0;
      await updateConnectionGuarded(ctx, row, {
        healthStatus: args.health,
        lastCheckedAt: now,
        executable,
        ...(args.health === "healthy" ? { tokenStored: 1 } : {}),
      });
      if (args.health === "invalid" || args.health === "unknown") {
        await ensureVerifyOp(ctx, row);
      } else if (args.health === "healthy" && executable !== 0) {
        await closeVerifyOps(ctx, row.id, "健康检查通过，token 可用");
      }
      const healthNote =
        args.note ||
        (args.health === "healthy"
          ? "Agent 健康检查通过，token 可用"
          : args.health === "invalid"
            ? "Agent 健康检查发现 token 已失效，已降级暂停执行，请更换 token"
            : "Agent 健康检查未能确认 token 状态");
      const healthResult =
        args.health === "healthy"
          ? ("success" as const)
          : args.health === "invalid"
            ? ("failed" as const)
            : ("pending" as const);
      // 重复上报去重：健康状态未变且说明与最近一条相同，只刷新检查时间。
      if (
        row.healthStatus === args.health &&
        (await isDuplicateReport(ctx, row.id, "verify", healthResult, healthNote))
      ) {
        ctx.invalidateQueries();
        return { ok: true };
      }
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "verify",
        result: healthResult,
        note: healthNote,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateConnectionStatus: defineAction({
    description:
      "供 Agent 更新一条连接的状态（待认证/验证未通过/待删除），并记一条执行记录；已认证只能经 markExecutable 进入，本动作传 registered 会被拒绝；token 确实无效时标 invalid 并经 setAuthLink 同步新链接让用户重新填一次；token 已存储但证据不足（后端未开等）不要用本动作，改用 markPendingVerification 降级待验证。UI 不暴露本动作。",
    request: z.object({
      id: z.number().int().positive(),
      status: statusSchema,
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      rejectSecrets([args.note]);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (args.status === "registered") {
        throw new Error(
          "已认证状态只能经 markExecutable 进入（Agent 按验证成功标准实测通过并在 note 写明验证证据后标记）",
        );
      }
      if (
        row.status === args.status &&
        row.executable === 0 &&
        (args.status !== "invalid" || row.healthStatus === "invalid")
      ) {
        // 重复标记同一状态：幂等返回。尤其 invalid 后 Agent 已同步新认证链接时，
        // 重复调用不能把新链接清掉、也不能重复记记录。
        if (args.status !== "pending_delete") await ensureVerifyOp(ctx, row);
        ctx.invalidateQueries();
        return { ok: true };
      }
      await applyNonRegisteredStatus(ctx, row, args.status);
      const statusLabel: Record<z.infer<typeof statusSchema>, string> = {
        pending_registration: "待认证",
        registered: "已认证",
        invalid: "验证未通过",
        pending_delete: "待删除",
      };
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: args.status === "invalid" ? "revoke" : "registration",
        result:
          args.status === "pending_registration" || args.status === "pending_delete"
            ? "pending"
            : "success",
        note: args.note || `状态更新为「${statusLabel[args.status]}」`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
