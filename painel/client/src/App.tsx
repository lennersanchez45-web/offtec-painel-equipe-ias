// Panel Equipo de IAs — cliente en español, pensado para Android:
// botones grandes, una columna, tarjetas en vivo, registro, marcador,
// modos Equipo Real / Rápido, historial, cancelar y probar conexión.
// Sin plantillas ni sugerencias de órdenes.
//
// Contrato con el servidor (implementación en paralelo):
//   getState {missionId?, search?, statusFilter?, memberFilter?, historyLimit}
//     -> {mission, steps, events, history, historyTotal, members, settings,
//         version, activeMissionId}
//   updateSettings {ownerName?, onboarded?, memberUpdates:[{id, enabled?,
//     sessionStatus?, sessionNote?}]}
//   sendOrder {text, mode, parentMissionId?, debate, excludeMemberIds,
//     attachment:{name,type,size,dataUrl?,text?}}
//   retryStep {missionId, stepSort} · retryBlocked {missionId}
//   verifySessions {} · requestAccountLogin {member} · pingMestre {}
//   cancelMission {missionId} · deleteMission {missionId}
//
// `api` sigue tipada desde Actions (./api); como el servidor nuevo va en
// paralelo, aquí se hace UN solo cast a la forma del contrato (Rpc).

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { setFailureNoticeText } from "@hatch/space-sdk/client";
import { api } from "./api";

setFailureNoticeText(
  (_error, message) => `Algo falló: ${message}. Inténtalo de nuevo.`,
);

/* ------------------------------------------------------------------ tipos */

type Mode = "equipe" | "rapido";
type View = "chat" | "equipo" | "programadas" | "memoria" | "historial" | "ajustes";
type ResponseLength = "corta" | "normal" | "detallada";
type Tone = "simple" | "tecnico" | "ventas";
type SessionStatus = "desconocida" | "lista" | "limite" | "caida";

interface MemberInfo {
  id: string;
  name: string;
  role: string;
  url?: string | null;
  enabled: boolean;
  sessionStatus: SessionStatus;
  sessionNote?: string | null;
  lastCheckedAt?: string | null;
  usageToday?: number;
  points?: number;
  entregas?: number;
}

interface Conversation { id:number; title:string; memory?:string|null; missionCount:number; createdAt:string; updatedAt:string }
interface Mission {
  id: number;
  conversationId?: number|null;
  favorite?: boolean;
  responseLength?: ResponseLength;
  tone?: Tone;
  parentId: number | null;
  orderText: string;
  mode: Mode | string;
  status: string;
  finalResult: string | null;
  summary?: string | null;
  error: string | null;
  debate?: boolean | number | null;
  attachmentName?: string | null;
  attachmentType?: string | null;
  attachmentData?: string | null;
  attachmentText?: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

interface Step {
  id: number;
  member: string;
  role: string;
  taskText: string | null;
  status: string;
  result: string | null;
  sort: number;
  startedAt: string | null;
  finishedAt: string | null;
}

interface PanelEvent {
  id: number;
  member: string | null;
  kind: string;
  text: string;
  createdAt: string;
}

interface Settings {
  ownerName?: string | null;
  onboarded?: boolean;
  projectMemory?: string | null;
  theme?: "oscuro" | "claro";
  scheduleDailyLimit?: number;
}

interface Schedule {
  id: number;
  orderText: string;
  mode: Mode | string;
  debate?: boolean;
  conversationId?: number|null;
  responseLength?: ResponseLength;
  tone?: Tone;
  frequency: "una_vez" | "diaria" | string;
  nextRunAt: string;
  lastRunAt?: string | null;
  lastMissionId?: number | null;
  lastNote?: string | null;
  enabled: boolean;
  createdAt: string;
}

interface ScoreRow {
  member: string;
  name: string;
  role: string;
  points: number;
  entregas: number;
}

interface PanelState {
  mission: Mission | null;
  conversations?: Conversation[];
  activeConversationId?: number;
  steps: Step[];
  events: PanelEvent[];
  history: Mission[];
  historyTotal: number;
  members?: MemberInfo[];
  scoreboard?: ScoreRow[];
  settings: Settings;
  schedules?: Schedule[];
  scheduledToday?: number;
  version: string;
  activeMissionId: number | null;
}

interface Attachment {
  name: string;
  type: string;
  size: number;
  dataUrl?: string;
  text?: string;
}

interface MemberUpdate {
  id: string;
  enabled?: boolean;
  sessionStatus?: SessionStatus;
  sessionNote?: string;
}

interface Rpc {
  getState(args: {
    missionId?: number;
    conversationId?: number;
    favoritesOnly?: boolean;
    search?: string;
    statusFilter?: string;
    memberFilter?: string;
    historyLimit: number;
  }): Promise<PanelState>;
  updateSettings(args: {
    ownerName?: string;
    onboarded?: boolean;
    memberUpdates?: MemberUpdate[];
    projectMemory?: string | null;
    theme?: "oscuro" | "claro";
    scheduleDailyLimit?: number;
  }): Promise<unknown>;
  createConversation(args:{title:string;memory?:string|null}):Promise<{ok:boolean;conversation:Conversation;message:string}>;
  updateConversation(args:{conversationId:number;title?:string;memory?:string|null}):Promise<{ok:boolean;message:string}>;
  deleteConversation(args:{conversationId:number}):Promise<{ok:boolean;message:string}>;
  toggleFavorite(args:{missionId:number;favorite:boolean}):Promise<{ok:boolean;favorite:boolean;message:string}>;
  createSchedule(args: {
    text: string;
    conversationId?: number;
    responseLength?: ResponseLength;
    tone?: Tone;
    mode: Mode;
    debate: boolean;
    frequency: "una_vez" | "diaria";
    runAt: string;
  }): Promise<{ ok: boolean; message: string }>;
  updateSchedule(args: { scheduleId: number; enabled: boolean }): Promise<{ ok: boolean; message: string }>;
  deleteSchedule(args: { scheduleId: number }): Promise<{ ok: boolean }>;
  runDueSchedules(args: Record<string, never>): Promise<{ launched: number; message: string }>;
  sendOrder(args: {
    text: string;
    conversationId?: number;
    responseLength?: ResponseLength;
    tone?: Tone;
    mode: Mode;
    parentMissionId?: number;
    debate: boolean;
    excludeMemberIds: string[];
    attachment?: Attachment;
  }): Promise<{ missionId: number; status: string; message: string }>;
  retryStep(args: {
    missionId: number;
    stepSort: number;
  }): Promise<{ ok: boolean; message: string }>;
  retryBlocked(args: {
    missionId: number;
  }): Promise<{ ok?: boolean; message?: string }>;
  verifySessions(args: Record<string, never>): Promise<{
    ok?: boolean;
    message?: string;
  }>;
  requestAccountLogin(args: {
    member: string;
  }): Promise<{ ok: boolean; message: string }>;
  pingMestre(args: Record<string, never>): Promise<{
    frase?: string;
    message?: string;
    latencyMs?: number;
  }>;
  cancelMission(args: {
    missionId: number;
  }): Promise<{ ok: boolean; status: string }>;
  deleteMission(args: { missionId: number }): Promise<{ ok: boolean }>;
}

// Único cast: la api tipada desde Actions, vista con la forma del contrato.
const rpc = api as unknown as Rpc;

/* ------------------------------------------------------- equipo por defecto
   Solo se usa si el servidor aún no manda `members` (transición). Cuando el
   servidor responde, manda él: ChatGPT/Gemini/DeepSeek activas y el resto
   apagadas por defecto. */

const FALLBACK_MEMBERS: MemberInfo[] = [
  { id: "chatgpt", name: "ChatGPT", role: "Estrategia y estructura", url: "https://chatgpt.com", enabled: true, sessionStatus: "desconocida" },
  { id: "gemini", name: "Gemini", role: "Visual e ideas", url: "https://gemini.google.com", enabled: true, sessionStatus: "desconocida" },
  { id: "deepseek", name: "DeepSeek", role: "Código y lógica", url: "https://chat.deepseek.com", enabled: true, sessionStatus: "desconocida" },
  { id: "claude", name: "Claude", role: "Análisis y textos largos", url: "https://claude.ai", enabled: false, sessionStatus: "desconocida" },
  { id: "copilot", name: "Copilot", role: "Ayuda general de Microsoft", url: "https://copilot.microsoft.com", enabled: false, sessionStatus: "desconocida" },
  { id: "perplexity", name: "Perplexity", role: "Investigación con fuentes", url: "https://www.perplexity.ai", enabled: false, sessionStatus: "desconocida" },
  { id: "grok", name: "Grok", role: "Ideas directas y rápidas", url: "https://grok.com", enabled: false, sessionStatus: "desconocida" },
  { id: "qwen", name: "Qwen", role: "Código y multilingüe", url: "https://chat.qwen.ai", enabled: false, sessionStatus: "desconocida" },
  { id: "metaai", name: "Meta AI", role: "Ayuda general de Meta", url: "https://www.meta.ai", enabled: false, sessionStatus: "desconocida" },
];

const MEMBER_COLORS: Record<string, string> = {
  mestre: "#ff6a00",
  comandante: "#ff6a00",
  chatgpt: "#10a37f",
  gemini: "#8ab4ff",
  deepseek: "#5b7fff",
  claude: "#e08a5a",
  copilot: "#4cc2ff",
  perplexity: "#20b8cd",
  grok: "#e8e8e8",
  qwen: "#a78bfa",
  metaai: "#60a5fa",
  "meta-ai": "#60a5fa",
  meta: "#60a5fa",
};

function memberColor(id: string): string {
  return MEMBER_COLORS[id.toLowerCase()] ?? "#ffb020";
}

function memberName(id: string | null, members: MemberInfo[]): string {
  if (!id) return "Tú";
  if (id === "mestre" || id === "comandante") return "Comandante";
  const found = members.find((m) => m.id === id);
  if (found) return found.name;
  const fb = FALLBACK_MEMBERS.find((m) => m.id === id);
  return fb?.name ?? id;
}

/* ------------------------------------------------------------------ textos */

const MISSION_STATUS: Record<string, string> = {
  aguardando: "En espera",
  executando: "Trabajando",
  ejecutando: "Trabajando",
  concluida: "Terminada",
  terminada: "Terminada",
  erro: "Error",
  error: "Error",
  cancelada: "Cancelada",
};

const STEP_STATUS: Record<string, string> = {
  aguardando: "En espera",
  trabalhando: "Trabajando",
  trabajando: "Trabajando",
  entregue: "Entregó",
  bloqueado: "Bloqueado",
  erro: "Error",
  error: "Error",
  cancelada: "Cancelada",
};

const SESSION_META: Record<
  SessionStatus,
  { label: string; dot: string; chip: string }
> = {
  lista: { label: "Lista", dot: "#2ecc71", chip: "border-emerald-500/50 text-emerald-300" },
  limite: { label: "En límite", dot: "#ffb020", chip: "border-amber-500/50 text-amber-300" },
  caida: { label: "Caída / sin sesión", dot: "#ff5252", chip: "border-red-500/50 text-red-300" },
  desconocida: { label: "Sin verificar", dot: "#8a8a93", chip: "border-zinc-500/50 text-zinc-300" },
};

function isActiveStatus(status: string): boolean {
  return ["aguardando", "executando", "ejecutando"].includes(status);
}
function isFinishedStatus(status: string): boolean {
  return ["concluida", "terminada", "erro", "error", "cancelada"].includes(status);
}
function isBlockedStep(step: Step): boolean {
  return step.status === "bloqueado" || step.status === "erro" || step.status === "error";
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString("es-NI", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("es-NI", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m} min ${String(r).padStart(2, "0")} s` : `${r} s`;
}
function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Resumen corto: el del servidor o las primeras 5 líneas del resultado. */
function summaryLines(mission: Mission): string[] {
  const source = (mission.summary?.trim() || mission.finalResult?.trim() || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return source.slice(0, 5);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ------------------------------------------------------------- texto rico */

function renderInline(text: string, keyBase: string): ReactNode[] {
  const pattern =
    /(`[^`]+`)|(!?\[[^\]]*\]\([^)\s]+\))|(\*\*[^*]+\*\*)|(__[^_]+__)|(~~[^~]+~~)|(\*[^*\n]+\*)|(_[^_\n]+_)/g;
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > last) out.push(<span key={`${keyBase}-t${i}`}>{text.slice(last, idx)}</span>);
    const token = match[0];
    const key = `${keyBase}-m${i}`;
    if (token.startsWith("`")) {
      out.push(
        <code key={key} className="rounded bg-white/10 px-1 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.includes("](")) {
      const label = token.replace(/^!?\[/, "").split("](")[0] ?? token;
      const url = token.split("](")[1]?.replace(/\)$/, "") ?? "";
      out.push(
        /^https?:\/\//.test(url) ? (
          <a key={key} href={url} target="_blank" rel="noreferrer" className="font-semibold text-[#8ab4ff] underline underline-offset-2">
            {label || url}
          </a>
        ) : (
          <span key={key}>{label}</span>
        ),
      );
    } else if (token.startsWith("**") || token.startsWith("__")) {
      out.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>);
    } else if (token.startsWith("~~")) {
      out.push(<s key={key}>{renderInline(token.slice(2, -2), key)}</s>);
    } else {
      out.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    }
    last = idx + token.length;
    i += 1;
  }
  if (last < text.length) out.push(<span key={`${keyBase}-end`}>{text.slice(last)}</span>);
  return out;
}

function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const nextKey = () => `b${key++}`;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        code.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push(
        <div key={nextKey()} className="overflow-hidden rounded-xl bg-black/60">
          {lang && (
            <p className="border-b border-white/10 px-3 py-1 font-mono text-[10px] tracking-widest text-[var(--dim)] uppercase">
              {lang}
            </p>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">{code.join("\n")}</pre>
        </div>,
      );
      continue;
    }
    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = (heading[1] ?? "#").length;
      const cls = level <= 2 ? "text-lg font-extrabold" : "text-base font-bold";
      blocks.push(
        <p key={nextKey()} className={`${cls} mt-2`}>
          {renderInline(heading[2] ?? "", nextKey())}
        </p>,
      );
      i += 1;
      continue;
    }
    if (/^([-*+]|\d+[.)])\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^([-*+]|\d+[.)])\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^([-*+]|\d+[.)])\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={nextKey()} className="list-disc space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `${nextKey()}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (trimmed.startsWith(">")) {
      blocks.push(
        <blockquote key={nextKey()} className="border-l-4 border-[var(--accent)] pl-3 text-[var(--dim)]">
          {renderInline(trimmed.replace(/^>\s?/, ""), nextKey())}
        </blockquote>,
      );
      i += 1;
      continue;
    }
    blocks.push(<p key={nextKey()}>{renderInline(trimmed, nextKey())}</p>);
    i += 1;
  }
  return <div className="space-y-2 text-[15px] leading-relaxed break-words">{blocks}</div>;
}

/* ------------------------------------------------------------ piezas de UI */

function Avatar({ id, name, size = 44 }: { id: string; name: string; size?: number }) {
  const color = memberColor(id);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-2xl font-black"
      style={{
        width: size,
        height: size,
        color: "#0a0a0c",
        background: color,
        fontSize: Math.round(size * 0.42),
      }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="inline-flex min-h-[56px] items-center gap-3 rounded-2xl px-2 py-1 disabled:opacity-50"
    >
      <span
        className={`relative h-9 w-16 shrink-0 rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-zinc-700"}`}
      >
        <span
          className={`absolute top-1 h-7 w-7 rounded-full bg-white shadow transition-all ${on ? "left-8" : "left-1"}`}
        />
      </span>
      <span className="text-left text-base font-bold">{on ? "Activada" : "Apagada"}</span>
    </button>
  );
}

function Semaforo({ member }: { member: MemberInfo }) {
  const meta = SESSION_META[member.sessionStatus] ?? SESSION_META.desconocida;
  return (
    <div className="space-y-1">
      <span className={`chip ${meta.chip}`}>
        <span
          aria-hidden="true"
          className="h-3 w-3 rounded-full"
          style={{ background: meta.dot }}
        />
        Sesión: {meta.label}
      </span>
      {(member.sessionNote || member.lastCheckedAt) && (
        <p className="text-sm text-[var(--dim)]">
          {member.sessionNote ?? ""}
          {member.sessionNote && member.lastCheckedAt ? " · " : ""}
          {member.lastCheckedAt ? `revisado ${fmtDate(member.lastCheckedAt)}` : ""}
        </p>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- adjuntos */

const MAX_IMAGE_BYTES = 1_500_000; // ~1.5 MB de dataUrl ya codificado
const MAX_TEXT_CHARS = 20_000;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(file);
  });
}

/** Imagen grande de cámara: se reduce en el teléfono hasta caber en el tope. */
async function processImage(file: File): Promise<Attachment> {
  if (file.size <= MAX_IMAGE_BYTES) {
    return { name: file.name, type: file.type, size: file.size, dataUrl: await readAsDataUrl(file) };
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    throw new Error(
      `La imagen pesa ${fmtSize(file.size)} y no se pudo reducir en este teléfono. Elige una más pequeña (máx. ~1.5 MB).`,
    );
  }
  for (const [maxSide, quality] of [
    [1280, 0.82],
    [1024, 0.7],
    [800, 0.6],
  ] as const) {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    if (approxBytes <= MAX_IMAGE_BYTES) {
      return { name: file.name, type: "image/jpeg", size: approxBytes, dataUrl };
    }
  }
  throw new Error(
    `La imagen pesa ${fmtSize(file.size)} y aun reducida pasa de ~1.5 MB. Elige una más pequeña.`,
  );
}

async function processFile(
  file: File,
): Promise<{ attachment: Attachment; note: string }> {
  if (file.type.startsWith("image/")) {
    const attachment = await processImage(file);
    const note =
      attachment.size !== file.size
        ? `Imagen reducida de ${fmtSize(file.size)} a ${fmtSize(attachment.size)} para poder enviarla.`
        : "";
    return { attachment, note };
  }
  const isText =
    file.type.startsWith("text/") ||
    /\.(txt|md|markdown|json|csv|log|xml|html?|css|js|ts|tsx|jsx|py)$/i.test(file.name);
  if (!isText) {
    throw new Error("Solo se puede adjuntar una imagen o un archivo de texto (.txt, .md, .json, .csv…).");
  }
  const raw = await file.text();
  const text = raw.slice(0, MAX_TEXT_CHARS);
  const note =
    raw.length > MAX_TEXT_CHARS
      ? `Archivo largo: se enviarán los primeros ${MAX_TEXT_CHARS.toLocaleString("es-NI")} caracteres de ${raw.length.toLocaleString("es-NI")}.`
      : "";
  return {
    attachment: { name: file.name, type: file.type || "text/plain", size: file.size, text },
    note,
  };
}

/* --------------------------------------------------------------------- voz */

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface SpeechRec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function speechCtor(): (new () => SpeechRec) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/* ---------------------------------------------------------------------- PDF */

/** PDF simple generado en el teléfono, sin librerías: texto envuelto y paginado. */
function makePdfBlob(title: string, body: string): Blob {
  const clean = (t: string) =>
    t
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/[–—]/g, "-")
      .replace(/…/g, "...")
      .replace(/[✅⚠️❓🔁📎🎙⏹⬇🏆🔎]/g, "")
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
  const wrap = (line: string, max = 92): string[] => {
    const out: string[] = [];
    let rest = clean(line).replace(/\t/g, "  ");
    while (rest.length > max) {
      let cut = rest.lastIndexOf(" ", max);
      if (cut < 30) cut = max;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    out.push(rest);
    return out;
  };
  const lines: { text: string; size: number; bold: boolean }[] = [
    ...wrap(title, 60).map((text) => ({ text, size: 16, bold: true })),
    { text: "", size: 11, bold: false },
  ];
  for (const raw of body.split("\n")) {
    const heading = raw.match(/^#{1,3}\s+(.*)$/);
    if (heading) {
      lines.push({ text: "", size: 11, bold: false });
      for (const text of wrap(heading[1] ?? "", 70)) lines.push({ text, size: 13, bold: true });
    } else {
      for (const text of wrap(raw.replace(/\*\*/g, ""))) lines.push({ text, size: 11, bold: false });
    }
  }
  const perPage = 46;
  const pages: (typeof lines)[] = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([]);
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects: string[] = [];
  const pageIds: number[] = [];
  // 1 catálogo, 2 páginas, 3/4 fuentes; luego página+contenido por hoja.
  let nextId = 5;
  const contents: string[] = [];
  for (const page of pages) {
    const stream: string[] = ["BT", "50 790 Td"];
    let first = true;
    for (const line of page) {
      if (!first) stream.push(`0 ${-(line.size + 5)} Td`);
      first = false;
      stream.push(`/${line.bold ? "F2" : "F1"} ${line.size} Tf`);
      if (line.text) stream.push(`(${esc(line.text)}) Tj`);
    }
    stream.push("ET");
    contents.push(stream.join("\n"));
    pageIds.push(nextId);
    nextId += 2;
  }
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pageIds.forEach((id, idx) => {
    objects[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`;
    const stream = contents[idx] ?? "";
    objects[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    if (!objects[id]) continue;
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return new Blob([bytes], { type: "application/pdf" });
}
function downloadPdf(filename: string, title: string, body: string) {
  const blob = makePdfBlob(title, body);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ---------------------------------------------------------------------- App */

interface SendWarning {
  blocked: MemberInfo[]; // caida / limite: se excluyen si sigue
  unknown: MemberInfo[]; // desconocida: puede seguir, verificar o cancelar
}

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("chat");
  const [conversationId, setConversationId] = useState<number | null>(() => { try { const v = Number(localStorage.getItem("panel-conversacion")); return v > 0 ? v : null; } catch { return null; } });
  const [newConversationTitle, setNewConversationTitle] = useState("");
  const [responseLength, setResponseLength] = useState<ResponseLength>("normal");
  const [tone, setTone] = useState<Tone>("simple");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [order, setOrder] = useState("");
  const [mode, setMode] = useState<Mode>("equipe");
  const [debate, setDebate] = useState(false);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [attachNote, setAttachNote] = useState("");
  const [attachError, setAttachError] = useState("");
  const [followUp, setFollowUp] = useState<{ id: number; orderText: string } | null>(null);
  const [orderError, setOrderError] = useState("");
  const [notice, setNotice] = useState("");
  const [sendWarning, setSendWarning] = useState<SendWarning | null>(null);
  const [pingResult, setPingResult] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [openStep, setOpenStep] = useState<number | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [search, setSearch] = useState("");
  const [searchDebounced, setSearchDebounced] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [memberFilter, setMemberFilter] = useState("");
  const [historyLimit, setHistoryLimit] = useState(30);
  const [ownerDraft, setOwnerDraft] = useState<string | null>(null);
  const [finishedBanner, setFinishedBanner] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [theme, setTheme] = useState<"oscuro" | "claro">(() => {
    try {
      return localStorage.getItem("panel-tema") === "claro" ? "claro" : "oscuro";
    } catch {
      return "oscuro";
    }
  });
  const [memoryDraft, setMemoryDraft] = useState<string | null>(null);
  const [schedText, setSchedText] = useState("");
  const [schedMode, setSchedMode] = useState<Mode>("equipe");
  const [schedDebate, setSchedDebate] = useState(false);
  const [schedLength, setSchedLength] = useState<ResponseLength>("normal");
  const [schedTone, setSchedTone] = useState<Tone>("simple");
  const [schedFreq, setSchedFreq] = useState<"una_vez" | "diaria">("diaria");
  const [schedWhen, setSchedWhen] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(7, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [schedError, setSchedError] = useState("");
  const [confirmDeleteSchedule, setConfirmDeleteSchedule] = useState<number | null>(null);
  const [showJump, setShowJump] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickFeed = useRef(true);
  const recRef = useRef<SpeechRec | null>(null);
  const wasActiveRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const state = useQuery({
    queryKey: ["state", selectedId, conversationId, favoritesOnly, searchDebounced, statusFilter, memberFilter, historyLimit],
    queryFn: () =>
      rpc.getState({
        ...(selectedId ? { missionId: selectedId } : {}),
        ...(conversationId ? { conversationId } : {}),
        favoritesOnly,
        ...(searchDebounced ? { search: searchDebounced } : {}),
        ...(statusFilter ? { statusFilter } : {}),
        ...(memberFilter ? { memberFilter } : {}),
        historyLimit,
      }),
    // Registro en vivo: sondeo rápido mientras hay misión activa.
    refetchInterval: (query) => {
      const d = query.state.data;
      const active =
        d?.activeMissionId != null ||
        (d?.mission != null && isActiveStatus(d.mission.status));
      return active ? 2000 : 12000;
    },
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("panel-tema", theme);
    } catch {
      /* sin almacenamiento local en este navegador */
    }
  }, [theme]);

  const data = state.data;
  const mission = data?.mission ?? null;
  const settings = data?.settings;
  const schedules = data?.schedules ?? [];
  const conversations = data?.conversations ?? [];
  const activeConversation = conversations.find((c) => c.id === (data?.activeConversationId ?? conversationId)) ?? conversations[0] ?? null;
  useEffect(() => { if (activeConversation && conversationId !== activeConversation.id) { setConversationId(activeConversation.id); try { localStorage.setItem("panel-conversacion", String(activeConversation.id)); } catch {} } }, [activeConversation?.id]);
  const themeSyncedRef = useRef(false);
  useEffect(() => {
    if (!themeSyncedRef.current && settings?.theme) {
      themeSyncedRef.current = true;
      setTheme(settings.theme);
    }
  }, [settings?.theme]);
  const ownerName = settings?.ownerName?.trim() || null;
  const steps = useMemo(() => data?.steps ?? [], [data]);
  const events = useMemo(() => data?.events ?? [], [data]);
  const history = data?.history ?? [];
  const members = useMemo<MemberInfo[]>(() => {
    const fromServer = data?.members;
    if (fromServer && fromServer.length > 0) return fromServer;
    // Transición: sin members del servidor, equipo por defecto + marcador viejo.
    return FALLBACK_MEMBERS.map((m) => {
      const row = data?.scoreboard?.find((s) => s.member === m.id);
      return row ? { ...m, points: row.points, entregas: row.entregas } : m;
    });
  }, [data]);
  const externalMembers = useMemo(
    () => members.filter((m) => m.id !== "mestre" && m.id !== "comandante"),
    [members],
  );
  const enabledMembers = externalMembers.filter((m) => m.enabled);
  const isActive = mission != null && isActiveStatus(mission.status);
  const anyActive = data?.activeMissionId != null;
  const viewingOld = selectedId != null && mission?.id === selectedId && !isActive;
  const blockedSteps = steps.filter(isBlockedStep);

  useEffect(() => {
    if (!isActive) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isActive]);

  useEffect(() => {
    const el = feedRef.current;
    if (el && stickFeed.current) el.scrollTop = el.scrollHeight;
  }, [events.length]);

  // Aviso de misión terminada (banner + vibración + notificación si hay permiso).
  useEffect(() => {
    if (!mission) return;
    if (isActiveStatus(mission.status)) {
      wasActiveRef.current.add(mission.id);
      return;
    }
    if (isFinishedStatus(mission.status) && wasActiveRef.current.has(mission.id)) {
      wasActiveRef.current.delete(mission.id);
      const label = MISSION_STATUS[mission.status] ?? mission.status;
      setFinishedBanner(`Misión #${mission.id} ${label.toLowerCase()}. Revisa el resumen abajo.`);
      try {
        navigator.vibrate?.(200);
      } catch {
        /* sin vibración en este navegador */
      }
      try {
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("Panel Equipo de IAs", {
            body: `Misión #${mission.id} ${label.toLowerCase()}.`,
          });
        }
      } catch {
        /* notificación no disponible */
      }
    }
  }, [mission]);

  // Si verificas sesiones con el aviso abierto, el aviso se actualiza solo
  // (y se cierra si ya todas están listas).
  const warningSigRef = useRef("");
  useEffect(() => {
    if (!sendWarning) {
      warningSigRef.current = "";
      return;
    }
    const blocked = enabledMembers.filter(
      (m) => m.sessionStatus === "caida" || m.sessionStatus === "limite",
    );
    const unknown = enabledMembers.filter((m) => m.sessionStatus === "desconocida");
    const sig = [...blocked, ...unknown].map((m) => `${m.id}:${m.sessionStatus}`).join(",");
    if (sig === warningSigRef.current) return;
    warningSigRef.current = sig;
    if (blocked.length === 0 && unknown.length === 0) {
      setSendWarning(null);
      setNotice("Sesiones listas. Ya puedes enviar la orden en Equipo Real.");
    } else {
      setSendWarning({ blocked, unknown });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, sendWarning]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });

  const send = useMutation({
    mutationFn: (excludeMemberIds: string[]) =>
      rpc.sendOrder({
        text: order.trim(),
        ...(activeConversation ? { conversationId: activeConversation.id } : {}),
        responseLength,
        tone,
        mode,
        ...(followUp ? { parentMissionId: followUp.id } : {}),
        debate,
        excludeMemberIds,
        ...(attachment ? { attachment } : {}),
      }),
    onSuccess: (r) => {
      setOrder("");
      setAttachment(null);
      setAttachNote("");
      setOrderError("");
      setSendWarning(null);
      setSelectedId(null);
      setOpenStep(null);
      setShowDetail(false);
      setFollowUp(null);
      setConfirmCancel(false);
      stickFeed.current = true;
      setNotice(r.message);
      if (isFinishedStatus(r.status)) {
        setFinishedBanner(`Misión #${r.missionId} terminada. Revisa el resumen abajo.`);
        try {
          navigator.vibrate?.(200);
        } catch {
          /* sin vibración */
        }
      }
      invalidate();
      setTimeout(() => scrollToId("mision"), 300);
    },
    onError: (e) => {
      setSendWarning(null);
      setOrderError(e instanceof Error ? e.message : "No se pudo enviar la orden.");
    },
    onSettled: invalidate,
  });

  const ping = useMutation({
    mutationFn: () => rpc.pingMestre({}),
    onSuccess: (r) => {
      const frase = r.frase ?? r.message ?? "Comandante conectado.";
      const latency =
        typeof r.latencyMs === "number" ? ` — respondió en ${(r.latencyMs / 1000).toFixed(1)} s` : "";
      setPingResult(`“${frase}”${latency}`);
    },
    onError: () => setPingResult("La prueba falló. Inténtalo de nuevo en unos segundos."),
  });

  const cancel = useMutation({
    mutationFn: (missionId: number) => rpc.cancelMission({ missionId }),
    onSuccess: (r) => {
      setConfirmCancel(false);
      setNotice(
        r.ok
          ? "Misión cancelada: nada más entra al panel ni suma puntos."
          : "Esa misión ya había terminado.",
      );
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo cancelar."),
    onSettled: invalidate,
  });

  const del = useMutation({
    mutationFn: (missionId: number) => rpc.deleteMission({ missionId }),
    onSuccess: (_r, missionId) => {
      if (selectedId === missionId) setSelectedId(null);
      setConfirmDelete(null);
      setNotice(`Misión #${missionId} borrada del historial.`);
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo borrar."),
    onSettled: invalidate,
  });

  const retry = useMutation({
    mutationFn: (args: { missionId: number; stepSort: number }) => rpc.retryStep(args),
    onSuccess: (r) => {
      setNotice(r.message);
      setSelectedId(null);
      stickFeed.current = true;
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo reintentar."),
    onSettled: invalidate,
  });

  const retryAll = useMutation({
    mutationFn: (missionId: number) => rpc.retryBlocked({ missionId }),
    onSuccess: (r) => {
      setNotice(r.message ?? "Reintentando los pasos bloqueados…");
      setSelectedId(null);
      stickFeed.current = true;
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo reintentar."),
    onSettled: invalidate,
  });

  const verify = useMutation({
    mutationFn: () => rpc.verifySessions({}),
    onSuccess: (r) => {
      setNotice(r.message ?? "Sesiones verificadas. Revisa el semáforo de cada IA.");
      invalidate();
    },
    onError: (e) =>
      setNotice(e instanceof Error ? e.message : "No se pudieron verificar las sesiones."),
    onSettled: invalidate,
  });

  const [loginRequesting, setLoginRequesting] = useState<string | null>(null);
  const requestLogin = useMutation({
    mutationFn: (member: string) => rpc.requestAccountLogin({ member }),
    onMutate: (member) => setLoginRequesting(member),
    onSuccess: (r) => setNotice(r.message),
    onError: (e) =>
      setNotice(e instanceof Error ? e.message : "No se pudo pedir el inicio de sesión."),
    onSettled: () => {
      setLoginRequesting(null);
      invalidate();
    },
  });

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const saveSettings = useMutation({
    mutationFn: (patch: {
      ownerName?: string;
      onboarded?: boolean;
      memberUpdates?: MemberUpdate[];
      projectMemory?: string | null;
      theme?: "oscuro" | "claro";
      scheduleDailyLimit?: number;
    }) => rpc.updateSettings(patch),
    onSuccess: () => invalidate(),
    onError: (e) =>
      setNotice(e instanceof Error ? e.message : "No se pudo guardar el ajuste."),
    onSettled: () => {
      setTogglingId(null);
      invalidate();
    },
  });

  const createSchedule = useMutation({
    mutationFn: () =>
      rpc.createSchedule({
        text: schedText.trim(),
        ...(activeConversation ? { conversationId: activeConversation.id } : {}),
        responseLength: schedLength,
        tone: schedTone,
        mode: schedMode,
        debate: schedDebate,
        frequency: schedFreq,
        runAt: new Date(schedWhen).toISOString(),
      }),
    onSuccess: (r) => {
      setSchedText("");
      setSchedError("");
      setNotice(r.message);
      invalidate();
    },
    onError: (e) =>
      setSchedError(e instanceof Error ? e.message : "No se pudo guardar la programación."),
    onSettled: invalidate,
  });
  const toggleSchedule = useMutation({
    mutationFn: (args: { scheduleId: number; enabled: boolean }) =>
      rpc.updateSchedule(args),
    onSuccess: (r) => {
      setNotice(r.message);
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo cambiar la programación."),
    onSettled: invalidate,
  });
  const deleteSchedule = useMutation({
    mutationFn: (scheduleId: number) => rpc.deleteSchedule({ scheduleId }),
    onSuccess: () => {
      setConfirmDeleteSchedule(null);
      setNotice("Programación borrada.");
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo borrar la programación."),
    onSettled: invalidate,
  });
  const runDue = useMutation({
    mutationFn: () => rpc.runDueSchedules({}),
    onSuccess: (r) => {
      setNotice(r.message);
      invalidate();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudieron revisar las programadas."),
    onSettled: invalidate,
  });

  const createConversation = useMutation({
    mutationFn: (title: string) => rpc.createConversation({ title }),
    onSuccess: (r) => { setConversationId(r.conversation.id); setSelectedId(null); setNewConversationTitle(""); setView("chat"); setNotice(r.message); invalidate(); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo crear la conversación."),
  });
  const updateConversation = useMutation({
    mutationFn: (args: { conversationId: number; title?: string; memory?: string | null }) => rpc.updateConversation(args),
    onSuccess: (r) => { setNotice(r.message); invalidate(); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo guardar la conversación."),
  });
  const deleteConversation = useMutation({
    mutationFn: (id: number) => rpc.deleteConversation({ conversationId: id }),
    onSuccess: (r) => { setNotice(r.message); if (r.ok) { setConversationId(null); setSelectedId(null); } invalidate(); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo borrar la conversación."),
  });
  const favorite = useMutation({
    mutationFn: (args: { missionId: number; favorite: boolean }) => rpc.toggleFavorite(args),
    onSuccess: (r) => { setNotice(r.message); invalidate(); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "No se pudo cambiar favorito."),
  });
  function toggleMember(member: MemberInfo, enabled: boolean) {
    setTogglingId(member.id);
    saveSettings.mutate({ memberUpdates: [{ id: member.id, enabled }] });
  }


  /* -------------------------------------------------------------- enviar */

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = order.trim();
    if (!text) {
      setOrderError("Escribe la orden primero: ¿qué tiene que hacer el equipo?");
      orderRef.current?.focus();
      return;
    }
    if (anyActive) {
      setOrderError("Ya hay una misión trabajando. Espera a que termine o cancélala.");
      return;
    }
    setOrderError("");
    setNotice("");
    if (mode === "equipe") {
      const blocked = enabledMembers.filter(
        (m) => m.sessionStatus === "caida" || m.sessionStatus === "limite",
      );
      const unknown = enabledMembers.filter((m) => m.sessionStatus === "desconocida");
      if (enabledMembers.length === 0) {
        setOrderError(
          "No hay ninguna IA activada. Activa al menos una en Equipo o usa el modo Rápido.",
        );
        setView("equipo");
        return;
      }
      if (blocked.length > 0 || unknown.length > 0) {
        setSendWarning({ blocked, unknown });
        return;
      }
    }
    send.mutate([]);
  }

  function sendExcludingBlocked() {
    if (!sendWarning) return;
    // Solo se excluyen caídas / en límite; las sin verificar van igual.
    send.mutate(sendWarning.blocked.map((m) => m.id));
  }

  /* ----------------------------------------------------------------- voz */

  function toggleVoice() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) {
      setVoiceNote(
        "Este navegador no permite dictar por voz. Escribe la orden con el teclado o prueba en Chrome.",
      );
      return;
    }
    const rec = new Ctor();
    rec.lang = "es-NI";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let finalText = "";
      let interim = "";
      for (let idx = e.resultIndex; idx < e.results.length; idx += 1) {
        const result = e.results[idx];
        if (!result) continue;
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) finalText += transcript;
        else interim += transcript;
      }
      if (finalText.trim()) {
        setOrder((prev) => (prev.trim() ? `${prev.trim()} ${finalText.trim()}` : finalText.trim()));
        setVoiceNote("Dictado agregado. Revísalo antes de enviar: no se envía solo.");
      } else if (interim.trim()) {
        setVoiceNote(`Escuchando… “${interim.trim()}”`);
      }
    };
    rec.onerror = (e) => {
      setListening(false);
      setVoiceNote(
        e.error === "not-allowed"
          ? "Sin permiso de micrófono. Actívalo en el navegador o escribe la orden."
          : "No se pudo dictar. Escribe la orden con el teclado.",
      );
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      setVoiceNote("Escuchando… habla ahora. Al terminar, revisa el texto antes de enviar.");
    } catch {
      setVoiceNote("No se pudo iniciar el dictado. Escribe la orden con el teclado.");
    }
  }

  /* -------------------------------------------------------------- adjunto */

  async function onFileChosen(file: File | undefined) {
    if (!file) return;
    setAttachError("");
    setAttachNote("Leyendo archivo…");
    try {
      const { attachment: att, note } = await processFile(file);
      setAttachment(att);
      setAttachNote(note);
    } catch (err) {
      setAttachment(null);
      setAttachNote("");
      setAttachError(err instanceof Error ? err.message : "No se pudo adjuntar el archivo.");
    }
  }

  /* ------------------------------------------------------- copiar/exportar */

  async function doCopy(key: string, text: string) {
    const ok = await copyText(text);
    setCopiedKey(ok ? key : "");
    if (!ok) setNotice("No se pudo copiar. Mantén presionado el texto para copiarlo a mano.");
    if (ok) setTimeout(() => setCopiedKey(""), 2000);
  }

  function exportMission() {
    if (!mission) return;
    const lines: string[] = [
      `# Misión #${mission.id} — Panel Equipo de IAs v${data?.version ?? ""}`,
      "",
      `- Modo: ${mission.mode === "equipe" ? "Equipo Real" : "Rápido (papeles hechos por el Comandante)"}`,
      `- Estado: ${MISSION_STATUS[mission.status] ?? mission.status}`,
      `- Debate: ${mission.debate ? "sí" : "no"}`,
      `- Creada: ${new Date(mission.createdAt).toLocaleString("es-NI")}`,
      ...(mission.parentId ? [`- Seguimiento de la misión #${mission.parentId}`] : []),
      ...(mission.attachmentName ? [`- Adjunto: ${mission.attachmentName}`] : []),
      "",
      "## Orden",
      "",
      mission.orderText,
      "",
    ];
    const resumen = summaryLines(mission);
    if (resumen.length > 0) lines.push("## Resumen", "", ...resumen, "");
    if (mission.finalResult) lines.push("## Resultado completo", "", mission.finalResult, "");
    if (mission.error) lines.push("## Error", "", mission.error, "");
    lines.push("## Pasos del equipo", "");
    for (const step of steps) {
      const name = memberName(step.member, members);
      const label =
        mission.mode === "rapido" && step.member !== "mestre"
          ? `Papel de ${name} (hecho por el Comandante)`
          : name;
      lines.push(`### ${label} — ${step.role} (${STEP_STATUS[step.status] ?? step.status})`, "");
      if (step.taskText) lines.push(`Tarea: ${step.taskText}`, "");
      if (step.result) lines.push(step.result, "");
    }
    lines.push("## Registro", "");
    for (const ev of events) {
      lines.push(`- ${fmtTime(ev.createdAt)} · ${memberName(ev.member, members)} · ${ev.text}`);
    }
    lines.push("");
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mision-${mission.id}-panel-equipo-ias.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setNotice("Archivo Markdown exportado. Búscalo en Descargas.");
  }

  function exportMissionPdf() {
    if (!mission) return;
    const resumenPdf = summaryLines(mission);
    const body = [
      `Modo: ${mission.mode === "equipe" ? "Equipo Real" : "Rápido"}`,
      `Estado: ${MISSION_STATUS[mission.status] ?? mission.status}`,
      `Fecha: ${new Date(mission.createdAt).toLocaleString("es-NI")}`,
      "",
      "## Orden",
      mission.orderText,
      ...(resumenPdf.length ? ["", "## Resumen", ...resumenPdf] : []),
      ...(mission.finalResult ? ["", "## Resultado completo", mission.finalResult] : []),
      ...(mission.error ? ["", "## Error", mission.error] : []),
      "",
      "## Pasos del equipo",
      ...steps.flatMap((step) => [
        "",
        `### ${memberName(step.member, members)} - ${step.role} (${STEP_STATUS[step.status] ?? step.status})`,
        ...(step.taskText ? [`Tarea: ${step.taskText}`] : []),
        ...(step.result ? [step.result] : []),
      ]),
    ].join("\n");
    downloadPdf(`mision-${mission.id}-panel-equipo-ias.pdf`, `Misión #${mission.id} - Panel Equipo de IAs`, body);
    setNotice("PDF generado. Búscalo en Descargas para compartirlo.");
  }

  function missionShareText() {
    if (!mission) return "";
    const resumenShare = summaryLines(mission);
    return [`Misión #${mission.id} — Panel Equipo de IAs`, "", "Orden:", mission.orderText, ...(resumenShare.length ? ["", "Resumen:", ...resumenShare] : []), ...(mission.finalResult ? ["", "Resultado completo:", mission.finalResult] : [])].join("\n");
  }
  async function shareMission() {
    if (!mission) return;
    const text = missionShareText();
    try {
      if (navigator.share) { await navigator.share({ title: `Misión #${mission.id}`, text }); setNotice("Resultado compartido."); return; }
      throw new Error("sin compartir");
    } catch {
      const ok = await copyText(text);
      setNotice(ok ? "Este teléfono no abrió compartir: copié el resultado para pegarlo en WhatsApp." : "No se pudo compartir ni copiar. Mantén presionado el texto.");
    }
  }
  async function shareMissionPdf() {
    if (!mission) return;
    const resumenShare = summaryLines(mission);
    const body = [`Fecha: ${new Date(mission.createdAt).toLocaleString("es-NI")}`, "", "## Orden", mission.orderText, ...(resumenShare.length ? ["", "## Resumen", ...resumenShare] : []), ...(mission.finalResult ? ["", "## Resultado completo", mission.finalResult] : [])].join("\n");
    const blob = makePdfBlob(`Misión #${mission.id} - Panel Equipo de IAs`, body);
    const file = new File([blob], `mision-${mission.id}-panel-equipo-ias.pdf`, { type: "application/pdf" });
    try {
      if (navigator.canShare?.({ files: [file] }) && navigator.share) { await navigator.share({ title: `Misión #${mission.id}`, files: [file] }); setNotice("PDF compartido."); return; }
      throw new Error("sin archivos");
    } catch {
      downloadPdf(file.name, `Misión #${mission.id} - Panel Equipo de IAs`, body);
      setNotice("Este teléfono no compartió el PDF directo: lo descargué para enviarlo por WhatsApp desde Descargas.");
    }
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const request = el.requestFullscreen?.bind(el) ?? el.webkitRequestFullscreen?.bind(el);
    if (!request) {
      setNotice("Pantalla completa no disponible en este navegador.");
      return;
    }
    void Promise.resolve(request()).catch(() =>
      setNotice("Pantalla completa no disponible en este navegador."),
    );
  }

  function duplicateMission(m: Mission) {
    setOrder(m.orderText);
    setMode(m.mode === "rapido" ? "rapido" : "equipe");
    setDebate(Boolean(m.debate));
    setResponseLength(m.responseLength ?? "normal");
    setTone(m.tone ?? "simple");
    if (m.conversationId) setConversationId(m.conversationId);
    setFollowUp(null);
    setAttachment(null);
    setAttachNote(
      m.attachmentName
        ? `La misión #${m.id} llevaba adjunto (${m.attachmentName}); vuelve a adjuntarlo si lo necesitas.`
        : "",
    );
    setOrderError("");
    setView("chat");
    setTimeout(() => orderRef.current?.focus(), 350);
    setNotice(`Orden de la misión #${m.id} copiada al cuadro. Revísala y envía cuando quieras.`);
  }

  function continueMission(m: Mission) {
    setFollowUp({ id: m.id, orderText: m.orderText });
    setOrder("");
    setOrderError("");
    setView("chat");
    setTimeout(() => orderRef.current?.focus(), 350);
  }

  const resolved = steps.filter((s) =>
    ["entregue", "bloqueado", "erro", "error", "cancelada"].includes(s.status),
  ).length;
  const progress = steps.length ? Math.round((resolved / steps.length) * 100) : 0;
  const elapsed = mission
    ? (mission.finishedAt ? new Date(mission.finishedAt).getTime() : now) -
      new Date(mission.createdAt).getTime()
    : 0;
  const resumen = mission ? summaryLines(mission) : [];
  const scoreRows = useMemo(() => {
    const rows = members.map((m) => ({
      id: m.id,
      name: m.id === "mestre" ? "Comandante" : m.name,
      role: m.role,
      points: m.points ?? 0,
      entregas: m.entregas ?? 0,
      usageToday: m.usageToday,
      enabled: m.enabled,
    }));
    const mestreRow = data?.scoreboard?.find((s) => s.member === "mestre");
    if (mestreRow && !rows.some((r) => r.id === "mestre")) {
      rows.push({
        id: "mestre",
        name: "Comandante",
        role: mestreRow.role,
        points: mestreRow.points,
        entregas: mestreRow.entregas,
        usageToday: undefined,
        enabled: true,
      });
    }
    return rows.sort((a, b) => b.points - a.points || b.entregas - a.entregas);
  }, [members, data]);
  const maxPoints = Math.max(1, ...scoreRows.map((r) => r.points));
  const voiceSupported = typeof window !== "undefined" && speechCtor() != null;
  const notifSupported = typeof window !== "undefined" && "Notification" in window;

  function liveStatus(memberId: string): { label: string; working: boolean; detail: string } {
    const mine = steps.filter((s) => s.member === memberId);
    const working = mine.find((s) => s.status === "trabalhando" || s.status === "trabajando");
    const rapidoRole = mission?.mode === "rapido" && memberId !== "mestre";
    if (working) {
      return {
        label: rapidoRole ? "Papel en curso" : "Trabajando",
        working: true,
        detail: working.taskText ?? working.role,
      };
    }
    const blocked = mine.find(isBlockedStep);
    const delivered = mine.filter((s) => s.status === "entregue");
    if (blocked && delivered.length === 0) {
      return { label: STEP_STATUS[blocked.status] ?? "Bloqueado", working: false, detail: blocked.result ?? "Sin respuesta en esta misión" };
    }
    if (delivered.length > 0) {
      return {
        label: rapidoRole ? "Papel entregado" : "Entregó",
        working: false,
        detail: rapidoRole ? "Papel hecho por el Comandante; cuenta real no usada" : "Entrega registrada en esta misión",
      };
    }
    if (mission && isActiveStatus(mission.status) && mine.length > 0) {
      return {
        label: memberId === "mestre" ? "Comandando" : "En espera",
        working: memberId === "mestre",
        detail: memberId === "mestre" ? "Repartiendo el trabajo al equipo" : "Esperando su turno",
      };
    }
    if (mission && mine.length > 0) {
      return { label: "No participó", working: false, detail: "No fue llamada en esta misión" };
    }
    return {
      label: memberId === "mestre" ? "Esperando orden" : "En reposo",
      working: false,
      detail: memberId === "mestre" ? "Manda la orden y él comanda el equipo" : "Sin misión en curso",
    };
  }

  const warningRemaining = sendWarning
    ? enabledMembers.length - sendWarning.blocked.length
    : 0;

  return (
    <main className="app-shell mx-auto w-full max-w-3xl px-3 pt-4 text-[var(--text)] sm:px-4">
      <header className="space-y-4">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-2xl">🤖</span>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-black tracking-tight">{isActive ? "Muse trabajando" : "Muse esperando"}</h1>
            <p className="text-sm text-[var(--dim)]">Ejecutor real{data?.version ? ` · v${data.version}` : ""}{ownerName ? ` · Hola, ${ownerName}` : ""}</p>
          </div>
        </div>
        <p className="text-[15px] leading-relaxed text-[var(--dim)]">Tú mandas la orden, él verifica sesiones y comanda a {enabledMembers.map((m) => m.name).join(", ") || "tu equipo"} por detrás.</p>
        <nav className="grid grid-cols-2 gap-x-4 gap-y-3" aria-label="Menú del panel">
          {([
            ["chat", "💬", "Chat", "#ffd9c2"],
            ["equipo", "👥", "Equipo", "#c7ddff"],
            ["programadas", "📅", "Programadas", "#ffe08a"],
            ["memoria", "🧠", "Memoria", "#ffc7dd"],
            ["historial", "🕘", "Historial", "#d9d2ff"],
            ["ajustes", "⚙️", "Ajustes", "#e5e5e5"],
          ] as [View, string, string, string][]).map(([id, icon, label, bg]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`flex min-h-[64px] items-center gap-3 rounded-2xl px-2 text-left text-lg font-bold ${view === id ? "bg-white/10 ring-2 ring-[var(--accent)]" : ""}`}>
              <span aria-hidden="true" className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-2xl" style={{ background: bg }}>{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        {pingResult && <p className="card text-[15px]" role="status"><strong>Comandante:</strong> {pingResult}</p>}
      </header>

      {finishedBanner && (
        <div className="mt-4 rounded-2xl border border-emerald-500/60 bg-emerald-500/15 p-4" role="alert">
          <p className="text-lg font-extrabold">✅ {finishedBanner}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-primary" onClick={() => setView("chat")}>
              Ver resultado
            </button>
            <button type="button" className="btn" onClick={() => setFinishedBanner("")}>
              Cerrar aviso
            </button>
          </div>
        </div>
      )}

      {notice && (
        <p className="card mt-4 text-[15px]" role="status">
          {notice}
        </p>
      )}

      {state.isLoading && <p className="card mt-4">Cargando el panel…</p>}
      {state.isError && (
        <div className="card mt-4 space-y-3">
          <p className="font-bold text-red-300">No se pudo cargar el estado del panel.</p>
          <button type="button" className="btn w-full" onClick={() => void state.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {settings && settings.onboarded === false && (
        <section className="card mt-4 space-y-3" aria-label="Bienvenida">
          <h2 className="text-xl font-extrabold">Antes de empezar</h2>
          <p className="text-[15px] leading-relaxed">
            Activa las IAs que quieras en <strong>Equipo</strong>, entra a cada cuenta solo por su
            pantalla oficial con el botón <strong>Conectar</strong> y nunca escribas tu contraseña
            en este panel ni en el chat. El modo <strong>Equipo Real</strong> usa tus cuentas
            gratuitas; el modo <strong>Rápido</strong> no las toca: el Comandante hace todos los
            papeles.
          </p>
          <button
            type="button"
            className="btn btn-primary w-full"
            disabled={saveSettings.isPending}
            onClick={() => saveSettings.mutate({ onboarded: true })}
          >
            Entendido, empezar
          </button>
        </section>
      )}

      {view === "chat" && (
        <section className="card mt-4 space-y-3" aria-label="Conversación del proyecto">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold">Conversación</h2>
            <span className="chip border-zinc-500/50 text-zinc-200">{activeConversation?.missionCount ?? 0} misiones</span>
          </div>
          <select className="input" aria-label="Elegir conversación" value={activeConversation?.id ?? ""} onChange={(e) => { setConversationId(Number(e.target.value)); setSelectedId(null); setMemoryDraft(null); }}>
            {conversations.map((c) => <option key={c.id} value={c.id}>{c.title} ({c.missionCount})</option>)}
          </select>
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1" value={newConversationTitle} onChange={(e) => setNewConversationTitle(e.target.value)} placeholder="Nombre del proyecto nuevo" maxLength={80} />
            <button type="button" className="btn btn-primary shrink-0" disabled={createConversation.isPending || !newConversationTitle.trim()} onClick={() => createConversation.mutate(newConversationTitle.trim())}>＋ Nueva</button>
          </div>
          <p className="text-sm text-[var(--dim)]">Cada conversación guarda su memoria y sus misiones sin mezclar proyectos.</p>
        </section>
      )}
      {view === "chat" && (<>
      {/* -------------------------------------------------------------- misión */}
      <section id="mision" className="card mt-4 scroll-mt-4 space-y-4" aria-label="Misión actual">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">
            {mission ? `Misión #${mission.id}` : "Misión"}
          </h2>
          {viewingOld && (
            <button type="button" className="btn btn-sm" onClick={() => setSelectedId(null)}>
              Volver a la misión actual
            </button>
          )}
        </div>

        {!mission && (
          <p className="text-[var(--dim)]">
            Todavía no hay misiones. Escribe tu primera orden arriba y toca «Enviar orden al
            equipo».
          </p>
        )}

        {mission && (
          <>
            <div className="flex flex-wrap gap-2">
              <span className="chip border-[var(--accent)]/60 text-orange-200">
                {MISSION_STATUS[mission.status] ?? mission.status}
              </span>
              <span className="chip border-zinc-500/50 text-zinc-200">
                {mission.mode === "equipe" ? "Equipo Real" : "Rápido"}
              </span>
              {mission.debate ? (
                <span className="chip border-violet-500/60 text-violet-200">Debate</span>
              ) : null}
              {mission.parentId ? (
                <span className="chip border-zinc-500/50 text-zinc-200">
                  Seguimiento de la #{mission.parentId}
                </span>
              ) : null}
              <span className="chip border-zinc-500/50 text-zinc-200">{mission.responseLength ?? "normal"} · {mission.tone ?? "simple"}</span>
              <button type="button" className="chip border-amber-500/60 text-amber-200" aria-pressed={Boolean(mission.favorite)} disabled={favorite.isPending} onClick={() => favorite.mutate({ missionId: mission.id, favorite: !mission.favorite })}>{mission.favorite ? "★ Favorita" : "☆ Favorito"}</button>
              <span className="chip border-zinc-500/50 text-zinc-200">
                {fmtDate(mission.createdAt)} · {fmtDuration(elapsed)}
              </span>
            </div>

            <div>
              <p className="mb-1 font-bold">Orden</p>
              <p className="rounded-2xl bg-black/30 p-3 text-[15px] whitespace-pre-wrap">{mission.orderText}</p>
              {mission.attachmentName && (
                <p className="mt-2 text-sm text-[var(--dim)]">📎 Adjunto: {mission.attachmentName}</p>
              )}
              {mission.attachmentData?.startsWith("data:image") && (
                <img
                  src={mission.attachmentData}
                  alt={mission.attachmentName ?? "Imagen adjunta"}
                  className="mt-2 max-h-64 w-full rounded-xl object-contain"
                />
              )}
              {mission.attachmentText && (
                <details className="mt-2">
                  <summary className="flex min-h-[48px] cursor-pointer items-center font-bold">
                    Ver texto adjunto
                  </summary>
                  <pre className="max-h-48 overflow-auto rounded-xl bg-black/40 p-3 font-mono text-xs whitespace-pre-wrap">
                    {mission.attachmentText}
                  </pre>
                </details>
              )}
            </div>

            {steps.length > 0 && (
              <div>
                <div className="mb-1 flex justify-between text-sm text-[var(--dim)]">
                  <span>{isActive ? `Progreso · ${steps.find((st) => st.status === "trabalhando" || st.status === "trabajando")?.role ?? "Verificando sesiones / esperando turno"}` : "Progreso"}</span>
                  <span>
                    {resolved}/{steps.length} pasos · {progress}% · {fmtDuration(elapsed)}
                  </span>
                </div>
                <div className="h-4 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            {mission.error && (
              <p className="rounded-2xl border border-red-500/60 bg-red-500/10 p-3 text-red-200" role="alert">
                <strong>Error:</strong> {mission.error}
              </p>
            )}

            {blockedSteps.length > 0 && mission.status !== "cancelada" && (
              <button
                type="button"
                className="btn btn-primary min-h-[64px] w-full text-lg"
                disabled={retryAll.isPending}
                onClick={() => retryAll.mutate(mission.id)}
              >
                {retryAll.isPending
                  ? "Reintentando…"
                  : `🔁 Reintentar bloqueados (${blockedSteps.length})`}
              </button>
            )}

            {resumen.length > 0 && (
              <div className="space-y-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                <h3 className="text-lg font-extrabold">Resumen</h3>
                <div className="space-y-1 text-[15px] leading-relaxed">
                  {resumen.map((line, idx) => (
                    <p key={idx}>{renderInline(line.replace(/^[-*#>]+\s*/, ""), `res-${idx}`)}</p>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void doCopy("resumen", resumen.join("\n"))}
                  >
                    {copiedKey === "resumen" ? "¡Copiado!" : "Copiar resumen"}
                  </button>
                  {mission.finalResult && (
                    <button type="button" className="btn" onClick={() => setShowDetail((v) => !v)}>
                      {showDetail ? "Ocultar detalle" : "Ver detalle completo"}
                    </button>
                  )}
                </div>
              </div>
            )}

            {showDetail && mission.finalResult && (
              <div className="space-y-3 rounded-2xl bg-black/30 p-4">
                <h3 className="text-lg font-extrabold">Resultado completo</h3>
                <RichText text={mission.finalResult} />
                <button
                  type="button"
                  className="btn w-full"
                  onClick={() => void doCopy("final", mission.finalResult ?? "")}
                >
                  {copiedKey === "final" ? "¡Copiado!" : "Copiar resultado completo"}
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn" onClick={exportMission}>
                ⬇ Exportar Markdown
              </button>
              <button type="button" className="btn" onClick={exportMissionPdf}>
                ⬇ Exportar PDF
              </button>
              <button type="button" className="btn" onClick={() => void shareMission()}>Compartir resumen</button>
              <button type="button" className="btn" onClick={() => void shareMissionPdf()}>Compartir PDF</button>
              <button type="button" className="btn" onClick={() => duplicateMission(mission)}>
                Duplicar orden
              </button>
              <button type="button" className="btn" onClick={() => continueMission(mission)}>
                Continuar (seguimiento)
              </button>
              {isActive && !confirmCancel && (
                <button type="button" className="btn btn-danger min-h-[64px] text-lg" onClick={() => setConfirmCancel(true)}>
                  Cancelar misión
                </button>
              )}
            </div>
            {isActive && confirmCancel && (
              <div className="space-y-2 rounded-2xl border border-red-500/60 bg-red-500/10 p-3">
                <p className="font-bold">¿Cancelar la misión #{mission.id}? Lo que llegue después no entrará al panel.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate(mission.id)}
                  >
                    {cancel.isPending ? "Cancelando…" : "Sí, cancelar"}
                  </button>
                  <button type="button" className="btn" onClick={() => setConfirmCancel(false)}>
                    No, seguir
                  </button>
                </div>
              </div>
            )}

            {steps.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-lg font-extrabold">Pasos del equipo</h3>
                {steps.map((step) => {
                  const name = memberName(step.member, members);
                  const open = openStep === step.sort;
                  return (
                    <div key={step.id} className="rounded-2xl border border-[var(--border)] bg-black/20 p-3">
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 text-left"
                        aria-expanded={open}
                        onClick={() => setOpenStep(open ? null : step.sort)}
                      >
                        <Avatar id={step.member} name={name} size={40} />
                        <span className="min-w-0 flex-1">
                          <span className="block font-extrabold">
                            {name}
                            {mission.mode === "rapido" && step.member !== "mestre" ? " (papel)" : ""}
                          </span>
                          <span className="block truncate text-sm text-[var(--dim)]">{step.role}</span>
                        </span>
                        <span
                          className={`chip ${
                            step.status === "entregue"
                              ? "border-emerald-500/50 text-emerald-300"
                              : isBlockedStep(step)
                                ? "border-red-500/50 text-red-300"
                                : step.status === "trabalhando" || step.status === "trabajando"
                                  ? "border-amber-500/50 text-amber-300"
                                  : "border-zinc-500/50 text-zinc-300"
                          }`}
                        >
                          {(step.status === "trabalhando" || step.status === "trabajando") && (
                            <span aria-hidden="true" className="pulse-dot h-2.5 w-2.5 rounded-full bg-amber-300" />
                          )}
                          {STEP_STATUS[step.status] ?? step.status}
                        </span>
                      </button>
                      {open && (
                        <div className="mt-3 space-y-3">
                          {step.taskText && (
                            <p className="rounded-xl bg-black/40 p-3 text-sm whitespace-pre-wrap">
                              <strong>Tarea:</strong> {step.taskText}
                            </p>
                          )}
                          {step.result ? (
                            <RichText text={step.result} />
                          ) : (
                            <p className="text-sm text-[var(--dim)]">Todavía sin entrega.</p>
                          )}
                          <div className="grid grid-cols-2 gap-2">
                            {step.result && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => void doCopy(`step-${step.sort}`, step.result ?? "")}
                              >
                                {copiedKey === `step-${step.sort}` ? "¡Copiado!" : "Copiar entrega"}
                              </button>
                            )}
                            {isBlockedStep(step) && mission.status !== "cancelada" && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={retry.isPending}
                                onClick={() => retry.mutate({ missionId: mission.id, stepSort: step.sort })}
                              >
                                {retry.isPending ? "Reintentando…" : `🔁 Reintentar ${name}`}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                      {!open && isBlockedStep(step) && mission.status !== "cancelada" && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary mt-2 w-full"
                          disabled={retry.isPending}
                          onClick={() => retry.mutate({ missionId: mission.id, stepSort: step.sort })}
                        >
                          {retry.isPending ? "Reintentando…" : `🔁 Reintentar ${name}`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>


      {/* ------------------------------------------------------------- registro */}
      <section id="registro" className="card mt-4 scroll-mt-4 space-y-3" aria-label="Registro en vivo">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">Registro en vivo</h2>
          {isActive && (
            <span className="chip border-amber-500/50 text-amber-300">
              <span aria-hidden="true" className="pulse-dot h-2.5 w-2.5 rounded-full bg-amber-300" />
              Actualizando solo
            </span>
          )}
        </div>
        <div
          ref={feedRef}
          className="max-h-80 space-y-2 overflow-y-auto rounded-2xl bg-black/30 p-3"
          onScroll={(e) => {
            const el = e.currentTarget;
            const stuck = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            stickFeed.current = stuck;
            setShowJump(!stuck);
          }}
        >
          {events.length === 0 && (
            <p className="text-sm text-[var(--dim)]">
              Sin movimientos todavía. Cuando envíes una orden, aquí verás todo en vivo.
            </p>
          )}
          {events.map((ev) => (
            <p key={ev.id} className="log-in text-[15px] leading-relaxed">
              <span className="font-mono text-xs text-[var(--dim)]">{fmtTime(ev.createdAt)}</span>{" "}
              <strong style={{ color: memberColor(ev.member ?? "mestre") }}>
                {memberName(ev.member, members)}:
              </strong>{" "}
              {ev.text}
            </p>
          ))}
        </div>
        {showJump && events.length > 0 && (
          <button
            type="button"
            className="btn w-full"
            onClick={() => {
              stickFeed.current = true;
              setShowJump(false);
              const el = feedRef.current;
              if (el) el.scrollTop = el.scrollHeight;
            }}
          >
            Ir al final del registro
          </button>
        )}
      </section>

      {/* --------------------------------------------------------------- orden */}
      <section id="orden" className="sticky bottom-2 z-20 mt-4 space-y-3 rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-2xl" aria-label="Nueva orden">

        {followUp && (
          <div className="rounded-2xl border border-[var(--accent)]/60 bg-[var(--accent)]/10 p-3">
            <p className="text-[15px]">
              <strong>Seguimiento de la misión #{followUp.id}:</strong>{" "}
              <span className="text-[var(--dim)]">{followUp.orderText}</span>
            </p>
            <button type="button" className="btn btn-sm mt-2" onClick={() => setFollowUp(null)}>
              Quitar seguimiento
            </button>
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="sr-only">¿Qué tiene que hacer el equipo?</span>
            <textarea
              ref={orderRef}
              className="input min-h-[64px] rounded-[24px] text-lg"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
              placeholder={
                followUp
                  ? "Escribe el seguimiento: qué sigue, qué corregir, qué agregar…"
                  : "Pregunta al equipo…"
              }
              rows={5}
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn text-lg" onClick={() => fileRef.current?.click()} aria-label="Adjuntar imagen o archivo">＋ Adjuntar</button>
            <button type="button" className={`btn text-lg ${listening ? "btn-danger" : ""}`} onClick={toggleVoice} aria-pressed={listening} aria-label="Dictar por voz">{listening ? "⏹ Detener" : "🎙 Voz"}</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="mb-1 block text-sm font-bold">Largo</span>
              <select className="input" value={responseLength} onChange={(e) => setResponseLength(e.target.value as ResponseLength)}>
                <option value="corta">Corta</option><option value="normal">Normal</option><option value="detallada">Detallada</option>
              </select></label>
            <label className="block"><span className="mb-1 block text-sm font-bold">Tono</span>
              <select className="input" value={tone} onChange={(e) => setTone(e.target.value as Tone)}>
                <option value="simple">Simple</option><option value="tecnico">Técnico</option><option value="ventas">Ventas</option>
              </select></label>
          </div>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept="image/*,.txt,.md,.markdown,.json,.csv,.log,.xml,.html,.css,.js,.ts,.tsx,.jsx,.py,text/*"
            onChange={(e) => {
              void onFileChosen(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {!voiceSupported && !voiceNote && (
            <p className="text-sm text-[var(--dim)]">
              El dictado por voz depende del navegador; si no funciona, escribe con el teclado.
            </p>
          )}
          {voiceNote && <p className="text-sm text-[var(--dim)]" role="status">{voiceNote}</p>}

          {attachment && (
            <div className="space-y-2 rounded-2xl border border-[var(--border)] bg-black/30 p-3">
              {attachment.dataUrl && (
                <img
                  src={attachment.dataUrl}
                  alt={`Vista previa de ${attachment.name}`}
                  className="max-h-64 w-full rounded-xl object-contain"
                />
              )}
              <p className="text-[15px] font-bold break-all">
                📎 {attachment.name}{" "}
                <span className="font-normal text-[var(--dim)]">({fmtSize(attachment.size)})</span>
              </p>
              {attachment.text && (
                <p className="max-h-28 overflow-auto rounded-xl bg-black/40 p-2 font-mono text-xs whitespace-pre-wrap">
                  {attachment.text.slice(0, 600)}
                  {attachment.text.length > 600 ? "…" : ""}
                </p>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setAttachment(null);
                  setAttachNote("");
                }}
              >
                Quitar adjunto
              </button>
            </div>
          )}
          {attachNote && <p className="text-sm text-amber-300" role="status">{attachNote}</p>}
          {attachError && <p className="text-[15px] font-bold text-red-300" role="alert">{attachError}</p>}

          <div>
            <p className="mb-2 font-bold">Modo</p>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Modo de trabajo">
              <button
                type="button"
                aria-pressed={mode === "equipe"}
                className={`btn ${mode === "equipe" ? "btn-primary" : ""}`}
                onClick={() => setMode("equipe")}
              >
                Equipo Real
              </button>
              <button
                type="button"
                aria-pressed={mode === "rapido"}
                className={`btn ${mode === "rapido" ? "btn-primary" : ""}`}
                onClick={() => setMode("rapido")}
              >
                Rápido
              </button>
            </div>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {mode === "equipe"
                ? `Equipo Real: el Comandante llama a tus cuentas activadas (${enabledMembers.map((m) => m.name).join(", ") || "ninguna activada"}) y decide el rol de cada una según tu orden. Tarda más, pero cada IA responde de verdad.`
                : "Rápido: el Comandante hace todos los papeles sin tocar tus cuentas y decide el rol de cada papel. Útil si una sesión está caída o en límite."}
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] p-3">
            <div>
              <p className="font-bold">Modo debate</p>
              <p className="text-sm text-[var(--dim)]">
                Las IAs se critican entre sí antes de la síntesis final. Tarda más.
              </p>
            </div>
            <Toggle on={debate} onChange={setDebate} label="Modo debate" />
          </div>

          {orderError && (
            <p className="rounded-2xl border border-red-500/60 bg-red-500/10 p-3 font-bold text-red-200" role="alert">
              {orderError}
            </p>
          )}
          {anyActive && (
            <p className="text-[15px] text-amber-300">
              Hay una misión trabajando (#{data?.activeMissionId}). Espera a que termine o
              cancélala abajo para mandar otra orden.
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary min-h-[64px] w-full text-lg"
            disabled={send.isPending || anyActive}
          >
            {send.isPending
              ? "Enviando…"
              : followUp
                ? `Enviar seguimiento de la #${followUp.id}`
                : "Enviar ↑"}
          </button>
        </form>
      </section>

      </>)}
      {view === "programadas" && (<>
      {/* ---------------------------------------------------------- programadas */}
      <section id="programadas" className="card mt-4 scroll-mt-4 space-y-4" aria-label="Misiones programadas">
        <h2 className="text-xl font-extrabold">Misiones programadas</h2>
        <p className="text-[15px] leading-relaxed text-[var(--dim)]">
          Deja una orden para una hora o para cada día. Corre en la primera revisión del panel
          después de su hora, si no hay otra misión trabajando. Hoy van{" "}
          <strong className="text-[var(--text)]">{data?.scheduledToday ?? 0}</strong> de{" "}
          <strong className="text-[var(--text)]">{settings?.scheduleDailyLimit ?? 3}</strong>{" "}
          programadas (tope diario para cuidar tus mensajes gratis).
        </p>

        <label className="block">
          <span className="mb-2 block font-bold">Orden programada</span>
          <textarea
            className="input min-h-[110px]"
            value={schedText}
            onChange={(e) => setSchedText(e.target.value)}
            placeholder="Escribe la orden que se repetirá…"
            rows={4}
          />
        </label>
        <label className="block">
          <span className="mb-2 block font-bold">Fecha y hora</span>
          <input
            className="input"
            type="datetime-local"
            value={schedWhen}
            onChange={(e) => setSchedWhen(e.target.value)}
          />
        </label>
        <div>
          <p className="mb-2 font-bold">¿Cada cuánto?</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Frecuencia">
            <button type="button" aria-pressed={schedFreq === "una_vez"} className={`btn ${schedFreq === "una_vez" ? "btn-primary" : ""}`} onClick={() => setSchedFreq("una_vez")}>
              Una vez
            </button>
            <button type="button" aria-pressed={schedFreq === "diaria"} className={`btn ${schedFreq === "diaria" ? "btn-primary" : ""}`} onClick={() => setSchedFreq("diaria")}>
              Cada día
            </button>
          </div>
        </div>
        <div>
          <p className="mb-2 font-bold">Modo</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Modo de la programada">
            <button type="button" aria-pressed={schedMode === "equipe"} className={`btn ${schedMode === "equipe" ? "btn-primary" : ""}`} onClick={() => setSchedMode("equipe")}>
              Equipo Real
            </button>
            <button type="button" aria-pressed={schedMode === "rapido"} className={`btn ${schedMode === "rapido" ? "btn-primary" : ""}`} onClick={() => setSchedMode("rapido")}>
              Rápido
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] p-3">
          <div>
            <p className="font-bold">Modo debate</p>
            <p className="text-sm text-[var(--dim)]">Las IAs se critican entre sí antes de la síntesis.</p>
          </div>
          <Toggle on={schedDebate} onChange={setSchedDebate} label="Debate en la programada" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="mb-1 block text-sm font-bold">Largo</span><select className="input" value={schedLength} onChange={(e) => setSchedLength(e.target.value as ResponseLength)}><option value="corta">Corta</option><option value="normal">Normal</option><option value="detallada">Detallada</option></select></label>
          <label className="block"><span className="mb-1 block text-sm font-bold">Tono</span><select className="input" value={schedTone} onChange={(e) => setSchedTone(e.target.value as Tone)}><option value="simple">Simple</option><option value="tecnico">Técnico</option><option value="ventas">Ventas</option></select></label>
        </div>
        {schedError && (
          <p className="rounded-2xl border border-red-500/60 bg-red-500/10 p-3 font-bold text-red-200" role="alert">
            {schedError}
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary min-h-[64px] w-full text-lg"
          disabled={createSchedule.isPending}
          onClick={() => {
            if (!schedText.trim()) {
              setSchedError("Escribe primero la orden programada.");
              return;
            }
            if (!schedWhen || Number.isNaN(new Date(schedWhen).getTime())) {
              setSchedError("Elige una fecha y hora válida.");
              return;
            }
            setSchedError("");
            createSchedule.mutate();
          }}
        >
          {createSchedule.isPending ? "Guardando…" : "Guardar programación"}
        </button>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] p-3">
          <div>
            <p className="font-bold">Tope diario de programadas</p>
            <p className="text-sm text-[var(--dim)]">Máximo de misiones programadas que corren por día.</p>
          </div>
          <select
            className="input w-24 shrink-0 text-center"
            aria-label="Tope diario de programadas"
            value={settings?.scheduleDailyLimit ?? 3}
            onChange={(e) => saveSettings.mutate({ scheduleDailyLimit: Number(e.target.value) })}
          >
            {[1, 2, 3, 5, 10].map((n) => (
              <option key={n} value={n}>{n} / día</option>
            ))}
          </select>
        </div>

        <button type="button" className="btn w-full" disabled={runDue.isPending} onClick={() => runDue.mutate()}>
          {runDue.isPending ? "Revisando…" : "Revisar programadas ahora"}
        </button>

        {schedules.length === 0 && (
          <p className="text-[var(--dim)]">Todavía no hay misiones programadas.</p>
        )}
        <div className="space-y-3">
          {schedules.map((sc) => (
            <article key={sc.id} className={`space-y-2 rounded-2xl border border-[var(--border)] bg-black/20 p-3 ${sc.enabled ? "" : "opacity-70"}`}>
              <div className="flex flex-wrap gap-2">
                <span className="chip border-zinc-500/50 text-zinc-100">#{sc.id}</span>
                <span className="chip border-zinc-500/50 text-zinc-200">
                  {sc.frequency === "diaria" ? "Cada día" : "Una vez"}
                </span>
                <span className="chip border-zinc-500/50 text-zinc-200">
                  {sc.mode === "equipe" ? "Equipo Real" : "Rápido"}
                </span>
                {sc.debate ? <span className="chip border-violet-500/60 text-violet-200">Debate</span> : null}
                <span className={`chip ${sc.enabled ? "border-emerald-500/50 text-emerald-300" : "border-zinc-500/50 text-zinc-300"}`}>
                  {sc.enabled ? "Activa" : "Pausada"}
                </span>
              </div>
              <p className="line-clamp-3 text-[15px]">{sc.orderText}</p>
              <p className="text-sm text-[var(--dim)]">
                Próxima: {fmtDate(sc.nextRunAt)}
                {sc.lastMissionId ? ` · última misión #${sc.lastMissionId}` : ""}
              </p>
              {sc.lastNote && <p className="text-sm text-[var(--dim)]">{sc.lastNote}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={toggleSchedule.isPending}
                  onClick={() => toggleSchedule.mutate({ scheduleId: sc.id, enabled: !sc.enabled })}
                >
                  {sc.enabled ? "Pausar" : "Activar"}
                </button>
                {confirmDeleteSchedule === sc.id ? (
                  <button type="button" className="btn btn-sm btn-danger" disabled={deleteSchedule.isPending} onClick={() => deleteSchedule.mutate(sc.id)}>
                    {deleteSchedule.isPending ? "Borrando…" : "Sí, borrar"}
                  </button>
                ) : (
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDeleteSchedule(sc.id)}>
                    Borrar
                  </button>
                )}
              </div>
              {confirmDeleteSchedule === sc.id && (
                <button type="button" className="btn btn-sm btn-ghost w-full" onClick={() => setConfirmDeleteSchedule(null)}>
                  No borrar, mantener
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      </>)}
      {view === "memoria" && (<>
      {/* --------------------------------------------------------------- memoria */}
      <section id="memoria" className="card mt-4 scroll-mt-4 space-y-4" aria-label="Memoria del proyecto">
        <h2 className="text-xl font-extrabold">Memoria de esta conversación</h2>
        <p className="text-[15px] leading-relaxed text-[var(--dim)]">
          Contexto permanente que se incluye solo en cada misión, para no repetirlo en cada
          orden. Escríbelo una vez, edítalo cuando quieras o bórralo. Nunca guardes contraseñas
          aquí.
        </p>
        <label className="block">
          <span className="mb-2 block font-bold">Lo que el equipo debe recordar siempre</span>
          <textarea
            className="input min-h-[130px]"
            value={memoryDraft ?? activeConversation?.memory ?? settings?.projectMemory ?? ""}
            onChange={(e) => setMemoryDraft(e.target.value)}
            placeholder="Ejemplo: Mi proyecto es…, trabajo desde Android, presupuesto $0, respuestas en español…"
            rows={5}
            maxLength={4000}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="btn btn-primary"
            disabled={saveSettings.isPending || memoryDraft == null}
            onClick={() => {
              if (activeConversation) updateConversation.mutate({ conversationId: activeConversation.id, memory: (memoryDraft ?? "").trim() || null });
              else saveSettings.mutate({ projectMemory: (memoryDraft ?? "").trim() || null });
              setMemoryDraft(null);
              setNotice("Memoria del proyecto guardada. Va incluida en cada misión nueva.");
            }}
          >
            Guardar memoria
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={saveSettings.isPending || updateConversation.isPending || !(activeConversation?.memory || settings?.projectMemory || memoryDraft)}
            onClick={() => {
              if (activeConversation) updateConversation.mutate({ conversationId: activeConversation.id, memory: null });
              else saveSettings.mutate({ projectMemory: null });
              setMemoryDraft(null);
              setNotice("Memoria del proyecto borrada.");
            }}
          >
            Borrar memoria
          </button>
        </div>
        {(activeConversation?.memory || settings?.projectMemory) && memoryDraft == null && (
          <p className="text-sm text-emerald-300" role="status">
            ✅ Memoria activa: se incluye en cada misión nueva.
          </p>
        )}
      </section>

      </>)}
      {view === "equipo" && (<>
      {/* --------------------------------------------------------------- equipo */}
      <section id="equipo" className="card mt-4 scroll-mt-4 space-y-4" aria-label="Equipo de IAs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">Equipo</h2>
          <button
            type="button"
            className="btn btn-sm"
            disabled={verify.isPending}
            onClick={() => verify.mutate()}
          >
            {verify.isPending ? "Verificando…" : "🔎 Verificar sesiones"}
          </button>
        </div>

        <p className="text-[15px] leading-relaxed text-[var(--dim)]">
          En cada misión, <strong className="text-[var(--text)]">Muse decide el rol de cada IA</strong>{" "}
          según tu orden y su fortaleza. Tú solo activas o apagas cuentas.
        </p>
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-[15px] leading-relaxed">
          <strong>Ética de cuentas:</strong> usa solo tus cuentas gratuitas y entra únicamente por
          la pantalla oficial de cada sitio. Nunca escribas tu contraseña en este panel ni en el
          chat. Si una cuenta llega a su límite, espera a que se renueve o apágala aquí: no crees
          cuentas falsas para saltarlo.
        </div>

        {/* Tarjeta del Comandante */}
        {(() => {
          const live = liveStatus("mestre");
          return (
            <article
              className={`rounded-2xl border border-[var(--border)] bg-black/20 p-4 ${live.working ? "card-working" : ""}`}
              style={{ "--glow": memberColor("mestre") } as CSSProperties}
            >
              <div className="flex items-center gap-3">
                <Avatar id="mestre" name="Comandante" size={52} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-black">Comandante</h3>
                  <p className="text-sm text-[var(--dim)]">Comando y síntesis final</p>
                </div>
                <span className="chip border-orange-500/60 text-orange-200">
                  {live.working && <span aria-hidden="true" className="pulse-dot h-2.5 w-2.5 rounded-full bg-orange-300" />}
                  {live.label}
                </span>
              </div>
              <p className="mt-2 text-sm text-[var(--dim)]">{live.detail}</p>
            </article>
          );
        })()}

        {[...externalMembers]
          .sort((a, b) => Number(b.enabled) - Number(a.enabled))
          .map((member) => {
            const live = liveStatus(member.id);
            return (
              <article
                key={member.id}
                className={`space-y-3 rounded-2xl border border-[var(--border)] bg-black/20 p-4 ${
                  member.enabled ? "" : "opacity-70"
                } ${live.working && member.enabled ? "card-working" : ""}`}
                style={{ "--glow": memberColor(member.id) } as CSSProperties}
              >
                <div className="flex items-center gap-3">
                  <Avatar id={member.id} name={member.name} size={52} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-black">{member.name}</h3>
                    <p className="text-sm text-[var(--dim)]">{member.role}</p>
                  </div>
                  {member.enabled && (
                    <span className="chip border-zinc-500/50 text-zinc-200">
                      {live.working && (
                        <span aria-hidden="true" className="pulse-dot h-2.5 w-2.5 rounded-full bg-amber-300" />
                      )}
                      {live.label}
                    </span>
                  )}
                </div>

                {member.enabled && <p className="text-sm text-[var(--dim)]">{live.detail}</p>}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Toggle
                    on={member.enabled}
                    disabled={togglingId === member.id}
                    label={`${member.enabled ? "Apagar" : "Activar"} ${member.name}`}
                    onChange={(next) => toggleMember(member, next)}
                  />
                  <p className="text-sm text-[var(--dim)]">
                    Uso hoy: <strong className="text-[var(--text)]">{member.usageToday ?? 0}</strong>{" "}
                    <span>(conteo del panel, no es el límite oficial de la cuenta)</span>
                  </p>
                </div>

                {!member.enabled && (
                  <button type="button" className="btn btn-primary w-full" disabled={loginRequesting === member.id} onClick={() => requestLogin.mutate(member.id)}>
                    {loginRequesting === member.id ? "Conectando…" : `Conectar ${member.name}`}
                  </button>
                )}
                {member.enabled && (
                  <>
                    <Semaforo member={member} />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        className="btn"
                        disabled={loginRequesting === member.id}
                        onClick={() => requestLogin.mutate(member.id)}
                      >
                        {loginRequesting === member.id
                          ? "Pidiendo…"
                          : `Conectar ${member.name}`}
                      </button>
                      {member.url ? (
                        <a className="btn" href={member.url} target="_blank" rel="noreferrer">
                          Abrir sitio oficial
                        </a>
                      ) : (
                        <span className="btn opacity-50">Sin sitio oficial</span>
                      )}
                    </div>
                    <p className="text-sm text-[var(--dim)]">
                      «Conectar» te guía en la pantalla oficial de {member.name}. El semáforo se pone verde solo cuando la sesión queda verificada; tu contraseña va solo ahí, nunca en este panel.
                    </p>
                  </>
                )}
              </article>
            );
          })}
      </section>

      {/* ------------------------------------------------------------- marcador */}
      <section className="card mt-4 space-y-3" aria-label="Marcador del equipo">
        <h2 className="text-xl font-extrabold">Marcador</h2>
        <p className="text-sm text-[var(--dim)]">
          Puntos por entregas en Equipo Real. El uso de hoy es el conteo del panel, no el límite
          oficial de cada cuenta.
        </p>
        <ol className="space-y-3">
          {scoreRows.map((row, idx) => (
            <li key={row.id} className={row.enabled ? "" : "opacity-60"}>
              <div className="flex items-center gap-3">
                <span className="w-7 text-center text-lg font-black">{idx + 1}</span>
                <Avatar id={row.id} name={row.name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold">
                    {row.name}
                    {idx === 0 && row.points > 0 ? " 🏆" : ""}
                    {!row.enabled ? " (apagada)" : ""}
                  </p>
                  <p className="text-sm text-[var(--dim)]">
                    {row.entregas} entrega{row.entregas === 1 ? "" : "s"}
                    {typeof row.usageToday === "number" ? ` · uso hoy ${row.usageToday}` : ""}
                  </p>
                </div>
                <span className="text-xl font-black" style={{ color: memberColor(row.id) }}>
                  {row.points} pts
                </span>
              </div>
              <div className="mt-1 ml-10 h-2.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.round((row.points / maxPoints) * 100)}%`,
                    background: memberColor(row.id),
                  }}
                />
              </div>
            </li>
          ))}
        </ol>
      </section>

      </>)}
      {view === "historial" && (<>
      {/* ------------------------------------------------------------ historial */}
      <section id="historial" className="card mt-4 scroll-mt-4 space-y-4" aria-label="Historial de misiones">
        <h2 className="text-xl font-extrabold">
          Historial{" "}
          <span className="text-base font-normal text-[var(--dim)]">
            ({data?.historyTotal ?? history.length})
          </span>
        </h2>

        <label className="block">
          <span className="mb-2 block font-bold">Buscar en el historial</span>
          <input
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Palabra de la orden o número de misión…"
          />
        </label>
        <button type="button" className={`btn w-full ${favoritesOnly ? "btn-primary" : ""}`} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((v) => !v)}>{favoritesOnly ? "★ Solo favoritos" : "☆ Ver solo favoritos"}</button>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-2 block font-bold">Estado</span>
            <select
              className="input"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Todos</option>
              <option value="aguardando">En espera</option>
              <option value="executando">Trabajando</option>
              <option value="concluida">Terminada</option>
              <option value="erro">Error</option>
              <option value="cancelada">Cancelada</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-2 block font-bold">IA</span>
            <select
              className="input"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
            >
              <option value="">Todas</option>
              <option value="mestre">Comandante</option>
              {externalMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {history.length === 0 && (
          <p className="text-[var(--dim)]">
            {searchDebounced || statusFilter || memberFilter || favoritesOnly
              ? "Ninguna misión coincide con ese filtro."
              : "Todavía no hay misiones guardadas."}
          </p>
        )}

        <div className="space-y-3">
          {history.map((m) => (
            <article
              key={m.id}
              className={`space-y-2 rounded-2xl border p-3 ${
                mission?.id === m.id
                  ? "border-[var(--accent)]/70 bg-[var(--accent)]/5"
                  : "border-[var(--border)] bg-black/20"
              }`}
            >
              <div className="flex flex-wrap gap-2">
                <span className="chip border-zinc-500/50 text-zinc-100">#{m.id}</span>
                <span className="chip border-zinc-500/50 text-zinc-200">
                  {MISSION_STATUS[m.status] ?? m.status}
                </span>
                <span className="chip border-zinc-500/50 text-zinc-200">
                  {m.mode === "equipe" ? "Equipo Real" : "Rápido"}
                </span>
                {m.debate ? (
                  <span className="chip border-violet-500/60 text-violet-200">Debate</span>
                ) : null}
                {m.parentId ? (
                  <span className="chip border-zinc-500/50 text-zinc-200">
                    Seguimiento de la #{m.parentId}
                  </span>
                ) : null}
                <span className="chip border-zinc-500/50 text-zinc-200">{fmtDate(m.createdAt)}</span>
                <button type="button" className="chip border-amber-500/60 text-amber-200" aria-pressed={Boolean(m.favorite)} disabled={favorite.isPending} onClick={() => favorite.mutate({ missionId: m.id, favorite: !m.favorite })}>{m.favorite ? "★ Favorita" : "☆ Favorito"}</button>
              </div>
              <p className="line-clamp-3 text-[15px]">{m.orderText}</p>
              {m.attachmentName && (
                <p className="text-sm text-[var(--dim)]">📎 {m.attachmentName}</p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSelectedId(m.id);
                    setShowDetail(false);
                    setOpenStep(null);
                    stickFeed.current = true;
                    setView("chat");
                  }}
                >
                  Ver
                </button>
                <button type="button" className="btn btn-sm" onClick={() => duplicateMission(m)}>
                  Duplicar
                </button>
                <button type="button" className="btn btn-sm" onClick={() => continueMission(m)}>
                  Continuar
                </button>
                {confirmDelete === m.id ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={del.isPending || isActiveStatus(m.status)}
                    onClick={() => del.mutate(m.id)}
                  >
                    {del.isPending ? "Borrando…" : "Sí, borrar"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={isActiveStatus(m.status)}
                    onClick={() => setConfirmDelete(m.id)}
                  >
                    Borrar
                  </button>
                )}
              </div>
              {confirmDelete === m.id && (
                <button type="button" className="btn btn-sm btn-ghost w-full" onClick={() => setConfirmDelete(null)}>
                  No borrar, mantener
                </button>
              )}
            </article>
          ))}
        </div>

        {history.length < (data?.historyTotal ?? 0) && (
          <button
            type="button"
            className="btn w-full"
            onClick={() => setHistoryLimit((n) => n + 30)}
          >
            Ver más misiones ({history.length} de {data?.historyTotal})
          </button>
        )}
      </section>

      </>)}
      {view === "ajustes" && (
        <section className="card mt-4 space-y-3" aria-label="Ajustes">
          <h2 className="text-xl font-extrabold">Ajustes</h2>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={toggleFullscreen}>{isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}</button>
            <button type="button" className="btn" aria-pressed={theme === "claro"} onClick={() => { const next = theme === "claro" ? "oscuro" : "claro"; setTheme(next); saveSettings.mutate({ theme: next }); }}>{theme === "claro" ? "🌙 Tema oscuro" : "☀️ Tema claro"}</button>
            <button type="button" className="btn" disabled={ping.isPending} onClick={() => ping.mutate()}>{ping.isPending ? "Probando…" : "Probar conexión"}</button>
            {notifSupported && Notification.permission === "default" ? (
              <button type="button" className="btn" onClick={() => { void Notification.requestPermission().then((perm) => setNotice(perm === "granted" ? "Avisos activados." : "Avisos no activados.")); }}>Activar avisos</button>
            ) : <span className="btn opacity-60">Avisos en el panel</span>}
          </div>
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-[15px] leading-relaxed"><strong>Ética de cuentas:</strong> solo tus cuentas gratuitas, login por pantalla oficial, contraseñas nunca en el panel ni en el chat, respeta límites y no crees cuentas falsas.</div>
          <p className="text-sm text-[var(--dim)]">Uso hoy del panel: {externalMembers.map((m) => `${m.name} ${m.usageToday ?? 0}`).join(" · ") || "sin IAs"} (conteo del panel, no límite oficial).</p>
          {activeConversation && <button type="button" className="btn btn-danger w-full" disabled={deleteConversation.isPending} onClick={() => deleteConversation.mutate(activeConversation.id)}>Borrar conversación vacía actual</button>}
        </section>
      )}
      {view === "ajustes" && (<>
      {/* ------------------------------------------------------------ tu nombre */}
      <section className="card mt-4 space-y-3" aria-label="Tu nombre">
        <h2 className="text-xl font-extrabold">Tu nombre</h2>
        <p className="text-sm text-[var(--dim)]">
          Así te llamará el Comandante en el panel y en las órdenes.
        </p>
        <input
          className="input"
          value={ownerDraft ?? ownerName ?? ""}
          onChange={(e) => setOwnerDraft(e.target.value)}
          placeholder="Tu nombre"
          maxLength={60}
        />
        <button
          type="button"
          className="btn w-full"
          disabled={saveSettings.isPending || ownerDraft == null}
          onClick={() => {
            saveSettings.mutate({ ownerName: (ownerDraft ?? "").trim() });
            setOwnerDraft(null);
            setNotice("Nombre guardado.");
          }}
        >
          Guardar nombre
        </button>
      </section>

      </>)}
      <footer className="pt-5 pb-2 text-center text-sm text-[var(--dim)]">
        Panel Equipo de IAs{data?.version ? ` v${data.version}` : ""} · Equipo Real usa tus
        cuentas gratuitas; Rápido no las toca.
      </footer>

      {/* ------------------------------------------- aviso antes de enviar real */}
      {sendWarning && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Aviso de sesiones antes de enviar"
        >
          <div className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-3xl border border-amber-500/50 bg-[var(--surface)] p-5">
            <h2 className="text-xl font-black">Antes de enviar en Equipo Real</h2>

            {sendWarning.blocked.length > 0 && (
              <div className="space-y-2">
                <p className="font-bold text-red-200">
                  Estas IAs están caídas o en límite y quedarían fuera:
                </p>
                {sendWarning.blocked.map((m) => (
                  <div key={m.id} className="flex items-center gap-3">
                    <Avatar id={m.id} name={m.name} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold">{m.name}</p>
                      <Semaforo member={m} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {sendWarning.unknown.length > 0 && (
              <div className="space-y-2">
                <p className="font-bold text-zinc-200">
                  Estas sesiones están sin verificar. Pueden funcionar o fallar al enviar:
                </p>
                {sendWarning.unknown.map((m) => (
                  <div key={m.id} className="flex items-center gap-3">
                    <Avatar id={m.id} name={m.name} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold">{m.name}</p>
                      <Semaforo member={m} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {sendWarning.blocked.length > 0 && warningRemaining <= 0 && (
              <p className="rounded-2xl border border-red-500/60 bg-red-500/10 p-3 font-bold text-red-200">
                Si sigues sin ellas no quedaría ninguna IA activa. Conecta primero o cambia al modo
                Rápido.
              </p>
            )}

            {notice && (
              <p className="rounded-2xl bg-black/30 p-3 text-[15px]" role="status">
                {notice}
              </p>
            )}
            <div className="space-y-2">
              <button
                type="button"
                className="btn btn-primary min-h-[64px] w-full text-lg"
                disabled={send.isPending || (sendWarning.blocked.length > 0 && warningRemaining <= 0)}
                onClick={sendExcludingBlocked}
              >
                {send.isPending
                  ? "Enviando…"
                  : sendWarning.blocked.length > 0
                    ? "Seguir sin las caídas / en límite"
                    : "Seguir igual, enviar ahora"}
              </button>
              {sendWarning.unknown.length > 0 && (
                <button
                  type="button"
                  className="btn w-full"
                  disabled={verify.isPending}
                  onClick={() => verify.mutate()}
                >
                  {verify.isPending ? "Verificando sesiones…" : "Verificar sesiones primero"}
                </button>
              )}
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setSendWarning(null);
                  setView("equipo");
                  setNotice(
                    "Conecta las cuentas que faltan con el botón «Conectar» de cada IA y luego envía la orden. Tu texto quedó guardado arriba.",
                  );
                }}
              >
                Conectar primero
              </button>
              <button
                type="button"
                className="btn btn-ghost w-full"
                onClick={() => setSendWarning(null)}
              >
                Cancelar envío
              </button>
            </div>
            <p className="text-sm text-[var(--dim)]">
              Solo se excluyen las caídas o en límite. Las sin verificar van incluidas si sigues.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
