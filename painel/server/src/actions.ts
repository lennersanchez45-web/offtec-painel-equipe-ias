import {
  defineAction,
  z,
  type ActionsModule,
  type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

export const APP_VERSION = "2.0.0";

const memberEnum = z.enum(["mestre", "chatgpt", "gemini", "deepseek"]);
type Member = z.infer<typeof memberEnum>;

const MEMBERS: { member: Member; name: string; role: string }[] = [
  { member: "mestre", name: "Mestre", role: "Comando e síntese" },
  { member: "chatgpt", name: "ChatGPT", role: "Estratégia e estrutura" },
  { member: "gemini", name: "Gemini", role: "Visual e ideias" },
  { member: "deepseek", name: "DeepSeek", role: "Código e lógica" },
];

const STEP_DEFS: { member: Member; role: string; sort: number }[] = [
  { member: "mestre", role: "Plano de ataque", sort: 0 },
  { member: "chatgpt", role: "Estratégia e estrutura", sort: 1 },
  { member: "gemini", role: "Visual e ideias", sort: 2 },
  { member: "deepseek", role: "Código e lógica", sort: 3 },
  { member: "mestre", role: "Síntese final", sort: 4 },
];

function memberName(member: Member): string {
  return MEMBERS.find((m) => m.member === member)?.name ?? member;
}

function pointsFor(role: string, status: string): number {
  if (status !== "entregue") return 0;
  if (role.startsWith("Plano")) return 0;
  if (role.startsWith("Síntese")) return 15;
  return 10;
}

type SettingsRow = typeof schema.settings.$inferSelect;

async function getSettings(ctx: Ctx): Promise<SettingsRow | null> {
  const [row] = await ctx
    .db<typeof schema>()
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1));
  return row ?? null;
}

/** How to refer to the panel owner in prompts/logs — never hardcoded. */
function ownerLabel(settings: SettingsRow | null): string {
  const name = settings?.ownerName?.trim();
  return name ? name : "o dono do painel";
}

async function logEvent(
  ctx: Ctx,
  missionId: number | null,
  member: Member | null,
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

const missionOut = z.object({
  id: z.number(),
  parentId: z.number().nullable(),
  orderText: z.string(),
  mode: z.enum(["equipe", "rapido"]),
  status: z.enum(["aguardando", "executando", "concluida", "erro", "cancelada"]),
  finalResult: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  finishedAt: z.string().nullable(),
});

const stepOut = z.object({
  id: z.number(),
  member: memberEnum,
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
  member: memberEnum.nullable(),
  kind: z.string(),
  text: z.string(),
  createdAt: z.string(),
});

const settingsOut = z.object({
  ownerName: z.string().nullable(),
  chatgptReady: z.boolean(),
  geminiReady: z.boolean(),
  deepseekReady: z.boolean(),
  onboarded: z.boolean(),
});

function toMissionOut(m: typeof schema.missions.$inferSelect) {
  return {
    id: m.id,
    parentId: m.parentId,
    orderText: m.orderText,
    mode: m.mode,
    status: m.status,
    finalResult: m.finalResult,
    error: m.error,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    finishedAt: m.finishedAt ? m.finishedAt.toISOString() : null,
  };
}

function toSettingsOut(s: SettingsRow | null) {
  return {
    ownerName: s?.ownerName ?? null,
    chatgptReady: (s?.chatgptReady ?? 0) === 1,
    geminiReady: (s?.geminiReady ?? 0) === 1,
    deepseekReady: (s?.deepseekReady ?? 0) === 1,
    onboarded: s?.onboardedAt != null,
  };
}

/** If the background agent died without reporting, surface it honestly. */
async function reconcile(ctx: Ctx, mission: typeof schema.missions.$inferSelect) {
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
      "O Mestre encerrou a execução sem entregar o resultado final.";
    const db = ctx.db<typeof schema>();
    await db
      .update(schema.missions)
      .set({ status: "erro", error: reason, updatedAt: new Date(), finishedAt: new Date() })
      .where(eq(schema.missions.id, mission.id));
    await logEvent(ctx, mission.id, "mestre", "erro", `Execução interrompida: ${reason}`);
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

function parentContextBlock(
  parent: typeof schema.missions.$inferSelect | null,
): string {
  if (!parent) return "";
  const result = parent.finalResult
    ? parent.finalResult.slice(0, 4000)
    : "(a missão anterior não entregou resultado final)";
  return [
    ``,
    `CONTEXTO — esta ordem é um FOLLOW-UP da missão #${parent.id}:`,
    `Ordem anterior: ${parent.orderText}`,
    `Resultado anterior:`,
    result,
    `Trate a nova ordem como continuação/ajuste disso, sem repetir o que já foi entregue.`,
  ].join("\n");
}

function agentMessage(
  missionId: number,
  order: string,
  owner: string,
  parent: typeof schema.missions.$inferSelect | null,
): string {
  return [
    `PAINEL EQUIPE IAs — EXECUTOR REAL. Missão #${missionId}.`,
    ``,
    `${owner} mandou esta ordem pelo painel e está assistindo ao vivo (cards, log e placar). Você é o Mestre: comanda a equipe e executa de verdade, sem ele copiar e colar nada.`,
    ``,
    `ORDEM:`,
    order,
    parentContextBlock(parent),
    ``,
    `EQUIPE (contas grátis logadas no seu navegador):`,
    `- ChatGPT: estratégia, estrutura, roteiro/missão.`,
    `- Gemini: visual, ideias, apresentação.`,
    `- DeepSeek: código, lógica, correção técnica (mande trechos pequenos, ele se perde em arquivo gigante).`,
    ``,
    `PROTOCOLO OBRIGATÓRIO — reporte cada mudança chamando a ação reportProgress desta Space com missionId=${missionId}:`,
    `1. Ao começar: member="mestre", stepSort=0, stepStatus="trabalhando", eventText curto (ex.: "Mestre assumiu a missão e está montando o plano").`,
    `2. Plano pronto: member="mestre", stepSort=0, stepStatus="entregue", stepResult=plano resumido, eventText="Plano fechado. Despachando a equipe."`,
    `3. Ao despachar cada membro: member dele, stepSort dele (chatgpt=1, gemini=2, deepseek=3), stepStatus="trabalhando", taskText=tarefa que você mandou (resumida), eventText="ChatGPT recebeu a tarefa: ..." (troque o nome).`,
    `4. Quando ele responder: stepStatus="entregue", stepResult=resposta real dele (fiel, pode resumir sem inventar), eventText="ChatGPT entregou." Se a sessão estiver deslogada, no limite ou ele não responder: stepStatus="bloqueado", stepResult=motivo real, eventText avisando — e siga com os outros + sua própria análise. NUNCA invente resposta de membro.`,
    `5. Fechamento: member="mestre", stepSort=4, stepStatus="entregue", stepResult=síntese, missionStatus="concluida", finalResult=resultado final completo e utilizável (a decisão, o texto, o código, os passos — o que a ordem pediu), eventText="Missão cumprida. Resultado final no painel."`,
    `Se algum reportProgress voltar ok=false, a missão foi cancelada no painel: pare imediatamente, não chame mais nenhum membro e não tente entregar resultado.`,
    ``,
    `COMO TRABALHAR:`,
    `- Prompts pras IAs: curtos e econômicos (quota grátis), em português, dizendo que trabalham em equipe comandada pelo Mestre, o papel de cada um, a ordem e pedindo entrega direta sem enrolação.`,
    `- Você também executa: se a ordem pede criar/pesquisar/decidir/corrigir algo, faça com suas ferramentas e traga o resultado concreto no finalResult (inclua links/caminhos reais se gerar algo).`,
    `- Seja rápido e direto, sem introduções. Se um membro demorar demais, reporte bloqueado e siga.`,
    `- Ações externas irreversíveis (postar, comprar, apagar, mandar mensagem pra terceiros) NÃO execute: feche a missão com finalResult pedindo a confirmação de ${owner} e o que exatamente seria feito.`,
    `- Nunca exponha senhas, códigos ou credenciais no painel.`,
    `- Se algo falhar de verdade, reporte missionStatus="erro" com eventText explicando o motivo real.`,
  ].join("\n");
}

function retryMessage(
  mission: typeof schema.missions.$inferSelect,
  step: typeof schema.steps.$inferSelect,
  owner: string,
): string {
  const name = memberName(step.member);
  return [
    `PAINEL EQUIPE IAs — RETRY DE MEMBRO. Missão #${mission.id}.`,
    ``,
    `Na missão abaixo, a etapa de ${name} (${step.role}) ficou "${step.status}": ${step.result ?? "sem detalhe"}.`,
    `${owner} pediu pra tentar de novo SÓ essa etapa pelo painel e está assistindo ao vivo. Você é o Mestre.`,
    ``,
    `ORDEM ORIGINAL:`,
    mission.orderText,
    step.taskText ? `\nTAREFA QUE TINHA SIDO DESPACHADA: ${step.taskText}` : "",
    ``,
    `PROTOCOLO — reporte chamando reportProgress com missionId=${mission.id}:`,
    step.member === "mestre"
      ? `1. Refaça você mesmo a etapa "${step.role}" com base nas entregas já registradas na missão. Ao entregar: member="mestre", stepSort=${step.sort}, stepStatus="entregue", stepResult=síntese, missionStatus="concluida", finalResult=resultado final completo, eventText="Síntese refeita. Resultado final atualizado."`
      : [
          `1. Chame ${name} de novo na conta logada dele no seu navegador, com prompt curto e econômico em português (equipe comandada pelo Mestre, papel dele, ordem original). Se a sessão continuar deslogada/no limite: member="${step.member}", stepSort=${step.sort}, stepStatus="bloqueado", stepResult=motivo real, missionStatus="concluida", finalResult=resultado final honesto sem a entrega dele (deixando claro que ele segue bloqueado), eventText="${name} continua bloqueado." NUNCA invente resposta dele.`,
          `2. Se ele responder: member="${step.member}", stepSort=${step.sort}, stepStatus="entregue", stepResult=resposta real dele (fiel, pode resumir), eventText="${name} entregou no retry."`,
          `3. Depois refaça a síntese incorporando essa entrega: member="mestre", stepSort=4, stepStatus="entregue", stepResult=síntese atualizada, missionStatus="concluida", finalResult=resultado final completo e atualizado, eventText="Missão cumprida com a entrega de ${name}. Resultado final atualizado."`,
        ].join("\n"),
    `Se algum reportProgress voltar ok=false, a missão foi cancelada no painel: pare imediatamente.`,
    `Nunca exponha senhas ou credenciais.`,
  ].join("\n");
}

async function rapidoSynthesis(
  ctx: Ctx,
  missionId: number,
  order: string,
  owner: string,
) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.steps)
    .where(eq(schema.steps.missionId, missionId))
    .orderBy(asc(schema.steps.sort));
  const entregas = rows.filter((s) => s.sort >= 1 && s.sort <= 3);
  const sintese = await ctx.inference.complete(
    `Você é o Mestre fechando uma missão em modo rápido: você mesmo executou os três papéis abaixo e as contas reais de ChatGPT, Gemini e DeepSeek NÃO foram acionadas — nunca atribua as entregas a eles; refira-se aos papéis (estratégia, visual, código). Ordem de ${owner}: "${order}". Entregas dos papéis:\n\n${entregas
      .map(
        (s) =>
          `[Papel ${memberName(s.member)}, executado pelo Mestre — ${s.status}]\n${s.result ?? "(sem entrega)"}`,
      )
      .join("\n\n")}\n\nFeche o resultado final completo e utilizável: integre o melhor de cada um, resolva divergências com decisão clara, e termine com os próximos passos concretos. Português direto, sem enrolação.`,
    { schema: z.object({ resultadoFinal: z.string().max(12000) }), timeout_secs: 180 },
  );
  const step4 = rows.find((s) => s.sort === 4);
  if (step4) {
    await db
      .update(schema.steps)
      .set({
        status: "entregue",
        result: sintese.resultadoFinal,
        startedAt: step4.startedAt ?? new Date(),
        finishedAt: new Date(),
      })
      .where(eq(schema.steps.id, step4.id));
  }
  await db
    .update(schema.missions)
    .set({
      status: "concluida",
      finalResult: sintese.resultadoFinal,
      error: null,
      updatedAt: new Date(),
      finishedAt: new Date(),
    })
    .where(eq(schema.missions.id, missionId));
  await logEvent(ctx, missionId, "mestre", "fim", "Missão cumprida. Resultado final no painel.");
  ctx.invalidateQueries();
}

async function runRapido(
  ctx: Ctx,
  missionId: number,
  order: string,
  owner: string,
  parent: typeof schema.missions.$inferSelect | null,
) {
  const db = ctx.db<typeof schema>();
  const setStep = async (
    sort: number,
    patch: Partial<typeof schema.steps.$inferInsert>,
  ) => {
    const rows = await db
      .select()
      .from(schema.steps)
      .where(eq(schema.steps.missionId, missionId));
    const step = rows.find((s) => s.sort === sort);
    if (!step) return;
    await db.update(schema.steps).set(patch).where(eq(schema.steps.id, step.id));
    await touchMission(ctx, missionId);
    ctx.invalidateQueries();
  };
  const context = parentContextBlock(parent);

  await logEvent(
    ctx,
    missionId,
    "mestre",
    "info",
    "Modo rápido: o Mestre executa os papéis direto, sem as contas externas.",
  );
  await setStep(0, { status: "trabalhando", startedAt: new Date() });
  await logEvent(ctx, missionId, "mestre", "status", "Mestre assumiu a missão e está montando o plano.");

  const plano = await ctx.inference.complete(
    `Você é o Mestre comandando uma equipe. Ordem de ${owner}: "${order}".${context} Monte um plano curto e direto (máx. 5 linhas) e defina a tarefa concreta de cada membro: ChatGPT (estratégia e estrutura), Gemini (visual e ideias) e DeepSeek (código e lógica). Português direto, sem enrolação.`,
    {
      schema: z.object({
        plano: z.string().max(2000),
        tarefaChatgpt: z.string().max(800),
        tarefaGemini: z.string().max(800),
        tarefaDeepseek: z.string().max(800),
      }),
      timeout_secs: 120,
    },
  );
  await setStep(0, { status: "entregue", result: plano.plano, finishedAt: new Date() });
  await logEvent(ctx, missionId, "mestre", "status", "Plano fechado. Despachando a equipe.");

  const jobs: { sort: number; member: Member; tarefa: string; papel: string }[] = [
    { sort: 1, member: "chatgpt", tarefa: plano.tarefaChatgpt, papel: "estratégia, estrutura e roteiro" },
    { sort: 2, member: "gemini", tarefa: plano.tarefaGemini, papel: "visual, ideias e apresentação" },
    { sort: 3, member: "deepseek", tarefa: plano.tarefaDeepseek, papel: "código, lógica e correção técnica" },
  ];

  await Promise.all(
    jobs.map(async (job) => {
      await setStep(job.sort, {
        status: "trabalhando",
        taskText: job.tarefa,
        startedAt: new Date(),
      });
      await logEvent(
        ctx,
        missionId,
        job.member,
        "status",
        `Papel ${memberName(job.member)} (executado pelo Mestre) recebeu a tarefa: ${job.tarefa}`,
      );
      ctx.invalidateQueries();
      try {
        const r = await ctx.inference.complete(
          `Você é o Mestre executando, no modo rápido, o papel de ${job.papel} (papel inspirado no ${memberName(job.member)}, mas você NÃO é o ${memberName(job.member)} e a conta real dele não foi acionada). Ordem original de ${owner}: "${order}".${context} Sua tarefa neste papel: ${job.tarefa}. Entregue direto o resultado concreto, em português, sem introdução nem conclusão genérica e sem se apresentar como ${memberName(job.member)}. Máx. ~300 palavras; se for código, código utilizável.`,
          { schema: z.object({ entrega: z.string().max(8000) }), timeout_secs: 180 },
        );
        await setStep(job.sort, {
          status: "entregue",
          result: r.entrega,
          finishedAt: new Date(),
        });
        await logEvent(
          ctx,
          missionId,
          job.member,
          "entrega",
          `Papel ${memberName(job.member)} entregue pelo Mestre.`,
        );
        ctx.invalidateQueries();
      } catch (e) {
        const msg = e instanceof Error ? e.message : "falha desconhecida";
        await setStep(job.sort, { status: "erro", result: msg, finishedAt: new Date() });
        await logEvent(ctx, missionId, job.member, "erro", `Papel ${memberName(job.member)} falhou: ${msg}`);
        ctx.invalidateQueries();
      }
    }),
  );

  await setStep(4, { status: "trabalhando", startedAt: new Date() });
  await logEvent(ctx, missionId, "mestre", "status", "Mestre cruzando as entregas e fechando o resultado.");
  await rapidoSynthesis(ctx, missionId, order, owner);
}

export const Actions = {
  getState: defineAction({
    description:
      "Returns the panel state: selected or latest mission with steps and the full live event log, searchable mission history, team scoreboard, owner settings and panel version.",
    request: z.object({
      missionId: z.number().int().positive().optional(),
      search: z.string().max(200).optional(),
      historyLimit: z.number().int().min(1).max(1000).default(30),
    }),
    response: z.object({
      mission: missionOut.nullable(),
      steps: z.array(stepOut),
      events: z.array(eventOut),
      history: z.array(missionOut),
      historyTotal: z.number(),
      scoreboard: z.array(
        z.object({
          member: memberEnum,
          name: z.string(),
          role: z.string(),
          points: z.number(),
          entregas: z.number(),
        }),
      ),
      settings: settingsOut,
      version: z.string(),
      activeMissionId: z.number().nullable(),
      serverTime: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await db
        .select()
        .from(schema.missions)
        .orderBy(desc(schema.missions.id));
      const active =
        all.find((m) => m.status === "executando" || m.status === "aguardando") ?? null;
      let mission =
        (args.missionId ? all.find((m) => m.id === args.missionId) : undefined) ??
        active ??
        all[0] ??
        null;
      if (mission) mission = await reconcile(ctx, mission);

      const steps = mission
        ? await db
            .select()
            .from(schema.steps)
            .where(eq(schema.steps.missionId, mission.id))
            .orderBy(asc(schema.steps.sort))
        : [];
      // Full log — no cap; nothing is dropped after N events.
      const events = mission
        ? await db
            .select()
            .from(schema.events)
            .where(eq(schema.events.missionId, mission.id))
            .orderBy(asc(schema.events.id))
        : [];

      const term = (args.search ?? "").trim().toLowerCase();
      const filtered = term
        ? all.filter(
            (m) =>
              m.orderText.toLowerCase().includes(term) ||
              String(m.id) === term.replace(/^#/, ""),
          )
        : all;

      const allSteps = await db.select().from(schema.steps);
      const modeByMission = new Map(all.map((m) => [m.id, m.mode]));
      const scoreboard = MEMBERS.map((m) => {
        // External members only score when their real account delivered
        // (equipe mode); in rapido mode the Mestre plays their roles.
        const mine = allSteps.filter(
          (s) =>
            s.member === m.member &&
            (m.member === "mestre" || modeByMission.get(s.missionId) === "equipe"),
        );
        return {
          member: m.member,
          name: m.name,
          role: m.role,
          points: mine.reduce((sum, s) => sum + pointsFor(s.role, s.status), 0),
          entregas: mine.filter(
            (s) => s.status === "entregue" && pointsFor(s.role, s.status) > 0,
          ).length,
        };
      });

      return {
        mission: mission ? toMissionOut(mission) : null,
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
        history: filtered.slice(0, args.historyLimit).map(toMissionOut),
        historyTotal: filtered.length,
        scoreboard,
        settings: toSettingsOut(await getSettings(ctx)),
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
      "Saves panel settings: owner display name, user-confirmed account logins (ChatGPT, Gemini, DeepSeek) and first-run onboarding completion.",
    request: z.object({
      ownerName: z.string().trim().max(60).optional(),
      chatgptReady: z.boolean().optional(),
      geminiReady: z.boolean().optional(),
      deepseekReady: z.boolean().optional(),
      onboarded: z.boolean().optional(),
    }),
    response: z.object({ settings: settingsOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const current = await getSettings(ctx);
      const values = {
        id: 1,
        ownerName:
          args.ownerName !== undefined
            ? args.ownerName || null
            : (current?.ownerName ?? null),
        chatgptReady:
          args.chatgptReady !== undefined
            ? args.chatgptReady
              ? 1
              : 0
            : (current?.chatgptReady ?? 0),
        geminiReady:
          args.geminiReady !== undefined
            ? args.geminiReady
              ? 1
              : 0
            : (current?.geminiReady ?? 0),
        deepseekReady:
          args.deepseekReady !== undefined
            ? args.deepseekReady
              ? 1
              : 0
            : (current?.deepseekReady ?? 0),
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
      return { settings: toSettingsOut(await getSettings(ctx)) };
    },
  }),

  sendOrder: defineAction({
    description:
      "Sends a new order to the team: mode equipe spawns the real Mestre agent commanding ChatGPT, Gemini and DeepSeek; mode rapido runs the roles directly and returns the finished mission. parentMissionId makes it a follow-up of an earlier mission.",
    request: z.object({
      text: z.string().trim().min(1).max(2000),
      mode: z.enum(["equipe", "rapido"]).default("equipe"),
      parentMissionId: z.number().int().positive().optional(),
    }),
    response: z.object({
      missionId: z.number(),
      status: z.string(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.missions);
      const active = all.find(
        (m) => m.status === "executando" || m.status === "aguardando",
      );
      if (active) {
        throw new Error(
          `Já tem uma missão executando (#${active.id}). Espera ela fechar ou cancela antes de mandar outra ordem.`,
        );
      }
      const parent = args.parentMissionId
        ? (all.find((m) => m.id === args.parentMissionId) ?? null)
        : null;
      if (args.parentMissionId && !parent) {
        throw new Error(`Missão #${args.parentMissionId} não existe pra follow-up.`);
      }
      const owner = ownerLabel(await getSettings(ctx));
      const now = new Date();
      const [mission] = await db
        .insert(schema.missions)
        .values({
          parentId: parent?.id ?? null,
          orderText: args.text,
          mode: args.mode,
          status: "executando",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!mission) throw new Error("Não consegui criar a missão.");
      for (const def of STEP_DEFS) {
        await db.insert(schema.steps).values({
          missionId: mission.id,
          member: def.member,
          role: def.role,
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
          ? `Follow-up da missão #${parent.id} recebido: ${args.text}`
          : `Ordem recebida: ${args.text}`,
      );
      await logEvent(ctx, mission.id, "mestre", "status", "Mestre conectado. Recebendo a ordem...");
      ctx.invalidateQueries();

      if (args.mode === "rapido") {
        try {
          await runRapido(ctx, mission.id, args.text, owner, parent);
          return {
            missionId: mission.id,
            status: "concluida",
            message: "Missão cumprida no modo rápido.",
          };
        } catch (e) {
          const msg = e instanceof Error ? e.message : "falha desconhecida";
          await db
            .update(schema.missions)
            .set({ status: "erro", error: msg, updatedAt: new Date(), finishedAt: new Date() })
            .where(eq(schema.missions.id, mission.id));
          await logEvent(ctx, mission.id, "mestre", "erro", `Execução interrompida: ${msg}`);
          ctx.invalidateQueries();
          return { missionId: mission.id, status: "erro", message: msg };
        }
      }

      const spawned = await ctx.agent.spawnTask(
        agentMessage(mission.id, args.text, owner, parent),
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
          `Não consegui acordar o Mestre: ${spawned.error}. Tenta de novo ou usa o modo rápido.`,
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
        "Mestre acordou e assumiu o comando da equipe.",
      );
      ctx.invalidateQueries();
      return {
        missionId: mission.id,
        status: "executando",
        message: "Ordem entregue. O Mestre está comandando a equipe.",
      };
    },
  }),

  retryStep: defineAction({
    description:
      "Retries one blocked or failed member step of a mission: equipe mode wakes the Mestre to call that member again and redo the synthesis; rapido mode re-runs that role directly.",
    request: z.object({
      missionId: z.number().int().positive(),
      stepSort: z.number().int().min(0).max(4),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) throw new Error(`Missão ${args.missionId} não existe.`);
      if (mission.status === "cancelada") {
        throw new Error(
          "Missão cancelada não retoma. Manda uma ordem nova ou um follow-up dela.",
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
          `Já tem uma missão executando (#${otherActive.id}). Espera ela fechar pra retentar esta.`,
        );
      }
      if (mission.status === "executando" || mission.status === "aguardando") {
        throw new Error("Esta missão ainda está executando. Espera fechar pra retentar.");
      }
      const rows = await db
        .select()
        .from(schema.steps)
        .where(eq(schema.steps.missionId, mission.id))
        .orderBy(asc(schema.steps.sort));
      const step = rows.find((s) => s.sort === args.stepSort);
      if (!step) throw new Error("Etapa não encontrada nesta missão.");
      if (step.status !== "bloqueado" && step.status !== "erro") {
        throw new Error(
          `Só dá pra retentar etapa bloqueada ou com erro — esta está "${step.status}".`,
        );
      }
      const owner = ownerLabel(await getSettings(ctx));
      const name = memberName(step.member);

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
        `Retry pedido: chamando ${name} de novo (${step.role}).`,
      );
      ctx.invalidateQueries();

      if (mission.mode === "rapido") {
        try {
          if (step.member !== "mestre") {
            const r = await ctx.inference.complete(
              `Você é o Mestre executando, no modo rápido, o papel de ${step.role} (papel inspirado no ${name}, mas você NÃO é o ${name} e a conta real dele não foi acionada). Ordem original de ${owner}: "${mission.orderText}".${step.taskText ? ` Sua tarefa neste papel: ${step.taskText}.` : ""} Entregue direto o resultado concreto, em português, sem se apresentar como ${name}. Máx. ~300 palavras; se for código, código utilizável.`,
              { schema: z.object({ entrega: z.string().max(8000) }), timeout_secs: 180 },
            );
            await db
              .update(schema.steps)
              .set({ status: "entregue", result: r.entrega, finishedAt: new Date() })
              .where(eq(schema.steps.id, step.id));
            await logEvent(ctx, mission.id, step.member, "entrega", `Papel ${name} entregue pelo Mestre no retry.`);
            const step4 = rows.find((s) => s.sort === 4);
            if (step4) {
              await db
                .update(schema.steps)
                .set({ status: "trabalhando", startedAt: new Date(), finishedAt: null })
                .where(eq(schema.steps.id, step4.id));
            }
            await logEvent(ctx, mission.id, "mestre", "status", "Mestre refazendo a síntese com a nova entrega.");
            ctx.invalidateQueries();
          }
          await rapidoSynthesis(ctx, mission.id, mission.orderText, owner);
          return { ok: true, message: `Retry de ${name} concluído no modo rápido.` };
        } catch (e) {
          const msg = e instanceof Error ? e.message : "falha desconhecida";
          await db
            .update(schema.steps)
            .set({ status: "erro", result: msg, finishedAt: new Date() })
            .where(eq(schema.steps.id, step.id));
          await db
            .update(schema.missions)
            .set({ status: "erro", error: msg, updatedAt: new Date(), finishedAt: new Date() })
            .where(eq(schema.missions.id, mission.id));
          await logEvent(ctx, mission.id, step.member, "erro", `Retry de ${name} falhou: ${msg}`);
          ctx.invalidateQueries();
          return { ok: false, message: msg };
        }
      }

      const spawned = await ctx.agent.spawnTask(retryMessage(mission, step, owner), {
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
          `Não consegui acordar o Mestre pro retry: ${spawned.error}.`,
        );
        ctx.invalidateQueries();
        return { ok: false, message: spawned.error };
      }
      await db
        .update(schema.missions)
        .set({ taskId: spawned.taskId, updatedAt: new Date() })
        .where(eq(schema.missions.id, mission.id));
      ctx.invalidateQueries();
      return { ok: true, message: `Mestre chamando ${name} de novo.` };
    },
  }),

  reportProgress: defineAction({
    description:
      "Callback the Mestre agent calls during a mission to update a member step, append a live log event, and deliver the final result. Reports for cancelled or finished missions are rejected.",
    request: z.object({
      missionId: z.number().int().positive(),
      member: memberEnum.optional(),
      stepSort: z.number().int().min(0).max(4).optional(),
      stepStatus: z
        .enum(["aguardando", "trabalhando", "entregue", "bloqueado", "erro"])
        .optional(),
      taskText: z.string().max(1000).optional(),
      stepResult: z.string().max(12000).optional(),
      eventText: z.string().trim().min(1).max(600),
      missionStatus: z.enum(["executando", "concluida", "erro"]).optional(),
      finalResult: z.string().max(20000).optional(),
    }),
    response: z.object({ ok: z.boolean(), missionStatus: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [mission] = await db
        .select()
        .from(schema.missions)
        .where(eq(schema.missions.id, args.missionId));
      if (!mission) throw new Error(`Missão ${args.missionId} não existe.`);

      // Cancelled/finished missions accept nothing more: a late agent
      // report must not resurrect the mission, overwrite the final
      // result or score points after cancellation.
      if (
        mission.status === "cancelada" ||
        mission.status === "concluida" ||
        mission.status === "erro"
      ) {
        return { ok: false, missionStatus: mission.status };
      }

      if (args.member && (args.stepStatus || args.stepResult || args.taskText)) {
        const rows = await db
          .select()
          .from(schema.steps)
          .where(eq(schema.steps.missionId, args.missionId))
          .orderBy(asc(schema.steps.sort));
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
          ? "fim"
          : args.missionStatus === "erro"
            ? "erro"
            : "status",
        args.eventText,
      );

      let status: string = mission.status;
      if (args.missionStatus) {
        status = args.missionStatus;
        await db
          .update(schema.missions)
          .set({
            status: args.missionStatus,
            finalResult: args.finalResult ?? mission.finalResult,
            error: args.missionStatus === "erro" ? args.eventText : mission.error,
            updatedAt: new Date(),
            finishedAt:
              args.missionStatus === "executando" ? mission.finishedAt : new Date(),
          })
          .where(eq(schema.missions.id, args.missionId));
        if (args.missionStatus === "concluida" && args.finalResult) {
          const rows = await db
            .select()
            .from(schema.steps)
            .where(eq(schema.steps.missionId, args.missionId));
          const sintese = rows.find((s) => s.sort === 4);
          if (sintese && sintese.status !== "entregue") {
            await db
              .update(schema.steps)
              .set({
                status: "entregue",
                result: sintese.result ?? args.finalResult,
                startedAt: sintese.startedAt ?? new Date(),
                finishedAt: new Date(),
              })
              .where(eq(schema.steps.id, sintese.id));
          }
        }
      } else {
        await touchMission(ctx, args.missionId);
      }
      ctx.invalidateQueries();
      return { ok: true, missionStatus: status };
    },
  }),

  requestAccountLogin: defineAction({
    description:
      "Asks the Mestre agent to open the official login screen for one team account (ChatGPT, Gemini or DeepSeek) in its browser so the owner can sign in there; passwords are never asked in chat or in the panel.",
    request: z.object({ member: z.enum(["chatgpt", "gemini", "deepseek"]) }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const domains: Record<string, string> = {
        chatgpt: "chatgpt.com",
        gemini: "gemini.google.com",
        deepseek: "chat.deepseek.com",
      };
      const name = memberName(args.member);
      const owner = ownerLabel(await getSettings(ctx));
      const spawned = await ctx.agent.spawnTask(
        [
          `PAINEL EQUIPE IAs — LOGIN DE CONTA DA EQUIPE.`,
          ``,
          `${owner} tocou em "Pedir login" pro ${name} no painel. Abra a tela oficial do ${name} (${domains[args.member]}) no seu navegador:`,
          `- Se a conta já estiver logada, confirme isso pra ${owner} no chat e peça pra ele marcar "Logado" no painel.`,
          `- Se estiver deslogada, apresente a tela oficial de login pra ele entrar com a conta gratuita dele. Senha só nessa tela oficial — NUNCA peça senha, código ou credencial no chat.`,
          `- Depois que ele entrar, avise pra marcar "Logado" no painel e testar a conexão.`,
          `Seja curto e direto.`,
        ].join("\n"),
        { dedupeKey: `painel-login-${args.member}-${Date.now()}` },
      );
      if (!spawned.ok) {
        return {
          ok: false,
          message: `Não consegui acordar o Mestre pro login do ${name}: ${spawned.error}`,
        };
      }
      return {
        ok: true,
        message: `Pedido enviado: o Mestre vai abrir a tela oficial do ${name}. Entra lá com a tua conta e depois marca "Logado" aqui.`,
      };
    },
  }),

  pingMestre: defineAction({
    description:
      "Real connection test: round-trips a short inference through the Mestre and returns its reply and latency.",
    request: z.object({}),
    response: z.object({ frase: z.string(), latencyMs: z.number() }),
    async handler(ctx) {
      const start = Date.now();
      const r = await ctx.inference.complete(
        "Você é o Mestre, conectado ao painel da equipe. Responda em português, uma frase curta e direta confirmando que está conectado e pronto pra comandar ChatGPT, Gemini e DeepSeek.",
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
      if (!mission) throw new Error(`Missão ${args.missionId} não existe.`);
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
        "Missão cancelada no painel. Etapas pendentes canceladas; qualquer reporte tardio do Mestre será recusado e nada mais pontua. Se uma chamada já estava no meio, ela pode terminar nos bastidores, mas não entra aqui.",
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
          `Missão #${mission.id} está executando — cancela ela antes de apagar.`,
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
