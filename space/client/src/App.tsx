import {
  createContext,
  useContext,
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
  AlertTriangle,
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

// ---------- i18n：英文优先，默认英文，可切换中文，选择持久保存 ----------
// 只翻译界面文案；连接名称、备注、执行记录说明等个人数据内容不翻译。
type Lang = "en" | "zh";
const LANG_STORAGE_KEY = "muse-token-connect-lang";

function initialLang(): Lang {
  try {
    return window.localStorage.getItem(LANG_STORAGE_KEY) === "zh" ? "zh" : "en";
  } catch {
    return "en";
  }
}

const en = {
  languageAria: "Language",
  heroTitle: "Token Access Manager",
  heroSubtitle:
    "Register the details → enter your token once to authenticate → Agent verifies it and can run it directly. Your token is stored encrypted in the platform vault and never passes through this Space.",
  connectionsCount: (n: number) => `${n} connections`,
  verifiedCount: (n: number) => `${n} verified`,
  pendingCount: (n: number) => `${n} pending auth`,
  refresh: "Refresh",
  refreshing: "Refreshing",
  refreshAria: "Refresh data",
  refreshTitle: "Refresh (auto-refreshes every 15 seconds)",
  addConnection: "New",
  refreshed: "Refreshed",
  refreshFailed: (msg: string) => `Refresh failed: ${msg}`,
  retry: "Please try again",
  createSuccess:
    "Registered. Once Agent syncs the auth link, tap “Authenticate” and enter it once.",
  createFailed: (msg: string) => `Registration failed: ${msg}`,
  saved: "Saved",
  saveFailed: (msg: string) => `Save failed: ${msg}`,
  replaceStarted: "Replacement started. Enter the new token once Agent syncs the new link.",
  replaceFailed: (msg: string) => `Could not start replacement: ${msg}`,
  updated: "Updated",
  updateFailed: (msg: string) => `Update failed: ${msg}`,
  deletedNotice:
    "Record deleted. Agent will follow up on all three removals — please unlink it in Muse settings and revoke the token with the provider.",
  deleteFailed: (msg: string) => `Delete failed: ${msg}`,
  closeNotice: "Dismiss notification",
  tabConnections: "Connections",
  tabRecords: "Execution log",
  filterAria: "Filter by status",
  filterAll: "All",
  filterPending: "Pending auth",
  filterVerified: "Verified",
  filterInvalid: "Failed",
  filterPendingDelete: "Pending delete",
  searchAria: "Search connections",
  searchPlaceholder: "Search name, service…",
  clearSearch: "Clear search",
  loadingConnections: "Loading connections…",
  loadFailed: (msg: string) => `Failed to load: ${msg}`,
  reload: "Reload",
  emptyNoneTitle: "No token connections yet",
  emptyNoMatchTitle: "No connections match",
  emptyNoneHint: "Tap “New” to register the details — you will enter the token just once.",
  emptyNoMatchHint: "Try a different keyword or status filter.",
  statusVerified: "Verified",
  statusPendingDelete: "Pending delete",
  statusInvalid: "Failed · re-authenticate",
  statusAwaitingToken: "Awaiting token",
  statusAwaitingLink: "Awaiting Agent auth link",
  statusStoredAwaitingVerify: "Stored · awaiting verification",
  stepsAria: "Connection progress",
  stepRegister: "Register",
  stepEnterToken: "Authenticate",
  stepVerify: "Agent verifies",
  enterToken: "Authenticate",
  enterTokenWaitingAria: "Authenticate (waiting for Agent to sync the link)",
  official: "Official",
  connected: "Connected",
  connectedDateTitle: (date: string) => `Connected on ${date}`,
  placementBearer: "Bearer header",
  placementXApiKey: "X-API-Key header",
  placementCustomHeader: "Custom header",
  placementQueryParam: "Query parameter",
  paren: (value: string) => ` (${value})`,
  opRegistration: "Registration",
  opVerify: "Verification call",
  opBusiness: "Business call",
  opRotate: "Replacement",
  opRevoke: "Revocation",
  opDelete: "Deletion",
  resultSuccess: "Success",
  resultFailed: "Failed",
  resultPending: "Pending",
  createdAtTitle: (label: string) => `Created ${label}`,
  close: "Close",
  targetLabel: "Target",
  permissionLabel: "Permissions",
  noteLabel: "Notes",
  hintAfterEnter: "Tell Agent once you have entered it — after verification it can run directly.",
  waitingVerify: (duration: string) => `Waiting for Agent verification · waiting ${duration}`,
  durationJustNow: "just now",
  durationMinutes: (n: number) => `${n} min`,
  durationHours: (h: number, m: number) => (m ? `${h}h ${m}m` : `${h}h`),
  durationDays: (d: number, h: number) => (h ? `${d}d ${h}h` : `${d}d`),
  statusTokenInvalid: "Token invalid · replace token",
  healthHealthy: (time: string) => `Token healthy · checked ${time}`,
  healthInvalid: "Token invalid — execution paused. Replace the token to restore it.",
  healthUnknownChecked: (time: string) => `Token health unknown · last checked ${time}`,
  healthLabel: "Token health",
  healthHealthyValue: "Healthy",
  healthInvalidValue: "Invalid",
  healthUnknownValue: "Unknown",
  lastCheckedLabel: "Last checked",
  waitingVerifyLabel: "Verification queue",
  verifiedByAgent: (time: string) => `Verified by Agent${time ? ` (${time})` : ""}`,
  preview: "Preview",
  viewRepoFiles: "Repo files",
  editDetails: "Edit",
  update: "Update",
  replaceToken: "Replace",
  deleteBtn: "Delete",
  officialSection: "Official connections",
  officialSectionNote: "Connected · read-only, manage in Muse settings",
  loadingRecords: "Loading execution log…",
  emptyRecords: "No execution records yet",
  replaceTitle: (name: string) => `Replace token · ${name}`,
  replaceBody:
    "This resets the connection to pending: Agent syncs a new link and you enter the new token once to re-authenticate. Execution pauses in the meantime.",
  cancel: "Cancel",
  confirmReplace: "Replace",
  processing: "Processing…",
  deleteTitle: "Delete this connection?",
  deleteBody: (name: string) =>
    `Delete the Space record for “${name}” and queue a follow-up task for Agent.`,
  deleteCleanTitle: "To fully disable it, clear all three:",
  deleteStep1: "Space record (this step);",
  deleteStep2: "Muse settings: unlink the custom connector;",
  deleteStep3: (service: string) => `${service}: revoke this token`,
  confirmDelete: "Delete",
  presetLabel: "Service preset",
  presetHint: "Fills service, target, and placement — you can still edit them.",
  presetSelfHosted: "Self-hosted X-API-Key",
  presetCustom: "Custom",
  presetHeadersLabel: "Required headers",
  presetPermissionLabel: "Permission granularity",
  presetVerifyLabel: "Suggested verification",
  createTitle: "Add token connection",
  createIntro:
    "Details only — no token here. After registering, Agent syncs an auth link and you enter the token once to authenticate.",
  nameLabel: "Name",
  serviceLabel: "Service",
  targetFieldLabel: "Target address",
  placementLabel: "Token placement",
  placementDetailLabel: "Placement detail (optional)",
  namePlaceholder: "e.g. GitHub (main repo)",
  servicePlaceholder: "e.g. GitHub / OpenAI",
  targetPlaceholder: "e.g. api.github.com",
  placementDetailPlaceholder: "e.g. header name Authorization",
  permissionPlaceholder: "e.g. read-only, limited to one repo, scopes, expiry…",
  notePlaceholder: "Anything else worth noting",
  updateNamePlaceholder: "e.g. My_GitHub",
  errName: "Please enter a name",
  errService: "Please enter a service",
  errTarget: "Please enter a target address",
  registering: "Registering…",
  registerBtn: "Register",
  editTitle: (name: string) => `Edit details · ${name}`,
  editIntro: "You can edit the details before authentication; the token is not entered here.",
  saving: "Saving…",
  saveDetails: "Save",
  updateTitle: (name: string) => `Update · ${name}`,
  updateIntro:
    "Name, permissions, and notes can be updated; everything else is locked read-only. The update is logged.",
  saveUpdate: "Save",
  viewTitle: (name: string) => `Preview · ${name}`,
  viewHintEnter:
    "Tap “Authenticate” on the card, enter your token once, then tell Agent to verify.",
  viewHintWaiting: "Waiting for Agent to sync the auth link.",
  viewHintStoredVerify:
    "Token stored. Agent verifies it against the service endpoint before marking it verified — no need to enter it again.",
  lockedVerified:
    "Verified and locked: name, permissions, and notes can be updated; everything else is read-only. Use “Replace” on the card to swap the token.",
  lockedUnverified:
    "Verified and locked: name, permissions, and notes can be updated; everything else is read-only.",
  statusLabel: "Status",
  placementFieldLabel: "Placement",
  verifiedAtLabel: "Verified at",
  updatedAtLabel: "Updated at",
  recordsForConnection: "Execution log for this connection",
  snapshotTitle: "Repo snapshots",
  loadingSnapshot: "Loading file list snapshots…",
  noSnapshotHint: "No snapshot yet — ask Agent to read it.",
  defaultBranch: (branch: string) => `default branch ${branch}`,
  fileCount: (n: number) => `${n} files`,
  truncated: " (truncated)",
  repoEmpty: "This repository is empty",
  repoSwitcherAria: "Switch repository",
  repoFilesTitle: (name: string) => `Repo files · ${name}`,
  repoFilesIntro:
    "Agent reads repositories with the stored token and syncs each snapshot here. Ask Agent for the latest list.",
  noSnapshotTitle: "No file list snapshot yet",
  noSnapshotBody: (slug: string) =>
    slug ? `Ask Agent to read ${slug}.` : "Ask Agent to read a repository with this token.",
  searchPathAria: "Search file paths",
  searchPathPlaceholder: "Search file paths…",
  clearPathSearch: "Clear path search",
  noPathMatch: "No files match this path",
};

const zh: typeof en = {
  languageAria: "语言",
  heroTitle: "Token 权限管理",
  heroSubtitle:
    "登记信息 → 填一次 token 完成认证 → Agent 验证后可直接执行。token 密文存平台安全凭证库，不经过 Space",
  connectionsCount: (n) => `${n} 条连接`,
  verifiedCount: (n) => `${n} 条已认证`,
  pendingCount: (n) => `${n} 条待认证`,
  refresh: "刷新",
  refreshing: "刷新中",
  refreshAria: "刷新数据",
  refreshTitle: "刷新（每 15 秒自动刷新）",
  addConnection: "新增连接",
  refreshed: "已刷新",
  refreshFailed: (msg) => `刷新失败：${msg}`,
  retry: "请重试",
  createSuccess: "已登记。等 Agent 同步认证链接后，点「填写 token 完成认证」填一次即可",
  createFailed: (msg) => `登记失败：${msg}`,
  saved: "已保存",
  saveFailed: (msg) => `保存失败：${msg}`,
  replaceStarted: "已发起更换，等 Agent 同步新链接后填一次新 token",
  replaceFailed: (msg) => `发起更换失败：${msg}`,
  updated: "已更新",
  updateFailed: (msg) => `更新失败：${msg}`,
  deletedNotice: "记录已删除，待 Agent 跟进三处解除；请去 Muse 设置解除关联、去服务方撤销 token",
  deleteFailed: (msg) => `删除失败：${msg}`,
  closeNotice: "关闭提示",
  tabConnections: "连接列表",
  tabRecords: "执行记录",
  filterAria: "状态筛选",
  filterAll: "全部",
  filterPending: "待认证",
  filterVerified: "已认证",
  filterInvalid: "验证未通过",
  filterPendingDelete: "待删除",
  searchAria: "搜索连接",
  searchPlaceholder: "搜索名称、服务…",
  clearSearch: "清空搜索",
  loadingConnections: "正在加载连接记录…",
  loadFailed: (msg) => `加载失败：${msg}`,
  reload: "重新加载",
  emptyNoneTitle: "还没有任何 token 连接",
  emptyNoMatchTitle: "没有符合条件的连接",
  emptyNoneHint: "点「新增连接」登记信息，token 之后只填一次",
  emptyNoMatchHint: "换个关键词或状态筛选试试",
  statusVerified: "已认证",
  statusPendingDelete: "待删除",
  statusInvalid: "验证未通过 · 待重新认证",
  statusAwaitingToken: "待填写 token 完成认证",
  statusAwaitingLink: "待 Agent 同步认证链接",
  statusStoredAwaitingVerify: "已存储 · 待验证",
  stepsAria: "对接进度",
  stepRegister: "登记信息",
  stepEnterToken: "填写 token 完成认证",
  stepVerify: "Agent 验证",
  enterToken: "填写 token 完成认证",
  enterTokenWaitingAria: "填写 token 完成认证（等待 Agent 同步链接）",
  official: "官方",
  connected: "已连接",
  connectedDateTitle: (date) => `连接日期 ${date}`,
  placementBearer: "Bearer 头",
  placementXApiKey: "X-API-Key 头",
  placementCustomHeader: "自定义头",
  placementQueryParam: "查询参数",
  paren: (value) => `（${value}）`,
  opRegistration: "登记",
  opVerify: "验证调用",
  opBusiness: "业务调用",
  opRotate: "更换",
  opRevoke: "撤销",
  opDelete: "删除",
  resultSuccess: "成功",
  resultFailed: "失败",
  resultPending: "待执行",
  createdAtTitle: (label) => `创建时间 ${label}`,
  close: "关闭",
  targetLabel: "目标地址",
  permissionLabel: "权限说明",
  noteLabel: "备注",
  hintAfterEnter: "填完告诉 Agent，Agent 验证通过后即可执行",
  waitingVerify: (duration) => `等待 Agent 验证 · 已等待 ${duration}`,
  durationJustNow: "刚刚",
  durationMinutes: (n) => `${n} 分钟`,
  durationHours: (h, m) => (m ? `${h} 小时 ${m} 分钟` : `${h} 小时`),
  durationDays: (d, h) => (h ? `${d} 天 ${h} 小时` : `${d} 天`),
  statusTokenInvalid: "token 已失效 · 请更换",
  healthHealthy: (time) => `token 健康 · 检查于 ${time}`,
  healthInvalid: "token 已失效，已暂停执行；更换 token 后恢复",
  healthUnknownChecked: (time) => `token 健康未知 · 上次检查 ${time}`,
  healthLabel: "token 健康",
  healthHealthyValue: "健康",
  healthInvalidValue: "已失效",
  healthUnknownValue: "未知",
  lastCheckedLabel: "上次检查",
  waitingVerifyLabel: "验证队列",
  verifiedByAgent: (time) => `Agent 验证通过${time ? `（${time}）` : ""}`,
  preview: "预览",
  viewRepoFiles: "查看仓库文件",
  editDetails: "编辑信息",
  update: "更新",
  replaceToken: "更换 token",
  deleteBtn: "删除",
  officialSection: "官方连接",
  officialSectionNote: "已成功连接 · 只读，管理去 Muse 设置",
  loadingRecords: "正在加载执行记录…",
  emptyRecords: "还没有执行记录",
  replaceTitle: (name) => `更换 token · ${name}`,
  replaceBody: "确认后回到待认证：Agent 同步新链接，你填一次新 token 重新认证；期间暂停执行",
  cancel: "取消",
  confirmReplace: "确认更换",
  processing: "处理中…",
  deleteTitle: "删除这条连接？",
  deleteBody: (name) => `删除「${name}」的 Space 记录，并生成待 Agent 执行操作跟进`,
  deleteCleanTitle: "彻底失效要三处都清干净：",
  deleteStep1: "Space 记录（这一步）；",
  deleteStep2: "Muse 设置：解除自定义连接器关联；",
  deleteStep3: (service) => `${service}：撤销这个 token`,
  confirmDelete: "确认删除",
  presetLabel: "服务预设",
  presetHint: "自动填服务、目标地址与放置方式，填后仍可修改",
  presetSelfHosted: "自建 X-API-Key",
  presetCustom: "自定义",
  presetHeadersLabel: "必需头",
  presetPermissionLabel: "权限粒度",
  presetVerifyLabel: "验证端点建议",
  createTitle: "新增 token 连接",
  createIntro: "只填信息，不填 token。登记后 Agent 同步认证链接，你填一次 token 完成认证",
  nameLabel: "名称",
  serviceLabel: "服务",
  targetFieldLabel: "目标地址",
  placementLabel: "token 放置方式",
  placementDetailLabel: "放置细节（可选）",
  namePlaceholder: "如 GitHub（主仓库）",
  servicePlaceholder: "如 GitHub / OpenAI",
  targetPlaceholder: "如 api.github.com",
  placementDetailPlaceholder: "如头名 Authorization",
  permissionPlaceholder: "如只读、仅限某个仓库、读写范围、过期时间…",
  notePlaceholder: "其他需要记下的事",
  updateNamePlaceholder: "如 My_GitHub",
  errName: "请填写名称",
  errService: "请填写服务",
  errTarget: "请填写目标地址",
  registering: "登记中…",
  registerBtn: "登记信息",
  editTitle: (name) => `编辑信息 · ${name}`,
  editIntro: "未完成认证前可改信息；token 不在这里填",
  saving: "保存中…",
  saveDetails: "保存信息",
  updateTitle: (name) => `更新 · ${name}`,
  updateIntro: "可更新名称、权限说明、备注，其余信息锁定只读；更新会记一条执行记录",
  saveUpdate: "保存更新",
  viewTitle: (name) => `预览 · ${name}`,
  viewHintEnter: "点卡片上的「填写 token 完成认证」填一次 token，填完告诉 Agent 验证",
  viewHintWaiting: "等待 Agent 同步认证链接",
  viewHintStoredVerify: "token 已存储，等待 Agent 按验证标准实测通过后标记已认证，无需重新填写。",
  lockedVerified: "已认证锁定：名称、权限说明、备注可更新，其余只读。更换 token 走卡片上的「更换 token」",
  lockedUnverified: "已认证锁定：名称、权限说明、备注可更新，其余只读",
  statusLabel: "状态",
  placementFieldLabel: "放置方式",
  verifiedAtLabel: "验证时间",
  updatedAtLabel: "更新时间",
  recordsForConnection: "这条连接的执行记录",
  snapshotTitle: "仓库清单快照",
  loadingSnapshot: "正在加载清单快照…",
  noSnapshotHint: "还没有快照，告诉 Agent 读取即可",
  defaultBranch: (branch) => `默认分支 ${branch}`,
  fileCount: (n) => `${n} 个文件`,
  truncated: "（已截断）",
  repoEmpty: "仓库为空",
  repoSwitcherAria: "切换仓库",
  repoFilesTitle: (name) => `查看仓库文件 · ${name}`,
  repoFilesIntro: "Agent 用已存 token 读取仓库，每个仓库的快照独立同步到这里。需要最新清单告诉 Agent",
  noSnapshotTitle: "还没有清单快照",
  noSnapshotBody: (slug) => (slug ? `告诉 Agent 读取 ${slug} 即可` : "告诉 Agent 用这个 token 读取仓库即可"),
  searchPathAria: "搜索文件路径",
  searchPathPlaceholder: "搜索文件路径…",
  clearPathSearch: "清空路径搜索",
  noPathMatch: "没有匹配这个路径的文件",
};

type Strings = typeof en;
const STRINGS: Record<Lang, Strings> = { en, zh };

const LangContext = createContext<{ lang: Lang; t: Strings }>({
  lang: "en",
  t: en,
});
function useLang() {
  return useContext(LangContext);
}

/** 服务端错误文案英译（英文界面下不露出中文报错）；未收录的原样返回。 */
const SERVER_ERROR_EN: Record<string, string> = {
  "这个操作只能由 Space 本人或 Agent 执行": "Only the Space owner or Agent can do this",
  "请填写名称": "Please enter a name",
  "请填写服务": "Please enter a service",
  "请填写目标地址": "Please enter a target address",
  "创建连接记录失败，请重试": "Could not create the connection. Please try again",
  "这条连接记录不存在，可能已被删除": "This connection no longer exists — it may have been deleted",
  "已认证的连接请用「更新」改名称/权限说明/备注，其余信息锁定只读；更换 token 请用「更换 token」":
    "Verified connections: use “Update” for name/permissions/notes; the rest is locked read-only. Use “Replace token” to swap the token",
  "这条连接处于待删除状态，不能编辑；请完成删除后重新登记":
    "This connection is pending deletion and cannot be edited; finish deleting it, then register again",
  "只有已认证连接走「更新」；未认证连接请用「编辑信息」修改":
    "Only verified connections use “Update”; use “Edit details” for unverified ones",
  "这条连接尚未完成认证，无需更换 token；直接点「填写 token 完成认证」即可":
    "This connection is not verified yet, so there is no token to replace — tap “Enter token to authenticate”",
  "同步官方连接失败，请重试": "Could not sync the official connection. Please try again",
  "保存清单快照失败，请重试": "Could not save the file list snapshot. Please try again",
  "同步执行记录失败，请重试": "Could not sync the execution record. Please try again",
  "认证链接不是有效地址": "The auth link is not a valid URL",
  "认证链接必须是 https 地址": "The auth link must be an https URL",
  "认证链接必须是平台凭证服务（agent.meta.ai 或 muse.ai 域名）的地址":
    "The auth link must be on the platform credential service (agent.meta.ai or muse.ai)",
  "这条连接处于待删除状态，不能同步认证链接":
    "This connection is pending deletion; no auth link can be synced",
  "这条连接已认证，无需再同步认证链接；更换 token 后再同步":
    "This connection is already verified; sync a new link only after starting a token replacement",
  "这条连接处于待删除状态，不能标记为已认证":
    "This connection is pending deletion and cannot be marked verified",
  "这条连接处于待删除状态，不能降级为待验证":
    "This connection is pending deletion and cannot be downgraded to awaiting verification",
  "这条连接处于待删除状态，不能同步健康状态":
    "This connection is pending deletion; health status cannot be synced",
  "这条连接尚未认证，健康检查 healthy 不能代替首次验证；请经 markExecutable 标记已认证（note 须含验证证据）":
    "This connection is not verified yet — a healthy report cannot replace first verification; use markExecutable with evidence",
  "这条连接尚未认证，不能同步执行结果；请先完成认证并 markExecutable":
    "This connection is not verified yet; finish authentication and markExecutable first",
  "这条待执行操作不存在": "This pending operation no longer exists",
  "这条操作已处理过，不重复执行": "This operation was already handled and will not run again",
  "已认证状态只能经 markExecutable 进入（Agent 按验证成功标准实测通过并在 note 写明验证证据后标记）":
    "Verified status can only be entered via markExecutable, after a live test with evidence in the note",
  "验证成功请经 markExecutable 标记可执行（note 须含验证证据，会自动关闭验证队列待办），不要直接关闭待办":
    "Mark verification success via markExecutable (evidence required); do not close the queue item directly",
  "连接日期格式应为 YYYY-MM-DD": "Connected date must be YYYY-MM-DD",
  "这条连接的状态刚被并发更新，请重新读取后再重试":
    "This connection was just updated concurrently — reload and try again",
  "检测到疑似 token/密钥内容，已拒绝保存；Space 只存元数据，请勿把完整 token 填进任何字段":
    "That looks like a token/secret and was not saved — this Space stores metadata only; never paste a full token into any field",
  "这条连接处于验证未通过/token 失效状态，标记已认证前须确认已更换 token 并重新实测：请传 confirmInvalidRecovery: true":
    "This connection failed verification / its token is invalid — confirm the token was replaced and re-tested (confirmInvalidRecovery: true) before marking it verified",
};
const SERVER_ERROR_EN_PREFIX: Array<[string, string]> = [
  [
    "缺少验证证据",
    "Missing verification evidence — verification requires: 1) the preset verification endpoint (not the homepage); 2) a JSON API response (not HTML); 3) identity/permissions matching the registration. Put the evidence in the note.",
  ],
];
function translateServerError(message: string, lang: Lang): string {
  if (lang === "zh") return message;
  const exact = SERVER_ERROR_EN[message];
  if (exact) return exact;
  for (const [prefix, translated] of SERVER_ERROR_EN_PREFIX) {
    if (message.startsWith(prefix)) return translated;
  }
  return message;
}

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
function statusLabelOf(c: Connection, t: Strings): string {
  if (c.status === "pending_delete") return t.statusPendingDelete;
  if (c.healthStatus === "invalid") return t.statusTokenInvalid;
  if (c.executable) return t.statusVerified;
  if (c.status === "invalid") return t.statusInvalid;
  // token 已存储但验证证据不足（如后端未开）：待验证，不让用户重填。
  if (c.tokenStored && !c.authLink) return t.statusStoredAwaitingVerify;
  // registered 是历史记录，同样只差填 token 完成认证。
  if (c.status === "registered" || c.authLink) return t.statusAwaitingToken;
  return t.statusAwaitingLink;
}

function statusStyleOf(c: Connection): string {
  if (c.healthStatus === "invalid") {
    return "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900";
  }
  if (!c.executable && c.status !== "invalid" && c.status !== "pending_delete") {
    return "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900";
  }
  return STATUS_STYLE[c.status];
}

/**
 * 三步进度（只填一次 token）：登记信息 → 填写 token 完成认证 → Agent 验证。
 * 记录存在即第 1 步完成；未可执行时第 2 步为当前步；Agent 实测通过后三步全完成。
 */
function ConnectionSteps({ connection }: { connection: Connection }) {
  const { t } = useLang();
  const executable = connection.executable;
  const stored = executable || connection.tokenStored;
  const steps = [
    { label: t.stepRegister, state: "done" },
    { label: t.stepEnterToken, state: stored ? "done" : "current" },
    { label: t.stepVerify, state: executable ? "done" : stored ? "current" : "todo" },
  ] as const;
  return (
    <ol aria-label={t.stepsAria} className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[11px] leading-none">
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
 * 「填写 token 完成认证」主按钮：打开 Agent 同步进 Space 的平台认证链接（新窗口），
 * 用户只在这里填一次 token，密文直接进平台安全凭证库，不经过 Space。
 * 无链接时禁用并提示等待 Agent 同步，绝不让用户面对无下一步的状态。
 */
function AuthKeyButton({ connection }: { connection: Connection }) {
  const { t } = useLang();
  if (!connection.authLink) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled
          aria-label={t.enterTokenWaitingAria}
          className="inline-flex cursor-not-allowed max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium text-[var(--dim)]"
        >
          <ExternalLink size={14} /> {t.enterToken}
        </button>
      </span>
    );
  }
  return (
    <a
      href={connection.authLink}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
    >
      <ExternalLink size={14} /> {t.enterToken}
    </a>
  );
}

/**
 * 官方连接卡片（只读）：只展示已成功连接的官方服务，带「官方」标识与
 * token 连接区分；不可编辑/删除，管理去 Muse 设置。
 */
function OfficialConnectionCard({ connection }: { connection: OfficialConnection }) {
  const { t } = useLang();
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
                title={t.connectedDateTitle(connection.connectedDate)}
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
              <BadgeCheck size={12} aria-hidden /> {t.official}
            </span>
            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
              {t.connected}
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

function placementLabel(placement: Placement, t: Strings): string {
  return {
    bearer: t.placementBearer,
    x_api_key: t.placementXApiKey,
    custom_header: t.placementCustomHeader,
    query_param: t.placementQueryParam,
  }[placement];
}

function opLabel(opType: RecordItem["opType"], t: Strings): string {
  return {
    registration: t.opRegistration,
    verify: t.opVerify,
    business: t.opBusiness,
    rotate: t.opRotate,
    revoke: t.opRevoke,
    delete: t.opDelete,
  }[opType];
}

function resultLabel(result: RecordItem["result"], t: Strings): string {
  return {
    success: t.resultSuccess,
    failed: t.resultFailed,
    pending: t.resultPending,
  }[result];
}

function formatTime(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === "zh" ? "zh-CN" : "en-US", {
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
  const { lang, t } = useLang();
  const label = formatTime(iso, lang);
  return (
    <span
      title={t.createdAtTitle(label)}
      aria-label={t.createdAtTitle(label)}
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

/** 等待时长文案（验证队列）：刚刚 / 分钟 / 小时 / 天。 */
function formatWaitingDuration(sinceIso: string, t: Strings): string {
  const diffMs = Math.max(0, Date.now() - new Date(sinceIso).getTime());
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return t.durationJustNow;
  if (minutes < 60) return t.durationMinutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t.durationHours(hours, minutes % 60);
  return t.durationDays(Math.floor(hours / 24), hours % 24);
}

/** 保留数据里的 owner/repo（GitHub 仓库标识，不展示），没有则为空；用于判断仓库文件入口。 */
function repoSlugOf(connection: Connection): string {
  const match = connection.project.match(/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (!match) return "";
  const owner = match[1] ?? "";
  const repo = (match[2] ?? "").replace(/\.git$/, "");
  return owner && repo ? `${owner}/${repo}` : "";
}

/** 已认证的 GitHub 连接才有查看仓库文件入口。 */
function canViewRepoFiles(connection: Connection): boolean {
  const isGitHub =
    /github/i.test(connection.service) || /github\.com/i.test(connection.target);
  // 只有「已认证」后才出现执行入口：Agent 用已存 token 直接执行，
  // 清单快照同步回 Space 在这里看，用户不用再填 token。
  // 一个 token 可覆盖多个仓库：展示哪些仓库由已同步的快照决定，
  // 同步了几个展示几个，不写死仓库数量或名称。
  return connection.status === "registered" && connection.executable && isGitHub;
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
  const { t } = useLang();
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
            aria-label={t.close}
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
  // 英文优先：默认英文；用户切换后持久保存，下次打开沿用。
  const [lang, setLang] = useState<Lang>(initialLang);
  const t = STRINGS[lang];
  const changeLang = (next: Lang) => {
    setLang(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // 存储不可用时仅本次会话生效。
    }
  };
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);
  const [tab, setTab] = useState<"connections" | "records">("connections");
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "pending_auth" | "executable" | "invalid" | "pending_delete">("all");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Connection | null>(null);
  const [viewing, setViewing] = useState<Connection | null>(null);
  // 更换 token：确认后重置为待认证，Agent 同步新链接，用户在平台页填一次新 token。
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
        queryClient.invalidateQueries({ queryKey: ["repoSnapshots"] }),
      ]);
      setNotice({ kind: "ok", text: t.refreshed });
    } catch (e) {
      setNotice({
        kind: "err",
        text: t.refreshFailed(
          e instanceof Error ? translateServerError(e.message, lang) : t.retry,
        ),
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
      void queryClient.invalidateQueries({ queryKey: ["repoSnapshots"] });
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

  // 登记信息（不填 token）：成功关弹窗，提示等待 Agent 同步认证链接。
  const createMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.createConnection>[0]) => api.createConnection(args),
    onSuccess: () => {
      setShowCreate(false);
      setNotice({ kind: "ok", text: t.createSuccess });
      invalidate();
    },
    onError: (e) =>
      setNotice({ kind: "err", text: t.createFailed(translateServerError(e.message, lang)) }),
  });

  const updateMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.updateConnection>[0]) => api.updateConnection(args),
    onSuccess: () => {
      setEditing(null);
      setNotice({ kind: "ok", text: t.saved });
      invalidate();
    },
    onError: (e) =>
      setNotice({ kind: "err", text: t.saveFailed(translateServerError(e.message, lang)) }),
  });

  // 更换 token：重置为待认证，等待 Agent 同步新认证链接。
  const replaceMutation = useMutation({
    mutationFn: (id: number) => api.requestKeyReplacement({ id }),
    onSuccess: () => {
      setReplacing(null);
      setNotice({ kind: "ok", text: t.replaceStarted });
      invalidate();
    },
    onError: (e) =>
      setNotice({ kind: "err", text: t.replaceFailed(translateServerError(e.message, lang)) }),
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
      setNotice({ kind: "ok", text: t.updated });
      invalidate();
    },
    onError: (e) =>
      setNotice({ kind: "err", text: t.updateFailed(translateServerError(e.message, lang)) }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteConnection({ id }),
    onSuccess: () => {
      setDeleting(null);
      setNotice({ kind: "ok", text: t.deletedNotice });
      invalidate();
    },
    onError: (e) =>
      setNotice({ kind: "err", text: t.deleteFailed(translateServerError(e.message, lang)) }),
  });

  const connections = useMemo(() => connectionsQuery.data?.connections ?? [], [connectionsQuery.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((c) => {
      const isInvalid = c.status === "invalid" || c.healthStatus === "invalid";
      if (statusFilter === "pending_auth" && (c.executable || isInvalid || c.status === "pending_delete")) return false;
      if (statusFilter === "executable" && !c.executable) return false;
      if (statusFilter === "invalid" && !isInvalid) return false;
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
    (c) =>
      !c.executable &&
      c.status !== "pending_delete" &&
      c.status !== "invalid" &&
      c.healthStatus !== "invalid",
  ).length;

  // 成功提示自动消失；失败提示保留到手动关闭，方便看清原因。
  useEffect(() => {
    if (!notice || notice.kind !== "ok") return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <LangContext.Provider value={{ lang, t }}>
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10 pt-5 sm:px-6">
        {/* 原则说明 */}
        <section className="rounded-[28px] bg-[var(--accent)] p-5 text-[var(--on-accent)] sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 dark:bg-black/10">
              <ShieldCheck size={22} />
            </span>
            <h1 className="min-w-0 flex-1 pt-2 text-lg font-semibold leading-snug">
              {t.heroTitle}
            </h1>
            <div
              role="group"
              aria-label={t.languageAria}
              className="flex shrink-0 rounded-full bg-white/15 p-1 text-[13px] font-medium dark:bg-black/10"
            >
              {(
                [
                  { key: "en", label: "EN" },
                  { key: "zh", label: "中文" },
                ] as const
              ).map((option) => (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={lang === option.key}
                  onClick={() => changeLang(option.key)}
                  className={`min-h-0 whitespace-nowrap rounded-full px-3 py-1.5 transition ${
                    lang === option.key
                      ? "bg-[var(--on-accent)] text-[var(--accent)]"
                      : "opacity-75 hover:opacity-100"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed opacity-80">{t.heroSubtitle}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 dark:bg-black/10">
              <KeyRound size={14} /> {t.connectionsCount(connections.length)}
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 dark:bg-black/10">
              <Zap size={14} /> {t.verifiedCount(executableCount)}
            </span>
            {pendingAuthCount > 0 && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 dark:bg-black/10">
                <ExternalLink size={14} /> {t.pendingCount(pendingAuthCount)}
              </span>
            )}
            <span className="ml-auto inline-flex items-center gap-2">
              <button
                type="button"
                aria-label={t.refreshAria}
                title={t.refreshTitle}
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-white/15 px-4 py-2 font-medium transition hover:bg-white/25 disabled:opacity-60 dark:bg-black/10 dark:hover:bg-black/20"
              >
                <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
                {refreshing ? t.refreshing : t.refresh}
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--on-accent)] px-4 py-2 font-medium text-[var(--accent)] transition hover:opacity-85"
              >
                <Plus size={16} /> {t.addConnection}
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
                aria-label={t.closeNotice}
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
              { key: "connections", label: t.tabConnections, icon: <KeyRound size={15} /> },
              { key: "records", label: t.tabRecords, icon: <History size={15} /> },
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
                aria-label={t.filterAria}
                className="flex max-w-full flex-wrap items-center gap-1.5 sm:gap-2"
              >
                <ListFilter size={15} className="shrink-0 text-[var(--dim)]" />
                {(
                  [
                    { key: "all", label: t.filterAll },
                    { key: "pending_auth", label: t.filterPending },
                    { key: "executable", label: t.filterVerified },
                    { key: "invalid", label: t.filterInvalid },
                    { key: "pending_delete", label: t.filterPendingDelete },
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
                  aria-label={t.searchAria}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  autoComplete="off"
                  className="w-full min-w-0 bg-transparent py-2.5 pr-10 text-sm text-[var(--text)] caret-[var(--text)] outline-none placeholder:text-[var(--dim)]"
                />
                {search && (
                  <button
                    type="button"
                    aria-label={t.clearSearch}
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
                  {t.loadingConnections}
                </p>
              )}
              {connectionsQuery.isError && (
                <div className="rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
                  <p className="text-sm text-[var(--dim)]">
                    {t.loadFailed(translateServerError(connectionsQuery.error.message, lang))}
                  </p>
                  <button
                    type="button"
                    onClick={() => void connectionsQuery.refetch()}
                    className="mt-3 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
                  >
                    {t.reload}
                  </button>
                </div>
              )}
              {!connectionsQuery.isPending && !connectionsQuery.isError && filtered.length === 0 && (
                <div className="rounded-[28px] border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-12 text-center">
                  <KeyRound size={28} className="mx-auto text-[var(--dim)]" />
                  <p className="mt-3 font-medium">
                    {connections.length === 0 ? t.emptyNoneTitle : t.emptyNoMatchTitle}
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
                    {connections.length === 0 ? t.emptyNoneHint : t.emptyNoMatchHint}
                  </p>
                  {connections.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCreate(true)}
                      className="mt-4 inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
                    >
                      <Plus size={15} /> {t.addConnection}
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
                          {statusLabelOf(c, t)}
                        </span>
                        <p className="min-w-0 truncate text-sm text-[var(--dim)]">
                          {c.service} · {placementLabel(c.placement, t)}
                          {c.placementDetail ? t.paren(c.placementDetail) : ""}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4">
                    <ConnectionSteps connection={c} />
                  </div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex gap-2">
                      <dt className="w-24 shrink-0 text-[var(--dim)]">{t.targetLabel}</dt>
                      <dd className="min-w-0 truncate font-mono text-[13px] leading-5" title={c.target}>
                        {c.target}
                      </dd>
                    </div>
                    {c.permissionNote && (
                      <div className="flex gap-2">
                        <dt className="w-24 shrink-0 text-[var(--dim)]">{t.permissionLabel}</dt>
                        <dd className="min-w-0 leading-relaxed">{c.permissionNote}</dd>
                      </div>
                    )}
                    {c.note && (
                      <div className="flex gap-2">
                        <dt className="w-24 shrink-0 text-[var(--dim)]">{t.noteLabel}</dt>
                        <dd className="min-w-0 leading-relaxed text-[var(--dim)]">{c.note}</dd>
                      </div>
                    )}
                  </dl>

                  <div className="mt-3 space-y-1.5">
                    {!c.executable &&
                      c.status !== "pending_delete" &&
                      (c.tokenStored || c.authLink) && (
                      <p className="flex items-center gap-1.5 text-sm leading-relaxed text-amber-700 dark:text-amber-300">
                        <Clock size={14} className="shrink-0" />
                        {t.waitingVerify(
                          formatWaitingDuration(c.pendingVerifySince ?? c.createdAt, t),
                        )}
                      </p>
                    )}
                    {!c.executable && c.status !== "pending_delete" && c.authLink && (
                      <p className="text-sm leading-relaxed text-[var(--dim)]">
                        {t.hintAfterEnter}
                      </p>
                    )}
                    {c.executable && (
                      <p className="flex items-center gap-1.5 text-sm leading-relaxed text-[var(--dim)]">
                        <Zap size={14} className="shrink-0" />
                        {t.verifiedByAgent(c.executableAt ? formatTime(c.executableAt, lang) : "")}
                      </p>
                    )}
                    {c.healthStatus === "invalid" ? (
                      <p className="flex items-center gap-1.5 text-sm leading-relaxed text-red-600 dark:text-red-400">
                        <AlertTriangle size={14} className="shrink-0" />
                        {t.healthInvalid}
                      </p>
                    ) : c.lastCheckedAt ? (
                      <p className="flex items-center gap-1.5 text-sm leading-relaxed text-[var(--dim)]">
                        <ShieldCheck size={14} className="shrink-0" />
                        {c.healthStatus === "healthy"
                          ? t.healthHealthy(formatTime(c.lastCheckedAt, lang))
                          : t.healthUnknownChecked(formatTime(c.lastCheckedAt, lang))}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {c.status === "pending_delete" ? (
                      <button
                        type="button"
                        onClick={() => setViewing(c)}
                        className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
                      >
                        <Eye size={14} /> {t.preview}
                      </button>
                    ) : (
                      <>
                        {!c.executable && !(c.tokenStored && !c.authLink) && (
                          <AuthKeyButton connection={c} />
                        )}
                        {canViewRepoFiles(c) && (
                          <button
                            type="button"
                            onClick={() => setExecuting(c)}
                            className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
                          >
                            <FolderGit2 size={14} /> {t.viewRepoFiles}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setViewing(c)}
                          className={
                            canViewRepoFiles(c) || !c.executable
                              ? "inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                              : "inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85"
                          }
                        >
                          <Eye size={14} /> {t.preview}
                        </button>
                        {(c.status === "pending_registration" || c.status === "invalid") && (
                          <button
                            type="button"
                            onClick={() => setEditing(c)}
                            className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                          >
                            <Pencil size={14} /> {t.editDetails}
                          </button>
                        )}
                        {c.status === "registered" && (
                          <button
                            type="button"
                            onClick={() => setUpdating(c)}
                            className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                          >
                            <Pencil size={14} /> {t.update}
                          </button>
                        )}
                        {c.status === "registered" && (
                          <button
                            type="button"
                            onClick={() => setReplacing(c)}
                            className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug border border-[var(--border)] px-4 py-2 text-sm transition hover:bg-[var(--surface-alt)]"
                          >
                            <RefreshCw size={14} /> {t.replaceToken}
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleting(c)}
                      className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full text-center leading-snug border border-red-200 px-4 py-2 text-sm text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 size={14} /> {t.deleteBtn}
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {/* 官方连接（只读）：只加入已成功连接的官方服务 */}
            {officialConnections.length > 0 && (
              <section aria-label={t.officialSection} className="mt-8">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
                  <h2 className="flex items-center gap-1.5 font-semibold">
                    <BadgeCheck size={17} aria-hidden /> {t.officialSection}
                  </h2>
                  <span className="text-sm text-[var(--dim)]">
                    {t.officialSectionNote}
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
              <p className="py-8 text-center text-sm text-[var(--dim)]">{t.loadingRecords}</p>
            )}
            {recordsQuery.isError && (
              <div className="py-8 text-center">
                <p className="text-sm text-[var(--dim)]">
                {t.loadFailed(translateServerError(recordsQuery.error.message, lang))}
              </p>
                <button
                  type="button"
                  onClick={() => void recordsQuery.refetch()}
                  className="mt-3 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
                >
                  {t.reload}
                </button>
              </div>
            )}
            {!recordsQuery.isPending && !recordsQuery.isError && records.length === 0 && (
              <div className="py-10 text-center">
                <History size={28} className="mx-auto text-[var(--dim)]" />
                <p className="mt-3 font-medium">{t.emptyRecords}</p>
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
                        {opLabel(r.opType, t)}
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
                        {resultLabel(r.result, t)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">{formatTime(r.createdAt, lang)}</p>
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
        <Modal title={t.replaceTitle(replacing.name)} onClose={() => setReplacing(null)}>
          <p className="text-center text-sm leading-relaxed text-[var(--dim)]">
            {t.replaceBody}
          </p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => setReplacing(null)}
              className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={replaceMutation.isPending}
              onClick={() => replaceMutation.mutate(replacing.id)}
              className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
            >
              {replaceMutation.isPending ? t.processing : t.confirmReplace}
            </button>
          </div>
        </Modal>
      )}
      {executing && (
        <RepoFilesForm connection={executing} onClose={() => setExecuting(null)} />
      )}
      {deleting && (
        <Modal title={t.deleteTitle} onClose={() => setDeleting(null)}>
          <p className="text-center text-sm leading-relaxed text-[var(--dim)]">
            {t.deleteBody(deleting.name)}
          </p>
          <div className="mt-3 rounded-3xl bg-red-50 px-5 py-3.5 text-sm leading-relaxed text-red-800 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900">
            <p className="text-center font-medium">{t.deleteCleanTitle}</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">
              <li>{t.deleteStep1}</li>
              <li>{t.deleteStep2}</li>
              <li>{t.deleteStep3(deleting.service)}</li>
            </ol>
          </div>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => setDeleting(null)}
              className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deleting.id)}
              className="flex-1 whitespace-nowrap rounded-full bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
            >
              {deleteMutation.isPending ? t.processing : t.confirmDelete}
            </button>
          </div>
        </Modal>
      )}
    </div>
    </LangContext.Provider>
  );
}

/**
 * 服务预设模板：各平台 api-key 差异不同——放置方式、额外必需头、
 * 权限粒度、验证端点都按平台给出；选中自动填充且可改，
 * 权限粒度提示只作输入提示展示，不替用户写进记录。
 */
type PresetKey = "github" | "openrouter" | "notion" | "stripe" | "self_hosted" | "custom";
type ServicePreset = {
  key: Exclude<PresetKey, "custom">;
  service: string;
  target: string;
  placement: Placement;
  placementDetail: string;
  headers: { en: string; zh: string };
  permission: { en: string; zh: string };
  verify: { en: string; zh: string };
};
const SERVICE_PRESETS: ServicePreset[] = [
  {
    key: "github",
    service: "GitHub",
    target: "api.github.com",
    placement: "bearer",
    placementDetail: "",
    headers: { en: "Authorization: Bearer <token>", zh: "Authorization: Bearer <token>" },
    permission: {
      en: "Fine-grained token: limit to selected repositories, per-permission (contents, issues, pull requests…), with expiry",
      zh: "Fine-grained token：可限定单个/选定仓库、逐项权限（Contents、Issues、Pull requests…）、设过期时间",
    },
    verify: {
      en: "GET /user, or GET /repos/{owner}/{repo} for the scoped repository",
      zh: "GET /user，或对限定仓库 GET /repos/{owner}/{repo}",
    },
  },
  {
    key: "openrouter",
    service: "OpenRouter",
    target: "openrouter.ai/api/v1",
    placement: "bearer",
    placementDetail: "",
    headers: { en: "Authorization: Bearer <token>", zh: "Authorization: Bearer <token>" },
    permission: {
      en: "Credit-based key: set a credit limit per key; model/provider access follows account settings",
      zh: "额度型 key：可给每个 key 设额度上限；可用模型/供应商随账号设置",
    },
    verify: {
      en: "GET /api/v1/auth/key (returns key label, usage, and limit)",
      zh: "GET /api/v1/auth/key（返回 key 名称、用量与额度）",
    },
  },
  {
    key: "notion",
    service: "Notion",
    target: "api.notion.com",
    placement: "bearer",
    placementDetail: "Notion-Version header required",
    headers: {
      en: "Authorization: Bearer <token> + Notion-Version (e.g. 2022-06-28)",
      zh: "Authorization: Bearer <token> + Notion-Version（如 2022-06-28）",
    },
    permission: {
      en: "Integration token: only pages/databases explicitly shared with the integration are accessible",
      zh: "Integration token：只能访问明确共享给该 integration 的页面/数据库（按页面授权）",
    },
    verify: { en: "GET /v1/users/me", zh: "GET /v1/users/me" },
  },
  {
    key: "stripe",
    service: "Stripe",
    target: "api.stripe.com",
    placement: "bearer",
    placementDetail: "",
    headers: { en: "Authorization: Bearer <token>", zh: "Authorization: Bearer <token>" },
    permission: {
      en: "Prefer a restricted key (rk_…) with per-resource permissions; test keys (sk_test_…) and live keys (sk_live_…) are separate — never mix them",
      zh: "优先受限 key（rk_…）按资源逐项授权；测试 key（sk_test_…）与正式 key（sk_live_…）分开，不要混用",
    },
    verify: {
      en: "A read endpoint within the key's resource permissions, e.g. GET /v1/charges?limit=1",
      zh: "key 资源权限内的只读端点，如 GET /v1/charges?limit=1",
    },
  },
  {
    key: "self_hosted",
    service: "",
    target: "",
    placement: "x_api_key",
    placementDetail: "X-API-Key",
    headers: { en: "X-API-Key: <token> (custom domain)", zh: "X-API-Key: <token>（自定义域名）" },
    permission: {
      en: "Defined by your backend: scope the key to specific endpoints/actions and set expiry if supported",
      zh: "由你的后端定义：尽量限定到具体接口/操作，支持的话设过期时间",
    },
    verify: {
      en: "A read-only authenticated endpoint on your backend (not a public health check)",
      zh: "后端一个需鉴权的只读端点（不要用公开的健康检查冒充验证）",
    },
  },
];

function CreateForm({
  pending,
  onClose,
  onSubmit,
}: {
  pending: boolean;
  onClose: () => void;
  onSubmit: (args: Parameters<typeof api.createConnection>[0]) => Promise<unknown>;
}) {
  const { lang, t } = useLang();
  const [name, setName] = useState("");
  const [service, setService] = useState("");
  const [target, setTarget] = useState("");
  const [placement, setPlacement] = useState<Placement>("bearer");
  const [placementDetail, setPlacementDetail] = useState("");
  const [permissionNote, setPermissionNote] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<PresetKey>("custom");
  const activePreset = SERVICE_PRESETS.find((item) => item.key === preset) ?? null;

  // 选预设自动填充服务/目标/放置方式/必需头说明，填后仍可改；
  // 手动改这些字段即视为自定义，预设说明面板随之收起。
  const applyPreset = (key: PresetKey) => {
    setPreset(key);
    const found = SERVICE_PRESETS.find((item) => item.key === key);
    if (!found) return;
    setService(found.service);
    setTarget(found.target);
    setPlacement(found.placement);
    setPlacementDetail(found.placementDetail);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) return setError(t.errName);
    if (!service.trim()) return setError(t.errService);
    if (!target.trim()) return setError(t.errTarget);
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
      setError(
        t.createFailed(
          err instanceof Error ? translateServerError(err.message, lang) : t.retry,
        ),
      );
    }
  };

  return (
    <Modal title={t.createTitle} onClose={onClose}>
      <p className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-center text-sm leading-relaxed text-[var(--dim)]">
        {t.createIntro}
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <span className={labelClass}>{t.presetLabel}</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.presetLabel}>
            {SERVICE_PRESETS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={preset === item.key}
                onClick={() => applyPreset(item.key)}
                className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                  preset === item.key
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border border-[var(--border)] text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                }`}
              >
                {item.key === "self_hosted" ? t.presetSelfHosted : item.service}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={preset === "custom"}
              onClick={() => applyPreset("custom")}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                preset === "custom"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border)] text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
              }`}
            >
              {t.presetCustom}
            </button>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">{t.presetHint}</p>
          {activePreset && (
            <dl className="mt-2.5 space-y-1.5 rounded-3xl bg-[var(--surface-alt)] px-4 py-3 text-[13px] leading-relaxed">
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[var(--dim)]">{t.presetHeadersLabel}</dt>
                <dd className="min-w-0 font-mono text-xs leading-5">{activePreset.headers[lang]}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[var(--dim)]">{t.presetPermissionLabel}</dt>
                <dd className="min-w-0">{activePreset.permission[lang]}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[var(--dim)]">{t.presetVerifyLabel}</dt>
                <dd className="min-w-0">{activePreset.verify[lang]}</dd>
              </div>
            </dl>
          )}
        </div>
        <div>
          <label htmlFor="create-name" className={labelClass}>
            {t.nameLabel} *
          </label>
          <input
            id="create-name"
            {...FIELDS.createConnection.name}
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.namePlaceholder}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-service" className={labelClass}>
              {t.serviceLabel} *
            </label>
            <input
              id="create-service"
              {...FIELDS.createConnection.service}
              className={inputClass}
              value={service}
              onChange={(e) => {
                setService(e.target.value);
                setPreset("custom");
              }}
              placeholder={t.servicePlaceholder}
            />
          </div>
          <div>
            <label htmlFor="create-target" className={labelClass}>
              {t.targetFieldLabel} *
            </label>
            <input
              id="create-target"
              {...FIELDS.createConnection.target}
              className={`${inputClass} font-mono text-[13px]`}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setPreset("custom");
              }}
              placeholder={t.targetPlaceholder}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-placement" className={labelClass}>
              {t.placementLabel}
            </label>
            <select
              id="create-placement"
              className={inputClass}
              value={placement}
              onChange={(e) => {
                setPlacement(e.target.value as Placement);
                setPreset("custom");
              }}
            >
              <option value="bearer">{t.placementBearer}</option>
              <option value="x_api_key">{t.placementXApiKey}</option>
              <option value="custom_header">{t.placementCustomHeader}</option>
              <option value="query_param">{t.placementQueryParam}</option>
            </select>
          </div>
          <div>
            <label htmlFor="create-placement-detail" className={labelClass}>
              {t.placementDetailLabel}
            </label>
            <input
              id="create-placement-detail"
              {...FIELDS.createConnection.placementDetail}
              className={inputClass}
              value={placementDetail}
              onChange={(e) => {
                setPlacementDetail(e.target.value);
                setPreset("custom");
              }}
              placeholder={t.placementDetailPlaceholder}
            />
          </div>
        </div>
        <div>
          <label htmlFor="create-permission" className={labelClass}>
            {t.permissionLabel}
          </label>
          <textarea
            id="create-permission"
            {...FIELDS.createConnection.permissionNote}
            className={`${inputClass} min-h-20 resize-y`}
            value={permissionNote}
            onChange={(e) => setPermissionNote(e.target.value)}
            placeholder={activePreset ? activePreset.permission[lang] : t.permissionPlaceholder}
          />
        </div>
        <div>
          <label htmlFor="create-note" className={labelClass}>
            {t.noteLabel}
          </label>
          <textarea
            id="create-note"
            {...FIELDS.createConnection.note}
            className={`${inputClass} min-h-16 resize-y`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.notePlaceholder}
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
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
          >
            {pending ? t.registering : t.registerBtn}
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
  const { t } = useLang();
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
    if (!name.trim()) return setError(t.errName);
    if (!service.trim()) return setError(t.errService);
    if (!target.trim()) return setError(t.errTarget);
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
    <Modal title={t.editTitle(connection.name)} onClose={onClose}>
      <p className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-center text-sm leading-relaxed text-[var(--dim)]">
        {t.editIntro}
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="edit-name" className={labelClass}>
            {t.nameLabel} *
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
              {t.serviceLabel} *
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
              {t.targetFieldLabel} *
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
              {t.placementLabel}
            </label>
            <select
              id="edit-placement"
              className={inputClass}
              value={placement}
              onChange={(e) => setPlacement(e.target.value as Placement)}
            >
              <option value="bearer">{t.placementBearer}</option>
              <option value="x_api_key">{t.placementXApiKey}</option>
              <option value="custom_header">{t.placementCustomHeader}</option>
              <option value="query_param">{t.placementQueryParam}</option>
            </select>
          </div>
          <div>
            <label htmlFor="edit-placement-detail" className={labelClass}>
              {t.placementDetailLabel}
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
            {t.permissionLabel}
          </label>
          <textarea
            id="edit-permission"
            {...FIELDS.updateConnection.permissionNote}
            className={`${inputClass} min-h-20 resize-y`}
            value={permissionNote}
            onChange={(e) => setPermissionNote(e.target.value)}
            placeholder={t.permissionPlaceholder}
          />
        </div>
        <div>
          <label htmlFor="edit-note" className={labelClass}>
            {t.noteLabel}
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
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
          >
            {pending ? t.saving : t.saveDetails}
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
  const { t } = useLang();
  const [name, setName] = useState(connection.name);
  const [permissionNote, setPermissionNote] = useState(connection.permissionNote);
  const [note, setNote] = useState(connection.note);
  const [error, setError] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) return setError(t.errName);
    setError("");
    onSubmit({
      name: name.trim(),
      permissionNote: permissionNote.trim(),
      note: note.trim(),
    });
  };
  return (
    <Modal title={t.updateTitle(connection.name)} onClose={onClose}>
      <p className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-center text-sm leading-relaxed text-[var(--dim)]">
        {t.updateIntro}
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="update-name" className={labelClass}>
            {t.nameLabel} *
          </label>
          <input
            id="update-name"
            {...FIELDS.updateRegisteredConnection.name}
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.updateNamePlaceholder}
          />
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="update-permission" className={labelClass}>
            {t.permissionLabel}
          </label>
          <textarea
            id="update-permission"
            {...FIELDS.updateRegisteredConnection.permissionNote}
            className={`${inputClass} min-h-20 resize-y`}
            value={permissionNote}
            onChange={(e) => setPermissionNote(e.target.value)}
            placeholder={t.permissionPlaceholder}
          />
        </div>
        <div>
          <label htmlFor="update-note" className={labelClass}>
            {t.noteLabel}
          </label>
          <textarea
            id="update-note"
            {...FIELDS.updateRegisteredConnection.note}
            className={`${inputClass} min-h-16 resize-y`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.notePlaceholder}
          />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)] transition hover:opacity-85 disabled:opacity-50"
          >
            {pending ? t.saving : t.saveUpdate}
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
  const { lang, t } = useLang();
  const showSnapshot = canViewRepoFiles(connection);
  const rows: { label: string; value: ReactNode }[] = [
    {
      label: t.statusLabel,
      value: (
        <span
          className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${statusStyleOf(connection)}`}
        >
          {statusLabelOf(connection, t)}
        </span>
      ),
    },
    { label: t.serviceLabel, value: connection.service },
    {
      label: t.targetLabel,
      value: <span className="break-all font-mono text-[13px]">{connection.target}</span>,
    },
    {
      label: t.placementFieldLabel,
      value: `${placementLabel(connection.placement, t)}${connection.placementDetail ? t.paren(connection.placementDetail) : ""}`,
    },
    ...(connection.permissionNote
      ? [{ label: t.permissionLabel, value: connection.permissionNote }]
      : []),
    ...(connection.note ? [{ label: t.noteLabel, value: connection.note }] : []),
    ...(connection.executable && connection.executableAt
      ? [{ label: t.verifiedAtLabel, value: formatTime(connection.executableAt, lang) }]
      : []),
    {
      label: t.healthLabel,
      value:
        connection.healthStatus === "healthy"
          ? t.healthHealthyValue
          : connection.healthStatus === "invalid"
            ? t.healthInvalidValue
            : t.healthUnknownValue,
    },
    ...(connection.lastCheckedAt
      ? [{ label: t.lastCheckedLabel, value: formatTime(connection.lastCheckedAt, lang) }]
      : []),
    ...(!connection.executable &&
    connection.status !== "pending_delete" &&
    (connection.tokenStored || connection.authLink)
      ? [
          {
            label: t.waitingVerifyLabel,
            value: t.waitingVerify(
              formatWaitingDuration(connection.pendingVerifySince ?? connection.createdAt, t),
            ),
          },
        ]
      : []),
    { label: t.updatedAtLabel, value: formatTime(connection.updatedAt, lang) },
  ];
  return (
    <Modal
      title={t.viewTitle(connection.name)}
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
              ? t.viewHintEnter
              : connection.tokenStored
                ? t.viewHintStoredVerify
                : t.viewHintWaiting}
          </p>
        )}
        {connection.status === "registered" && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-center text-sm leading-relaxed text-[var(--dim)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock size={15} className="shrink-0" />
              {connection.executable ? t.lockedVerified : t.lockedUnverified}
            </span>
            {onUpdate && (
              <button
                type="button"
                onClick={onUpdate}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm text-[var(--text)] transition hover:bg-[var(--surface-alt)]"
              >
                <Pencil size={13} /> {t.update}
              </button>
            )}
          </div>
        )}
      </div>
      <dl className="space-y-2.5 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-2">
            <dt className="w-24 shrink-0 text-[var(--dim)]">{row.label}</dt>
            <dd className="min-w-0 leading-relaxed">{row.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-6 text-sm font-semibold">{t.recordsForConnection}</h3>
      {records.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{t.emptyRecords}</p>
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
                    {opLabel(r.opType, t)}
                  </span>
                  <span className="text-xs text-[var(--dim)]">
                    {resultLabel(r.result, t)} · {formatTime(r.createdAt, lang)}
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
          <h3 className="mt-6 text-sm font-semibold">{t.snapshotTitle}</h3>
          <RepoSnapshotsView connection={connection} variant="detail" />
        </>
      )}
      <div className="mt-3">
        <button
          type="button"
          onClick={onClose}
          className="w-full whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
        >
          {t.close}
        </button>
      </div>
    </Modal>
  );
}

type RepoSnapshot = ApiResponse<typeof api, "listRepoSnapshots">["snapshots"][number];

/** 标签上显示的短仓库名（owner/repo 取 repo 部分）。 */
function repoShortName(repo: string): string {
  const parts = repo.split("/");
  return parts[parts.length - 1] || repo;
}

/**
 * 仓库清单快照（多仓库）：同步有什么展示什么——快照里有几个仓库就展示几个；
 * 只有一个仓库时不显示切换器，多个仓库时顶部标签切换，每个仓库独立显示
 * 仓库名、文件列表与同步时间，空仓库只显示一行空提示。
 */
function RepoSnapshotsView({
  connection,
  variant,
}: {
  connection: Connection;
  variant: "modal" | "detail";
}) {
  const { lang, t } = useLang();
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  const [pathSearch, setPathSearch] = useState("");
  const slug = repoSlugOf(connection);

  const snapshotsQuery = useQuery({
    queryKey: ["repoSnapshots", connection.id],
    queryFn: () => api.listRepoSnapshots({ connectionId: connection.id }),
  });
  const snapshots = snapshotsQuery.data?.snapshots ?? [];
  // 默认选中连接关联的仓库（若已同步），否则第一个；切换后以用户选择为准，
  // 选择的仓库被移除时自动回落，不出现空白。
  const snapshot: RepoSnapshot | null =
    snapshots.find((item) => item.repo === selectedRepo) ??
    snapshots.find((item) => item.repo === slug) ??
    snapshots[0] ??
    null;
  const visibleEntries = snapshot
    ? snapshot.entries.filter(
        (entry) =>
          !pathSearch.trim() ||
          entry.path.toLowerCase().includes(pathSearch.trim().toLowerCase()),
      )
    : [];
  // 短名重名（不同 owner 同名仓库）时标签改显全名，避免分不清。
  const shortNames = snapshots.map((item) => repoShortName(item.repo));
  const hasDuplicateShortName = new Set(shortNames).size !== shortNames.length;

  if (snapshotsQuery.isPending) {
    return variant === "modal" ? (
      <p className="py-8 text-center text-sm text-[var(--dim)]">{t.loadingSnapshot}</p>
    ) : (
      <p className="mt-2 text-sm text-[var(--dim)]">{t.loadingSnapshot}</p>
    );
  }
  if (!snapshot) {
    return variant === "modal" ? (
      <div className="rounded-3xl border border-dashed border-[var(--border)] px-5 py-8 text-center">
        <FolderGit2 size={26} className="mx-auto text-[var(--dim)]" />
        <p className="mt-2.5 font-medium">{t.noSnapshotTitle}</p>
        <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
          {t.noSnapshotBody(slug)}
        </p>
      </div>
    ) : (
      <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{t.noSnapshotHint}</p>
    );
  }

  const meta = (
    <>
      {snapshot.repo}
      {snapshot.defaultBranch
        ? ` · ${variant === "detail" ? t.defaultBranch(snapshot.defaultBranch) : snapshot.defaultBranch}`
        : ""}{" "}
      · {t.fileCount(snapshot.fileCount)}
      {snapshot.truncated ? t.truncated : ""} · {formatTime(snapshot.createdAt, lang)}
    </>
  );

  return (
    <section className={variant === "detail" ? "mt-2" : undefined}>
      {snapshots.length > 1 && (
        <div
          role="tablist"
          aria-label={t.repoSwitcherAria}
          className="mb-3 flex flex-wrap gap-1.5"
        >
          {snapshots.map((item) => {
            const selected = item.repo === snapshot.repo;
            return (
              <button
                key={item.repo}
                type="button"
                role="tab"
                aria-selected={selected}
                title={item.repo}
                onClick={() => {
                  setSelectedRepo(item.repo);
                  setPathSearch("");
                }}
                className={`inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                  selected
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border border-[var(--border)] text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                }`}
              >
                <FolderGit2 size={14} className="shrink-0" />
                <span className="min-w-0 truncate">
                  {hasDuplicateShortName ? item.repo : repoShortName(item.repo)}
                </span>
                <span className={selected ? "opacity-70" : "opacity-60"}>
                  {item.fileCount}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {variant === "modal" ? (
        <div className="rounded-3xl bg-emerald-50 px-5 py-3.5 text-center text-sm leading-relaxed text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900">
          {meta}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-[var(--dim)]">{meta}</p>
      )}
      {variant === "modal" && snapshot.entries.length > 0 && (
        <div className="search-shell soft-focus-within relative mt-3 flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-4">
          <Search size={16} className="search-icon shrink-0 text-[var(--dim)]" />
          <input
            aria-label={t.searchPathAria}
            value={pathSearch}
            onChange={(e) => setPathSearch(e.target.value)}
            placeholder={t.searchPathPlaceholder}
            autoComplete="off"
            className="w-full min-w-0 bg-transparent py-2.5 pr-10 text-sm text-[var(--text)] caret-[var(--text)] outline-none placeholder:text-[var(--dim)]"
          />
          {pathSearch && (
            <button
              type="button"
              aria-label={t.clearPathSearch}
              onClick={() => setPathSearch("")}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 min-h-0 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}
      {visibleEntries.length === 0 ? (
        <p
          className={
            variant === "modal"
              ? "mt-3 text-center text-sm text-[var(--dim)]"
              : "mt-2 text-sm text-[var(--dim)]"
          }
        >
          {snapshot.entries.length === 0 ? t.repoEmpty : t.noPathMatch}
        </p>
      ) : (
        <ul
          className={`mt-3 space-y-1 overflow-y-auto rounded-3xl border border-[var(--border)] p-2 ${
            variant === "modal" ? "max-h-[40dvh]" : "max-h-[32dvh]"
          }`}
        >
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
  );
}

/**
 * 「查看仓库文件」：连接已「已认证」，这里只展示 Agent 执行后同步回来的
 * 清单快照，不再要求用户填 token（Agent 用已存 token 直接调用 GitHub API）。
 * 一个 token 覆盖多个仓库时顶部标签切换，每个仓库一份独立快照。
 */
function RepoFilesForm({
  connection,
  onClose,
}: {
  connection: Connection;
  onClose: () => void;
}) {
  const { t } = useLang();
  return (
    <Modal title={t.repoFilesTitle(connection.name)} onClose={onClose}>
      <div className="mb-4 rounded-3xl bg-[var(--surface-alt)] px-5 py-3.5 text-sm leading-relaxed text-[var(--dim)]">
        <p className="text-center">{t.repoFilesIntro}</p>
      </div>
      <RepoSnapshotsView connection={connection} variant="modal" />
      <div className="mt-5">
        <button
          type="button"
          onClick={onClose}
          className="w-full whitespace-nowrap rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-alt)]"
        >
          {t.close}
        </button>
      </div>
    </Modal>
  );
}
