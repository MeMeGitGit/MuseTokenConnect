// Token Auth 管理：以 Space 为主的 connect 管理操作台，token 只填一次，流程一条线——
// ① 登记信息：用户在 Space 只填连接信息，不填 token，生成「待认证」记录；
// ② 填写 token 完成认证：MM 经 setAuthLink 把平台认证链接同步进 Space，用户点
//    「填写 token 完成认证」在平台认证页填一次 token，密文直接存平台安全凭证库，
//    不经过 Space 代码与数据库（Space 没有、也不应有写凭证库的接口）；
// ③ MM 验证：连接进入待验证（登记/同步链接/更换/验证未通过）时自动生成
//    verify_connection 待办进入验证队列，页面显示「等待 MM 验证」与等待时长；
//    MM 用已存 token 实测调用验证，成功后经 markExecutable 同步执行记录、
//    标记可执行并自动关闭验证待办，之后 MM 可随时直接执行、结果同步回 Space，
//    用户不用再填 token。验证失败 MM 经 updateConnectionStatus
//    标「验证未通过」并同步新链接，用户重新填一次。
// token 健康检查：MM 实测后经 reportTokenHealth 同步 healthy/invalid/unknown
// 与检查时间；invalid 时降级暂停可执行并提示更换。
// 安全边界：Space 绝不接收、绝不保存完整 token 或其片段；只存元数据与执行记录。
// 已认证（registered）记录可更新名称/权限说明/备注（updateRegisteredConnection），其余锁定只读；
// 更换 token 经 requestKeyReplacement 回到
// 待认证，重新走第 ②③ 步。绝不出现无下一步的状态：待认证时卡片明确显示
// 「待 MM 同步认证链接」或「填写 token 完成认证」主按钮。

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq } from "drizzle-orm";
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
  executable: z.boolean(),
  executableAt: z.string().nullable(),
  healthStatus: healthSchema,
  lastCheckedAt: z.string().nullable(),
  // 进入验证队列的时间（pending verify 待办的创建时间）；不在队列中为 null，
  // 页面据此显示「等待 MM 验证」时长。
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
 * MM 专用动作（同步认证链接/标记可执行/同步执行结果）的权限：
 * 页面调用必带已验证 viewer——协作者/访客（isOwner=false）一律拒绝；
 * 本人（isOwner=true）放行。无 viewer 的调用来自本人 Muse 的 agent 通道
 * （chat/任务回调），同样放行，MM 经此同步链接与执行结果。
 */
function requireOwner(ctx: Ctx) {
  if (ctx.viewer && !ctx.viewer.isOwner) {
    throw new Error("这个操作只能由 Space 本人或 MM 执行");
  }
}

/**
 * 自动验证队列：连接进入待验证状态时生成一条 verify_connection 待办，
 * MM 经 listPendingOps 读取处理；已有待处理验证待办时不重复生成，
 * 等待时长从首次进入队列起算。验证通过（markExecutable）自动关闭。
 */
async function ensureVerifyOp(ctx: Ctx, connection: ConnectionRow) {
  const db = ctx.db<typeof schema>();
  const pending = await db
    .select()
    .from(schema.pendingOps)
    .where(
      and(
        eq(schema.pendingOps.type, "verify_connection"),
        eq(schema.pendingOps.connectionId, connection.id),
        eq(schema.pendingOps.status, "pending"),
      ),
    );
  if (pending.length > 0) return;
  await db.insert(schema.pendingOps).values({
    type: "verify_connection",
    connectionId: connection.id,
    payload: JSON.stringify({
      connectionName: connection.name,
      service: connection.service,
      target: connection.target,
      task: "用户填 token 完成认证后，用已存 token 实测调用验证；成功经 markExecutable 标记可执行（自动关闭本待办），失败经 updateConnectionStatus 标验证未通过并同步新链接",
    }),
    status: "pending",
  });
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
  const existing = await db
    .select()
    .from(schema.repoSnapshots)
    .where(
      and(
        eq(schema.repoSnapshots.connectionId, connection.id),
        eq(schema.repoSnapshots.repo, args.repo),
      ),
    )
    .orderBy(desc(schema.repoSnapshots.id));
  const [latest, ...duplicates] = existing;
  let snapshotId: number;
  if (latest) {
    await db
      .update(schema.repoSnapshots)
      .set(values)
      .where(eq(schema.repoSnapshots.id, latest.id));
    snapshotId = latest.id;
    for (const duplicate of duplicates) {
      await db
        .delete(schema.repoSnapshots)
        .where(eq(schema.repoSnapshots.id, duplicate.id));
    }
  } else {
    const [snapshot] = await db
      .insert(schema.repoSnapshots)
      .values(values)
      .returning();
    if (!snapshot) throw new Error("保存清单快照失败，请重试");
    snapshotId = snapshot.id;
  }
  // 快照同步成功说明 token 刚实测可用，顺带刷新健康状态与检查时间。
  await db
    .update(schema.connections)
    .set({ healthStatus: "healthy", lastCheckedAt: new Date() })
    .where(eq(schema.connections.id, connection.id));
  await addRecord(ctx, {
    connectionId: connection.id,
    connectionName: connection.name,
    opType: "business",
    result: "success",
    note:
      args.note ||
      `MM 已用已存 token 直接执行查看仓库文件：仓库 ${args.repo}，默认分支 ${args.defaultBranch || "—"}，共 ${fileCount} 个文件${args.truncated ? "（清单过长已被截断）" : ""}，清单快照已同步到 Space`,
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
  const db = ctx.db<typeof schema>();
  const [existing] = await db
    .select()
    .from(schema.officialConnections)
    .where(eq(schema.officialConnections.name, args.name));
  if (existing) {
    await db
      .update(schema.officialConnections)
      .set({ ...args, updatedAt: new Date() })
      .where(eq(schema.officialConnections.id, existing.id));
    return existing.id;
  }
  const [inserted] = await db
    .insert(schema.officialConnections)
    .values(args)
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
      "登记信息（第 1 步）：只登记连接信息、不填 token，生成「待认证」记录；之后 MM 同步认证链接，用户在平台认证页填一次 token 完成认证。",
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
      const db = ctx.db<typeof schema>();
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
        note: "已登记，等待 MM 同步认证链接",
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
      const { id, ...fields } = args;
      const [updated] = await db
        .update(schema.connections)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(schema.connections.id, id))
        .returning();
      if (!updated) throw new Error("这条连接记录不存在，可能已被删除");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  syncConnectionInfo: defineAction({
    description:
      "供 MM 同步一条连接的展示信息（名称、关联项目、备注、权限说明），已认证连接也可用；改名会同步到该连接的执行记录与仓库快照，replaceKeyWording 为真时把历史记录说明中的 key 措辞统一改为 token，closeHistoricalCreateOps 为真时关闭历史残留的登记待办（不改变连接状态）。",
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
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      const nextName = args.name ?? row.name;
      await db
        .update(schema.connections)
        .set({
          name: nextName,
          project: args.project ?? row.project,
          note: args.note ?? row.note,
          permissionNote: args.permissionNote ?? row.permissionNote,
          updatedAt: new Date(),
        })
        .where(eq(schema.connections.id, args.id));
      if (nextName !== row.name) {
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
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: nextName,
        opType: "business",
        result: "success",
        note: args.recordNote || "MM 已同步连接信息",
      });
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
      if (changed.length === 0) return { ok: true };
      await db
        .update(schema.connections)
        .set({
          name: args.name,
          permissionNote: args.permissionNote,
          note: args.note,
          updatedAt: new Date(),
        })
        .where(eq(schema.connections.id, args.id));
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
    description: "在 Space 内删除一条连接记录，生成待 MM 执行操作（跟进 Muse 设置解除自定义连接器关联 + 服务方撤销 token，三处清干净才彻底失效），并记执行记录。",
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
      await db.delete(schema.pendingOps).where(eq(schema.pendingOps.connectionId, row.id));
      await db.delete(schema.repoSnapshots).where(eq(schema.repoSnapshots.connectionId, row.id));
      await db.delete(schema.connections).where(eq(schema.connections.id, row.id));
      // 生成待 MM 执行操作：跟进确认 Muse 设置解除关联 + 服务方撤销 token，
      // 三处（Space 记录 / Muse 关联 / 服务方 token）清干净才彻底失效。
      const [op] = await db
        .insert(schema.pendingOps)
        .values({
          type: "delete_key_connection",
          connectionId: null,
          payload: JSON.stringify({
            connectionName: row.name,
            service: row.service,
            target: row.target,
            task: "确认三处清干净：Space 记录已删除；提醒并确认用户已在 Muse 设置解除自定义连接器关联、已去服务方撤销 token",
          }),
          status: "pending",
        })
        .returning();
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "delete",
        result: "pending",
        note: "已删除 Space 记录，待 MM 跟进：Muse 设置解除关联 + 服务方撤销 token",
      });
      ctx.invalidateQueries();
      return { ok: true, opId: op?.id ?? 0 };
    },
  }),

  setAuthLink: defineAction({
    description:
      "供 MM 把平台认证链接同步进 Space（第 2 步）：用户点卡片上的「填写 token 完成认证」打开它填一次 token，密文直接存平台安全凭证库；传空字符串可清除链接。",
    request: z.object({
      id: z.number().int().positive(),
      authLink: z.string().trim().max(2000).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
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
      await db
        .update(schema.connections)
        .set({ authLink: args.authLink, updatedAt: new Date() })
        .where(eq(schema.connections.id, args.id));
      if (args.authLink) {
        await ensureVerifyOp(ctx, row);
        await addRecord(ctx, {
          connectionId: row.id,
          connectionName: row.name,
          opType: "registration",
          result: "pending",
          note: "MM 已同步认证链接：点「填写 token 完成认证」填一次 token",
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markExecutable: defineAction({
    description:
      "供 MM 在用户填 token 完成认证后，用已存 token 实测调用验证成功时调用（第 3 步）：同步执行记录，标记「已认证」并清空认证链接。",
    request: z.object({
      id: z.number().int().positive(),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status === "pending_delete") {
        throw new Error("这条连接处于待删除状态，不能标记为已认证");
      }
      const already = row.executable !== 0;
      const now = new Date();
      await db
        .update(schema.connections)
        .set({
          status: "registered",
          executable: 1,
          executableAt: row.executableAt ?? now,
          authLink: "",
          healthStatus: "healthy",
          lastCheckedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.connections.id, args.id));
      await closeVerifyOps(ctx, row.id, "MM 实测验证成功，已标记可执行");
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "verify",
        result: "success",
        note:
          args.note ||
          (already
            ? "MM 再次验证成功，保持可执行"
            : "MM 已用已存 token 验证成功，可直接执行"),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  requestKeyReplacement: defineAction({
    description:
      "发起更换 token：把已认证连接重置为待认证（清除可执行标记与认证链接）并记执行记录；之后 MM 同步新认证链接，用户在平台认证页填一次新 token，MM 验证通过后恢复可执行。",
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
      if (row.status !== "registered") {
        throw new Error("这条连接尚未完成认证，无需更换 token；直接点「填写 token 完成认证」即可");
      }
      await db
        .update(schema.connections)
        .set({
          status: "pending_registration",
          executable: 0,
          executableAt: null,
          authLink: "",
          keyPrefix: "",
          keySuffix: "",
          healthStatus: "unknown",
          updatedAt: new Date(),
        })
        .where(eq(schema.connections.id, args.id));
      await ensureVerifyOp(ctx, row);
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "rotate",
        result: "pending",
        note: "已发起更换 token，等待 MM 同步新认证链接",
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveRepoSnapshot: defineAction({
    description:
      "供 MM 执行「查看仓库文件」后把一个仓库的文件清单快照同步回 Space（MM 用已存 token 直接调用，用户不用填 token）；按连接+仓库 upsert，一个 token 覆盖多个仓库时每个仓库一份独立快照、互不覆盖；只含清单，不含 token。",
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
      "供 MM 一次把多个仓库的文件清单快照同步回 Space（每个仓库按连接+仓库 upsert、独立保存）；只含清单，不含 token。",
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
      const snapshotIds: number[] = [];
      for (const snapshot of args.snapshots) {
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
      "供 MM 核实官方连接已成功连接后同步进 Space 只读展示（按名称新增或更新）；未成功连接的不要同步，断开后用 removeOfficialConnection 移除。",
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
      "供 MM 一次同步多条已成功连接的官方连接进 Space 只读展示（按名称新增或更新）；未成功连接的不要同步。",
    request: z.object({
      connections: z.array(officialConnectionInput).min(1).max(50),
    }),
    response: z.object({ ok: z.boolean(), count: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      for (const connection of args.connections) {
        await upsertOfficialConnection(ctx, connection);
      }
      ctx.invalidateQueries();
      return { ok: true, count: args.connections.length };
    },
  }),

  removeOfficialConnection: defineAction({
    description: "供 MM 在官方连接已断开后，把它从 Space 只读区移除（按名称）。",
    request: z.object({ name: z.string().trim().min(1).max(80) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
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
    description: "供 MM 读取待执行操作：自动验证队列（verify_connection，连接待验证时生成）与删除跟进项（确认 Muse 设置解除关联 + 服务方撤销 token）；验证成功经 markExecutable 自动关闭验证待办，其余处理完经 completeOp 回写。",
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
    description: "供 MM 回写待执行操作的结果并记一条执行记录（如删除后三处解除已确认完成）。",
    request: z.object({
      opId: z.number().int().positive(),
      result: z.enum(["success", "failed"]),
      note: z.string().trim().max(500).default(""),
      connectionStatus: statusSchema.optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [op] = await db
        .select()
        .from(schema.pendingOps)
        .where(eq(schema.pendingOps.id, args.opId));
      if (!op) throw new Error("这条待执行操作不存在");
      if (op.status !== "pending") throw new Error("这条操作已处理过，不重复执行");
      if (args.connectionStatus === "registered") {
        throw new Error(
          "已认证状态只能经 markExecutable 进入（MM 用已存 token 实测验证成功后标记）",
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
            "验证成功请经 markExecutable 标记可执行（会自动关闭验证队列待办），不要直接关闭待办",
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
      await db
        .update(schema.pendingOps)
        .set({
          status: args.result === "success" ? "done" : "failed",
          resultNote: args.note,
          completedAt: new Date(),
        })
        .where(eq(schema.pendingOps.id, args.opId));
      if (op.connectionId != null) {
        if (args.result === "success" && op.type === "delete_key_connection" && !args.connectionStatus) {
          await db.delete(schema.connections).where(eq(schema.connections.id, op.connectionId));
        } else {
          // 状态机收口：关闭待办不自动进入已认证，已认证只经 markExecutable。
          const nextStatus = args.connectionStatus;
          if (nextStatus) {
            await db
              .update(schema.connections)
              .set({ status: nextStatus, updatedAt: new Date() })
              .where(eq(schema.connections.id, op.connectionId));
          }
        }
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
              ? "MM 已完成登记处理"
              : "登记处理失败"
            : op.type === "verify_connection"
              ? args.result === "success"
                ? "MM 已完成验证处理"
                : "验证处理失败"
              : args.result === "success"
                ? "MM 已完成删除处理；token 失效以服务方撤销为准"
                : "删除处理失败"),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addExecutionRecord: defineAction({
    description: "供 MM 同步一条 token 执行记录（登记/验证调用/业务调用/更换/撤销/删除）到时间线。",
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
      const db = ctx.db<typeof schema>();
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
      "供 MM 健康检查后同步 token 健康状态（healthy/invalid/unknown）与检查时间：invalid 时降级暂停可执行、页面提示更换并重新进入验证队列；healthy 且此前已验证过的恢复可执行；只记状态，不含 token。",
    request: z.object({
      id: z.number().int().positive(),
      health: healthSchema,
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (row.status === "pending_delete") {
        throw new Error("这条连接处于待删除状态，不能同步健康状态");
      }
      const now = new Date();
      // invalid 降级：暂停可执行（状态保持 registered，用户走「更换 token」；
      // 尚未认证的连接本就不可执行，只记健康）。healthy 恢复：仅此前验证
      // 通过（executableAt 有值）且已注册的连接恢复可执行，首次验证仍走
      // markExecutable，不借健康检查绕过状态机。
      const executable =
        args.health === "invalid"
          ? 0
          : args.health === "healthy" &&
              row.status === "registered" &&
              row.executableAt !== null
            ? 1
            : row.executable;
      await db
        .update(schema.connections)
        .set({
          healthStatus: args.health,
          lastCheckedAt: now,
          executable,
          updatedAt: now,
        })
        .where(eq(schema.connections.id, args.id));
      if (args.health === "invalid") {
        await ensureVerifyOp(ctx, row);
      } else if (args.health === "healthy" && executable !== 0) {
        await closeVerifyOps(ctx, row.id, "健康检查通过，token 可用");
      }
      await addRecord(ctx, {
        connectionId: row.id,
        connectionName: row.name,
        opType: "verify",
        result:
          args.health === "healthy"
            ? "success"
            : args.health === "invalid"
              ? "failed"
              : "pending",
        note:
          args.note ||
          (args.health === "healthy"
            ? "MM 健康检查通过，token 可用"
            : args.health === "invalid"
              ? "MM 健康检查发现 token 已失效，已降级暂停执行，请更换 token"
              : "MM 健康检查未能确认 token 状态"),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateConnectionStatus: defineAction({
    description:
      "供 MM 更新一条连接的状态（待认证/验证未通过/待删除），并记一条执行记录；已认证只能经 markExecutable 进入，本动作传 registered 会被拒绝；验证失败时标 invalid 并经 setAuthLink 同步新链接让用户重新填一次。UI 不暴露本动作。",
    request: z.object({
      id: z.number().int().positive(),
      status: statusSchema,
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.connections)
        .where(eq(schema.connections.id, args.id));
      if (!row) throw new Error("这条连接记录不存在，可能已被删除");
      if (args.status === "registered") {
        throw new Error(
          "已认证状态只能经 markExecutable 进入（MM 用已存 token 实测验证成功后标记）",
        );
      }
      const now = new Date();
      await db
        .update(schema.connections)
        .set({
          status: args.status,
          // 本动作到不了「已认证」：离开已认证就不再可执行，避免状态与可执行标记不一致。
          executable: 0,
          executableAt: null,
          authLink: "",
          // 验证未通过即 token 不健康；回到待认证等待重新填写，健康未知；
          // 待删除保持原健康记录。
          ...(args.status === "invalid"
            ? { healthStatus: "invalid" as const, lastCheckedAt: now }
            : args.status === "pending_registration"
              ? { healthStatus: "unknown" as const }
              : {}),
          updatedAt: now,
        })
        .where(eq(schema.connections.id, args.id));
      if (args.status === "pending_delete") {
        await closeVerifyOps(ctx, row.id, "连接待删除，验证队列待办关闭");
      } else {
        // 回到待验证（待认证/验证未通过）重新进入自动验证队列。
        await ensureVerifyOp(ctx, row);
      }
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
