import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const conversations = sqliteTable("conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  /** Memoria propia de esta conversación/proyecto. */
  memory: text("memory"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const missions = sqliteTable("missions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id"),
  parentId: integer("parent_id"),
  favorite: integer("favorite").notNull().default(0),
  responseLength: text("response_length", { enum: ["corta", "normal", "detallada"] }).notNull().default("normal"),
  tone: text("tone", { enum: ["simple", "tecnico", "ventas"] }).notNull().default("simple"),
  orderText: text("order_text").notNull(),
  mode: text("mode", { enum: ["equipe", "rapido"] }).notNull(),
  status: text("status", {
    enum: ["aguardando", "executando", "concluida", "erro", "cancelada"],
  }).notNull(),
  finalResult: text("final_result"),
  /** Resumen de máximo 5 líneas; el detalle completo va en finalResult. */
  summary: text("summary"),
  /** 1 si la misión incluye pasos de debate cruzado entre miembros. */
  debate: integer("debate").notNull().default(0),
  attachmentName: text("attachment_name"),
  attachmentType: text("attachment_type"),
  /** dataUrl del adjunto (imagen/archivo) guardado en el panel. */
  attachmentData: text("attachment_data"),
  /** Texto extraído del adjunto, cuando el cliente pudo leerlo. */
  attachmentText: text("attachment_text"),
  /** Programación que lanzó esta misión, si vino de una programada. */
  scheduledId: integer("scheduled_id"),
  error: text("error"),
  taskId: text("task_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const steps = sqliteTable("steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  missionId: integer("mission_id").notNull(),
  /**
   * Id del miembro en texto libre (mestre, chatgpt, gemini, deepseek,
   * claude, copilot, perplexity, grok, qwen, metaai): el equipo es
   * configurable y puede crecer sin migración nueva.
   */
  member: text("member").notNull(),
  role: text("role").notNull(),
  taskText: text("task_text"),
  status: text("status", {
    enum: ["aguardando", "trabalhando", "entregue", "bloqueado", "erro", "cancelada"],
  }).notNull(),
  result: text("result"),
  sort: integer("sort").notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  missionId: integer("mission_id"),
  /** Id del miembro en texto libre, igual que en steps. */
  member: text("member"),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * Single-row panel settings (id = 1): owner name, user-confirmed account
 * logins for the three default members, and the configurable team
 * (enabled members + honest session semaphore) as JSON in members_json.
 */
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  ownerName: text("owner_name"),
  chatgptReady: integer("chatgpt_ready").notNull().default(0),
  geminiReady: integer("gemini_ready").notNull().default(0),
  deepseekReady: integer("deepseek_ready").notNull().default(0),
  /**
   * JSON: { [memberId]: { enabled, sessionStatus, sessionNote,
   * lastCheckedAt } }. sessionStatus: desconocida | lista | limite | caida.
   */
  membersJson: text("members_json"),
  /** Memoria permanente del proyecto, editable/borrable por el dueño. */
  projectMemory: text("project_memory"),
  /** Tema de la interfaz: "oscuro" | "claro". */
  theme: text("theme").notNull().default("oscuro"),
  /** Tope de misiones programadas lanzadas por día. */
  scheduleDailyLimit: integer("schedule_daily_limit").notNull().default(3),
  onboardedAt: integer("onboarded_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** Misiones programadas: una vez o diaria, pausables y borrables. */
export const scheduledMissions = sqliteTable("scheduled_missions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderText: text("order_text").notNull(),
  mode: text("mode", { enum: ["equipe", "rapido"] }).notNull(),
  debate: integer("debate").notNull().default(0),
  conversationId: integer("conversation_id"),
  responseLength: text("response_length", { enum: ["corta", "normal", "detallada"] }).notNull().default("normal"),
  tone: text("tone", { enum: ["simple", "tecnico", "ventas"] }).notNull().default("simple"),
  frequency: text("frequency", { enum: ["una_vez", "diaria"] }).notNull(),
  nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }).notNull(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
  lastMissionId: integer("last_mission_id"),
  lastNote: text("last_note"),
  enabled: integer("enabled").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
