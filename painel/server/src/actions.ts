import {
  defineAction,
  z,
  type ActionsModule,
  type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

export const APP_VERSION = "4.1.0";

/**
 * Equipo configurable. Activos por defecto: ChatGPT, Gemini y DeepSeek.
 * Opcionales apagados: Claude, Copilot, Perplexity, Grok, Qwen y Meta AI.
 * El Mestre (comandante) siempre está activo. La configuración real de cada
 * miembro (habilitado + semáforo de sesión) vive en settings.members_json.
 */
const memberEnum = z.enum([
  "mestre",
  "chatgpt",
  "gemini",
  "deepseek",
  "claude",
  "copilot",
  "perplexity",
  "grok",
  "qwen",
  "metaai",
]);
type MemberId = z.infer<typeof memberEnum>;

const externalEnum = z.enum([
  "chatgpt",
  "gemini",
  "deepseek",
  "claude",
  "copilot",
  "perplexity",
  "grok",
  "qwen",
  "metaai",
]);
type ExternalId = z.infer<typeof externalEnum>;

const sessionStatusEnum = z.enum(["desconocida", "lista", "limite", "caida"]);
type SessionStatus = z.infer<typeof sessionStatusEnum>;
const responseLengthEnum = z.enum(["corta", "normal", "detallada"]);
type ResponseLength = z.infer<typeof responseLengthEnum>;
const toneEnum = z.enum(["simple", "tecnico", "ventas"]);
type Tone = z.infer<typeof toneEnum>;

interface MemberDef {
  id: MemberId;
  name: string;
  role: string;
  url: string;
  defaultEnabled: boolean;
}

const MEMBERS: MemberDef[] = [
  { id: "mestre", name: "Mestre", role: "Comando y síntesis", url: "", defaultEnabled: true },
  { id: "chatgpt", name: "ChatGPT", role: "Fortaleza: estrategia y estructura", url: "https://chatgpt.com", defaultEnabled: true },
  { id: "gemini", name: "Gemini", role: "Fortaleza: ideas y contenido visual", url: "https://gemini.google.com", defaultEnabled: true },
  { id: "deepseek", name: "DeepSeek", role: "Fortaleza: código y lógica", url: "https://chat.deepseek.com", defaultEnabled: true },
  { id: "claude", name: "Claude", role: "Fortaleza: redacción y análisis", url: "https://claude.ai", defaultEnabled: false },
  { id: "copilot", name: "Copilot", role: "Fortaleza: productividad y búsqueda", url: "https://copilot.microsoft.com", defaultEnabled: false },
  { id: "perplexity", name: "Perplexity", role: "Fortaleza: investigación con fuentes", url: "https://perplexity.ai", defaultEnabled: false },
  { id: "grok", name: "Grok", role: "Fortaleza: ideas y actualidad", url: "https://grok.com", defaultEnabled: false },
  { id: "qwen", name: "Qwen", role: "Fortaleza: código y razonamiento", url: "https://chat.qwen.ai", defaultEnabled: false },
  { id: "metaai", name: "Meta AI", role: "Fortaleza: ideas y contenido", url: "https://meta.ai", defaultEnabled: false },
];

function memberDef(id: string): MemberDef | undefined {
  return MEMBERS.find((m) => m.id === id);
}

function memberName(id: string): string {
  return memberDef(id)?.name ?? id;
}

function pointsFor(role: string, status: string): number {
  if (status !== "entregue") return 0;
  if (role.startsWith("Plan")) return 0;
  if (role.startsWith("Síntesis") || role.startsWith("Síntese")) return 15;
  if (role.startsWith("Debate")) return 5;
  return 10;
}

/** Topes del adjunto: texto guardado, texto en prompt y dataUrl. */
const ATTACHMENT_TEXT_STORE_MAX = 20000;
const ATTACHMENT_TEXT_PROMPT_MAX = 6000;
const ATTACHMENT_DATA_MAX = 3000000;

type SettingsRow = typeof schema.settings.$inferSelect;
type MissionRow = typeof schema.missions.$inferSelect;
type StepRow = typeof schema.steps.$inferSelect;
type ScheduleRow = typeof schema.scheduledMissions.$inferSelect;
type ConversationRow = typeof schema.conversations.$inferSelect;

interface MemberConfig {
  enabled: boolean;
  sessionStatus: SessionStatus;
  sessionNote: string | null;
  lastCheckedAt: string | null;
}

type MembersConfig = Record<MemberId, MemberConfig>;

async function getSettings(ctx: Ctx): Promise<SettingsRow | null> {
  const [row] = await ctx
    .db<typeof schema>()
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1));
  return row ?? null;
}

/** Cómo nombrar al dueño del panel en prompts y registro: nunca fijo en código. */
function ownerLabel(settings: SettingsRow | null): string {
  const name = settings?.ownerName?.trim();
  return name ? name : "el dueño del panel";
}

function readyFlag(settings: SettingsRow | null, id: MemberId): boolean {
  if (!settings) return false;
  if (id === "chatgpt") return settings.chatgptReady === 1;
  if (id === "gemini") return settings.geminiReady === 1;
  if (id === "deepseek") return settings.deepseekReady === 1;
  return false;
}

function defaultConfig(settings: SettingsRow | null): MembersConfig {
  const config = {} as MembersConfig;
  for (const def of MEMBERS) {
    if (def.id === "mestre") {
      config[def.id] = {
        enabled: true,
        sessionStatus: "lista",
        sessionNote: "Comandante del panel.",
        lastCheckedAt: null,
      };
    } else if (readyFlag(settings, def.id)) {
      // El dueño marcó la cuenta como logueada: semáforo en lista, pero sin
      // hora de verificación porque nadie la comprobó todavía en el navegador.
      config[def.id] = {
        enabled: def.defaultEnabled,
        sessionStatus: "lista",
        sessionNote: "Confirmada por el dueño en el panel; falta verificación en el navegador.",
        lastCheckedAt: null,
      };
    } else {
      config[def.id] = {
        enabled: def.defaultEnabled,
        sessionStatus: "desconocida",
        sessionNote: null,
        lastCheckedAt: null,
      };
    }
  }
  return config;
}

function isSessionStatus(value: unknown): value is SessionStatus {
  return (
    value === "desconocida" ||
    value === "lista" ||
    value === "limite" ||
    value === "caida"
  );
}

/** Lee settings.members_json sobre los valores por defecto, tolerando basura. */
function parseConfig(settings: SettingsRow | null): MembersConfig {
  const config = defaultConfig(settings);
  const raw = settings?.membersJson;
  if (!raw) return config;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return config;
  }
  const entries: [string, unknown][] = Array.isArray(parsed)
    ? parsed
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === "object" && item !== null,
        )
        .map((item) => [String(item.id ?? ""), item])
    : typeof parsed === "object" && parsed !== null
      ? Object.entries(parsed as Record<string, unknown>)
      : [];
  for (const [id, value] of entries) {
    if (!memberDef(id) || typeof value !== "object" || value === null) continue;
    const v = value as Record<string, unknown>;
    const base = config[id as MemberId];
    config[id as MemberId] = {
      enabled: typeof v.enabled === "boolean" ? v.enabled : base.enabled,
      sessionStatus: isSessionStatus(v.sessionStatus)
        ? v.sessionStatus
        : base.sessionStatus,
      sessionNote:
        typeof v.sessionNote === "string" ? v.sessionNote : base.sessionNote,
      lastCheckedAt:
        typeof v.lastCheckedAt === "string" ? v.lastCheckedAt : base.lastCheckedAt,
    };
  }
  // El Mestre no se apaga ni se cae: es el comandante del panel.
  config.mestre = { ...config.mestre, enabled: true, sessionStatus: "lista" };
  return config;
}

/**
 * Guarda la configuración del equipo y sincroniza las banderas históricas
 * chatgptReady/geminiReady/deepseekReady con el semáforo (lista = lista).
 */
async function saveConfig(
  ctx: Ctx,
  current: SettingsRow | null,
  config: MembersConfig,
): Promise<SettingsRow | null> {
  const db = ctx.db<typeof schema>();
  const values = {
    id: 1,
    ownerName: current?.ownerName ?? null,
    chatgptReady: config.chatgpt.sessionStatus === "lista" ? 1 : 0,
    geminiReady: config.gemini.sessionStatus === "lista" ? 1 : 0,
    deepseekReady: config.deepseek.sessionStatus === "lista" ? 1 : 0,
    membersJson: JSON.stringify(config),
    projectMemory: current?.projectMemory ?? null,
    theme: current?.theme ?? "oscuro",
    scheduleDailyLimit: current?.scheduleDailyLimit ?? 3,
    onboardedAt: current?.onboardedAt ?? null,
    updatedAt: new Date(),
  };
  if (current) {
    await db.update(schema.settings).set(values).where(eq(schema.settings.id, 1));
  } else {
    await db.insert(schema.settings).values(values);
  }
  return getSettings(ctx);
}

/** Actualiza el semáforo de un miembro externo y lo persiste. */
async function updateMemberSession(
  ctx: Ctx,
  member: ExternalId,
  sessionStatus: SessionStatus,
  note: string | null,
  checked: boolean,
): Promise<void> {
  const current = await getSettings(ctx);
  const config = parseConfig(current);
  config[member] = {
    ...config[member],
    sessionStatus,
    sessionNote: note,
    lastCheckedAt: checked
      ? new Date().toISOString()
      : config[member].lastCheckedAt,
  };
  await saveConfig(ctx, current, config);
}

async function logEvent(
  ctx: Ctx,
  missionId: number | null,
  member: string | null,
  kind: string,
  text: string,
) {
  await ctx.db<typeof schema>().insert(schema.events).values({
    missionId,
    member,
    kind,
    text,
    createdAt: new Date(),
  });
}

async function touchMission(ctx: Ctx, missionId: number) {
  await ctx
    .db<typeof schema>()
    .update(schema.missions)
    .set({ updatedAt: new Date() })
    .where(eq(schema.missions.id, missionId));
}

/** Día calendario en Nicaragua, para el contador de uso de hoy del panel. */
function dayKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Managua",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Recorta un resumen a máximo 5 líneas no vacías. */
function capSummary(text: string | null | undefined): string | null {
  if (!text) return null;
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 5);
  return lines.length ? lines.join("\n") : null;
}

const conversationOut = z.object({
  id: z.number(), title: z.string(), memory: z.string().nullable(),
  missionCount: z.number(), createdAt: z.string(), updatedAt: z.string(),
});
const missionOut = z.object({
  id: z.number(),
  conversationId: z.number().nullable(),
  favorite: z.boolean(),
  responseLength: responseLengthEnum,
  tone: toneEnum,
  parentId: z.number().nullable(),
  orderText: z.string(),
  mode: z.enum(["equipe", "rapido"]),
  status: z.enum(["aguardando", "executando", "concluida", "erro", "cancelada"]),
  finalResult: z.string().nullable(),
  summary: z.string().nullable(),
  error: z.string().nullable(),
  debate: z.boolean(),
  attachmentName: z.string().nullable(),
  attachmentType: z.string().nullable(),
  attachmentData: z.string().nullable(),
  attachmentText: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  finishedAt: z.string().nullable(),
});

const stepOut = z.object({
  id: z.number(),
  member: z.string(),
  role: z.string(),
  taskText: z.string().nullable(),
  status: z.enum([
    "aguardando",
    "trabalhando",
    "entregue",
    "bloqueado",
    "erro",
    "cancelada",
  ]),
  result: z.string().nullable(),
  sort: z.number(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});

const eventOut = z.object({
  id: z.number(),
  member: z.string().nullable(),
  kind: z.string(),
  text: z.string(),
  createdAt: z.string(),
});

const settingsOut = z.object({
  ownerName: z.string().nullable(),
  onboarded: z.boolean(),
  chatgptReady: z.boolean(),
  geminiReady: z.boolean(),
  deepseekReady: z.boolean(),
  projectMemory: z.string().nullable(),
  theme: z.enum(["oscuro", "claro"]),
  scheduleDailyLimit: z.number(),
});

const scheduleOut = z.object({
  id: z.number(),
  orderText: z.string(),
  mode: z.enum(["equipe", "rapido"]),
  debate: z.boolean(),
  conversationId: z.number().nullable(),
  responseLength: responseLengthEnum,
  tone: toneEnum,
  frequency: z.enum(["una_vez", "diaria"]),
  nextRunAt: z.string(),
  lastRunAt: z.string().nullable(),
  lastMissionId: z.number().nullable(),
  lastNote: z.string().nullable(),
  enabled: z.boolean(),
  createdAt: z.string(),
});

function toScheduleOut(s: ScheduleRow) {
  return {
    id: s.id,
    orderText: s.orderText,
    mode: s.mode,
    debate: s.debate === 1,
    conversationId: s.conversationId,
    responseLength: s.responseLength,
    tone: s.tone,
    frequency: s.frequency,
    nextRunAt: s.nextRunAt.toISOString(),
    lastRunAt: s.lastRunAt ? s.lastRunAt.toISOString() : null,
    lastMissionId: s.lastMissionId,
    lastNote: s.lastNote,
    enabled: s.enabled === 1,
    createdAt: s.createdAt.toISOString(),
  };
}

const memberOut = z.object({
  id: z.string(),
  /** Alias histórico del marcador: mismo valor que id. */
  member: z.string(),
  name: z.string(),
  role: z.string(),
  url: z.string(),
  enabled: z.boolean(),
  sessionStatus: sessionStatusEnum,
  sessionNote: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  /** Pasos de hoy en misiones de equipo real: conteo del panel, no oficial. */
  usageToday: z.number(),
  points: z.number(),
  entregas: z.number(),
});

function toMissionOut(m: MissionRow, includeAttachmentBody = true) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    favorite: m.favorite === 1,
    responseLength: m.responseLength,
    tone: m.tone,
    parentId: m.parentId,
    orderText: m.orderText,
    mode: m.mode,
    status: m.status,
    finalResult: m.finalResult,
    summary: m.summary,
    error: m.error,
    debate: m.debate === 1,
    attachmentName: m.attachmentName,
    attachmentType: m.attachmentType,
    // El historial no repite el cuerpo del adjunto (puede pesar MBs por
    // misión); la misión seleccionada sí lo trae completo.
    attachmentData: includeAttachmentBody ? m.attachmentData : null,
    attachmentText: includeAttachmentBody ? m.attachmentText : null,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    finishedAt: m.finishedAt ? m.finishedAt.toISOString() : null,
  };
}

function toSettingsOut(s: SettingsRow | null) {
  return {
    ownerName: s?.ownerName ?? null,
    onboarded: s?.onboardedAt != null,
    chatgptReady: (s?.chatgptReady ?? 0) === 1,
    geminiReady: (s?.geminiReady ?? 0) === 1,
    deepseekReady: (s?.deepseekReady ?? 0) === 1,
    projectMemory: s?.projectMemory ?? null,
    theme: s?.theme === "claro" ? ("claro" as const) : ("oscuro" as const),
    scheduleDailyLimit: s?.scheduleDailyLimit ?? 3,
  };
}

/**
 * Miembros con semáforo, uso de hoy y marcador. Los externos solo puntúan
 * cuando su cuenta real entregó (modo equipe); en modo rápido el Mestre
 * ejecuta sus papeles y no se les atribuye nada.
 */
function buildMembers(
  settings: SettingsRow | null,
  allMissions: MissionRow[],
  allSteps: StepRow[],
) {
  const config = parseConfig(settings);
  const modeByMission = new Map(allMissions.map((m) => [m.id, m.mode]));
  const today = dayKey(new Date());
  return MEMBERS.map((def) => {
    const mine = allSteps.filter(
      (s) =>
        s.member === def.id &&
        (def.id === "mestre" || modeByMission.get(s.missionId) === "equipe"),
    );
    const usageToday = allSteps.filter((s) => {
      if (s.member !== def.id) return false;
      if (modeByMission.get(s.missionId) !== "equipe") return false;
      const started = s.startedAt ? dayKey(s.startedAt) === today : false;
      const finished = s.finishedAt ? dayKey(s.finishedAt) === today : false;
      return started || finished;
    }).length;
    const cfg = config[def.id];
    return {
      id: def.id,
      member: def.id,
      name: def.name,
      role: def.role,
      url: def.url,
      enabled: def.id === "mestre" ? true : cfg.enabled,
      sessionStatus: cfg.sessionStatus,
      sessionNote: cfg.sessionNote,
      lastCheckedAt: cfg.lastCheckedAt,
      usageToday,
      points: mine.reduce((sum, s) => sum + pointsFor(s.role, s.status), 0),
      entregas: mine.filter(
        (s) => s.status === "entregue" && pointsFor(s.role, s.status) > 0,
      ).length,
    };
  });
}

async function loadMembers(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const [settings, allMissions, allSteps] = await Promise.all([
    getSettings(ctx),
    db.select().from(schema.missions),
    db.select().from(schema.steps),
  ]);
  return buildMembers(settings, allMissions, allSteps);
}

/** Si el agente en segundo plano murió sin reportar, se muestra honesto. */
async function reconcile(ctx: Ctx, mission: MissionRow) {
  if (mission.mode !== "equipe" || !mission.taskId) return mission;
  if (mission.status !== "executando" && mission.status !== "aguardando") return mission;
  try {
    const st = await ctx.agent.status(mission.taskId);
    const died =
      st.status === "failed" ||
      (st.status === "completed" && st.returnContractStatus === "unsatisfied");
    if (!died) return mission;
    const reason =
      st.failureReason ??
      st.finalResponse ??
      "El Mestre terminó la ejecución sin entregar el resultado final.";
    const db = ctx.db<typeof schema>();
    await db
      .update(schema.missions)
      .set({ status: "erro", error: reason, updatedAt: new Date(), finishedAt: new Date() })
      .where(eq(schema.missions.id, mission.id));
    await logEvent(ctx, mission.id, "mestre", "erro", `Ejecución interrumpida: ${reason}`);
    ctx.invalidateQueries();
    const [fresh] = await db
      .select()
      .from(schema.missions)
      .where(eq(schema.missions.id, mission.id));
    return fresh ?? mission;
  } catch {
    return mission;
  }
}

function parentContextBlock(parent: MissionRow | null): string {
  if (!parent) return "";
  const result = parent.finalResult
    ? parent.finalResult.slice(0, 4000)
    : "(la misión anterior no entregó resultado final)";
  return [
    ``,
    `CONTEXTO — esta orden es continuación de la misión #${parent.id}:`,
    `Orden anterior: ${parent.orderText}`,
    `Resultado anterior:`,
    result,
    `Tratá la nueva orden como continuación o ajuste de eso, sin repetir lo ya entregado.`,
  ].join("\n");
}

/** Bloque honesto del adjunto para prompts del comandante y del modo rápido. */
function attachmentBlock(mission: MissionRow): string {
  if (!mission.attachmentName) return "";
  const lines = [
    ``,
    `ADJUNTO de la orden: ${mission.attachmentName}` +
      (mission.attachmentType ? ` (${mission.attachmentType})` : ""),
  ];
  if (mission.attachmentText) {
    const capped = mission.attachmentText.slice(0, ATTACHMENT_TEXT_PROMPT_MAX);
    lines.push(`Texto del adjunto (incluido acá, usalo como fuente):`, capped);
    if (mission.attachmentText.length > ATTACHMENT_TEXT_PROMPT_MAX) {
      lines.push(
        `(texto truncado a ${ATTACHMENT_TEXT_PROMPT_MAX} caracteres de ${mission.attachmentText.length}; el completo está guardado en el panel)`,
      );
    }
  }
  if (mission.attachmentData) {
    lines.push(
      `El archivo/imagen completo está guardado en el panel (misión #${mission.id}, attachmentData vía getState). Si podés verlo o adjuntarlo en la IA que corresponda, hacelo; si una IA no puede verlo, decilo claramente en su tarea y en la entrega, y NO inventes su contenido.`,
    );
  } else if (!mission.attachmentText) {
    lines.push(
      `Solo se guardó el nombre del adjunto, sin contenido legible: no inventes qué contiene; si hace falta, pedí el contenido en el resultado final.`,
    );
  }
  return lines.join("\n");
}

/** Memoria permanente del proyecto: contexto que el dueño guarda una vez. */
function projectMemoryBlock(settings: SettingsRow | null): string {
  const memory = settings?.projectMemory?.trim();
  if (!memory) return "";
  return [
    ``,
    `MEMORIA DEL PROYECTO (contexto permanente guardado por el dueño; aplicalo en esta misión sin que tenga que repetirlo):`,
    memory.slice(0, 4000),
  ].join("\n");
}

function conversationMemoryBlock(conversation: ConversationRow | null, settings: SettingsRow | null): string {
  const memory = conversation?.memory?.trim() || settings?.projectMemory?.trim();
  if (!memory) return "";
  return ["", `MEMORIA DE ESTA CONVERSACIÓN${conversation ? ` (${conversation.title})` : ""} (contexto permanente; aplicalo sin que el dueño lo repita):`, memory.slice(0, 4000)].join("\n");
}
function styleBlock(length: ResponseLength, tone: Tone): string {
  const lengths = { corta: "corta y directa, solo lo esencial", normal: "normal, completa sin rodeos", detallada: "detallada, con pasos, razones y ejemplos útiles" };
  const tones = { simple: "simple y claro, sin tecnicismos innecesarios", tecnico: "técnico y preciso", ventas: "de ventas, persuasivo sin acosar ni inventar" };
  return `\nESTILO PEDIDO: respuesta ${lengths[length]}; tono ${tones[tone]}. Aplicalo a todo el equipo y a la síntesis.`;
}
async function ensureConversation(ctx: Ctx, id?: number): Promise<ConversationRow> {
  const db = ctx.db<typeof schema>();
  let rows = await db.select().from(schema.conversations).orderBy(asc(schema.conversations.id));
  if (!rows.length) {
    const settings = await getSettings(ctx); const now = new Date();
    await db.insert(schema.conversations).values({ id: 1, title: "Conversación general", memory: settings?.projectMemory ?? null, createdAt: now, updatedAt: now });
    rows = await db.select().from(schema.conversations).orderBy(asc(schema.conversations.id));
  }
  const found = id ? rows.find((r) => r.id === id) : undefined;
  if (id && !found) throw new Error(`La conversación #${id} no existe.`);
  return found ?? rows[0]!;
}
const SOURCE_VERIFICATION_BLOCK = [
  `VERIFICACIÓN DE FUENTES (obligatorio antes de la síntesis):`,
  `- Revisá cada dato, precio, fecha, cifra y enlace que afirmen las IAs o vos.`,
  `- El resultado final debe cerrar con una sección "Verificación de fuentes" que separe: ✅ Confirmado (con fuente o enlace real), ⚠️ Dudoso (sin fuente sólida o con versiones en conflicto) y ❓ No comprobado (no se pudo verificar).`,
  `- Nunca inventes fuentes, enlaces, precios ni fechas. Si la misión no tiene datos verificables, escribí en esa sección: "No aplica: esta misión no afirma datos externos."`,
].join("\n");

interface StepDef {
  member: MemberId;
  role: string;
  sort: number;
  taskText?: string;
}

/**
 * Pasos dinámicos según miembros habilitados menos excluidos:
 * plan del Mestre (0), externos (1..n), debate cruzado opcional
 * ("Debate: X critica a Y") y síntesis del Mestre al final.
 */
function buildStepDefs(
  externals: MemberDef[],
  debate: boolean,
): { defs: StepDef[]; debateSkipped: boolean } {
  const defs: StepDef[] = [{ member: "mestre", role: "Plan de ataque", sort: 0 }];
  externals.forEach((def, i) => {
    // El rol concreto lo decide Muse comandante en cada misión según la
    // orden y la fortaleza de cada IA; el dueño no configura roles.
    defs.push({ member: def.id, role: `Aporte de ${def.name}`, sort: i + 1 });
  });
  let sort = externals.length + 1;
  const debateSkipped = debate && externals.length < 2;
  if (debate && externals.length >= 2) {
    externals.forEach((def, i) => {
      const target = externals[(i + 1) % externals.length]!;
      defs.push({
        member: def.id,
        role: `Debate: ${def.name} critica a ${target.name}`,
        sort: sort++,
        taskText: `Criticar la entrega de ${target.name} y proponer mejoras concretas.`,
      });
    });
  }
  defs.push({ member: "mestre", role: "Síntesis final", sort });
  return { defs, debateSkipped };
}

function enabledExternals(
  settings: SettingsRow | null,
  excludeMemberIds: string[] = [],
): MemberDef[] {
  const config = parseConfig(settings);
  const excluded = new Set(excludeMemberIds);
  return MEMBERS.filter(
    (def) =>
      def.id !== "mestre" && config[def.id].enabled && !excluded.has(def.id),
  );
}

const ETHICS_BLOCK = [
  `ÉTICA DE CUENTAS (obligatorio):`,
  `- Solo las cuentas gratuitas propias del dueño, en las pantallas oficiales de cada servicio.`,
  `- Nunca pidas ni escribas contraseñas, códigos o credenciales en el chat, el panel o los prompts.`,
  `- Respetá los límites de cada cuenta: si hay límite de cuota, captcha, verificación o aviso de uso inusual, PARÁ con ese miembro, reportalo bloqueado y seguí con los demás. Nada de evadir límites, crear cuentas falsas ni insistir para saltarse un bloqueo.`,
  `- Prompts cortos y económicos para cuidar la cuota gratuita.`,
].join("\n");

function agentMessage(
  mission: MissionRow,
  owner: string,
  parent: MissionRow | null,
  defs: StepDef[],
  externals: MemberDef[],
  settings: SettingsRow | null = null,
  conversation: ConversationRow | null = null,
): string {
  const synthesisSort = defs[defs.length - 1]!.sort;
  const externalLines = externals.length
    ? externals.map((def) => {
        const step = defs.find((d) => d.member === def.id && !d.role.startsWith("Debate"));
        return `- ${def.name} (${def.url}) — ${def.role}. Paso sort=${step?.sort}.`;
      })
    : [`- Ningún miembro externo habilitado en esta misión: ejecutá vos solo y decilo honesto en la síntesis.`];
  const debateDefs = defs.filter((d) => d.role.startsWith("Debate"));
  const debateLines = debateDefs.length
    ? [
        ``,
        `DEBATE CRUZADO (después de las entregas, antes de la síntesis):`,
        ...debateDefs.map(
          (d) => `- sort=${d.sort}: ${d.role}. Mandale a ${memberName(d.member)} la entrega que critica y pedile crítica concreta y mejoras, sin reescribir todo. Reportá cada paso de debate con reportProgress igual que una entrega.`,
        ),
      ]
    : [];
  return [
    `PANEL EQUIPO DE IAs — EJECUTOR REAL. Misión #${mission.id}.`,
    ``,
    `${owner} mandó esta orden por el panel y está mirando en vivo (tarjetas, registro, semáforo y marcador). Vos sos el Mestre: comandás el equipo y ejecutás de verdad, sin que él copie y pegue nada. Todo en español.`,
    ``,
    `ORDEN:`,
    mission.orderText,
    parentContextBlock(parent),
    conversationMemoryBlock(conversation, settings),
    styleBlock(mission.responseLength, mission.tone),
    attachmentBlock(mission),
    ``,
    `EQUIPO HABILITADO EN ESTA MISIÓN (cuentas gratuitas del dueño en tu navegador; no llames a ningún otro miembro):`,
    ...externalLines,
    `Vos decidís el rol concreto de cada IA en esta misión según la orden y su fortaleza (el dueño no configura roles): al reportar el plan, incluí el rol asignado a cada una, y en el taskText de cada despacho dejá claro su rol y su tarea.`,
    ...debateLines,
    `- Síntesis final: vos, sort=${synthesisSort}.`,
    ``,
    ETHICS_BLOCK,
    ``,
    SOURCE_VERIFICATION_BLOCK,
    ``,
    `PROTOCOLO OBLIGATORIO — reportá cada cambio llamando la acción reportProgress de esta Space con missionId=${mission.id}:`,
    `1. Al empezar: member="mestre", stepSort=0, stepStatus="trabalhando", eventText corto (ej.: "El Mestre asumió la misión y está armando el plan").`,
    `2. Plan listo: member="mestre", stepSort=0, stepStatus="entregue", stepResult=plan resumido, eventText="Plan cerrado. Despachando al equipo."`,
    `3. ANTES de despachar a cada miembro, verificá su sesión abriendo su URL oficial: ¿está logueado y listo, en límite de cuota, o con la sesión caída? Reportá ese estado honesto con reportProgress (sessionStatus="lista" | "limite" | "caida" | "desconocida", sessionNote breve) o con la acción reportSessionStatus. El semáforo del panel depende de tu reporte: no marques "lista" sin haberlo visto.`,
    `4. Al despachar: member del miembro, su stepSort, stepStatus="trabalhando", taskText=tarea que le mandaste (resumida), sessionStatus="lista", eventText="ChatGPT recibió la tarea: ..." (cambiá el nombre).`,
    `5. Cuando responda: stepStatus="entregue", stepResult=respuesta real de él (fiel, podés resumir sin inventar), eventText="ChatGPT entregó."`,
    `6. REINTENTO AUTOMÁTICO UNA VEZ: si un miembro falla, no responde o la página se traba, reintentá UNA sola vez (recargar y reenviar un prompt corto) antes de darlo por bloqueado. Si el problema es límite de cuota, sesión caída, captcha o verificación, NO reintentes ni insistas: stepStatus="bloqueado", stepResult=motivo real, sessionStatus según el caso, eventText avisando — y seguí con los demás más tu propio análisis. NUNCA inventes la respuesta de un miembro.`,
    `7. Cierre: member="mestre", stepSort=${synthesisSort}, stepStatus="entregue", stepResult=síntesis, missionStatus="concluida", summary=resumen de MÁXIMO 5 líneas, finalResult=resultado final completo y utilizable (la decisión, el texto, el código, los pasos: lo que la orden pidió), eventText="✅ Misión terminada. Resultado final en el panel." Ese evento es el aviso de fin para ${owner}.`,
    `Si algún reportProgress devuelve ok=false, la misión fue cancelada en el panel: pará de inmediato, no llames a ningún miembro más y no intentes entregar resultado.`,
    ``,
    `CÓMO TRABAJAR:`,
    `- Prompts para las IAs: cortos y económicos (cuota gratuita), en español, diciendo que trabajan en equipo comandado por el Mestre, el papel de cada uno, la orden y pidiendo entrega directa sin vueltas. A DeepSeek y Qwen mandales fragmentos pequeños, se pierden con archivos gigantes.`,
    `- Vos también ejecutás: si la orden pide crear, investigar, decidir o corregir algo, hacelo con tus herramientas y traé el resultado concreto en el finalResult (con enlaces o rutas reales si generás algo).`,
    `- Sé rápido y directo, sin introducciones. Si un miembro tarda demasiado, reintentá una vez y después reportalo bloqueado y seguí.`,
    `- Acciones externas irreversibles (publicar, comprar, borrar, mandar mensajes a terceros) NO las ejecutés: cerrá la misión con finalResult pidiendo la confirmación de ${owner} y explicando exactamente qué se haría.`,
    `- Nunca expongas contraseñas, códigos ni credenciales en el panel.`,
    `- Si algo falla de verdad, reportá missionStatus="erro" con eventText explicando el motivo real y summary breve.`,
  ].join("\n");
}

function deliveriesBlock(steps: StepRow[], exceptSort?: number): string {
  const entregas = steps.filter(
    (s) => s.sort !== exceptSort && s.status === "entregue" && s.result,
  );
  if (!entregas.length) return "(todavía no hay entregas registradas)";
  return entregas
    .map(
      (s) =>
        `[${memberName(s.member)} — ${s.role}]\n${(s.result ?? "").slice(0, 1500)}`,
    )
    .join("\n\n");
}

function retryMessage(
  mission: MissionRow,
  step: StepRow,
  steps: StepRow[],
  owner: string,
  settings: SettingsRow | null = null,
  conversation: ConversationRow | null = null,
): string {
  const name = memberName(step.member);
  const synthesis = steps[steps.length - 1]!;
  const def = memberDef(step.member);
  const isSynthesis = step.sort === synthesis.sort;
  const lines = [
    `PANEL EQUIPO DE IAs — REINTENTO DE PASO. Misión #${mission.id}.`,
    ``,
    `En la misión de abajo, el paso de ${name} (${step.role}, sort=${step.sort}) quedó "${step.status}": ${step.result ?? "sin detalle"}.`,
    `${owner} pidió reintentar SOLO ese paso desde el panel y está mirando en vivo. Vos sos el Mestre. Todo en español.`,
    ``,
    `ORDEN ORIGINAL:`,
    mission.orderText,
    step.taskText ? `\nTAREA QUE SE HABÍA DESPACHADO: ${step.taskText}` : "",
    conversationMemoryBlock(conversation, settings),
    styleBlock(mission.responseLength, mission.tone),
    attachmentBlock(mission),
    ``,
    `ENTREGAS YA REGISTRADAS EN LA MISIÓN:`,
    deliveriesBlock(steps, step.sort),
    ``,
    ETHICS_BLOCK,
    ``,
    `PROTOCOLO — reportá con reportProgress y missionId=${mission.id}:`,
  ];
  if (step.member === "mestre") {
    lines.push(
      isSynthesis
        ? `1. Rehacé vos mismo la síntesis con base en las entregas registradas (declarando honesto qué miembros quedaron bloqueados, si alguno). Al entregar: member="mestre", stepSort=${step.sort}, stepStatus="entregue", stepResult=síntesis, missionStatus="concluida", summary=resumen de máximo 5 líneas, finalResult=resultado final completo, eventText="✅ Misión terminada. Síntesis rehecha; resultado final actualizado."`
        : `1. Rehacé vos mismo el paso "${step.role}" y reportalo: member="mestre", stepSort=${step.sort}, stepStatus="entregue", stepResult=resultado del paso, eventText="Paso del Mestre rehecho." Después cerrá con la síntesis (sort=${synthesis.sort}): member="mestre", stepSort=${synthesis.sort}, stepStatus="entregue", stepResult=síntesis, missionStatus="concluida", summary=resumen de máximo 5 líneas, finalResult=resultado final completo, eventText="✅ Misión terminada. Resultado final actualizado."`,
    );
  } else {
    lines.push(
      `1. Verificá primero la sesión de ${name} en su URL oficial (${def?.url ?? ""}) y reportá el semáforo honesto (sessionStatus en reportProgress o reportSessionStatus).`,
      `2. Llamá a ${name} de nuevo en su cuenta logueada, con prompt corto y económico en español (equipo comandado por el Mestre, su papel: ${step.role}, orden original${step.role.startsWith("Debate") ? ", y la entrega que debe criticar según las entregas registradas" : ""}). Si falla o no responde, reintentá UNA sola vez; si es límite, sesión caída, captcha o verificación, no insistas: member="${step.member}", stepSort=${step.sort}, stepStatus="bloqueado", stepResult=motivo real, sessionStatus según el caso, y después cerrá igual la síntesis (sort=${synthesis.sort}) con missionStatus="concluida", summary de máximo 5 líneas y finalResult honesto sin su entrega, eventText="✅ Misión terminada. ${name} sigue bloqueado." NUNCA inventes su respuesta.`,
      `3. Si responde: member="${step.member}", stepSort=${step.sort}, stepStatus="entregue", stepResult=respuesta real (fiel, podés resumir), sessionStatus="lista", eventText="${name} entregó en el reintento."`,
      `4. Después rehacé la síntesis incorporando esa entrega: member="mestre", stepSort=${synthesis.sort}, stepStatus="entregue", stepResult=síntesis actualizada, missionStatus="concluida", summary=resumen de máximo 5 líneas, finalResult=resultado final completo y actualizado, eventText="✅ Misión terminada con la entrega de ${name}. Resultado final actualizado."`,
    );
  }
  lines.push(
    SOURCE_VERIFICATION_BLOCK,
    `Si algún reportProgress devuelve ok=false, la misión fue cancelada en el panel: pará de inmediato.`,
    `Nunca expongas contraseñas ni credenciales.`,
  );
  return lines.join("\n");
}

function retryBlockedMessage(
  mission: MissionRow,
  blocked: StepRow[],
  steps: StepRow[],
  owner: string,
  settings: SettingsRow | null = null,
  conversation: ConversationRow | null = null,
): string {
  const synthesis = steps[steps.length - 1]!;
  const memberSteps = blocked.filter((s) => s.sort !== synthesis.sort);
  return [
    `PANEL EQUIPO DE IAs — REINTENTO DE BLOQUEADOS. Misión #${mission.id}.`,
    ``,
    `${owner} pidió reintentar TODOS los pasos bloqueados o con error de esta misión en una sola tarea, y está mirando en vivo. Vos sos el Mestre. Todo en español.`,
    ``,
    `ORDEN ORIGINAL:`,
    mission.orderText,
    conversationMemoryBlock(conversation, settings),
    styleBlock(mission.responseLength, mission.tone),
    attachmentBlock(mission),
    ``,
    `PASOS A REINTENTAR:`,
    ...(memberSteps.length
      ? memberSteps.map((s) =>
          s.member === "mestre"
            ? `- sort=${s.sort}: Mestre (vos mismo, sin cuenta externa) — ${s.role}. Quedó "${s.status}": ${s.result ?? "sin detalle"}. Rehacelo vos y reportalo entregado.`
            : `- sort=${s.sort}: ${memberName(s.member)} (${memberDef(s.member)?.url ?? "sin URL"}) — ${s.role}. Quedó "${s.status}": ${s.result ?? "sin detalle"}${s.taskText ? `. Tarea despachada: ${s.taskText}` : ""}`,
        )
      : [`- Solo la síntesis final (sort=${synthesis.sort}).`]),
    ``,
    `ENTREGAS YA REGISTRADAS:`,
    deliveriesBlock(steps),
    ``,
    ETHICS_BLOCK,
    ``,
    `PROTOCOLO — reportá con reportProgress y missionId=${mission.id}:`,
    `1. Por cada paso externo de la lista, en orden: verificá primero la sesión del miembro en su URL oficial y reportá el semáforo honesto (sessionStatus="lista" | "limite" | "caida" | "desconocida"). Los pasos del Mestre rehacelos vos mismo y reportalos entregados.`,
    `2. Llamalo con prompt corto y económico en español (equipo comandado por el Mestre, su papel, orden original). Si falla o no responde, reintentá UNA sola vez; si es límite, sesión caída, captcha o verificación, no insistas y reportá stepStatus="bloqueado" con el motivo real y su sessionStatus. Si responde, stepStatus="entregue" con su respuesta real. NUNCA inventes respuestas.`,
    `3. Al final rehacé la síntesis con todo lo entregado (declarando honesto quién sigue bloqueado): member="mestre", stepSort=${synthesis.sort}, stepStatus="entregue", stepResult=síntesis, missionStatus="concluida", summary=resumen de máximo 5 líneas, finalResult=resultado final completo y actualizado, eventText="✅ Misión terminada. Resultado final actualizado tras reintentar los bloqueados."`,
    SOURCE_VERIFICATION_BLOCK,
    `Si algún reportProgress devuelve ok=false, la misión fue cancelada en el panel: pará de inmediato.`,
    `Nunca expongas contraseñas ni credenciales.`,
  ].join("\n");
}

function verifySessionsMessage(owner: string, externals: MemberDef[]): string {
  return [
    `PANEL EQUIPO DE IAs — VERIFICACIÓN DE SESIONES.`,
    ``,
    `${owner} tocó "Verificar sesiones" en el panel. Revisá la sesión de cada miembro habilitado en tu navegador y reportá el semáforo honesto de cada uno. Todo en español.`,
    ``,
    `MIEMBROS A VERIFICAR:`,
    ...externals.map((def) => `- ${def.name}: ${def.url}`),
    ``,
    ETHICS_BLOCK,
    ``,
    `CÓMO VERIFICAR:`,
    `- Abrí la URL oficial de cada uno y mirá el estado real. NO mandés mensajes ni prompts: verificar no debe gastar cuota.`,
    `- "lista": cuenta logueada y lista para recibir una tarea.`,
    `- "limite": logueada pero en límite de cuota o con aviso de espera.`,
    `- "caida": sesión cerrada o pidiendo iniciar sesión.`,
    `- "desconocida": no pudiste confirmarlo (página que no carga, captcha, verificación). No adivinés: desconocida es honesto.`,
    `- Reportá CADA miembro llamando la acción reportSessionStatus de esta Space con member, sessionStatus y note breve con lo que viste.`,
    `- Si una sesión está caída, no intentes entrar con credenciales: reportala "caida" y avisale a ${owner} en el chat que pida el login desde el panel para entrar él en la pantalla oficial.`,
    `- Al terminar, confirmale a ${owner} en el chat, en una o dos líneas, cómo quedó cada sesión.`,
  ].join("\n");
}

/**
 * Modo rápido: el Mestre ejecuta los papeles habilitados con inference,
 * debate cruzado si está activo, y síntesis con resumen de 5 líneas.
 * Nunca se atribuye nada a las cuentas reales.
 */
async function rapidoSynthesis(ctx: Ctx, mission: MissionRow, owner: string) {
  const settings = await getSettings(ctx);
  const conversation = await ensureConversation(ctx, mission.conversationId ?? undefined).catch(() => null);
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.steps)
    .where(eq(schema.steps.missionId, mission.id))
    .orderBy(asc(schema.steps.sort));
  const synthesis = rows[rows.length - 1]!;
  const entregas = rows.filter((s) => s.sort > 0 && s.sort !== synthesis.sort);
  const r = await ctx.inference.complete(
    [
      `Sos el Mestre cerrando una misión en modo rápido: vos mismo ejecutaste los papeles de abajo y las cuentas reales de las IAs NO fueron accionadas; nunca atribuyas las entregas a esas cuentas, referite a los papeles. Orden de ${owner}: "${mission.orderText}".`,
      conversationMemoryBlock(conversation, settings),
    styleBlock(mission.responseLength, mission.tone),
      attachmentBlock(mission),
      ``,
      SOURCE_VERIFICATION_BLOCK,
      ``,
      `Entregas de los papeles:`,
      entregas.length
        ? entregas
            .map(
              (s) =>
                `[Papel ${memberName(s.member)} — ${s.role}, ejecutado por el Mestre — ${s.status}]\n${s.result ?? "(sin entrega)"}`,
            )
            .join("\n\n")
        : "(sin papeles externos: resolviste solo)",
      ``,
      `Entregá: resumen de MÁXIMO 5 líneas con lo esencial, y resultadoFinal completo y utilizable integrando lo mejor de cada papel, resolviendo divergencias con decisión clara, con próximos pasos concretos y cerrando con la sección "Verificación de fuentes" (confirmado / dudoso / no comprobado; sin inventar fuentes ni enlaces). Si un papel falló o el adjunto no se pudo ver, decilo honesto. Español directo, sin vueltas.`,
    ].join("\n"),
    {
      schema: z.object({
        resumen: z.string().max(1200),
        resultadoFinal: z.string().max(12000),
      }),
      timeout_secs: 180,
    },
  );
  const summary = capSummary(r.resumen);
  await db
    .update(schema.steps)
    .set({
      status: "entregue",
      result: r.resultadoFinal,
      startedAt: synthesis.startedAt ?? new Date(),
      finishedAt: new Date(),
    })
    .where(eq(schema.steps.id, synthesis.id));
  await db
    .update(schema.missions)
    .set({
      status: "concluida",
      finalResult: r.resultadoFinal,
      summary,
      error: null,
      updatedAt: new Date(),
      finishedAt: new Date(),
    })
    .where(eq(schema.missions.id, mission.id));
  await logEvent(
    ctx,
    mission.id,
    "mestre",
    "fin",
    "✅ Misión terminada. Resultado final y resumen en el panel.",
  );
  ctx.invalidateQueries();
}

/** Ejecuta un papel externo o de debate en modo rápido y devuelve la entrega. */
async function rapidoRoleDelivery(
  ctx: Ctx,
  mission: MissionRow,
  step: StepRow,
  owner: string,
  parent: MissionRow | null,
): Promise<string> {
  const name = memberName(step.member);
  const settings = await getSettings(ctx);
  const conversation = await ensureConversation(ctx, mission.conversationId ?? undefined).catch(() => null);
  let debateContext = "";
  if (step.role.startsWith("Debate")) {
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select()
      .from(schema.steps)
      .where(eq(schema.steps.missionId, mission.id))
      .orderBy(asc(schema.steps.sort));
    const targetName = step.role.split("critica a ")[1] ?? "";
    const target = rows.find(
      (s) =>
        memberName(s.member) === targetName && !s.role.startsWith("Debate"),
    );
    debateContext = target?.result
      ? `\nEntrega que debés criticar (papel ${targetName}, ejecutado por el Mestre):\n${target.result.slice(0, 3000)}\nCriticarla con respeto y concreción: qué está flojo, qué falta y cómo mejorarlo. No reescribas todo.`
      : `\nLa entrega a criticar no está disponible; decilo honesto y aportá qué revisarías.`;
  }
  const r = await ctx.inference.complete(
    [
      `Sos el Mestre ejecutando, en modo rápido, el papel de ${step.role} (papel inspirado en ${name}, pero vos NO sos ${name} y su cuenta real no fue accionada). Orden original de ${owner}: "${mission.orderText}".`,
      parentContextBlock(parent),
      conversationMemoryBlock(conversation, settings),
    styleBlock(mission.responseLength, mission.tone),
      attachmentBlock(mission),
      step.taskText ? `\nTu tarea en este papel: ${step.taskText}.` : "",
      debateContext,
      `\nEntregá directo el resultado concreto, en español, sin introducción ni conclusión genérica y sin presentarte como ${name}. Máximo ~300 palabras; si es código, código utilizable. Si el adjunto es una imagen o archivo que no podés ver, decilo honesto y no inventes su contenido.`,
    ].join("\n"),
    { schema: z.object({ entrega: z.string().max(8000) }), timeout_secs: 180 },
  );
  return r.entrega;
}

async function setStepById(
  ctx: Ctx,
  missionId: number,
  stepId: number,
  patch: Partial<typeof schema.steps.$inferInsert>,
) {
  const db = ctx.db<typeof schema>();
  await db.update(schema.steps).set(patch).where(eq(schema.steps.id, stepId));
  await touchMission(ctx, missionId);
  ctx.invalidateQueries();
}

/** Corre un paso externo/debate en modo rápido, con registro honesto. */
async function runRapidoStep(
  ctx: Ctx,
  mission: MissionRow,
  step: StepRow,
  owner: string,
  parent: MissionRow | null,
): Promise<boolean> {
  const name = memberName(step.member);
  await setStepById(ctx, mission.id, step.id, {
    status: "trabalhando",
    startedAt: new Date(),
    finishedAt: null,
  });
  await logEvent(
    ctx,
    mission.id,
    step.member,
    "status",
    step.role.startsWith("Debate")
      ? `Debate (ejecutado por el Mestre): ${step.role.replace("Debate: ", "")}.`
      : `Papel ${name} (ejecutado por el Mestre) recibió la tarea${step.taskText ? `: ${step.taskText}` : "."}`,
  );
  ctx.invalidateQueries();
  try {
    const entrega = await rapidoRoleDelivery(ctx, mission, step, owner, parent);
    await setStepById(ctx, mission.id, step.id, {
      status: "entregue",
      result: entrega,
      finishedAt: new Date(),
    });
    await logEvent(
      ctx,
      mission.id,
      step.member,
      "entrega",
      step.role.startsWith("Debate")
        ? `Debate de ${name} entregado por el Mestre.`
        : `Papel ${name} entregado por el Mestre.`,
    );
    ctx.invalidateQueries();
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "falla desconocida";
    await setStepById(ctx, mission.id, step.id, {
      status: "erro",
      result: msg,
      finishedAt: new Date(),
    });
    await logEvent(ctx, mission.id, step.member, "erro", `Papel ${name} falló: ${msg}`);
    ctx.invalidateQueries();
    return false;
  }
}

async function runRapido(
  ctx: Ctx,
  mission: MissionRow,
  owner: string,
  parent: MissionRow | null,
) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.steps)
    .where(eq(schema.steps.missionId, mission.id))
    .orderBy(asc(schema.steps.sort));
  const plan = rows[0]!;
  const synthesis = rows[rows.length - 1]!;
  const externals = rows.filter(
    (s) => s.sort > 0 && s.sort !== synthesis.sort && !s.role.startsWith("Debate"),
  );
  const debateSteps = rows.filter((s) => s.role.startsWith("Debate"));

  await logEvent(
    ctx,
    mission.id,
    "mestre",
    "info",
    "Modo rápido: el Mestre ejecuta los papeles directo, sin las cuentas externas.",
  );
  await setStepById(ctx, mission.id, plan.id, {
    status: "trabalhando",
    startedAt: new Date(),
  });
  await logEvent(ctx, mission.id, "mestre", "status", "El Mestre asumió la misión y está armando el plan.");

  const settings = await getSettings(ctx);
  const conversation = await ensureConversation(ctx, mission.conversationId ?? undefined).catch(() => null);
  const planResult = await ctx.inference.complete(
    [
      `Sos el Mestre comandando un equipo. Orden de ${owner}: "${mission.orderText}".`,
      parentContextBlock(parent),
      conversationMemoryBlock(conversation, settings),
    styleBlock(mission.responseLength, mission.tone),
      attachmentBlock(mission),
      ``,
      `Armá un plan corto y directo (máximo 5 líneas). Vos decidís el rol concreto de cada IA según la orden y su fortaleza (el dueño no configura roles): definí rol y tarea concreta de cada papel habilitado, empezando cada tarea con "Rol: ..." :`,
      ...(externals.length
        ? externals.map(
            (s) => `- member="${s.member}" (${memberName(s.member)}): ${s.role}`,
          )
        : [`- Sin papeles externos: resolvés solo.`]),
      `Devolvé tareas con el member exacto de cada papel. Español directo, sin vueltas.`,
    ].join("\n"),
    {
      schema: z.object({
        plano: z.string().max(2000),
        tareas: z
          .array(
            z.object({
              member: z.string().max(30),
              tarea: z.string().max(800),
            }),
          )
          .max(9),
      }),
      timeout_secs: 120,
    },
  );
  await setStepById(ctx, mission.id, plan.id, {
    status: "entregue",
    result: planResult.plano,
    finishedAt: new Date(),
  });
  await logEvent(ctx, mission.id, "mestre", "status", "Plan cerrado. Despachando al equipo.");

  const tareaByMember = new Map(
    planResult.tareas.map((t) => [t.member, t.tarea]),
  );
  await Promise.all(
    externals.map(async (step) => {
      const tarea = tareaByMember.get(step.member);
      const withTask: StepRow = tarea ? { ...step, taskText: tarea } : step;
      if (tarea) {
        await setStepById(ctx, mission.id, step.id, { taskText: tarea });
      }
      await runRapidoStep(ctx, mission, withTask, owner, parent);
    }),
  );

  if (debateSteps.length) {
    await logEvent(ctx, mission.id, "mestre", "status", "Debate cruzado: cada papel critica a otro.");
    await Promise.all(
      debateSteps.map((step) => runRapidoStep(ctx, mission, step, owner, parent)),
    );
  }

  await setStepById(ctx, mission.id, synthesis.id, {
    status: "trabalhando",
    startedAt: new Date(),
  });
  await logEvent(ctx, mission.id, "mestre", "status", "El Mestre cruza las entregas y cierra el resultado.");
  await rapidoSynthesis(ctx, mission, owner);
}

interface LaunchArgs {
  text: string;
  mode: "equipe" | "rapido";
  parentMissionId?: number;
  debate: boolean;
  excludeMemberIds: MemberId[];
  scheduledId?: number;
  conversationId?: number;
  responseLength?: ResponseLength;
  tone?: Tone;
  attachment?: {
    name: string;
    type: string;
    size?: number;
    dataUrl?: string;
    text?: string;
  };
}

/** Lanza una misión (manual o programada) con el equipo habilitado. */
async function launchOrder(ctx: Ctx, args: LaunchArgs) {
  const db = ctx.db<typeof schema>();
  if (args.attachment?.dataUrl && !args.attachment.dataUrl.startsWith("data:")) {
    throw new Error("El adjunto no llegó como archivo válido (dataUrl). Probá adjuntarlo de nuevo.");
  }
  const all = await db.select().from(schema.missions);
  const active = all.find(
    (m) => m.status === "executando" || m.status === "aguardando",
  );
  if (active) {
    throw new Error(
      `Ya hay una misión en ejecución (#${active.id}). Esperá a que cierre o cancelala antes de mandar otra orden.`,
    );
  }
  const parent = args.parentMissionId
    ? (all.find((m) => m.id === args.parentMissionId) ?? null)
    : null;
  if (args.parentMissionId && !parent) {
    throw new Error(`La misión #${args.parentMissionId} no existe para continuarla.`);
  }
  const settings = await getSettings(ctx);
  const conversation = await ensureConversation(ctx, args.conversationId ?? parent?.conversationId ?? undefined);
  const owner = ownerLabel(settings);
  const externals = enabledExternals(settings, args.excludeMemberIds);
  const { defs, debateSkipped } = buildStepDefs(externals, args.debate);
  const now = new Date();
  const [mission] = await db
    .insert(schema.missions)
    .values({
      conversationId: conversation.id,
      responseLength: args.responseLength ?? "normal",
      tone: args.tone ?? "simple",
      scheduledId: args.scheduledId ?? null,
      parentId: parent?.id ?? null,
      orderText: args.text,
      mode: args.mode,
      status: "executando",
      debate: args.debate ? 1 : 0,
      attachmentName: args.attachment?.name ?? null,
      attachmentType: args.attachment?.type || null,
      attachmentData: args.attachment?.dataUrl ?? null,
      attachmentText: args.attachment?.text
        ? args.attachment.text.slice(0, ATTACHMENT_TEXT_STORE_MAX)
        : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!mission) throw new Error("No pude crear la misión.");
  for (const def of defs) {
    await db.insert(schema.steps).values({
      missionId: mission.id,
      member: def.member,
      role: def.role,
      taskText: def.taskText ?? null,
      status: "aguardando",
      sort: def.sort,
    });
  }
  await logEvent(
    ctx,
    mission.id,
    null,
    "ordem",
    parent
      ? `Continuación de la misión #${parent.id} recibida: ${args.text}`
      : `Orden recibida: ${args.text}`,
  );
  if (args.attachment) {
    await logEvent(
      ctx,
      mission.id,
      null,
      "info",
      args.attachment.text
        ? `Adjunto recibido: ${args.attachment.name} (texto incluido en la orden).`
        : `Adjunto recibido: ${args.attachment.name} (guardado en el panel; si una IA no puede verlo, se dirá honesto y no se inventará su contenido).`,
    );
  }
  if (debateSkipped) {
    await logEvent(
      ctx,
      mission.id,
      "mestre",
      "info",
      "Debate pedido, pero hay menos de dos miembros externos habilitados: se omite el debate cruzado en esta misión.",
    );
  }
  await logEvent(ctx, mission.id, "mestre", "status", "Mestre conectado. Recibiendo la orden...");
  ctx.invalidateQueries();

  if (args.mode === "rapido") {
    try {
      await runRapido(ctx, mission, owner, parent);
      return {
        missionId: mission.id,
        status: "concluida",
        message: "✅ Misión terminada en modo rápido.",
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "falla desconocida";
      await db
        .update(schema.missions)
        .set({ status: "erro", error: msg, updatedAt: new Date(), finishedAt: new Date() })
        .where(eq(schema.missions.id, mission.id));
      await logEvent(ctx, mission.id, "mestre", "erro", `Ejecución interrumpida: ${msg}`);
      ctx.invalidateQueries();
      return { missionId: mission.id, status: "erro", message: msg };
    }
  }

  const spawned = await ctx.agent.spawnTask(
    agentMessage(mission, owner, parent, defs, externals, settings, conversation),
    {
      expectsAction: "reportProgress",
      dedupeKey: `painel-missao-${mission.id}`,
    },
  );
  if (!spawned.ok) {
    await db
      .update(schema.missions)
      .set({
        status: "erro",
        error: spawned.error,
        updatedAt: new Date(),
        finishedAt: new Date(),
      })
      .where(eq(schema.missions.id, mission.id));
    await logEvent(
      ctx,
      mission.id,
      "mestre",
      "erro",
      `No pude despertar al Mestre: ${spawned.error}. Probá de nuevo o usá el modo rápido.`,
    );
    ctx.invalidateQueries();
    return { missionId: mission.id, status: "erro", message: spawned.error };
  }
  await db
    .update(schema.missions)
    .set({ taskId: spawned.taskId, updatedAt: new Date() })
    .where(eq(schema.missions.id, mission.id));
  await logEvent(
    ctx,
    mission.id,
    "mestre",
    "status",
    externals.length
      ? `El Mestre despertó y asumió el comando del equipo (${externals.map((d) => d.name).join(", ")}).`
      : "El Mestre despertó; no hay miembros externos habilitados, ejecuta solo.",
  );
  ctx.invalidateQueries();
  return {
    missionId: mission.id,
    status: "executando",
    message: "Orden entregada. El Mestre está comandando al equipo.",
  };
}

/**
 * Lanza las programaciones vencidas si no hay misión activa y no se pasó
 * el tope diario. Se revisa al abrir/actualizar el panel (getState) y con
 * la acción runDueSchedules: sin servidor propio no hay reloj de fondo,
 * así que una programación corre en la primera revisión tras su hora.
 */
async function runDueSchedules(ctx: Ctx): Promise<{ launched: number; note: string }> {
  const db = ctx.db<typeof schema>();
  const settings = await getSettings(ctx);
  const limit = settings?.scheduleDailyLimit ?? 3;
  const now = new Date();
  const schedules = await db
    .select()
    .from(schema.scheduledMissions)
    .orderBy(asc(schema.scheduledMissions.nextRunAt));
  const due = schedules.filter((sc) => sc.enabled === 1 && sc.nextRunAt <= now);
  if (!due.length) return { launched: 0, note: "No hay misiones programadas vencidas." };
  const all = await db.select().from(schema.missions);
  if (all.some((m) => m.status === "executando" || m.status === "aguardando")) {
    return { launched: 0, note: "Hay una misión trabajando: las programadas esperan a que cierre." };
  }
  const today = dayKey(now);
  const launchedToday = all.filter(
    (m) => m.scheduledId != null && dayKey(m.createdAt) === today,
  ).length;
  if (launchedToday >= limit) {
    const note = `Tope diario alcanzado (${limit} programadas hoy): quedan en espera para mañana o subí el tope en Programadas.`;
    for (const sc of due) {
      await db
        .update(schema.scheduledMissions)
        .set({ lastNote: note, updatedAt: now })
        .where(eq(schema.scheduledMissions.id, sc.id));
    }
    ctx.invalidateQueries();
    return { launched: 0, note };
  }
  const sc = due[0]!;
  try {
    const r = await launchOrder(ctx, {
      text: sc.orderText,
      mode: sc.mode,
      debate: sc.debate === 1,
      excludeMemberIds: [],
      scheduledId: sc.id,
      conversationId: sc.conversationId ?? undefined,
      responseLength: sc.responseLength,
      tone: sc.tone,
    });
    const next =
      sc.frequency === "diaria"
        ? new Date(sc.nextRunAt.getTime() + 24 * 60 * 60 * 1000)
        : sc.nextRunAt;
    // Si quedó muy atrasada, la diaria salta a mañana a la misma hora aprox.
    const nextRunAt =
      sc.frequency === "diaria" && next <= now
        ? new Date(now.getTime() + 24 * 60 * 60 * 1000)
        : next;
    await db
      .update(schema.scheduledMissions)
      .set({
        lastRunAt: now,
        lastMissionId: r.missionId,
        lastNote: `Lanzada como misión #${r.missionId}.`,
        nextRunAt,
        enabled: sc.frequency === "diaria" ? 1 : 0,
        updatedAt: now,
      })
      .where(eq(schema.scheduledMissions.id, sc.id));
    await logEvent(ctx, r.missionId, null, "info", `Misión lanzada por la programación #${sc.id} (${sc.frequency === "diaria" ? "diaria" : "una vez"}).`);
    ctx.invalidateQueries();
    return { launched: 1, note: `Programación #${sc.id} lanzada como misión #${r.missionId}.` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "falla desconocida";
    await db
      .update(schema.scheduledMissions)
      .set({ lastNote: `No se pudo lanzar: ${msg}`, updatedAt: now })
      .where(eq(schema.scheduledMissions.id, sc.id));
    ctx.invalidateQueries();
    return { launched: 0, note: msg };
  }
}

export const Actions = {
  getState: defineAction({
    description:
      "Returns the panel state: selected or latest mission with steps and the full live event log, searchable/filterable mission history, configurable team members with honest session semaphore, today's panel usage counter and scoreboard, owner settings and panel version.",
    request: z.object({
      missionId: z.number().int().positive().optional(),
      conversationId: z.number().int().positive().optional(),
      favoritesOnly: z.boolean().default(false),
      search: z.string().max(200).optional(),
      statusFilter: z.string().max(30).optional(),
      memberFilter: z.string().max(30).optional(),
      historyLimit: z.number().int().min(1).max(1000).default(30),
    }),
    response: z.object({
      mission: missionOut.nullable(),
      conversations: z.array(conversationOut),
      activeConversationId: z.number(),
      steps: z.array(stepOut),
      events: z.array(eventOut),
      history: z.array(missionOut),
      historyTotal: z.number(),
      members: z.array(memberOut),
      scoreboard: z.array(memberOut),
      settings: settingsOut,
      schedules: z.array(scheduleOut),
      scheduledToday: z.number(),
      version: z.string(),
      activeMissionId: z.number().nullable(),
      serverTime: z.string(),
    }),
    async handler(ctx, args) {
      // Revisión de programadas vencidas al abrir/actualizar el panel.
      await runDueSchedules(ctx).catch(() => undefined);
      const db = ctx.db<typeof schema>();
      const activeConversation = await ensureConversation(ctx, args.conversationId);
      const conversationRows = await db.select().from(schema.conversations).orderBy(asc(schema.conversations.id));
      const all = await db
        .select()
        .from(schema.missions)
        .orderBy(desc(schema.missions.id));
      const inConversation = all.filter((m) => (m.conversationId ?? 1) === activeConversation.id);
      const active =
        all.find((m) => m.status === "executando" || m.status === "aguardando") ?? null;
      let mission =
        (args.missionId ? all.find((m) => m.id === args.missionId) : undefined) ??
        (active && (active.conversationId ?? 1) === activeConversation.id ? active : undefined) ??
        inConversation[0] ??
        null;
      if (mission) mission = await reconcile(ctx, mission);

      const steps = mission
        ? await db
            .select()
            .from(schema.steps)
            .where(eq(schema.steps.missionId, mission.id))
            .orderBy(asc(schema.steps.sort))
        : [];
      // Registro completo, sin tope: nada se pierde tras N eventos.
      const events = mission
        ? await db
            .select()
            .from(schema.events)
            .where(eq(schema.events.missionId, mission.id))
            .orderBy(asc(schema.events.id))
        : [];

      const allSteps = await db.select().from(schema.steps);
      const term = (args.search ?? "").trim().toLowerCase();
      const statusFilter = (args.statusFilter ?? "").trim().toLowerCase();
      const memberFilter = (args.memberFilter ?? "").trim().toLowerCase();
      const knownStatuses = ["aguardando", "executando", "concluida", "erro", "cancelada"];
      const missionsByMember = new Set(
        memberFilter && memberDef(memberFilter)
          ? allSteps.filter((s) => s.member === memberFilter).map((s) => s.missionId)
          : [],
      );
      const filtered = inConversation.filter((m) => {
        if (args.favoritesOnly && m.favorite !== 1) return false;
        if (term) {
          const haystack = [
            m.orderText,
            m.finalResult ?? "",
            m.summary ?? "",
            m.attachmentName ?? "",
          ]
            .join("\n")
            .toLowerCase();
          if (!haystack.includes(term) && String(m.id) !== term.replace(/^#/, "")) {
            return false;
          }
        }
        if (knownStatuses.includes(statusFilter) && m.status !== statusFilter) {
          return false;
        }
        if (memberFilter && memberDef(memberFilter) && !missionsByMember.has(m.id)) {
          return false;
        }
        return true;
      });

      const settings = await getSettings(ctx);
      const members = buildMembers(settings, all, allSteps);
      const schedules = (await db
        .select()
        .from(schema.scheduledMissions)
        .orderBy(asc(schema.scheduledMissions.nextRunAt)))
        .filter((sc) => (sc.conversationId ?? 1) === activeConversation.id);
      const todayKey = dayKey(new Date());
      const scheduledToday = all.filter(
        (m) => m.scheduledId != null && dayKey(m.createdAt) === todayKey,
      ).length;

      return {
        mission: mission ? toMissionOut(mission) : null,
        conversations: conversationRows.map((c) => ({ id: c.id, title: c.title, memory: c.memory, missionCount: all.filter((m) => (m.conversationId ?? 1) === c.id).length, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() })),
        activeConversationId: activeConversation.id,
        steps: steps.map((s) => ({
          id: s.id,
          member: s.member,
          role: s.role,
          taskText: s.taskText,
          status: s.status,
          result: s.result,
          sort: s.sort,
          startedAt: s.startedAt ? s.startedAt.toISOString() : null,
          finishedAt: s.finishedAt ? s.finishedAt.toISOString() : null,
        })),
        events: events.map((e) => ({
          id: e.id,
          member: e.member,
          kind: e.kind,
          text: e.text,
          createdAt: e.createdAt.toISOString(),
        })),
        history: filtered
          .slice(0, args.historyLimit)
          .map((m) => toMissionOut(m, false)),
        historyTotal: filtered.length,
        members,
        scoreboard: members,
        settings: toSettingsOut(settings),
        schedules: schedules.map(toScheduleOut),
        scheduledToday,
        version: APP_VERSION,
        activeMissionId:
          active && (active.status === "executando" || active.status === "aguardando")
            ? active.id
            : null,
        serverTime: new Date().toISOString(),
      };
    },
  }),

  updateSettings: defineAction({
    description:
      "Saves panel settings: owner display name, onboarding, user-confirmed logins for ChatGPT/Gemini/DeepSeek, and per-member team configuration (enabled and honest session semaphore) stored in settings.members_json.",
    request: z.object({
      ownerName: z.string().trim().max(60).optional(),
      onboarded: z.boolean().optional(),
      chatgptReady: z.boolean().optional(),
      geminiReady: z.boolean().optional(),
      deepseekReady: z.boolean().optional(),
      projectMemory: z.string().max(4000).nullable().optional(),
      theme: z.enum(["oscuro", "claro"]).optional(),
      scheduleDailyLimit: z.number().int().min(1).max(20).optional(),
      memberUpdates: z
        .array(
          z.object({
            id: memberEnum,
            enabled: z.boolean().optional(),
            sessionStatus: sessionStatusEnum.optional(),
            sessionNote: z.string().max(300).nullable().optional(),
          }),
        )
        .max(10)
        .optional(),
    }),
    response: z.object({
      settings: settingsOut,
      members: z.array(memberOut),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const current = await getSettings(ctx);
      const config = parseConfig(current);

      const applyReady = (id: ExternalId, ready: boolean | undefined) => {
        if (ready === undefined) return;
        config[id] = {
          ...config[id],
          sessionStatus: ready ? "lista" : "desconocida",
          sessionNote: ready
            ? "Confirmada por el dueño en el panel; falta verificación en el navegador."
            : null,
          lastCheckedAt: ready ? config[id].lastCheckedAt : null,
        };
      };
      applyReady("chatgpt", args.chatgptReady);
      applyReady("gemini", args.geminiReady);
      applyReady("deepseek", args.deepseekReady);

      for (const update of args.memberUpdates ?? []) {
        if (update.id === "mestre") continue;
        const base = config[update.id];
        config[update.id] = {
          enabled: update.enabled ?? base.enabled,
          sessionStatus: update.sessionStatus ?? base.sessionStatus,
          sessionNote:
            update.sessionNote !== undefined ? update.sessionNote : base.sessionNote,
          lastCheckedAt:
            update.sessionStatus !== undefined
              ? new Date().toISOString()
              : base.lastCheckedAt,
        };
      }
      config.mestre = { ...config.mestre, enabled: true, sessionStatus: "lista" };

      const values = {
        id: 1,
        ownerName:
          args.ownerName !== undefined
            ? args.ownerName || null
            : (current?.ownerName ?? null),
        chatgptReady: config.chatgpt.sessionStatus === "lista" ? 1 : 0,
        geminiReady: config.gemini.sessionStatus === "lista" ? 1 : 0,
        deepseekReady: config.deepseek.sessionStatus === "lista" ? 1 : 0,
        membersJson: JSON.stringify(config),
        projectMemory:
          args.projectMemory !== undefined
            ? args.projectMemory?.trim() || null
            : (current?.projectMemory ?? null),
        theme: args.theme ?? current?.theme ?? "oscuro",
        scheduleDailyLimit:
          args.scheduleDailyLimit ?? current?.scheduleDailyLimit ?? 3,
        onboardedAt:
          args.onboarded === true
            ? (current?.onboardedAt ?? new Date())
            : args.onboarded === false
              ? null
              : (current?.onboardedAt ?? null),
        updatedAt: new Date(),
      };
      if (current) {
        await db.update(schema.settings).set(values).where(eq(schema.settings.id, 1));
      } else {
        await db.insert(schema.settings).values(values);
      }
      ctx.invalidateQueries();
      return {
        settings: toSettingsOut(await getSettings(ctx)),
        members: await loadMembers(ctx),
      };
    },
  }),


  sendOrder: defineAction({
    description:
      "Sends a new order to the configurable team: mode equipe spawns the real Mestre agent commanding the enabled external accounts (with session verification, one automatic retry, optional cross debate and an attachment); mode rapido runs the enabled roles directly and returns the finished mission. parentMissionId makes it a follow-up/continuation of an earlier mission.",
    request: z.object({
      text: z.string().trim().min(1).max(4000),
      mode: z.enum(["equipe", "rapido"]).default("equipe"),
      parentMissionId: z.number().int().positive().optional(),
      conversationId: z.number().int().positive().optional(),
      responseLength: responseLengthEnum.default("normal"),
      tone: toneEnum.default("simple"),
      debate: z.boolean().default(false),
      excludeMemberIds: z.array(memberEnum).max(10).default([]),
      attachment: z
        .object({
          name: z.string().trim().min(1).max(200),
          type: z.string().trim().max(120).default(""),
          size: z.number().int().min(0).max(20000000).optional(),
          dataUrl: z.string().max(ATTACHMENT_DATA_MAX).optional(),
          text: z.string().max(60000).optional(),
        })
        .optional(),
    }),
    response: z.object({
      missionId: z.number(),
      status: z.string(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      return launchOrder(ctx, args);
    },
  }),
  retryStep: defineAction({
    description:
      "Retries one blocked or failed step of a mission (any sort, no fixed maximum): equipe mode wakes the Mestre to call that member again and redo the synthesis; rapido mode re-runs that role directly.",
    request: z.object({
      missionId: z.number().int().positive(),
      stepSort: z.number().int().min(0),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) throw new Error(`La misión ${args.missionId} no existe.`);
      if (mission.status === "cancelada") {
        throw new Error(
          "Una misión cancelada no se retoma. Mandá una orden nueva o una continuación de ella.",
        );
      }
      const all = await db.select().from(schema.missions);
      const otherActive = all.find(
        (m) =>
          m.id !== mission.id &&
          (m.status === "executando" || m.status === "aguardando"),
      );
      if (otherActive) {
        throw new Error(
          `Ya hay una misión en ejecución (#${otherActive.id}). Esperá a que cierre para reintentar esta.`,
        );
      }
      if (mission.status === "executando" || mission.status === "aguardando") {
        throw new Error("Esta misión todavía está en ejecución. Esperá a que cierre para reintentar.");
      }
      const rows = await db
        .select()
        .from(schema.steps)
        .where(eq(schema.steps.missionId, mission.id))
        .orderBy(asc(schema.steps.sort));
      const step = rows.find((s) => s.sort === args.stepSort);
      if (!step) throw new Error("Paso no encontrado en esta misión.");
      if (step.status !== "bloqueado" && step.status !== "erro") {
        throw new Error(
          `Solo se puede reintentar un paso bloqueado o con error; este está "${step.status}".`,
        );
      }
      const owner = ownerLabel(await getSettings(ctx));
      const name = memberName(step.member);
      const synthesis = rows[rows.length - 1]!;
      const parent = mission.parentId
        ? (all.find((m) => m.id === mission.parentId) ?? null)
        : null;

      await db
        .update(schema.steps)
        .set({ status: "trabalhando", startedAt: new Date(), finishedAt: null })
        .where(eq(schema.steps.id, step.id));
      await db
        .update(schema.missions)
        .set({ status: "executando", error: null, finishedAt: null, updatedAt: new Date() })
        .where(eq(schema.missions.id, mission.id));
      await logEvent(
        ctx,
        mission.id,
        step.member,
        "status",
        `Reintento pedido: llamando a ${name} de nuevo (${step.role}).`,
      );
      ctx.invalidateQueries();

      if (mission.mode === "rapido") {
        try {
          if (step.member !== "mestre") {
            const ok = await runRapidoStep(ctx, mission, step, owner, parent);
            if (!ok) {
              const [fresh] = await db
                .select()
                .from(schema.steps)
                .where(eq(schema.steps.id, step.id));
              throw new Error(fresh?.result ?? "El reintento falló.");
            }
            await setStepById(ctx, mission.id, synthesis.id, {
              status: "trabalhando",
              startedAt: new Date(),
              finishedAt: null,
            });
            await logEvent(ctx, mission.id, "mestre", "status", "El Mestre rehace la síntesis con la nueva entrega.");
            ctx.invalidateQueries();
          } else if (step.sort !== synthesis.sort) {
            await setStepById(ctx, mission.id, step.id, {
              status: "entregue",
              result: step.result ?? "Paso del Mestre rehecho en el reintento.",
              finishedAt: new Date(),
            });
          }
          await rapidoSynthesis(ctx, mission, owner);
          return { ok: true, message: `✅ Reintento de ${name} terminado en modo rápido.` };
        } catch (e) {
          const msg = e instanceof Error ? e.message : "falla desconocida";
          await db
            .update(schema.steps)
            .set({ status: "erro", result: msg, finishedAt: new Date() })
            .where(eq(schema.steps.id, step.id));
          await db
            .update(schema.missions)
            .set({ status: "erro", error: msg, updatedAt: new Date(), finishedAt: new Date() })
            .where(eq(schema.missions.id, mission.id));
          await logEvent(ctx, mission.id, step.member, "erro", `El reintento de ${name} falló: ${msg}`);
          ctx.invalidateQueries();
          return { ok: false, message: msg };
        }
      }

      const spawned = await ctx.agent.spawnTask(retryMessage(mission, step, rows, owner, await getSettings(ctx), await ensureConversation(ctx, mission.conversationId ?? undefined).catch(() => null)), {
        expectsAction: "reportProgress",
        dedupeKey: `painel-missao-${mission.id}-retry-${step.sort}-${Date.now()}`,
      });
      if (!spawned.ok) {
        await db
          .update(schema.steps)
          .set({ status: "erro", result: spawned.error, finishedAt: new Date() })
          .where(eq(schema.steps.id, step.id));
        await db
          .update(schema.missions)
          .set({ status: "erro", error: spawned.error, updatedAt: new Date(), finishedAt: new Date() })
          .where(eq(schema.missions.id, mission.id));
        await logEvent(
          ctx,
          mission.id,
          "mestre",
          "erro",
          `No pude despertar al Mestre para el reintento: ${spawned.error}.`,
        );
        ctx.invalidateQueries();
        return { ok: false, message: spawned.error };
      }
      await db
        .update(schema.missions)
        .set({ taskId: spawned.taskId, updatedAt: new Date() })
        .where(eq(schema.missions.id, mission.id));
      ctx.invalidateQueries();
      return { ok: true, message: `El Mestre está llamando a ${name} de nuevo.` };
    },
  }),

  retryBlocked: defineAction({
    description:
      "Retries every blocked or failed step of a mission in a single task, then redoes the synthesis with a 5-line summary. Rapido mode re-runs the roles directly.",
    request: z.object({ missionId: z.number().int().positive() }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      retried: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) throw new Error(`La misión ${args.missionId} no existe.`);
      if (mission.status === "cancelada") {
        throw new Error(
          "Una misión cancelada no se retoma. Mandá una orden nueva o una continuación de ella.",
        );
      }
      const all = await db.select().from(schema.missions);
      const otherActive = all.find(
        (m) =>
          m.id !== mission.id &&
          (m.status === "executando" || m.status === "aguardando"),
      );
      if (otherActive) {
        throw new Error(
          `Ya hay una misión en ejecución (#${otherActive.id}). Esperá a que cierre para reintentar esta.`,
        );
      }
      if (mission.status === "executando" || mission.status === "aguardando") {
        throw new Error("Esta misión todavía está en ejecución. Esperá a que cierre para reintentar.");
      }
      const rows = await db
        .select()
        .from(schema.steps)
        .where(eq(schema.steps.missionId, mission.id))
        .orderBy(asc(schema.steps.sort));
      const synthesis = rows[rows.length - 1]!;
      const blocked = rows.filter(
        (s) => s.status === "bloqueado" || s.status === "erro",
      );
      if (!blocked.length) {
        return {
          ok: false,
          message: "No hay pasos bloqueados ni con error para reintentar en esta misión.",
          retried: 0,
        };
      }
      const owner = ownerLabel(await getSettings(ctx));
      const parent = mission.parentId
        ? (all.find((m) => m.id === mission.parentId) ?? null)
        : null;
      const memberSteps = blocked.filter((s) => s.sort !== synthesis.sort);

      for (const step of blocked) {
        await db
          .update(schema.steps)
          .set({ status: "trabalhando", startedAt: new Date(), finishedAt: null })
          .where(eq(schema.steps.id, step.id));
      }
      await db
        .update(schema.missions)
        .set({ status: "executando", error: null, finishedAt: null, updatedAt: new Date() })
        .where(eq(schema.missions.id, mission.id));
      await logEvent(
        ctx,
        mission.id,
        "mestre",
        "status",
        `Reintento de bloqueados pedido: ${blocked.length} paso(s) en una sola tarea (${blocked.map((s) => `${memberName(s.member)} · ${s.role}`).join("; ")}).`,
      );
      ctx.invalidateQueries();

      if (mission.mode === "rapido") {
        try {
          for (const step of memberSteps) {
            if (step.member === "mestre") {
              await setStepById(ctx, mission.id, step.id, {
                status: "entregue",
                result: step.result ?? "Paso del Mestre rehecho en el reintento.",
                finishedAt: new Date(),
              });
            } else {
              await runRapidoStep(ctx, mission, step, owner, parent);
            }
          }
          await setStepById(ctx, mission.id, synthesis.id, {
            status: "trabalhando",
            startedAt: new Date(),
            finishedAt: null,
          });
          await logEvent(ctx, mission.id, "mestre", "status", "El Mestre rehace la síntesis tras reintentar los bloqueados.");
          ctx.invalidateQueries();
          await rapidoSynthesis(ctx, mission, owner);
          return {
            ok: true,
            message: `✅ Reintentados ${blocked.length} paso(s) en modo rápido y síntesis rehecha.`,
            retried: blocked.length,
          };
        } catch (e) {
          const msg = e instanceof Error ? e.message : "falla desconocida";
          await db
            .update(schema.missions)
            .set({ status: "erro", error: msg, updatedAt: new Date(), finishedAt: new Date() })
            .where(eq(schema.missions.id, mission.id));
          await logEvent(ctx, mission.id, "mestre", "erro", `El reintento de bloqueados falló: ${msg}`);
          ctx.invalidateQueries();
          return { ok: false, message: msg, retried: blocked.length };
        }
      }

      const spawned = await ctx.agent.spawnTask(
        retryBlockedMessage(mission, blocked, rows, owner, await getSettings(ctx), await ensureConversation(ctx, mission.conversationId ?? undefined).catch(() => null)),
        {
          expectsAction: "reportProgress",
          dedupeKey: `painel-missao-${mission.id}-retry-blocked-${Date.now()}`,
        },
      );
      if (!spawned.ok) {
        for (const step of blocked) {
          await db
            .update(schema.steps)
            .set({ status: "erro", result: spawned.error, finishedAt: new Date() })
            .where(eq(schema.steps.id, step.id));
        }
        await db
          .update(schema.missions)
          .set({ status: "erro", error: spawned.error, updatedAt: new Date(), finishedAt: new Date() })
          .where(eq(schema.missions.id, mission.id));
        await logEvent(
          ctx,
          mission.id,
          "mestre",
          "erro",
          `No pude despertar al Mestre para reintentar los bloqueados: ${spawned.error}.`,
        );
        ctx.invalidateQueries();
        return { ok: false, message: spawned.error, retried: blocked.length };
      }
      await db
        .update(schema.missions)
        .set({ taskId: spawned.taskId, updatedAt: new Date() })
        .where(eq(schema.missions.id, mission.id));
      ctx.invalidateQueries();
      return {
        ok: true,
        message: `El Mestre está reintentando ${blocked.length} paso(s) bloqueado(s) en una sola tarea.`,
        retried: blocked.length,
      };
    },
  }),

  verifySessions: defineAction({
    description:
      "Spawns the Mestre agent to check the real session of every enabled external member on its official site (without sending prompts or spending quota) and report each one back through reportSessionStatus.",
    request: z.object({}),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      checking: z.number(),
    }),
    async handler(ctx) {
      const settings = await getSettings(ctx);
      const owner = ownerLabel(settings);
      const externals = enabledExternals(settings);
      if (!externals.length) {
        return {
          ok: false,
          message: "No hay miembros externos habilitados para verificar. Habilitá al menos uno en el equipo.",
          checking: 0,
        };
      }
      // Semáforo honesto mientras se verifica: desconocida, sin tocar la
      // hora de la última verificación real.
      const config = parseConfig(settings);
      for (const def of externals) {
        config[def.id] = {
          ...config[def.id],
          sessionStatus: "desconocida",
          sessionNote: "Verificación en curso en el navegador del Mestre...",
        };
      }
      await saveConfig(ctx, settings, config);
      ctx.invalidateQueries();

      const spawned = await ctx.agent.spawnTask(
        verifySessionsMessage(owner, externals),
        {
          expectsAction: "reportSessionStatus",
          dedupeKey: `painel-verificar-sesiones-${Date.now()}`,
        },
      );
      if (!spawned.ok) {
        const fresh = await getSettings(ctx);
        const failed = parseConfig(fresh);
        for (const def of externals) {
          failed[def.id] = {
            ...failed[def.id],
            sessionStatus: "desconocida",
            sessionNote: `No se pudo verificar: ${spawned.error}`,
          };
        }
        await saveConfig(ctx, fresh, failed);
        ctx.invalidateQueries();
        return {
          ok: false,
          message: `No pude despertar al Mestre para verificar sesiones: ${spawned.error}`,
          checking: 0,
        };
      }
      return {
        ok: true,
        message: `El Mestre está verificando las sesiones de ${externals.map((d) => d.name).join(", ")} sin gastar cuota. El semáforo se actualiza al reportar cada una.`,
        checking: externals.length,
      };
    },
  }),

  reportSessionStatus: defineAction({
    description:
      "Callback the Mestre agent calls after checking a member session on its official site: updates the honest semaphore (desconocida, lista, limite or caida) with a note and check time.",
    request: z.object({
      member: externalEnum,
      sessionStatus: sessionStatusEnum,
      note: z.string().trim().max(300).optional(),
    }),
    response: z.object({
      ok: z.boolean(),
      member: z.string(),
      sessionStatus: sessionStatusEnum,
      message: z.string(),
    }),
    async handler(ctx, args) {
      await updateMemberSession(
        ctx,
        args.member,
        args.sessionStatus,
        args.note ?? null,
        true,
      );
      const labels: Record<SessionStatus, string> = {
        desconocida: "sin confirmar",
        lista: "lista",
        limite: "en límite de cuota",
        caida: "con la sesión caída",
      };
      await logEvent(
        ctx,
        null,
        args.member,
        "sesion",
        `Sesión de ${memberName(args.member)} verificada: ${labels[args.sessionStatus]}${args.note ? `. ${args.note}` : "."}`,
      );
      ctx.invalidateQueries();
      return {
        ok: true,
        member: args.member,
        sessionStatus: args.sessionStatus,
        message: `Semáforo de ${memberName(args.member)} actualizado: ${labels[args.sessionStatus]}.`,
      };
    },
  }),

  reportProgress: defineAction({
    description:
      "Callback the Mestre agent calls during a mission to update a member step (any sort), append a live log event, update the member session semaphore, and deliver the 5-line summary plus final result. Reports for cancelled or finished missions are rejected.",
    request: z.object({
      missionId: z.number().int().positive(),
      member: memberEnum.optional(),
      stepSort: z.number().int().min(0).optional(),
      stepStatus: z
        .enum(["aguardando", "trabalhando", "entregue", "bloqueado", "erro"])
        .optional(),
      taskText: z.string().max(1000).optional(),
      stepResult: z.string().max(12000).optional(),
      eventText: z.string().trim().min(1).max(600),
      missionStatus: z.enum(["executando", "concluida", "erro"]).optional(),
      summary: z.string().max(2000).optional(),
      finalResult: z.string().max(20000).optional(),
      sessionStatus: sessionStatusEnum.optional(),
      sessionNote: z.string().trim().max(300).optional(),
    }),
    response: z.object({ ok: z.boolean(), missionStatus: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) throw new Error(`La misión ${args.missionId} no existe.`);

      // Las misiones canceladas o cerradas no aceptan nada más: un reporte
      // tardío no resucita la misión, no pisa el resultado ni suma puntos.
      if (
        mission.status === "cancelada" ||
        mission.status === "concluida" ||
        mission.status === "erro"
      ) {
        return { ok: false, missionStatus: mission.status };
      }

      if (args.member && args.member !== "mestre" && args.sessionStatus) {
        await updateMemberSession(
          ctx,
          args.member as ExternalId,
          args.sessionStatus,
          args.sessionNote ?? null,
          true,
        );
      }

      const rows = await db
        .select()
        .from(schema.steps)
        .where(eq(schema.steps.missionId, args.missionId))
        .orderBy(asc(schema.steps.sort));
      const synthesis = rows[rows.length - 1];

      if (args.member && (args.stepStatus || args.stepResult || args.taskText)) {
        const mine = rows.filter((s) => s.member === args.member);
        const step =
          (args.stepSort !== undefined
            ? rows.find((s) => s.sort === args.stepSort)
            : undefined) ??
          mine.find((s) => s.status === "trabalhando") ??
          mine.find((s) => s.status === "aguardando") ??
          mine[mine.length - 1];
        if (step) {
          const patch: Partial<typeof schema.steps.$inferInsert> = {};
          if (args.stepStatus) {
            patch.status = args.stepStatus;
            if (args.stepStatus === "trabalhando" && !step.startedAt) {
              patch.startedAt = new Date();
            }
            if (
              args.stepStatus === "entregue" ||
              args.stepStatus === "bloqueado" ||
              args.stepStatus === "erro"
            ) {
              patch.finishedAt = new Date();
              if (!step.startedAt) patch.startedAt = new Date();
            }
          }
          if (args.taskText !== undefined) patch.taskText = args.taskText;
          if (args.stepResult !== undefined) patch.result = args.stepResult;
          await db.update(schema.steps).set(patch).where(eq(schema.steps.id, step.id));
        }
      }

      await logEvent(
        ctx,
        args.missionId,
        args.member ?? null,
        args.missionStatus === "concluida"
          ? "fin"
          : args.missionStatus === "erro"
            ? "erro"
            : "status",
        args.eventText,
      );

      const summary =
        capSummary(args.summary) ??
        (args.missionStatus === "concluida"
          ? capSummary(args.finalResult ?? mission.finalResult)
          : mission.summary);

      let status: string = mission.status;
      if (args.missionStatus) {
        status = args.missionStatus;
        await db
          .update(schema.missions)
          .set({
            status: args.missionStatus,
            finalResult: args.finalResult ?? mission.finalResult,
            summary,
            error: args.missionStatus === "erro" ? args.eventText : mission.error,
            updatedAt: new Date(),
            finishedAt:
              args.missionStatus === "executando" ? mission.finishedAt : new Date(),
          })
          .where(eq(schema.missions.id, args.missionId));
        if (args.missionStatus !== "executando") {
          // Cierre honesto: pasos sin entrega reportada quedan bloqueados
          // (reintentables), y la síntesis se marca entregada si vino el final.
          const fresh = await db
            .select()
            .from(schema.steps)
            .where(eq(schema.steps.missionId, args.missionId))
            .orderBy(asc(schema.steps.sort));
          for (const step of fresh) {
            const isSynthesis = synthesis && step.id === synthesis.id;
            if (
              isSynthesis &&
              args.missionStatus === "concluida" &&
              args.finalResult &&
              step.status !== "entregue"
            ) {
              await db
                .update(schema.steps)
                .set({
                  status: "entregue",
                  result: step.result ?? args.finalResult,
                  startedAt: step.startedAt ?? new Date(),
                  finishedAt: new Date(),
                })
                .where(eq(schema.steps.id, step.id));
            } else if (
              !isSynthesis &&
              (step.status === "aguardando" || step.status === "trabalhando")
            ) {
              await db
                .update(schema.steps)
                .set({
                  status: "bloqueado",
                  result: step.result ?? "Sin entrega reportada al cerrar la misión.",
                  finishedAt: new Date(),
                })
                .where(eq(schema.steps.id, step.id));
            }
          }
        }
      } else {
        await db
          .update(schema.missions)
          .set({ summary, updatedAt: new Date() })
          .where(eq(schema.missions.id, args.missionId));
      }
      ctx.invalidateQueries();
      return { ok: true, missionStatus: status };
    },
  }),

  requestAccountLogin: defineAction({
    description:
      "Asks the Mestre agent to open the official login screen for one external team account in its browser so the owner can sign in there; passwords are never asked in chat or in the panel.",
    request: z.object({ member: externalEnum }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const def = memberDef(args.member)!;
      const currentSettings = await getSettings(ctx);
      const owner = ownerLabel(currentSettings);
      const cfg = parseConfig(currentSettings);
      cfg[args.member] = { ...cfg[args.member], enabled: true };
      await saveConfig(ctx, currentSettings, cfg);
      await updateMemberSession(
        ctx,
        args.member,
        "desconocida",
        "Login solicitado: esperando que el dueño entre en la pantalla oficial.",
        false,
      );
      ctx.invalidateQueries();
      const spawned = await ctx.agent.spawnTask(
        [
          `PANEL EQUIPO DE IAs — LOGIN DE CUENTA DEL EQUIPO.`,
          ``,
          `${owner} tocó "Conectar" para ${def.name} en el panel. Abrí la pantalla oficial de ${def.name} (${def.url}) en tu navegador:`,
          `- Si la cuenta ya está logueada, reportá reportSessionStatus con member="${args.member}", sessionStatus="lista" y una nota breve, y confirmáselo a ${owner} en el chat.`,
          `- Si está deslogueada, guialo paso a paso en la pantalla oficial de login para que entre él con su cuenta gratuita; no escribas su contraseña. La contraseña solo en esa pantalla oficial: NUNCA pidas contraseña, código ni credencial en el chat.`,
          `- Después de que entre, verificá que quedó logueada y reportá reportSessionStatus con sessionStatus="lista"; si hay límite o verificación pendiente, reportá "limite" o "desconocida" con la nota honesta.`,
          `Sé corto y directo, en español.`,
        ].join("\n"),
        { dedupeKey: `painel-login-${args.member}-${Date.now()}` },
      );
      if (!spawned.ok) {
        return {
          ok: false,
          message: `No pude despertar al Mestre para el login de ${def.name}: ${spawned.error}`,
        };
      }
      return {
        ok: true,
        message: `Pedido enviado: el Mestre va a abrir la pantalla oficial de ${def.name}. Entrá ahí con tu cuenta y el semáforo se actualiza al verificarse.`,
      };
    },
  }),

  createSchedule: defineAction({
    description:
      "Creates a scheduled mission (once or daily) that launches on the first panel check after its time, respecting the daily scheduled limit. Can be paused or deleted.",
    request: z.object({
      text: z.string().trim().min(1).max(4000),
      mode: z.enum(["equipe", "rapido"]).default("equipe"),
      debate: z.boolean().default(false),
      conversationId: z.number().int().positive().optional(),
      responseLength: responseLengthEnum.default("normal"),
      tone: toneEnum.default("simple"),
      frequency: z.enum(["una_vez", "diaria"]),
      runAt: z.string().min(1).max(40),
    }),
    response: z.object({ ok: z.boolean(), message: z.string(), schedule: scheduleOut }),
    async handler(ctx, args) {
      const runAt = new Date(args.runAt);
      if (Number.isNaN(runAt.getTime())) {
        throw new Error("La fecha/hora de la programación no es válida.");
      }
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [row] = await db
        .insert(schema.scheduledMissions)
        .values({
          orderText: args.text,
          mode: args.mode,
          debate: args.debate ? 1 : 0,
          conversationId: (await ensureConversation(ctx, args.conversationId)).id,
          responseLength: args.responseLength,
          tone: args.tone,
          frequency: args.frequency,
          nextRunAt: runAt,
          enabled: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new Error("No pude guardar la programación.");
      ctx.invalidateQueries();
      return {
        ok: true,
        message:
          runAt <= now
            ? "Programación guardada: está vencida, corre en la próxima revisión del panel si no hay misión activa ni se pasó el tope diario."
            : "Programación guardada. Corre en la primera revisión del panel después de su hora.",
        schedule: toScheduleOut(row),
      };
    },
  }),

  updateSchedule: defineAction({
    description: "Pauses or resumes a scheduled mission.",
    request: z.object({
      scheduleId: z.number().int().positive(),
      enabled: z.boolean(),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.scheduledMissions)
        .set({ enabled: args.enabled ? 1 : 0, updatedAt: new Date() })
        .where(eq(schema.scheduledMissions.id, args.scheduleId));
      ctx.invalidateQueries();
      return {
        ok: true,
        message: args.enabled ? "Programación activada." : "Programación pausada.",
      };
    },
  }),

  deleteSchedule: defineAction({
    description: "Deletes a scheduled mission.",
    request: z.object({ scheduleId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.scheduledMissions)
        .where(eq(schema.scheduledMissions.id, args.scheduleId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  runDueSchedules: defineAction({
    description:
      "Checks for due scheduled missions now and launches at most one, respecting the active mission and the daily scheduled limit.",
    request: z.object({}),
    response: z.object({ launched: z.number(), message: z.string() }),
    async handler(ctx) {
      const r = await runDueSchedules(ctx);
      return { launched: r.launched, message: r.note };
    },
  }),

  createConversation: defineAction({
    description: "Creates a separate project conversation with its own memory and missions.",
    request: z.object({ title: z.string().trim().min(1).max(80), memory: z.string().max(4000).nullable().optional() }),
    response: z.object({ ok: z.boolean(), conversation: conversationOut, message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>(); const now = new Date();
      const [row] = await db.insert(schema.conversations).values({ title: args.title, memory: args.memory?.trim() || null, createdAt: now, updatedAt: now }).returning();
      if (!row) throw new Error("No pude crear la conversación.");
      ctx.invalidateQueries();
      return { ok: true, message: `Conversación «${row.title}» creada.`, conversation: { id: row.id, title: row.title, memory: row.memory, missionCount: 0, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() } };
    },
  }),
  updateConversation: defineAction({
    description: "Renames a conversation or saves/clears its own project memory.",
    request: z.object({ conversationId: z.number().int().positive(), title: z.string().trim().min(1).max(80).optional(), memory: z.string().max(4000).nullable().optional() }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>(); const row = await ensureConversation(ctx, args.conversationId);
      await db.update(schema.conversations).set({ title: args.title ?? row.title, memory: args.memory !== undefined ? args.memory?.trim() || null : row.memory, updatedAt: new Date() }).where(eq(schema.conversations.id, row.id));
      ctx.invalidateQueries(); return { ok: true, message: "Conversación guardada." };
    },
  }),
  deleteConversation: defineAction({
    description: "Deletes an empty conversation; conversations with missions or schedules are kept.",
    request: z.object({ conversationId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>(); const row = await ensureConversation(ctx, args.conversationId);
      const missions = await db.select().from(schema.missions); const schedules = await db.select().from(schema.scheduledMissions);
      if (missions.some((m) => (m.conversationId ?? 1) === row.id) || schedules.some((sc) => (sc.conversationId ?? 1) === row.id)) return { ok: false, message: "No borro una conversación con misiones o programadas. Queda guardada." };
      const all = await db.select().from(schema.conversations);
      if (all.length <= 1) return { ok: false, message: "Debe quedar al menos una conversación." };
      await db.delete(schema.conversations).where(eq(schema.conversations.id, row.id)); ctx.invalidateQueries();
      return { ok: true, message: "Conversación vacía borrada." };
    },
  }),
  toggleFavorite: defineAction({
    description: "Marks or unmarks a mission as favorite.",
    request: z.object({ missionId: z.number().int().positive(), favorite: z.boolean() }),
    response: z.object({ ok: z.boolean(), favorite: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.missions).set({ favorite: args.favorite ? 1 : 0, updatedAt: new Date() }).where(eq(schema.missions.id, args.missionId));
      ctx.invalidateQueries();
      return { ok: true, favorite: args.favorite, message: args.favorite ? "Misión marcada como favorita." : "Misión quitada de favoritos." };
    },
  }),
  pingMestre: defineAction({
    description:
      "Real connection test: round-trips a short inference through the Mestre and returns its reply and latency.",
    request: z.object({}),
    response: z.object({ frase: z.string(), latencyMs: z.number() }),
    async handler(ctx) {
      const settings = await getSettings(ctx);
      const names = enabledExternals(settings).map((d) => d.name);
      const start = Date.now();
      const r = await ctx.inference.complete(
        `Sos el Mestre, conectado al panel del equipo. Respondé en español, una frase corta y directa confirmando que estás conectado y listo para comandar al equipo${names.length ? ` (${names.join(", ")})` : ""}.`,
        { schema: z.object({ frase: z.string().max(200) }), timeout_secs: 60 },
      );
      return { frase: r.frase, latencyMs: Date.now() - start };
    },
  }),

  cancelMission: defineAction({
    description:
      "Cancels the active mission for real: pending steps are cancelled and any late agent report is rejected, so nothing more lands in the panel or scores.",
    request: z.object({ missionId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), status: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) throw new Error(`La misión ${args.missionId} no existe.`);
      if (mission.status !== "executando" && mission.status !== "aguardando") {
        return { ok: false, status: mission.status };
      }
      const rows = await db
        .select()
        .from(schema.steps)
        .where(eq(schema.steps.missionId, args.missionId));
      for (const step of rows) {
        if (step.status === "aguardando" || step.status === "trabalhando") {
          await db
            .update(schema.steps)
            .set({ status: "cancelada", finishedAt: new Date() })
            .where(eq(schema.steps.id, step.id));
        }
      }
      await db
        .update(schema.missions)
        .set({ status: "cancelada", updatedAt: new Date(), finishedAt: new Date() })
        .where(eq(schema.missions.id, args.missionId));
      await logEvent(
        ctx,
        args.missionId,
        null,
        "info",
        "Misión cancelada en el panel. Pasos pendientes cancelados; cualquier reporte tardío del Mestre será rechazado y nada más suma puntos. Si una llamada ya estaba en curso, puede terminar tras bambalinas, pero no entra acá.",
      );
      ctx.invalidateQueries();
      return { ok: true, status: "cancelada" };
    },
  }),

  deleteMission: defineAction({
    description:
      "Deletes a finished mission with its steps and log events from the history. Active missions cannot be deleted.",
    request: z.object({ missionId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) return { ok: true };
      if (mission.status === "executando" || mission.status === "aguardando") {
        throw new Error(
          `La misión #${mission.id} está en ejecución: cancelala antes de borrarla.`,
        );
      }
      await db.delete(schema.steps).where(eq(schema.steps.missionId, args.missionId));
      await db.delete(schema.events).where(eq(schema.events.missionId, args.missionId));
      await db.delete(schema.missions).where(eq(schema.missions.id, args.missionId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
