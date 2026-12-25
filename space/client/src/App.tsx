import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  File,
  Folder,
  FolderGit2,
  History,
  KeyRound,
  ListFilter,
  Lock,
  Mail,
  Pencil,
  RefreshCw,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UtensilsCrossed,
  X,
  Zap,
  XCircle,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Connection = ApiResponse<typeof api, "listConnections">["connections"][number];
type RecordItem = ApiResponse<typeof api, "listExecutionRecords">["records"][number];
type OfficialConnection = ApiResponse<
  typeof api,
  "listOfficialConnections"
>["connections"][number];
type Status = Connection["status"];
type Placement = Connection["placement"];

const STATUS_LABEL: Record<Status, string> = {
  pending_registration: "待认证",
  registered: "已认证",
  invalid: "验证未通过",
  pending_delete: "待删除",
};

const STATUS_STYLE: Record<Status, string> = {
  pending_registration:
    "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
  registered:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  invalid:
    "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900",
  pending_delete:
    "bg-zinc-100 text-zinc-600 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
};

/** 卡片/详情的状态文案：明确当前卡在哪一步、用户下一步做什么，不含糊。 */
function statusLabelOf(c: Connection): string {
  if (c.executable) return "已认证";
  if (c.status === "pending_delete") return "待删除";
  if (c.status === "invalid") return "验证未通过 · 待重新认证";
  // registered 是历史记录，同样只差填 token 完成认证。
  if (c.status === "registered" || c.authLink) return "待填写 token 完成认证";
  return "待 MM 同步认证链接";
}

function statusStyleOf(c: Connection): string {
  if (!c.executable && c.status !== "invalid" && c.status !== "pending_delete") {
    return "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900";
  }
  return STATUS_STYLE[c.status];
}

/**
 * 三步进度（只填一次 token）：登记信息 → 填写 token 完成认证 → MM 验证。
 * 记录存在即第 1 步完成；未可执行时第 2 步为当前步；MM 实测通过后三步全完成。
 */
function ConnectionSteps({ connection }: { connection: Connection }) {
  const executable = connection.executable;
  const steps = [
    { label: "登记信息", state: "done" },
    { label: "填写 token 完成认证", state: executable ? "done" : "current" },
    { label: "MM 验证", state: executable ? "done" : "todo" },
  ] as const;
  return (
    <ol aria-label="对接进度" className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[11px] leading-none">
      {steps.map((step, i) => (
        <li key={step.label} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden className="h-px w-1.5 bg-[var(--border)]" />}
          <span
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 ring-1 ${
              step.state === "done"
                ? "bg-emerald-50 font-medium text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
                : step.state === "current"
                  ? "bg-amber-50 font-medium text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900"
                  : "bg-[var(--surface-alt)] text-[var(--dim)] ring-[var(--border)]"
            }`}
          >
            {step.state === "done" ? (
              <CheckCircle2 size={11} />
            ) : (
              <span className="flex h-[11px] w-[11px] items-center justify-center text-[9px] font-semibold">
                {i + 1}
              </span>
            )}
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * 「填写 token 完成认证」主按钮：打开 MM 同步进 Space 的平台认证链接（新窗口），
 * 用户只在这里填一次 token，密文直接进平台安全凭证库，不经过 Space。
 * 无链接时禁用并提示等待 MM 同步，绝不让用户面对无下一步的状态。
 */
function AuthKeyButton({ connection }: { connection: Connection }) {
  if (!connection.authLink) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled
          aria-label="填写 token 完成认证（等待 MM 同步链接）"
          className="inline-flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium text-[var(--dim)]"
        >
          <ExternalLink size={14} /> 填写 token 完成认证
        </button>
      </span>
    );
  }
  return (
    <a
      href={connection.authLink}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
    >
      <ExternalLink size={14} /> 填写 token 完成认证
    </a>
  );
}

/**
 * 官方连接卡片（只读）：只展示已成功连接的官方服务，带「官方」标识与
 * token 连接区分；不可编辑/删除，管理去 Muse 设置。
 */
function OfficialConnectionCard({ connection }: { connection: OfficialConnection }) {
  const Icon = /mail/i.test(connection.name)
    ? Mail
    : /opentable/i.test(connection.name)
      ? UtensilsCrossed
      : BadgeCheck;
  return (
    <article className="rounded-[28px] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]">
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate font-semibold" title={connection.name}>
              {connection.name}
            </h3>
            {connection.connectedDate && (
              <span
                title={`连接日期 ${connection.connectedDate}`}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--surface)] px-2 py-1 text-[11px] leading-none tabular-nums text-[var(--dim)] ring-1 ring-[var(--border)]"
              >
                <Clock size={11} aria-hidden />
                <time dateTime={connection.connectedDate}>
                  {connection.connectedDate.replaceAll("-", "/")}
                </time>
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-medium text-[var(--on-accent)]">
              <BadgeCheck size={12} aria-hidden /> 官方
            </span>
            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
              已连接
            </span>
            {connection.account && (
              <p className="min-w-0 truncate text-sm text-[var(--dim)]" title={connection.account}>
                {connection.account}
              </p>
            )}
          </div>
          {connection.description && (
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              {connection.description}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

const PLACEMENT_LABEL: Record<Placement, string> = {
  bearer: "Bearer 头",
  x_api_key: "X-API-Key 头",
  custom_header: "自定义头",
  query_param: "查询参数",
};

const OP_LABEL: Record<RecordItem["opType"], string> = {
  registration: "登记",
  verify: "验证调用",
  business: "业务调用",
  rotate: "更换",
  revoke: "撤销",
  delete: "删除",
};

const RESULT_LABEL: Record<RecordItem["result"], string> = {
  success: "成功",
  failed: "失败",
  pending: "待执行",
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 创建时间标识：放在标题右上侧的小号徽标，不单独占一行。 */
function TimeBadge({ iso, className = "" }: { iso: string; className?: string }) {
  const label = formatTime(iso);
  return (
    <span
      title={`创建时间 ${label}`}
      aria-label={`创建时间 ${label}`}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-2 py-1 text-[11px] leading-none tabular-nums text-[var(--dim)] ring-1 ring-[var(--border)] ${className}`}
    >
      <Clock size={11} aria-hidden />
      <time dateTime={iso}>{label}</time>
    </span>
  );
}

function formatSize(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 保留数据里的 owner/repo（GitHub 仓库标识，不展示），没有则为空；用于判断仓库文件入口。 */
function repoSlugOf(connection: Connection): string {
  const match = connection.project.match(/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (!match) return "";
  const owner = match[1] ?? "";
  const repo = (match[2] ?? "").replace(/\.git$/, "");
  return owner && repo ? `${owner}/${repo}` : "";
}

/** 已认证的 GitHub 连接且关联了仓库，才有查看仓库文件入口。 */
function canViewRepoFiles(connection: Connection): boolean {
  const isGitHub =
    /github/i.test(connection.service) || /github\.com/i.test(connection.target);
  // 只有「已认证」后才出现执行入口：MM 用已存 token 直接执行，
  // 清单快照同步回 Space 在这里看，用户不用再填 token。
  return (
    connection.status === "registered" &&
    connection.executable &&
    isGitHub &&
    repoSlugOf(connection) !== ""
  );
}

const inputClass =
  "soft-focus w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--text)] caret-[var(--text)] outline-none placeholder:text-[var(--dim)]";
const labelClass = "mb-1.5 block text-sm font-medium text-[var(--text)]";

function Modal({
  title,
  onClose,
  headerExtra,
  children,
}: {
  title: string;
  onClose: () => void;
  /** 标题右上侧的附加标识（如创建时间徽标），在关闭按钮左侧。 */
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[10px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="modal-panel max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-[var(--surface)] p-5 pb-safe sm:rounded-[28px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center gap-2.5">
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-[var(--text)]">{title}</h2>
          {headerExtra}
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"connections" | "records">("connections");
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "pending_auth" | "executable" | "invalid" | "pending_delete">("all");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Connection | null>(null);
  const [viewing, setViewing] = useState<Connection | null>(null);
  // 更换 token：确认后重置为待认证，MM 同步新链接，用户在平台页填一次新 token。
  const [replacing, setReplacing] = useState<Connection | null>(null);
  // 更新：已认证连接可更新名称/权限说明/备注，其余元数据锁定只读。
  const [updating, setUpdating] = useState<Connection | null>(null);
  const [deleting, setDeleting] = useState<Connection | null>(null);
  // 用 token 直接执行「查看仓库文件」的连接。
  const [executing, setExecuting] = useState<Connection | null>(null);

  const connectionsQuery = useQuery({
    queryKey: ["connections"],
    queryFn: () => api.listConnections({}),
  });
  const recordsQuery = useQuery({
    queryKey: ["records"],
    queryFn: () => api.listExecutionRecords({ limit: 100 }),
  });
  const officialQuery = useQuery({
    queryKey: ["officialConnections"],
    queryFn: () => api.listOfficialConnections({}),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["connections"] });
    void queryClient.invalidateQueries({ queryKey: ["records"] });
  };

  // 刷新：手动点按钮或自动（每 15 秒 + 切回页面时）重新拉取
  // 连接 / 执行记录 / 仓库清单快照。弹窗打开或正在输入时自动刷新暂停，
  // 不打断操作；手动刷新完成后顶部居中 toast 提示。
  const [refreshing, setRefreshing] = useState(false);
  const modalOpen = Boolean(
    showCreate || editing || viewing || replacing || updating || deleting || executing,
  );
  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        connectionsQuery.refetch({ throwOnError: true }),
        recordsQuery.refetch({ throwOnError: true }),
        officialQuery.refetch({ throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: ["repoSnapshot"] }),
      ]);
      setNotice({ kind: "ok", text: "已刷新" });
    } catch (e) {
      setNotice({
        kind: "err",
        text: `刷新失败：${e instanceof Error ? e.message : "请重试"}`,
      });
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (modalOpen) return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT")
      ) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["connections"] });
      void queryClient.invalidateQueries({ queryKey: ["records"] });
      void queryClient.invalidateQueries({ queryKey: ["officialConnections"] });
      void queryClient.invalidateQueries({ queryKey: ["repoSnapshot"] });
    };
    const timer = window.setInterval(tick, 15000);
    // 在新页面填完 token 切回来时立刻刷新，不用等下一个 15 秒。
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [modalOpen, queryClient]);

  // 登记信息（不填 token）：成功关弹窗，提示等待 MM 同步认证链接。
  const createMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.createConnection>[0]) => api.createConnection(args),
    onSuccess: () => {
      setShowCreate(false);
      setNotice({
        kind: "ok",
        text: "已登记。等 MM 同步认证链接后，点「填写 token 完成认证」填一次即可",
      });
      invalidate();
    },
    onError: (e) => setNotice({ kind: "err", text: `登记失败：${e.message}` }),
  });

  const updateMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.updateConnection>[0]) => api.updateConnection(args),
    onSuccess: () => {
      setEditing(null);
      setNotice({ kind: "ok", text: "已保存" });
      invalidate();
    },
    onError: (e) => setNotice({ kind: "err", text: `保存失败：${e.message}` }),
  });

  // 更换 token：重置为待认证，等待 MM 同步新认证链接。
  const replaceMutation = useMutation({
    mutationFn: (id: number) => api.requestKeyReplacement({ id }),
    onSuccess: () => {
      setReplacing(null);
      setNotice({
        kind: "ok",
        text: "已发起更换，等 MM 同步新链接后填一次新 token",
      });
      invalidate();
    },
    onError: (e) => setNotice({ kind: "err", text: `发起更换失败：${e.message}` }),
  });

  const updateRegisteredMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.updateRegisteredConnection>[0]) =>
      api.updateRegisteredConnection(args),
    onSuccess: (_data, args) => {
      setUpdating(null);
      setViewing((v) =>
        v && v.id === args.id
          ? { ...v, name: args.name, permissionNote: args.permissionNote, note: args.note }
          : v,
      );
      setNotice({ kind: "ok", text: "已更新" });
      invalidate();
    },
    onError: (e) => setNotice({ kind: "err", text: `更新失败：${e.message}` }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteConnection({ id }),
    onSuccess: () => {
      setDeleting(null);
      setNotice({
        kind: "ok",
        text: "记录已删除，待 MM 跟进三处解除；请去 Muse 设置解除关联、去服务方撤销 token",
      });
      invalidate();
    },
    onError: (e) => setNotice({ kind: "err", text: `删除失败：${e.message}` }),
  });

  const connections = useMemo(() => connectionsQuery.data?.connections ?? [], [connectionsQuery.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((c) => {
      if (statusFilter === "pending_auth" && (c.executable || c.status === "invalid" || c.status === "pending_delete")) return false;
      if (statusFilter === "executable" && !c.executable) return false;
      if (statusFilter === "invalid" && c.status !== "invalid") return false;
      if (statusFilter === "pending_delete" && c.status !== "pending_delete") return false;
      if (!q) return true;
      return [c.name, c.service, c.target, c.permissionNote, c.note]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [connections, search, statusFilter]);

  // 官方连接只读区：只含已成功连接的；随搜索过滤，
  // 状态筛选为「待认证/验证未通过/待删除」时不展示（它们都已连接）。
  const officialConnections = useMemo(() => {
    if (statusFilter !== "all" && statusFilter !== "executable") return [];
    const q = search.trim().toLowerCase();
    const all = officialQuery.data?.connections ?? [];
    if (!q) return all;
    return all.filter((c) =>
      [c.name, c.account, c.description].join(" ").toLowerCase().includes(q),
    );
  }, [officialQuery.data, search, statusFilter]);

  const records = recordsQuery.data?.records ?? [];
  const executableCount = connections.filter((c) => c.executable).length;
  const pendingAuthCount = connections.filter(
    (c) => !c.executable && c.status !== "pending_delete",
  ).length;

  // 成功提示自动消失；失败提示保留到手动关闭，方便看清原因。
  useEffect(() => {
    if (!notice || notice.kind !== "ok") return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10 pt-5 sm:px-6">
        {/* 原则说明 */}
        <section className="rounded-[28px] bg-[var(--accent)] p-5 text-[var(--on-accent)] sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 dark:bg-black/10">
              <ShieldCheck size={22} />
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold leading-snug">Token 权限管理</h1>
              <p className="mt-1 text-sm leading-relaxed opacity-80">
                登记信息 → 填一次 token 完成认证 → MM 验证后可直接执行。token 密文存平台安全凭证库，
                不经过 Space
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 dark:bg-black/10">
              <KeyRound size={14} /> {connections.length} 条连接
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 dark:bg-black/10">
              <Zap size={14} /> {executableCount} 条已认证
            </span>
            {pendingAuthCount > 0 && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 dark:bg-black/10">
                <ExternalLink size={14} /> {pendingAuthCount} 条待认证
              </span>
            )}
            <span className="ml-auto inline-flex items-center gap-2">
              <button
                type="button"
                aria-label="刷新数据"
                title="刷新（每 15 秒自动刷新）"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-4 py-2 font-medium transition hover:bg-white/25 disabled:opacity-60 dark:bg-black/10 dark:hover:bg-black/20"
              >
                <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
                {refreshing ? "刷新中" : "刷新"}
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--on-accent)] px-4 py-2 font-medium text-[var(--accent)] transition hover:opacity-85"
              >
                <Plus size={16} /> 新增连接
              </button>
            </span>
          </div>
        </section>

        {notice && (
          // 顶部提示：固定在视口顶部水平居中，左右留对称边距，手机不溢出。
          <div className="pointer-events-none fixed inset-x-0 top-safe-offset-4 z-[60] flex justify-center px-4">
            <div
              role="status"
              className={`toast-panel pointer-events-auto relative flex w-full max-w-xl items-center justify-center gap-2.5 rounded-[28px] py-3 pl-12 pr-12 text-center text-sm leading-relaxed shadow-lg shadow-black/10 ring-1 ${
                notice.kind === "ok"
                  ? "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-900"
                  : "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-900"
              }`}
            >
              {notice.kind === "ok" ? (
                <CheckCircle2 size={17} className="shrink-0" />
              ) : (
                <XCircle size={17} className="shrink-0" />
              )}
              <p className="min-w-0 text-center">{notice.text}</p>
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => setNotice(null)}
                className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full opacity-70 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {/* 标签页 */}
        <div className="mt-5 flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
          {(
            [
              { key: "connections", label: "连接列表", icon: <KeyRound size={15} /> },
              { key: "records", label: "执行记录", icon: <History size={15} /> },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition ${
                tab === t.key
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
              }`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {tab === "connections" ? (
          <>
            {/* 工具栏：筛选在左，搜索框占筛选右侧剩余区域（同一行；
                手机窄屏搜索框整行换到下一行，仍在同一工具栏内，不单独成块） */}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div
                role="group"
                aria-label="状态筛选"
                className="flex max-w-full flex-wrap items-center gap-1.5 sm:gap-2"
              >
                <ListFilter size={15} className="shrink-0 text-[var(--dim)]" />
                {(
                  [
                    { key: "all", label: "全部" },
                    { key: "pending_auth", label: "待认证" },
                    { key: "executable", label: "已认证" },
                    { key: "invalid", label: "验证未通过" },
                    { key: "pending_delete", label: "待删除" },
                  ] as const
                ).map(
                  (s) => (
                    <button
                      key={s.key}
                      type="button"
                      aria-pressed={statusFilter === s.key}
                      onClick={() => setStatusFilter(s.key)}
                      className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] transition sm:px-3.5 sm:text-sm ${
                        statusFilter === s.key
                          ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                          : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                      }`}
                    >
                      {s.label}
                    </button>
                  ),
                )}
              </div>
              <div className="search-shell soft-focus-within relative flex min-w-[220px] flex-1 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-4">
                <Search size={17} className="search-icon shrink-0 text-[var(--dim)]" />
                <input
                  ref={searchInputRef}
                  aria-label="搜索连接"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索名称、服务…"
                  autoComplete="off"
                  className="w-full min-w-0 bg-transparent py-2.5 pr-10 text-sm text-[var(--text)] caret-[var(--text)] outline-none placeholder:text-[var(--dim)]"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    // mousedown 先拦截，避免输入框失焦；点击清空后焦点仍留在搜索框。
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setSearch("");
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-1.5 top-1/2 flex h-7 w-7 min-h-0 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>

            {/* 列表 */}
            <div className="mt-4 space-y-3">
              {connectionsQuery.isPending && (
                <p className="rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center text-sm text-[var(--dim)]">
                  正在加载连接记录…
                </p>
              )}
              {connectionsQuery.isError && (
                <div className="rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
                  <p className="text-sm text-[var(--dim)]">加载失败：{connectionsQuery.error.message}</p>
                  <button
                    type="button"
                    onClick={() => void connectionsQuery.refetch()}
                    className="mt-3 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
                  >
                    重新加载
                  </button>
                </div>
              )}
              {!connectionsQuery.isPending && !connectionsQuery.isError && filtered.length === 0 && (
                <div className="rounded-[28px] border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-12 text-center">
                  <KeyRound size={28} className="mx-auto text-[var(--dim)]" />
                  <p className="mt-3 font-medium">
                    {connections.length === 0 ? "还没有任何 token 连接" : "没有符合条件的连接"}
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
                    {connections.length === 0
                      ? "点「新增连接」登记信息，token 之后只填一次"
                      : "换个关键词或状态筛选试试"}
                  </p>
                  {connections.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCreate(true)}
                      className="mt-4 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
                    >
                      <Plus size={15} /> 新增连接
                    </button>
                  )}
                </div>
              )}
              {filtered.map((c) => (
                <article
                  key={c.id}
                  className="rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-5"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--on-accent)]">
                      <KeyRound size={20} />
                    </span>
                    <div className="min-w-0 flex-1">
                      {/* 标题行：标题可收缩截断，创建时间标识固定在右上侧，不单独成行。 */}
                      <div className="flex items-center gap-2">
                        <h2 className="min-w-0 flex-1 truncate font-semibold" title={c.name}>
                          {c.name}
                        </h2>
                        <TimeBadge iso={c.createdAt} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${statusStyleOf(c)}`}
                        >
                          {statusLabelOf(c)}
                        </span>
                        <p className="min-w-0 truncate text-sm text-[var(--dim)]">
                          {c.service} · {PLACEMENT_LABEL[c.placement]}
                          {c.placementDetail ? `（${c.placementDetail}）` : ""}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4">
                    <ConnectionSteps connection={c} />
                  </div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex gap-2">
                      <dt className="w-20 shrink-0 text-[var(--dim)]">目标地址</dt>
                      <dd className="min-w-0 truncate font-mono text-[13px] leading-5" title={c.target}>
                        {c.target}
                      </dd>
                    </div>
                    {c.permissionNote && (
                      <div className="flex gap-2">
                        <dt className="w-20 shrink-0 text-[var(--dim)]">权限说明</dt>
                        <dd className="min-w-0 leading-relaxed">{c.permissionNote}</dd>
                      </div>
                    )}
                    {c.note && (
                      <div className="flex gap-2">
                        <dt className="w-20 shrink-0 text-[var(--dim)]">备注</dt>
                        <dd className="min-w-0 leading-relaxed text-[var(--dim)]">{c.note}</dd>
                      </div>
                    )}
                  </dl>

                  {((!c.executable && c.status !== "pending_delete" && c.authLink) ||
                    c.executable) && (
                    <div className="mt-3">
                      {!c.executable && c.status !== "pending_delete" && c.authLink && (
                        <p className="text-sm leading-relaxed text-[var(--dim)]">
                          填完告诉 MM，MM 验证通过后即可执行
                        </p>
                      )}
                      {c.executable && (
                        <p className="flex items-center gap-1.5 text-sm leading-relaxed text-[var(--dim)]">
                          <Zap size={14} className="shrink-0" />
                          MM 验证通过{c.executableAt ? `（${formatTime(c.executableAt)}）` : ""}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {c.status === "pending_delete" ? (
                      <button
                        type="button"
                        onClick={() => setViewing(c)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
                      >
                        <Eye size={14} /> 预览
                      </button>
                    ) : (
                      <>
                        {!c.executable && <AuthKeyButton connection={c} />}
                        {canViewRepoFiles(c) && (
                          <button
                            type="button"
                            onClick={() => setExecuting(c)}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
                          >
                            <FolderGit2 size={14} /> 查看仓库文件
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setViewing(c)}
                          className={
                            canViewRepoFiles(c) || !c.executable
                              ? "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                              : "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
                          }
                        >
                          <Eye size={14} /> 预览
                        </button>
                        {(c.status === "pending_registration" || c.status === "invalid") && (
                          <button
                            type="button"
                            onClick={() => setEditing(c)}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                          >
                            <Pencil size={14} /> 编辑信息
                          </button>
                        )}
                        {c.status === "registered" && (
                          <button
                            type="button"
                            onClick={() => setUpdating(c)}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                          >
                            <Pencil size={14} /> 更新
                          </button>
                        )}
                        {c.status === "registered" && (
                          <button
                            type="button"
                            onClick={() => setReplacing(c)}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                          >
                            <RefreshCw size={14} /> 更换 token
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleting(c)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-red-200 px-4 py-2 text-sm text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 size={14} /> 删除
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {/* 官方连接（只读）：只加入已成功连接的官方服务 */}
            {officialConnections.length > 0 && (
              <section aria-label="官方连接" className="mt-8">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
                  <h2 className="flex items-center gap-1.5 font-semibold">
                    <BadgeCheck size={17} aria-hidden /> 官方连接
                  </h2>
                  <span className="text-sm text-[var(--dim)]">
                    已成功连接 · 只读，管理去 Muse 设置
                  </span>
                </div>
                <div className="mt-3 space-y-3">
                  {officialConnections.map((c) => (
                    <OfficialConnectionCard key={c.id} connection={c} />
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <section className="mt-4 rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-5">
            {recordsQuery.isPending && (
              <p className="py-8 text-center text-sm text-[var(--dim)]">正在加载执行记录…</p>
            )}
            {recordsQuery.isError && (
              <div className="py-8 text-center">
                <p className="text-sm text-[var(--dim)]">加载失败：{recordsQuery.error.message}</p>
                <button
                  type="button"
                  onClick={() => void recordsQuery.refetch()}
                  className="mt-3 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
                >
                  重新加载
                </button>
              </div>
            )}
            {!recordsQuery.isPending && !recordsQuery.isError && records.length === 0 && (
              <div className="py-10 text-center">
                <History size={28} className="mx-auto text-[var(--dim)]" />
                <p className="mt-3 font-medium">还没有执行记录</p>
              </div>
            )}
            <ol className="relative space-y-5">
              {records.map((r, i) => (
                <li key={r.id} className="relative flex gap-3.5">
                  {i < records.length - 1 && (
                    <span className="absolute left-[7px] top-5 h-[calc(100%-8px)] w-px bg-[var(--border)]" />
                  )}
                  <span
                    className={`relative z-10 mt-1.5 h-[15px] w-[15px] shrink-0 rounded-full ring-4 ring-[var(--surface)] ${
                      r.result === "success"
                        ? "bg-emerald-500"
                        : r.result === "failed"
                          ? "bg-red-500"
                          : "bg-amber-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 truncate font-medium">{r.connectionName}</span>
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs">
                        {OP_LABEL[r.opType]}
                      </span>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                          r.result === "success"
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
                            : r.result === "failed"
                              ? "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900"
                              : "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900"
                        }`}
                      >
                        {RESULT_LABEL[r.result]}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">{formatTime(r.createdAt)}</p>
                    {r.note && <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{r.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

      </main>

      {showCreate && (
        <CreateForm
          pending={createMutation.isPending}
          onClose={() => setShowCreate(false)}
          onSubmit={(args) => createMutation.mutateAsync(args)}
        />
      )}
      {viewing && (
        <ViewDetail
          connection={viewing}
          records={records.filter((r) => r.connectionId === viewing.id)}
          onClose={() => setViewing(null)}
          onUpdate={
            viewing.status === "registered" ? () => setUpdating(viewing) : undefined
          }
        />
      )}
      {editing && (
        <EditForm
          connection={editing}
          pending={updateMutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(args) => updateMutation.mutate(args)}
        />
      )}
      {updating && (
        <UpdateRegisteredForm
          connection={updating}
          pending={updateRegisteredMutation.isPending}
          onClose={() => setUpdating(null)}
          onSubmit={(args) =>
            updateRegisteredMutation.mutate({ id: updating.id, ...args })
          }
        />
      )}
      {replacing && (
        <Modal title={`更换 token · ${replacing.name}`} onClose={() => setReplacing(null)}>
          <p className="text-center text-sm leading-relaxed text-[var(--dim)]">
            确认后回到待认证：MM 同步新链接，你填一次新 token 重新认证；期间暂停执行
          </p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => setReplacing(null)}
              className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={replaceMutation.isPending}
              onClick={() => replaceMutation.mutate(replacing.id)}
              className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
            >
              {replaceMutation.isPending ? "处理中…" : "确认更换"}
            </button>
          </div>
        </Modal>
      )}
      {executing && (
        <RepoFilesForm connection={executing} onClose={() => setExecuting(null)} />
      )}
      {deleting && (
        <Modal title="删除这条连接？" onClose={() => setDeleting(null)}>
          <p className="text-center text-sm leading-relaxed text-[var(--dim)]">
            删除「{deleting.name}」的 Space 记录，并生成待 MM 执行操作跟进
          </p>
          <div className="mt-3 rounded-3xl bg-red-50 px-5 py-3.5 text-sm leading-relaxed text-red-800 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900">
            <p className="text-center font-medium">彻底失效要三处都清干净：</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">
              <li>Space 记录（这一步）；</li>
              <li>Muse 设置：解除自定义连接器关联；</li>
              <li>{deleting.service}：撤销这个 token</li>
            </ol>
          </div>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => setDeleting(null)}
              className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deleting.id)}
              className="flex-1 whitespace-nowrap rounded-full bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
            >
              {deleteMutation.isPending ? "处理中…" : "确认删除"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CreateForm({
  pending,
  onClose,
  onSubmit,
}: {
  pending: boolean;
  onClose: () => void;
  onSubmit: (args: Parameters<typeof api.createConnection>[0]) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [service, setService] = useState("");
  const [target, setTarget] = useState("");
  const [placement, setPlacement] = useState<Placement>("bearer");
  const [placementDetail, setPlacementDetail] = useState("");
  const [permissionNote, setPermissionNote] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) return setError("请填写名称");
    if (!service.trim()) return setError("请填写服务");
    if (!target.trim()) return setError("请填写目标地址");
    setError("");
    try {
      await onSubmit({
        name: name.trim(),
        service: service.trim(),
        target: target.trim(),
        placement,
        placementDetail: placementDetail.trim(),
        permissionNote: permissionNote.trim(),
        note: note.trim(),
      });
    } catch (err) {
      setError(`登记失败：${err instanceof Error ? err.message : "请重试"}`);
    }
  };

  return (
    <Modal title="新增 token 连接" onClose={onClose}>
      <p className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-center text-sm leading-relaxed text-[var(--dim)]">
        只填信息，不填 token。登记后 MM 同步认证链接，你填一次 token 完成认证
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="create-name" className={labelClass}>
            名称 *
          </label>
          <input
            id="create-name"
            {...FIELDS.createConnection.name}
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="如 GitHub（主仓库）"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-service" className={labelClass}>
              服务 *
            </label>
            <input
              id="create-service"
              {...FIELDS.createConnection.service}
              className={inputClass}
              value={service}
              onChange={(e) => setService(e.target.value)}
              placeholder="如 GitHub / OpenAI"
            />
          </div>
          <div>
            <label htmlFor="create-target" className={labelClass}>
              目标地址 *
            </label>
            <input
              id="create-target"
              {...FIELDS.createConnection.target}
              className={`${inputClass} font-mono text-[13px]`}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="如 api.github.com"
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-placement" className={labelClass}>
              token 放置方式
            </label>
            <select
              id="create-placement"
              className={inputClass}
              value={placement}
              onChange={(e) => setPlacement(e.target.value as Placement)}
            >
              <option value="bearer">Bearer 头</option>
              <option value="x_api_key">X-API-Key 头</option>
              <option value="custom_header">自定义头</option>
              <option value="query_param">查询参数</option>
            </select>
          </div>
          <div>
            <label htmlFor="create-placement-detail" className={labelClass}>
              放置细节（可选）
            </label>
            <input
              id="create-placement-detail"
              {...FIELDS.createConnection.placementDetail}
              className={inputClass}
              value={placementDetail}
              onChange={(e) => setPlacementDetail(e.target.value)}
              placeholder="如头名 Authorization"
            />
          </div>
        </div>
        <div>
          <label htmlFor="create-permission" className={labelClass}>
            权限说明
          </label>
          <textarea
            id="create-permission"
            {...FIELDS.createConnection.permissionNote}
            className={`${inputClass} min-h-20 resize-y`}
            value={permissionNote}
            onChange={(e) => setPermissionNote(e.target.value)}
            placeholder="如只读、仅限某个仓库、读写范围、过期时间…"
          />
        </div>
        <div>
          <label htmlFor="create-note" className={labelClass}>
            备注
          </label>
          <textarea
            id="create-note"
            {...FIELDS.createConnection.note}
            className={`${inputClass} min-h-16 resize-y`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="其他需要记下的事"
          />
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-3xl bg-red-50 px-5 py-3.5 text-center text-sm leading-relaxed text-red-800 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900"
          >
            {error}
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
          >
            {pending ? "登记中…" : "登记信息"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditForm({
  connection,
  pending,
  onClose,
  onSubmit,
}: {
  connection: Connection;
  pending: boolean;
  onClose: () => void;
  onSubmit: (args: Parameters<typeof api.updateConnection>[0]) => void;
}) {
  const [name, setName] = useState(connection.name);
  const [service, setService] = useState(connection.service);
  const [target, setTarget] = useState(connection.target);
  const [placement, setPlacement] = useState<Placement>(connection.placement);
  const [placementDetail, setPlacementDetail] = useState(connection.placementDetail);
  const [permissionNote, setPermissionNote] = useState(connection.permissionNote);
  const [note, setNote] = useState(connection.note);
  const [error, setError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) return setError("请填写名称");
    if (!service.trim()) return setError("请填写服务");
    if (!target.trim()) return setError("请填写目标地址");
    setError("");
    onSubmit({
      id: connection.id,
      name: name.trim(),
      service: service.trim(),
      target: target.trim(),
      placement,
      placementDetail: placementDetail.trim(),
      permissionNote: permissionNote.trim(),
      // 关联项目数据保留不展示，编辑时原样带回。
      project: connection.project,
      note: note.trim(),
    });
  };

  return (
    <Modal title={`编辑信息 · ${connection.name}`} onClose={onClose}>
      <p className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-center text-sm leading-relaxed text-[var(--dim)]">
        未完成认证前可改信息；token 不在这里填
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="edit-name" className={labelClass}>
            名称 *
          </label>
          <input
            id="edit-name"
            {...FIELDS.updateConnection.name}
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="edit-service" className={labelClass}>
              服务 *
            </label>
            <input
              id="edit-service"
              {...FIELDS.updateConnection.service}
              className={inputClass}
              value={service}
              onChange={(e) => setService(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="edit-target" className={labelClass}>
              目标地址 *
            </label>
            <input
              id="edit-target"
              {...FIELDS.updateConnection.target}
              className={`${inputClass} font-mono text-[13px]`}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="edit-placement" className={labelClass}>
              token 放置方式
            </label>
            <select
              id="edit-placement"
              className={inputClass}
              value={placement}
              onChange={(e) => setPlacement(e.target.value as Placement)}
            >
              <option value="bearer">Bearer 头</option>
              <option value="x_api_key">X-API-Key 头</option>
              <option value="custom_header">自定义头</option>
              <option value="query_param">查询参数</option>
            </select>
          </div>
          <div>
            <label htmlFor="edit-placement-detail" className={labelClass}>
              放置细节（可选）
            </label>
            <input
              id="edit-placement-detail"
              {...FIELDS.updateConnection.placementDetail}
              className={inputClass}
              value={placementDetail}
              onChange={(e) => setPlacementDetail(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label htmlFor="edit-permission" className={labelClass}>
            权限说明
          </label>
          <textarea
            id="edit-permission"
            {...FIELDS.updateConnection.permissionNote}
            className={`${inputClass} min-h-20 resize-y`}
            value={permissionNote}
            onChange={(e) => setPermissionNote(e.target.value)}
            placeholder="如只读、仅限某个仓库、读写范围、过期时间…"
          />
        </div>
        <div>
          <label htmlFor="edit-note" className={labelClass}>
            备注
          </label>
          <textarea
            id="edit-note"
            {...FIELDS.updateConnection.note}
            className={`${inputClass} min-h-16 resize-y`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="text-center text-sm leading-relaxed text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
          >
            {pending ? "保存中…" : "保存信息"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** 更新弹窗：已认证连接可更新名称/权限说明/备注，其余锁定只读；更新记执行记录。 */
function UpdateRegisteredForm({
  connection,
  pending,
  onClose,
  onSubmit,
}: {
  connection: Connection;
  pending: boolean;
  onClose: () => void;
  onSubmit: (args: { name: string; permissionNote: string; note: string }) => void;
}) {
  const [name, setName] = useState(connection.name);
  const [permissionNote, setPermissionNote] = useState(connection.permissionNote);
  const [note, setNote] = useState(connection.note);
  const [error, setError] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) return setError("请填写名称");
    setError("");
    onSubmit({
      name: name.trim(),
      permissionNote: permissionNote.trim(),
      note: note.trim(),
    });
  };
  return (
    <Modal title={`更新 · ${connection.name}`} onClose={onClose}>
      <p className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-center text-sm leading-relaxed text-[var(--dim)]">
        可更新名称、权限说明、备注，其余信息锁定只读；更新会记一条执行记录
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="update-name" className={labelClass}>
            名称 *
          </label>
          <input
            id="update-name"
            {...FIELDS.updateRegisteredConnection.name}
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="如 My_GitHub"
          />
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="update-permission" className={labelClass}>
            权限说明
          </label>
          <textarea
            id="update-permission"
            {...FIELDS.updateRegisteredConnection.permissionNote}
            className={`${inputClass} min-h-20 resize-y`}
            value={permissionNote}
            onChange={(e) => setPermissionNote(e.target.value)}
            placeholder="如只读、仅限某个仓库、读写范围、过期时间…"
          />
        </div>
        <div>
          <label htmlFor="update-note" className={labelClass}>
            备注
          </label>
          <textarea
            id="update-note"
            {...FIELDS.updateRegisteredConnection.note}
            className={`${inputClass} min-h-16 resize-y`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="其他需要记下的事"
          />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
          >
            {pending ? "保存中…" : "保存更新"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ViewDetail({
  connection,
  records,
  onClose,
  onUpdate,
}: {
  connection: Connection;
  records: RecordItem[];
  onClose: () => void;
  onUpdate?: () => void;
}) {
  const showSnapshot = canViewRepoFiles(connection);
  const snapshotQuery = useQuery({
    queryKey: ["repoSnapshot", connection.id],
    queryFn: () => api.getRepoSnapshot({ connectionId: connection.id }),
    enabled: showSnapshot,
  });
  const snapshot = snapshotQuery.data?.snapshot ?? null;
  const rows: { label: string; value: ReactNode }[] = [
    {
      label: "状态",
      value: (
        <span
          className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${statusStyleOf(connection)}`}
        >
          {statusLabelOf(connection)}
        </span>
      ),
    },
    { label: "服务", value: connection.service },
    {
      label: "目标地址",
      value: <span className="break-all font-mono text-[13px]">{connection.target}</span>,
    },
    {
      label: "放置方式",
      value: `${PLACEMENT_LABEL[connection.placement]}${connection.placementDetail ? `（${connection.placementDetail}）` : ""}`,
    },
    ...(connection.permissionNote
      ? [{ label: "权限说明", value: connection.permissionNote }]
      : []),
    ...(connection.note ? [{ label: "备注", value: connection.note }] : []),
    ...(connection.executable && connection.executableAt
      ? [{ label: "验证时间", value: formatTime(connection.executableAt) }]
      : []),
    { label: "更新时间", value: formatTime(connection.updatedAt) },
  ];
  return (
    <Modal
      title={`预览 · ${connection.name}`}
      onClose={onClose}
      headerExtra={<TimeBadge iso={connection.createdAt} />}
    >
      <div className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5">
        <div className="flex justify-center">
          <ConnectionSteps connection={connection} />
        </div>
        {!connection.executable && connection.status !== "pending_delete" && (
          <p className="mt-2.5 text-center text-sm leading-relaxed text-[var(--dim)]">
            {connection.authLink
              ? "点卡片上的「填写 token 完成认证」填一次 token，填完告诉 MM 验证"
              : "等待 MM 同步认证链接"}
          </p>
        )}
        {connection.status === "registered" && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-center text-sm leading-relaxed text-[var(--dim)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock size={15} className="shrink-0" />
              {connection.executable
                ? "已认证锁定：名称、权限说明、备注可更新，其余只读。更换 token 走卡片上的「更换 token」"
                : "已认证锁定：名称、权限说明、备注可更新，其余只读"}
            </span>
            {onUpdate && (
              <button
                type="button"
                onClick={onUpdate}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm text-[var(--text)] transition hover:bg-[var(--surface-alt)]"
              >
                <Pencil size={13} /> 更新
              </button>
            )}
          </div>
        )}
      </div>
      <dl className="space-y-2.5 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-2">
            <dt className="w-20 shrink-0 text-[var(--dim)]">{row.label}</dt>
            <dd className="min-w-0 leading-relaxed">{row.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-6 text-sm font-semibold">这条连接的执行记录</h3>
      {records.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">还没有执行记录</p>
      ) : (
        <ol className="mt-3 space-y-4">
          {records.map((r) => (
            <li key={r.id} className="flex gap-3">
              <span
                className={`mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full ${
                  r.result === "success"
                    ? "bg-emerald-500"
                    : r.result === "failed"
                      ? "bg-red-500"
                      : "bg-amber-500"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs">
                    {OP_LABEL[r.opType]}
                  </span>
                  <span className="text-xs text-[var(--dim)]">
                    {RESULT_LABEL[r.result]} · {formatTime(r.createdAt)}
                  </span>
                </div>
                {r.note && (
                  <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{r.note}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {showSnapshot && (
        <>
          <h3 className="mt-6 text-sm font-semibold">仓库清单快照</h3>
          {snapshotQuery.isPending ? (
            <p className="mt-2 text-sm text-[var(--dim)]">正在加载清单快照…</p>
          ) : !snapshot ? (
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              还没有快照，告诉 MM 读取即可
            </p>
          ) : (
            <>
              <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
                {snapshot.repo}
                {snapshot.defaultBranch ? ` · 默认分支 ${snapshot.defaultBranch}` : ""} ·{" "}
                {snapshot.fileCount} 个文件
                {snapshot.truncated ? "（已截断）" : ""} · {formatTime(snapshot.createdAt)}
              </p>
              {snapshot.entries.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--dim)]">仓库为空</p>
              ) : (
              <ul className="mt-2 max-h-[32dvh] space-y-1 overflow-y-auto rounded-3xl border border-[var(--border)] p-2">
                {snapshot.entries.map((entry) => (
                  <li
                    key={`${entry.type}:${entry.path}`}
                    className="flex items-center gap-2.5 rounded-2xl px-3 py-1.5 text-sm transition hover:bg-[var(--surface-alt)]"
                  >
                    {entry.type === "tree" ? (
                      <Folder size={15} className="shrink-0 text-[var(--dim)]" />
                    ) : (
                      <File size={15} className="shrink-0 text-[var(--dim)]" />
                    )}
                    <span className="min-w-0 flex-1 break-all font-mono text-[13px] leading-5">
                      {entry.path}
                      {entry.type === "tree" ? "/" : ""}
                    </span>
                    {entry.size !== null && (
                      <span className="shrink-0 text-xs text-[var(--dim)]">{formatSize(entry.size)}</span>
                    )}
                  </li>
                ))}
              </ul>
              )}
            </>
          )}
        </>
      )}
      <div className="mt-3">
        <button
          type="button"
          onClick={onClose}
          className="w-full whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
        >
          关闭
        </button>
      </div>
    </Modal>
  );
}

type RepoSnapshot = NonNullable<ApiResponse<typeof api, "getRepoSnapshot">["snapshot"]>;

/**
 * 「查看仓库文件」：连接已「已认证」，这里只展示 MM 执行后同步回来的
 * 清单快照，不再要求用户填 token（MM 用已存 token 直接调用 GitHub API）。
 */
function RepoFilesForm({
  connection,
  onClose,
}: {
  connection: Connection;
  onClose: () => void;
}) {
  const [pathSearch, setPathSearch] = useState("");
  const slug = repoSlugOf(connection);

  const snapshotQuery = useQuery({
    queryKey: ["repoSnapshot", connection.id],
    queryFn: () => api.getRepoSnapshot({ connectionId: connection.id }),
  });
  const snapshot: RepoSnapshot | null = snapshotQuery.data?.snapshot ?? null;
  const visibleEntries = snapshot
    ? snapshot.entries.filter(
        (entry) =>
          !pathSearch.trim() ||
          entry.path.toLowerCase().includes(pathSearch.trim().toLowerCase()),
      )
    : [];

  return (
    <Modal title={`查看仓库文件 · ${connection.name}`} onClose={onClose}>
      <div className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-sm leading-relaxed text-[var(--dim)]">
        <p className="text-center">
          MM 用已存 token 读取 {slug}，快照同步到这里。需要最新清单告诉 MM
        </p>
      </div>

      {snapshotQuery.isPending && (
        <p className="py-8 text-center text-sm text-[var(--dim)]">正在加载清单快照…</p>
      )}
      {!snapshotQuery.isPending && !snapshot && (
        <div className="rounded-3xl border border-dashed border-[var(--border)] px-5 py-8 text-center">
          <FolderGit2 size={26} className="mx-auto text-[var(--dim)]" />
          <p className="mt-2.5 font-medium">还没有清单快照</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
            告诉 MM 读取 {slug} 即可
          </p>
        </div>
      )}
      {snapshot && (
        <section>
          <div className="rounded-3xl bg-emerald-50 px-5 py-3.5 text-center text-sm leading-relaxed text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900">
            {snapshot.repo}
            {snapshot.defaultBranch ? ` · ${snapshot.defaultBranch}` : ""} ·{" "}
            {snapshot.fileCount} 个文件
            {snapshot.truncated ? "（已截断）" : ""} · {formatTime(snapshot.createdAt)}
          </div>
          {snapshot.entries.length > 0 && (
          <div className="search-shell soft-focus-within relative mt-3 flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-4">
            <Search size={16} className="search-icon shrink-0 text-[var(--dim)]" />
            <input
              aria-label="搜索文件路径"
              value={pathSearch}
              onChange={(e) => setPathSearch(e.target.value)}
              placeholder="搜索文件路径…"
              autoComplete="off"
              className="w-full min-w-0 bg-transparent py-2.5 pr-10 text-sm text-[var(--text)] caret-[var(--text)] outline-none placeholder:text-[var(--dim)]"
            />
            {pathSearch && (
              <button
                type="button"
                aria-label="清空路径搜索"
                onClick={() => setPathSearch("")}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 min-h-0 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
              >
                <X size={15} />
              </button>
            )}
          </div>
          )}
          {visibleEntries.length === 0 ? (
            <p className="mt-3 text-center text-sm text-[var(--dim)]">
              {snapshot.entries.length === 0 ? "仓库为空" : "没有匹配这个路径的文件"}
            </p>
          ) : (
            <ul className="mt-3 max-h-[40dvh] space-y-1 overflow-y-auto rounded-3xl border border-[var(--border)] p-2">
              {visibleEntries.map((entry) => (
                <li
                  key={`${entry.type}:${entry.path}`}
                  className="flex items-center gap-2.5 rounded-2xl px-3 py-1.5 text-sm transition hover:bg-[var(--surface-alt)]"
                >
                  {entry.type === "tree" ? (
                    <Folder size={15} className="shrink-0 text-[var(--dim)]" />
                  ) : (
                    <File size={15} className="shrink-0 text-[var(--dim)]" />
                  )}
                  <span className="min-w-0 flex-1 break-all font-mono text-[13px] leading-5">
                    {entry.path}
                    {entry.type === "tree" ? "/" : ""}
                  </span>
                  {entry.size !== null && (
                    <span className="shrink-0 text-xs text-[var(--dim)]">
                      {formatSize(entry.size)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="mt-5">
        <button
          type="button"
          onClick={onClose}
          className="w-full whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
        >
          关闭
        </button>
      </div>
    </Modal>
  );
}
