import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const missions = sqliteTable("missions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  parentId: integer("parent_id"),
  orderText: text("order_text").notNull(),
  mode: text("mode", { enum: ["equipe", "rapido"] }).notNull(),
  status: text("status", {
    enum: ["aguardando", "executando", "concluida", "erro", "cancelada"],
  }).notNull(),
  finalResult: text("final_result"),
  error: text("error"),
  taskId: text("task_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const steps = sqliteTable("steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  missionId: integer("mission_id").notNull(),
  member: text("member", {
    enum: ["mestre", "chatgpt", "gemini", "deepseek"],
  }).notNull(),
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
  member: text("member", {
    enum: ["mestre", "chatgpt", "gemini", "deepseek"],
  }),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/** Single-row panel settings (id = 1): owner name + user-confirmed account logins. */
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  ownerName: text("owner_name"),
  chatgptReady: integer("chatgpt_ready").notNull().default(0),
  geminiReady: integer("gemini_ready").notNull().default(0),
  deepseekReady: integer("deepseek_ready").notNull().default(0),
  onboardedAt: integer("onboarded_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
