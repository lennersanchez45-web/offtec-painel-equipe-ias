import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

setFailureNoticeText(
  (_error, message) => `Deu ruim: ${message} Tenta de novo.`,
);

type State = ApiResponse<typeof api, "getState">;
type Mission = NonNullable<State["mission"]>;
type Step = State["steps"][number];
type Member = Step["member"];
type Settings = State["settings"];

const MEMBER_META: Record<
  Member,
  { name: string; color: string; role: string; loginDomain?: string }
> = {
  mestre: { name: "MESTRE", color: "#ff6a00", role: "Comando e síntese" },
  chatgpt: {
    name: "ChatGPT",
    color: "#10a37f",
    role: "Estratégia e estrutura",
    loginDomain: "chatgpt.com",
  },
  gemini: {
    name: "Gemini",
    color: "#8ab4ff",
    role: "Visual e ideias",
    loginDomain: "gemini.google.com",
  },
  deepseek: {
    name: "DeepSeek",
    color: "#5b7fff",
    role: "Código e lógica",
    loginDomain: "chat.deepseek.com",
  },
};
const MEMBER_ORDER: Member[] = ["mestre", "chatgpt", "gemini", "deepseek"];
const EXTERNAL: Member[] = ["chatgpt", "gemini", "deepseek"];

const SUGGESTIONS = [
  "Criem um mini jogo da cobrinha jogável no celular fraco, em um único HTML, e me entreguem o código pronto",
  "Julguem essa ideia e votem com nota: vale executar ou não? Sejam duros e digam o porquê",
  "Montem um plano completo pra tirar um projeto do papel esta semana, com tarefas de cada um",
  "Escrevam um roteiro curto mostrando só este painel trabalhando, com hook nos primeiros 2 segundos",
];

/** Distinct drawn glyph per member (identity by shape + color + name). */
function MemberGlyph({ member, size = 22 }: { member: Member; size?: number }) {
  const color = MEMBER_META[member].color;
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    "aria-hidden": true as const,
  };
  if (member === "mestre") {
    return (
      <svg {...common} fill={color}>
        <path d="M3 18.5h18L19.6 8.2l-4.7 3.6L12 5.4l-2.9 6.4-4.7-3.6L3 18.5zm0 2h18v1.6H3V20.5z" />
      </svg>
    );
  }
  if (member === "chatgpt") {
    return (
      <svg {...common} fill="none" stroke={color} strokeWidth="1.9">
        <path d="M12 2.8 20 7.4v9.2l-8 4.6-8-4.6V7.4l8-4.6z" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="3.1" fill={color} stroke="none" />
      </svg>
    );
  }
  if (member === "gemini") {
    return (
      <svg {...common} fill={color}>
        <path d="M11 2c.7 5.2 2.3 6.8 7.5 7.5-5.2.7-6.8 2.3-7.5 7.5-.7-5.2-2.3-6.8-7.5-7.5C8.7 8.8 10.3 7.2 11 2z" />
        <path d="M18.6 14.6c.35 2.5 1.1 3.25 3.6 3.6-2.5.35-3.25 1.1-3.6 3.6-.35-2.5-1.1-3.25-3.6-3.6 2.5-.35 3.25-1.1 3.6-3.6z" opacity="0.75" />
      </svg>
    );
  }
  return (
    <svg {...common} fill={color}>
      <path d="M2.5 15.5c3.2-5.8 8.4-9 14.6-9.4 1.9-.1 3.4.3 4.4 1.1-1.5.5-2.5 1.5-3 3-.4 1.3-1.4 2.3-2.8 2.9-4.3 1.9-9.2 2.6-13.2 2.4z" />
      <path d="M4 18.6c4.5 1 9.4.4 13.6-1.7-1 2.2-3.4 3.6-6.4 3.9-2.7.3-5.4-.5-7.2-2.2z" opacity="0.7" />
      <circle cx="17.4" cy="9.6" r="1" fill="#0a0a0c" />
    </svg>
  );
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}min ${String(r).padStart(2, "0")}s` : `${r}s`;
}

const STEP_STATUS_LABEL: Record<Step["status"], string> = {
  aguardando: "aguardando",
  trabalhando: "trabalhando",
  entregue: "entregou",
  bloqueado: "bloqueado",
  erro: "erro",
  cancelada: "cancelada",
};
const MISSION_STATUS_LABEL: Record<Mission["status"], string> = {
  aguardando: "aguardando",
  executando: "executando",
  concluida: "missão cumprida",
  erro: "erro",
  cancelada: "cancelada",
};

function loginReady(member: Member, settings: Settings | undefined): boolean {
  if (!settings) return false;
  if (member === "chatgpt") return settings.chatgptReady;
  if (member === "gemini") return settings.geminiReady;
  if (member === "deepseek") return settings.deepseekReady;
  return true;
}

function memberStatus(
  member: Member,
  steps: Step[],
  mission: Mission | null,
  settings: Settings | undefined,
): { label: string; working: boolean; done: boolean; bad: boolean; detail: string } {
  const rapidoRole = mission?.mode === "rapido" && member !== "mestre";
  const mine = steps.filter((s) => s.member === member);
  const working = mine.find((s) => s.status === "trabalhando");
  if (working) {
    return {
      label: rapidoRole ? "MESTRE NO PAPEL" : "TRABALHANDO",
      working: true,
      done: false,
      bad: false,
      detail: working.taskText ?? "",
    };
  }
  const bad = mine.find((s) => s.status === "bloqueado" || s.status === "erro");
  const delivered = mine.filter((s) => s.status === "entregue");
  const cancelled = mine.find((s) => s.status === "cancelada");
  if (bad && delivered.length === 0) {
    return {
      label: bad.status === "bloqueado" ? "BLOQUEADO" : "ERRO",
      working: false,
      done: false,
      bad: true,
      detail: bad.result ?? "Sem resposta nesta missão",
    };
  }
  if (delivered.length > 0 && mission && mission.status !== "executando") {
    return {
      label: rapidoRole ? "PAPEL ENTREGUE" : "ENTREGOU",
      working: false,
      done: true,
      bad: false,
      detail: rapidoRole
        ? "Papel executado pelo Mestre — conta externa não acionada"
        : "Entrega registrada nesta missão",
    };
  }
  if (delivered.length > 0 && member !== "mestre") {
    return {
      label: rapidoRole ? "PAPEL ENTREGUE" : "ENTREGOU",
      working: false,
      done: true,
      bad: false,
      detail: rapidoRole ? "Papel executado pelo Mestre" : "Aguardando a síntese",
    };
  }
  if (mission && (mission.status === "executando" || mission.status === "aguardando")) {
    return {
      label: member === "mestre" ? "COMANDANDO" : "NA FILA",
      working: member === "mestre",
      done: false,
      bad: false,
      detail:
        member === "mestre"
          ? "Plano entregue, equipe trabalhando"
          : "Esperando o Mestre despachar",
    };
  }
  if (cancelled && mission?.status === "cancelada") {
    return {
      label: "CANCELADO",
      working: false,
      done: false,
      bad: false,
      detail: "Etapa cancelada antes de entregar",
    };
  }
  if (mission && mine.length > 0 && member !== "mestre") {
    return {
      label: "NÃO ACIONADO",
      working: false,
      done: false,
      bad: false,
      detail: "Não foi chamado nesta missão",
    };
  }
  // Idle, no mission on screen: never presume a login we did not verify.
  if (member === "mestre") {
    return {
      label: "AGUARDANDO ORDEM",
      working: false,
      done: false,
      bad: false,
      detail: "Manda a ordem que ele comanda a equipe",
    };
  }
  const ready = loginReady(member, settings);
  return {
    label: ready ? "LOGIN CONFIRMADO" : "LOGIN NÃO CONFIRMADO",
    working: false,
    done: ready,
    bad: false,
    detail: ready
      ? "Confirmado por você na configuração"
      : "Confirma o login na configuração abaixo",
  };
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

function IconBolt() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z" />
    </svg>
  );
}
function IconExpand() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}
function IconSend() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3.4 20.4 21.8 12 3.4 3.6l-.01 6.53L14 12 3.39 13.87l.01 6.53z" />
    </svg>
  );
}
function IconDownload() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5M4 20h16" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Inline markdown: code, links, bold, italic, strikethrough. */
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
      if (/^https?:\/\//.test(url)) {
        out.push(
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-[#8ab4ff] underline underline-offset-2"
          >
            {label || url}
          </a>,
        );
      } else {
        out.push(<span key={key}>{label}</span>);
      }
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

/** Full-enough markdown renderer for the team's deliveries. */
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
    // Code fence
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
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
            {code.join("\n")}
          </pre>
        </div>,
      );
      continue;
    }
    // Table: header row + separator row
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|?$/.test((lines[i + 1] ?? "").trim()) &&
      (lines[i + 1] ?? "").includes("-")
    ) {
      const splitRow = (row: string) =>
        row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = splitRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("|") && (lines[i] ?? "").trim()) {
        rows.push(splitRow(lines[i] ?? ""));
        i += 1;
      }
      blocks.push(
        <div key={nextKey()} className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="bg-white/5">
                {head.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-bold whitespace-nowrap">
                    {renderInline(h, `th${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-t border-[var(--border)]">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 align-top">
                      {renderInline(cell, `td${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={nextKey()} className="border-[var(--border)]" />);
      i += 1;
      continue;
    }
    // Heading
    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = (heading[1] ?? "#").length;
      const cls =
        level === 1
          ? "text-lg font-black tracking-tight"
          : level === 2
            ? "text-base font-black tracking-tight"
            : "text-sm font-black tracking-wide";
      blocks.push(
        <p key={nextKey()} className={`${cls} pt-1`}>
          {renderInline(heading[2] ?? "", `h${key}`)}
        </p>,
      );
      i += 1;
      continue;
    }
    // Blockquote group
    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quote.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={nextKey()}
          className="border-l-[3px] border-[var(--dim)] pl-3 font-semibold"
        >
          {quote.map((q, qi) => (
            <p key={qi}>{renderInline(q, `q${qi}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }
    // Lists (unordered, ordered, task)
    if (/^([-*+]|\d+[.)])\s+/.test(trimmed)) {
      const ordered = /^\d+[.)]\s+/.test(trimmed);
      const items: { text: string; task: boolean | null; indent: number }[] = [];
      while (i < lines.length) {
        const raw = lines[i] ?? "";
        const m = raw.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!m) break;
        let itemText = m[3] ?? "";
        let task: boolean | null = null;
        const taskMatch = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          task = (taskMatch[1] ?? " ").toLowerCase() === "x";
          itemText = taskMatch[2] ?? "";
        }
        items.push({ text: itemText, task, indent: Math.min(3, Math.floor((m[1] ?? "").length / 2)) });
        i += 1;
      }
      const ListTag = ordered ? "ol" : "ul";
      blocks.push(
        <ListTag key={nextKey()} className={ordered ? "list-decimal space-y-1 pl-5" : "space-y-1"}>
          {items.map((item, ii) => (
            <li
              key={ii}
              className={ordered ? "" : "flex gap-2"}
              style={{ marginLeft: item.indent * 16 }}
            >
              {!ordered &&
                (item.task !== null ? (
                  <span aria-hidden="true" className="shrink-0">
                    {item.task ? "☑" : "☐"}
                  </span>
                ) : (
                  <span aria-hidden="true" className="shrink-0 text-[var(--dim)]">
                    •
                  </span>
                ))}
              <span className="min-w-0">{renderInline(item.text, `li${key}-${ii}`)}</span>
            </li>
          ))}
        </ListTag>,
      );
      continue;
    }
    // Paragraph (join consecutive plain lines)
    const para: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = (lines[i] ?? "").trim();
      if (
        !next ||
        next.startsWith("```") ||
        next.startsWith("#") ||
        next.startsWith(">") ||
        /^([-*+]|\d+[.)])\s+/.test(next) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next)
      ) {
        break;
      }
      para.push(next);
      i += 1;
    }
    blocks.push(
      <p key={nextKey()}>
        {para.map((p, pi) => (
          <span key={pi}>
            {pi > 0 && <br />}
            {renderInline(p, `p${key}-${pi}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="space-y-2.5 [overflow-wrap:anywhere]">{blocks}</div>;
}

function ConfigPanel({
  idPrefix,
  settings,
  onSave,
  saving,
  pingResult,
  pingPending,
  onPing,
  onFirstOrder,
  onConclude,
  onRequestLogin,
  loginRequesting,
}: {
  idPrefix: string;
  settings: Settings;
  onSave: (patch: {
    ownerName?: string;
    chatgptReady?: boolean;
    geminiReady?: boolean;
    deepseekReady?: boolean;
    onboarded?: boolean;
  }) => void;
  saving: boolean;
  pingResult: string;
  pingPending: boolean;
  onPing: () => void;
  onFirstOrder?: () => void;
  onConclude?: () => void;
  onRequestLogin: (member: Member) => void;
  loginRequesting: Member | null;
}) {
  const [name, setName] = useState(settings.ownerName ?? "");
  useEffect(() => {
    setName(settings.ownerName ?? "");
  }, [settings.ownerName]);

  const readyCount = EXTERNAL.filter((m) => loginReady(m, settings)).length;

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
          1 · Como o Mestre te chama
        </p>
        <div className="mt-2 flex gap-2">
          <label htmlFor={`${idPrefix}-nome`} className="sr-only">
            Seu nome
          </label>
          <input
            id={`${idPrefix}-nome`}
            {...FIELDS.updateSettings.ownerName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Seu nome ou apelido"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[#0a0a0c] px-3.5 text-base outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          <button
            type="button"
            aria-label="Salvar nome"
            disabled={saving || name.trim() === (settings.ownerName ?? "")}
            onClick={() => onSave({ ownerName: name.trim() })}
            className="shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-black text-[var(--on-accent)] disabled:opacity-40"
          >
            Salvar
          </button>
        </div>
      </div>

      <div>
        <p className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
          2 · Login das contas da equipe ({readyCount}/3 confirmados)
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
          Pede pro seu Muse conectar cada conta: ele abre a tela oficial de
          login no navegador dele e você entra com a sua conta gratuita lá.{" "}
          <strong className="text-[var(--text)]">
            Senha só na tela oficial — nunca no chat e nunca neste painel.
          </strong>{" "}
          Confira o endereço oficial antes de digitar qualquer senha e marca
          aqui o que já estiver logado.
        </p>
        <ul className="mt-3 space-y-2">
          {EXTERNAL.map((member) => {
            const meta = MEMBER_META[member];
            const ready = loginReady(member, settings);
            const field =
              member === "chatgpt"
                ? "chatgptReady"
                : member === "gemini"
                  ? "geminiReady"
                  : "deepseekReady";
            return (
              <li
                key={member}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[#0a0a0c] px-3.5 py-3"
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ background: `${meta.color}1f` }}
                >
                  <MemberGlyph member={member} />
                </span>
                <span className="min-w-32 flex-1">
                  <span className="block text-sm font-black whitespace-nowrap">{meta.name}</span>
                  <span className="block font-mono text-[11px] text-[var(--dim)]">
                    tela oficial: {meta.loginDomain}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Pedir ao Muse a tela oficial de login do ${meta.name}`}
                  onClick={() => onRequestLogin(member)}
                  disabled={loginRequesting !== null}
                  className="shrink-0 rounded-full border border-[var(--border)] px-3 py-2 text-xs font-bold disabled:opacity-50"
                >
                  {loginRequesting === member ? "Pedindo..." : "Pedir login"}
                </button>
                <label
                  htmlFor={`${idPrefix}-${member}`}
                  className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-bold"
                >
                  <input
                    id={`${idPrefix}-${member}`}
                    type="checkbox"
                    checked={ready}
                    disabled={saving}
                    onChange={(e) => onSave({ [field]: e.target.checked })}
                    className="h-5 w-5 accent-[#ff6a00]"
                  />
                  Logado
                </label>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <p className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
          3 · Testar a conexão com o Mestre
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-label="Testar conexão com o Mestre na configuração"
            onClick={onPing}
            disabled={pingPending}
            className="flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[#0a0a0c] px-4 py-2.5 text-sm font-bold disabled:opacity-50"
          >
            <span className="text-[var(--accent)]">
              <IconBolt />
            </span>
            {pingPending ? "Testando..." : "Testar conexão"}
          </button>
          {pingResult && (
            <p role="status" className="min-w-0 font-mono text-xs text-[#2ee06f]">
              {pingResult}
            </p>
          )}
        </div>
      </div>

      {(onFirstOrder || onConclude) && (
        <div>
          <p className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
            4 · Primeira ordem
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
            Manda uma ordem curta pra ver a equipe trabalhando: cards
            acendendo, log rolando e resultado voltando com consenso.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {onFirstOrder && (
              <button
                type="button"
                aria-label="Preencher uma primeira ordem de teste"
                onClick={onFirstOrder}
                className="rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-black text-[var(--on-accent)]"
              >
                Preparar primeira ordem
              </button>
            )}
            {onConclude && (
              <button
                type="button"
                aria-label="Concluir configuração inicial"
                onClick={onConclude}
                className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-bold"
              >
                Concluir configuração
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [order, setOrder] = useState("");
  const [mode, setMode] = useState<"equipe" | "rapido">("equipe");
  const [orderError, setOrderError] = useState("");
  const [notice, setNotice] = useState("");
  const [pingResult, setPingResult] = useState("");
  const [pingAt, setPingAt] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState("");
  const [openStep, setOpenStep] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [search, setSearch] = useState("");
  const [historyLimit, setHistoryLimit] = useState(30);
  const [followUp, setFollowUp] = useState<{ id: number; orderText: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const feedRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef<HTMLTextAreaElement>(null);
  const stickFeed = useRef(true);

  const state = useQuery({
    queryKey: ["state", selectedId, search, historyLimit],
    queryFn: () =>
      api.getState({
        ...(selectedId ? { missionId: selectedId } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        historyLimit,
      }),
    refetchInterval: (query) => {
      const m = query.state.data?.mission;
      const active =
        query.state.data?.activeMissionId != null ||
        m?.status === "executando" ||
        m?.status === "aguardando";
      return active ? 2000 : 12000;
    },
  });

  const data = state.data;
  const mission = data?.mission ?? null;
  const settings = data?.settings;
  const ownerName = settings?.ownerName?.trim() || null;
  const steps = useMemo(() => data?.steps ?? [], [data]);
  const events = useMemo(() => data?.events ?? [], [data]);
  const isActive =
    mission != null &&
    (mission.status === "executando" || mission.status === "aguardando");
  const anyActive = data?.activeMissionId != null;
  const viewingOld = selectedId != null && mission?.id === selectedId && !isActive;

  useEffect(() => {
    if (!isActive) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isActive]);

  useEffect(() => {
    const el = feedRef.current;
    if (el && stickFeed.current) el.scrollTop = el.scrollHeight;
  }, [events.length]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });

  const send = useMutation({
    mutationFn: (args: {
      text: string;
      mode: "equipe" | "rapido";
      parentMissionId?: number;
    }) => api.sendOrder(args),
    onSuccess: (r) => {
      setOrder("");
      setOrderError("");
      setSelectedId(null);
      setOpenStep(null);
      setFollowUp(null);
      setConfirmCancel(false);
      stickFeed.current = true;
      setNotice(r.message);
      invalidate();
    },
    onError: (e) => {
      setOrderError(e instanceof Error ? e.message : "Não consegui mandar a ordem.");
    },
    onSettled: invalidate,
  });

  const ping = useMutation({
    mutationFn: () => api.pingMestre({}),
    onSuccess: (r) => {
      setPingResult(`"${r.frase}" — resposta em ${(r.latencyMs / 1000).toFixed(1)}s`);
      setPingAt(Date.now());
    },
    onError: () => {
      setPingResult("O teste falhou. Tenta de novo em alguns segundos.");
      setPingAt(null);
    },
  });

  const cancel = useMutation({
    mutationFn: (missionId: number) => api.cancelMission({ missionId }),
    onSuccess: (r) => {
      setConfirmCancel(false);
      setNotice(
        r.ok
          ? "Missão cancelada de verdade: nada mais entra no painel nem pontua."
          : "Essa missão já tinha fechado.",
      );
      invalidate();
    },
    onError: () => {},
    onSettled: invalidate,
  });

  const del = useMutation({
    mutationFn: (missionId: number) => api.deleteMission({ missionId }),
    onSuccess: (_r, missionId) => {
      if (selectedId === missionId) setSelectedId(null);
      setConfirmDelete(null);
      invalidate();
    },
    onError: () => {},
    onSettled: invalidate,
  });

  const retry = useMutation({
    mutationFn: (args: { missionId: number; stepSort: number }) => api.retryStep(args),
    onSuccess: (r) => {
      setNotice(r.message);
      setSelectedId(null);
      stickFeed.current = true;
      invalidate();
    },
    onError: (e) => {
      setNotice(e instanceof Error ? e.message : "Não consegui retentar.");
    },
    onSettled: invalidate,
  });

  const [loginRequesting, setLoginRequesting] = useState<Member | null>(null);
  const requestLogin = useMutation({
    mutationFn: (member: Member) =>
      api.requestAccountLogin({
        member: member as "chatgpt" | "gemini" | "deepseek",
      }),
    onMutate: (member) => setLoginRequesting(member),
    onSuccess: (r) => setNotice(r.message),
    onError: (e) =>
      setNotice(e instanceof Error ? e.message : "Não consegui pedir o login."),
    onSettled: () => setLoginRequesting(null),
  });

  const saveSettings = useMutation({
    mutationFn: (patch: {
      ownerName?: string;
      chatgptReady?: boolean;
      geminiReady?: boolean;
      deepseekReady?: boolean;
      onboarded?: boolean;
    }) => api.updateSettings(patch),
    onSuccess: () => invalidate(),
    onError: () => {},
    onSettled: invalidate,
  });

  const resolved = steps.filter((s) =>
    ["entregue", "bloqueado", "erro", "cancelada"].includes(s.status),
  ).length;
  const progress = steps.length ? Math.round((resolved / steps.length) * 100) : 0;

  const elapsed = mission
    ? (mission.finishedAt ? new Date(mission.finishedAt).getTime() : now) -
      new Date(mission.createdAt).getTime()
    : 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = order.trim();
    if (!text) {
      setOrderError("Escreve a ordem primeiro — o que a equipe tem que fazer?");
      return;
    }
    if (anyActive) {
      setOrderError("Já tem missão executando. Espera fechar ou cancela.");
      return;
    }
    setOrderError("");
    setNotice("");
    send.mutate({
      text,
      mode,
      ...(followUp ? { parentMissionId: followUp.id } : {}),
    });
  }

  async function doCopy(key: string, text: string) {
    const ok = await copyText(text);
    setCopiedKey(ok ? key : "");
    if (ok) setTimeout(() => setCopiedKey(""), 2000);
  }

  function exportMission() {
    if (!mission) return;
    const lines: string[] = [
      `# Missão #${mission.id} — Painel Equipe IAs v${data?.version ?? ""}`,
      "",
      `- Modo: ${mission.mode === "equipe" ? "Equipe Real" : "Rápido (papéis executados pelo Mestre)"}`,
      `- Status: ${MISSION_STATUS_LABEL[mission.status]}`,
      `- Criada: ${new Date(mission.createdAt).toLocaleString("pt-BR")}`,
      ...(mission.parentId ? [`- Follow-up da missão #${mission.parentId}`] : []),
      "",
      "## Ordem",
      "",
      mission.orderText,
      "",
    ];
    if (mission.finalResult) {
      lines.push("## Resultado final", "", mission.finalResult, "");
    }
    lines.push("## Etapas da equipe", "");
    for (const step of steps) {
      const meta = MEMBER_META[step.member];
      const label =
        mission.mode === "rapido" && step.member !== "mestre"
          ? `Papel ${meta.name} (executado pelo Mestre)`
          : meta.name;
      lines.push(`### ${label} — ${step.role} (${STEP_STATUS_LABEL[step.status]})`, "");
      if (step.taskText) lines.push(`Tarefa: ${step.taskText}`, "");
      if (step.result) lines.push(step.result, "");
    }
    lines.push("## Log", "");
    for (const ev of events) {
      const who = ev.member ? MEMBER_META[ev.member].name : "você";
      lines.push(`- ${fmtTime(ev.createdAt)} · ${who} · ${ev.text}`);
    }
    lines.push("");
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `missao-${mission.id}-painel-equipe-ias.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function startFollowUp() {
    if (!mission) return;
    setFollowUp({ id: mission.id, orderText: mission.orderText });
    setMode(mission.mode);
    setOrderError("");
    orderRef.current?.focus();
    orderRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const scoreOf = (member: Member) =>
    data?.scoreboard.find((s) => s.member === member);

  const headerStatus = anyActive
    ? {
        label: "MESTRE EXECUTANDO",
        detail: `Missão #${data?.activeMissionId} em andamento — acompanha os cards e o log.`,
        color: "#ff6a00",
        pulse: true,
      }
    : pingAt
      ? {
          label: "MESTRE CONECTADO",
          detail: `Conexão testada às ${fmtTime(new Date(pingAt).toISOString())}. Você manda a ordem, ele comanda ChatGPT, Gemini e DeepSeek por trás.`,
          color: "#2ee06f",
          pulse: false,
        }
      : {
          label: "MESTRE AGUARDANDO",
          detail:
            "Você manda a ordem, ele comanda ChatGPT, Gemini e DeepSeek por trás. Testa a conexão pra confirmar agora.",
          color: "#9a958c",
          pulse: false,
        };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Top status bar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-3">
          <div className="flex items-center gap-3">
            <span
              className={`h-3 w-3 shrink-0 rounded-full ${headerStatus.pulse ? "pulse-dot" : ""}`}
              style={{ background: headerStatus.color }}
              aria-hidden="true"
            />
            <p className="min-w-0 flex-1 text-sm font-black tracking-wide">
              {headerStatus.label}
              <span className="ml-2 font-mono text-[11px] font-normal whitespace-nowrap text-[var(--dim)]">
                executor real · v{data?.version ?? "2.0.0"}
              </span>
            </p>
            <button
              type="button"
              aria-label="Testar conexão com o Mestre"
              onClick={() => ping.mutate()}
              disabled={ping.isPending}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-bold text-[var(--text)] disabled:opacity-50"
            >
              <span className="text-[var(--accent)]">
                <IconBolt />
              </span>
              {ping.isPending ? (
                "Testando..."
              ) : (
                <>
                  <span className="sm:hidden">Testar</span>
                  <span className="hidden sm:inline">Testar conexão</span>
                </>
              )}
            </button>
            <button
              type="button"
              aria-label="Tela cheia"
              onClick={toggleFullscreen}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-bold"
            >
              <IconExpand />
              <span className="hidden sm:inline">Tela cheia</span>
            </button>
          </div>
          <p className="mt-1 pl-6 text-xs leading-relaxed text-[var(--dim)]">
            {headerStatus.detail}
          </p>
          {pingResult && (
            <p role="status" className="mt-1 pl-6 font-mono text-xs break-words text-[#2ee06f]">
              {pingResult}
            </p>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-64 lg:pb-52">
        {state.isPending && (
          <p className="py-16 text-center font-mono text-sm text-[var(--dim)]">
            Abrindo o painel...
          </p>
        )}
        {state.isError && (
          <div className="py-16 text-center">
            <p className="text-sm text-[#ff6b6b]">Não consegui abrir o painel.</p>
            <button
              type="button"
              onClick={() => state.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-black text-[var(--on-accent)]"
            >
              Tentar de novo
            </button>
          </div>
        )}

        {data && settings && (
          <>
            {/* First-run onboarding */}
            {!settings.onboarded && (
              <section
                aria-label="Configuração inicial"
                className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
              >
                <h2 className="text-lg font-black tracking-tight">
                  Primeira vez aqui{ownerName ? `, ${ownerName}` : ""}? Configura em 1 minuto
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                  Este painel é o teu posto de comando: você manda a ordem aqui
                  e o teu Muse, por trás, comanda ChatGPT, Gemini e DeepSeek
                  nas tuas contas gratuitas e traz a resposta com consenso.
                </p>
                <div className="mt-5">
                  <ConfigPanel
                    idPrefix="onboarding"
                    settings={settings}
                    onSave={(patch) => saveSettings.mutate(patch)}
                    saving={saveSettings.isPending}
                    pingResult={pingResult}
                    pingPending={ping.isPending}
                    onPing={() => ping.mutate()}
                    onFirstOrder={() => {
                      setOrder(SUGGESTIONS[1] ?? "");
                      setOrderError("");
                      orderRef.current?.focus();
                      orderRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      });
                    }}
                    onConclude={() => saveSettings.mutate({ onboarded: true })}
                    onRequestLogin={(m) => requestLogin.mutate(m)}
                    loginRequesting={loginRequesting}
                  />
                </div>
              </section>
            )}

            {/* Scoreboard */}
            <section aria-label="Placar da equipe" className="mt-4">
              <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-4">
                {MEMBER_ORDER.map((member, idx) => {
                  const s = scoreOf(member);
                  const meta = MEMBER_META[member];
                  return (
                    <div
                      key={member}
                      className={`px-3 py-3 text-center ${
                        idx % 2 === 0 ? "border-r border-[var(--border)]" : ""
                      } ${idx < 2 ? "border-b border-[var(--border)] sm:border-b-0" : ""} ${
                        idx === 1 ? "sm:border-r" : ""
                      }`}
                    >
                      <p className="flex items-center justify-center gap-1.5 font-mono text-[11px] font-bold tracking-widest uppercase">
                        <MemberGlyph member={member} size={14} />
                        <span style={{ color: meta.color }}>{meta.name}</span>
                      </p>
                      <p className="text-3xl font-black tabular-nums">{s?.points ?? 0}</p>
                      <p className="font-mono text-[10px] text-[var(--dim)]">
                        {s?.entregas ?? 0} entrega{(s?.entregas ?? 0) === 1 ? "" : "s"} · pontos
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Member cards */}
            <section aria-label="Equipe" className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {MEMBER_ORDER.map((member) => {
                const meta = MEMBER_META[member];
                const st = memberStatus(member, steps, mission, settings);
                return (
                  <article
                    key={member}
                    className={`rounded-2xl border bg-[var(--surface)] p-3.5 ${
                      st.working ? "card-working" : ""
                    }`}
                    style={
                      {
                        borderColor: st.working ? meta.color : "var(--border)",
                        "--glow": meta.color,
                        opacity: st.bad ? 0.8 : 1,
                      } as React.CSSProperties
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        aria-hidden="true"
                        className="flex h-11 w-11 items-center justify-center rounded-xl"
                        style={{ background: `${meta.color}1f` }}
                      >
                        <MemberGlyph member={member} size={24} />
                      </span>
                      <span
                        className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${st.working ? "pulse-dot" : ""}`}
                        style={{
                          background: st.bad
                            ? "#ff4545"
                            : st.working
                              ? meta.color
                              : st.done
                                ? "#2ee06f"
                                : "#55555f",
                        }}
                        aria-hidden="true"
                      />
                    </div>
                    <h2 className="mt-2.5 text-base leading-tight font-black tracking-tight break-words">
                      {meta.name}
                    </h2>
                    <p className="text-xs text-[var(--dim)]">{meta.role}</p>
                    <p
                      className="mt-2 font-mono text-[10px] leading-snug font-bold tracking-wider break-words"
                      style={{
                        color: st.bad
                          ? "#ff6b6b"
                          : st.working
                            ? meta.color
                            : st.done
                              ? "#2ee06f"
                              : "var(--dim)",
                      }}
                    >
                      {st.label}
                    </p>
                    {st.detail && (
                      <p className="mt-1 line-clamp-3 text-xs leading-snug text-[var(--dim)]">
                        {st.detail}
                      </p>
                    )}
                  </article>
                );
              })}
            </section>

            <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
              {mission?.mode === "rapido"
                ? "Esta missão foi no modo rápido: o Mestre executou os papéis de estratégia, visual e código direto, sem acionar as contas reais de ChatGPT, Gemini e DeepSeek — por isso eles não pontuam nela. No modo Equipe Real, quem responde são as suas contas logadas."
                : "ChatGPT, Gemini e DeepSeek respondem pelas suas contas logadas no navegador do Mestre. Se uma sessão cair ou bater o limite, o card mostra o bloqueio — resposta nenhuma é inventada."}
            </p>

            {/* Mission */}
            {mission ? (
              <section aria-label="Missão" className="mt-5">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
                      Missão #{mission.id}
                      {mission.parentId ? ` · follow-up da #${mission.parentId}` : ""}
                    </span>
                    <span className="rounded-full border border-[var(--border)] px-2 py-0.5 font-mono text-[10px] text-[var(--dim)]">
                      {mission.mode === "equipe" ? "EQUIPE REAL" : "MODO RÁPIDO"}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                      style={{
                        background:
                          mission.status === "concluida"
                            ? "#2ee06f22"
                            : mission.status === "erro" || mission.status === "cancelada"
                              ? "#ff454522"
                              : "#ff6a0022",
                        color:
                          mission.status === "concluida"
                            ? "#2ee06f"
                            : mission.status === "erro" || mission.status === "cancelada"
                              ? "#ff6b6b"
                              : "#ff8a3d",
                      }}
                    >
                      {MISSION_STATUS_LABEL[mission.status].toUpperCase()}
                    </span>
                    <span className="ml-auto font-mono text-xs text-[var(--dim)] tabular-nums">
                      {fmtDuration(elapsed)}
                    </span>
                    {isActive &&
                      (confirmCancel ? (
                        <>
                          <button
                            type="button"
                            aria-label="Confirmar cancelamento da missão"
                            onClick={() => cancel.mutate(mission.id)}
                            disabled={cancel.isPending}
                            className="rounded-full bg-[#ff4545] px-3 py-1.5 text-xs font-black text-white disabled:opacity-50"
                          >
                            Cancelar mesmo
                          </button>
                          <button
                            type="button"
                            aria-label="Desistir de cancelar"
                            onClick={() => setConfirmCancel(false)}
                            className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
                          >
                            Voltar
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          aria-label="Cancelar missão"
                          onClick={() => setConfirmCancel(true)}
                          className="rounded-full border border-[#ff454566] px-3 py-1.5 text-xs font-bold text-[#ff6b6b]"
                        >
                          Cancelar
                        </button>
                      ))}
                  </div>
                  <p className="mt-2 text-base leading-snug font-bold break-words">
                    {mission.orderText}
                  </p>
                  <div
                    className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#17171c]"
                    role="progressbar"
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`Progresso da missão: ${progress}%`}
                  >
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-700"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] text-[var(--dim)]">
                    {progress}% — {steps.filter((s) => s.status === "entregue").length} de{" "}
                    {steps.length} etapas entregues
                    {isActive ? " · atualizando ao vivo" : ""}
                  </p>
                  {mission.error && mission.status === "erro" && (
                    <div className="mt-3 rounded-xl border border-[#ff454544] bg-[#ff454511] p-3">
                      <p className="text-sm break-words text-[#ff9a9a]">{mission.error}</p>
                      <button
                        type="button"
                        aria-label="Tentar a missão de novo"
                        onClick={() =>
                          send.mutate({ text: mission.orderText, mode: mission.mode })
                        }
                        disabled={send.isPending || anyActive}
                        className="mt-2 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-black text-[var(--on-accent)] disabled:opacity-50"
                      >
                        Tentar de novo
                      </button>
                    </div>
                  )}
                  {!isActive && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        aria-label="Pedir ajuste como follow-up desta missão"
                        onClick={startFollowUp}
                        className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold"
                      >
                        Pedir ajuste (follow-up)
                      </button>
                      <button
                        type="button"
                        aria-label="Exportar missão completa em Markdown"
                        onClick={exportMission}
                        className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold"
                      >
                        <IconDownload /> Exportar .md
                      </button>
                    </div>
                  )}
                </div>

                {/* Final result */}
                {mission.finalResult && (
                  <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 flex-1 text-sm font-black tracking-wide uppercase">
                        <span className="mr-2 text-[#2ee06f]" aria-hidden="true">
                          ✓
                        </span>
                        Resultado final
                      </h3>
                      <button
                        type="button"
                        aria-label="Copiar resultado final"
                        onClick={() => doCopy("final", mission.finalResult ?? "")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
                      >
                        {copiedKey === "final" ? "Copiado!" : "Copiar"}
                      </button>
                      <button
                        type="button"
                        aria-label="Exportar resultado em Markdown"
                        onClick={exportMission}
                        className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
                      >
                        <IconDownload /> Exportar
                      </button>
                    </div>
                    <div className="mt-2 text-sm leading-relaxed">
                      <RichText text={mission.finalResult} />
                    </div>
                  </div>
                )}

                <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
                  {/* Live log — full history, no cap */}
                  <div className="min-w-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[#0a0a0c] p-4">
                    <h3 className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
                      Log ao vivo · {events.length} registro{events.length === 1 ? "" : "s"}
                    </h3>
                    <div
                      ref={feedRef}
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        stickFeed.current =
                          el.scrollHeight - el.scrollTop - el.clientHeight < 60;
                      }}
                      className="mt-2 max-h-72 overflow-y-auto pr-1"
                      aria-live="polite"
                    >
                      {events.length === 0 && (
                        <p className="font-mono text-xs text-[var(--dim)]">
                          Aguardando o Mestre reportar...
                        </p>
                      )}
                      <ul className="space-y-1.5">
                        {events.map((ev) => (
                          <li key={ev.id} className="log-in flex gap-2 font-mono text-xs leading-relaxed">
                            <span className="shrink-0 text-[var(--dim)] tabular-nums">
                              {fmtTime(ev.createdAt)}
                            </span>
                            <span
                              className="shrink-0 font-bold"
                              style={{
                                color: ev.member
                                  ? MEMBER_META[ev.member].color
                                  : "var(--dim)",
                              }}
                            >
                              {ev.member ? MEMBER_META[ev.member].name : "você"}
                            </span>
                            <span className="min-w-0 [overflow-wrap:anywhere]">{ev.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Steps / deliveries */}
                  <div className="min-w-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <h3 className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
                      Etapas da equipe
                    </h3>
                    <ul className="mt-2 divide-y divide-[var(--border)]">
                      {steps.map((step) => {
                        const meta = MEMBER_META[step.member];
                        const open = openStep === step.id;
                        const canRetry =
                          (step.status === "bloqueado" || step.status === "erro") &&
                          !anyActive &&
                          mission.status !== "cancelada";
                        const subtitle =
                          step.taskText ??
                          (step.member === "mestre" ? step.role : null);
                        return (
                          <li key={step.id} className="py-2.5">
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                aria-expanded={open}
                                aria-label={`${meta.name}, ${step.role}, ${STEP_STATUS_LABEL[step.status]}${step.result ? ". Toque para ver a entrega" : ""}`}
                                onClick={() => setOpenStep(open ? null : step.id)}
                                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                              >
                                <span
                                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${step.status === "trabalhando" ? "pulse-dot" : ""}`}
                                  style={{
                                    background:
                                      step.status === "entregue"
                                        ? "#2ee06f"
                                        : step.status === "trabalhando"
                                          ? meta.color
                                          : step.status === "bloqueado" || step.status === "erro"
                                            ? "#ff4545"
                                            : "#55555f",
                                  }}
                                  aria-hidden="true"
                                />
                                <MemberGlyph member={step.member} size={16} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-bold">
                                    <span style={{ color: meta.color }}>
                                      {mission.mode === "rapido" && step.member !== "mestre"
                                        ? `Papel ${meta.name}`
                                        : meta.name}
                                    </span>
                                    {step.member === "mestre" && (
                                      <span className="font-normal text-[var(--dim)]">
                                        {" "}
                                        · {step.role}
                                      </span>
                                    )}
                                  </span>
                                  {subtitle && step.member !== "mestre" && (
                                    <span className="block truncate text-xs text-[var(--dim)]">
                                      {subtitle}
                                    </span>
                                  )}
                                </span>
                                <span className="shrink-0 font-mono text-[10px] font-bold tracking-wider text-[var(--dim)] uppercase">
                                  {STEP_STATUS_LABEL[step.status]}
                                  {step.result ? (open ? " ▲" : " ▼") : ""}
                                </span>
                              </button>
                              {canRetry && (
                                <button
                                  type="button"
                                  aria-label={`Tentar de novo só o ${meta.name}`}
                                  onClick={() =>
                                    retry.mutate({
                                      missionId: mission.id,
                                      stepSort: step.sort,
                                    })
                                  }
                                  disabled={retry.isPending}
                                  className="shrink-0 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-black text-[var(--on-accent)] disabled:opacity-50"
                                >
                                  {retry.isPending ? "..." : "Retentar"}
                                </button>
                              )}
                            </div>
                            {open && step.result && (
                              <div className="mt-2 rounded-xl bg-[#0a0a0c] p-3">
                                <div className="max-h-80 overflow-y-auto text-sm leading-relaxed">
                                  <RichText text={step.result} />
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Copiar entrega de ${meta.name}`}
                                  onClick={() => doCopy(`step-${step.id}`, step.result ?? "")}
                                  className="mt-2 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
                                >
                                  {copiedKey === `step-${step.id}` ? "Copiado!" : "Copiar entrega"}
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </section>
            ) : (
              <section className="mt-6 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
                <p className="text-xl font-black">
                  Equipe a postos{ownerName ? `, ${ownerName}` : ""}.
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--dim)]">
                  Manda uma ordem aqui embaixo e o Mestre comanda ChatGPT,
                  Gemini e DeepSeek por trás — cards acendendo, log rolando,
                  placar subindo. Sem você copiar e colar nada.
                </p>
              </section>
            )}

            {/* Suggestions */}
            {!anyActive && (
              <section aria-label="Ordens sugeridas" className="mt-5">
                <h3 className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
                  Ordens pra testar a equipe
                </h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setOrder(s);
                        setOrderError("");
                        orderRef.current?.focus();
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-left text-xs leading-snug font-semibold"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* History — searchable, no hard cap */}
            <section aria-label="Histórico de missões" className="mt-6">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="font-mono text-[11px] font-bold tracking-widest text-[var(--dim)] uppercase">
                  Histórico · {data.historyTotal}{" "}
                  {data.historyTotal === 1 ? "missão" : "missões"}
                </h3>
                {viewingOld && (
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-bold"
                  >
                    Voltar pra missão atual
                  </button>
                )}
              </div>
              <div className="mt-2">
                <label htmlFor="busca-historico" className="sr-only">
                  Buscar no histórico de missões
                </label>
                <input
                  id="busca-historico"
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setHistoryLimit(30);
                  }}
                  placeholder="Buscar missão pelo texto ou número (#12)..."
                  className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                />
              </div>
              {data.history.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)]">
                  {search.trim()
                    ? `Nenhuma missão encontrada pra "${search.trim()}".`
                    : "Nenhuma missão ainda. A primeira ordem aparece aqui."}
                </p>
              ) : (
                <>
                  <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4">
                    {data.history.map((h) => {
                      const hActive =
                        h.status === "executando" || h.status === "aguardando";
                      return (
                        <li key={h.id} className="flex items-center gap-2 py-2.5">
                          <button
                            type="button"
                            aria-label={`Abrir missão ${h.id}: ${h.orderText}`}
                            onClick={() => {
                              setSelectedId(h.id);
                              setOpenStep(null);
                              setConfirmCancel(false);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <span className="block truncate text-sm font-semibold">
                              <span className="font-mono text-xs text-[var(--dim)]">
                                #{h.id}
                              </span>{" "}
                              {h.orderText}
                            </span>
                            <span className="block font-mono text-[11px] text-[var(--dim)]">
                              {fmtDate(h.createdAt)} · {MISSION_STATUS_LABEL[h.status]} ·{" "}
                              {h.mode === "equipe" ? "equipe real" : "rápido"}
                              {h.parentId ? ` · follow-up da #${h.parentId}` : ""}
                            </span>
                          </button>
                          {hActive ? (
                            <span
                              className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold text-[var(--dim)]"
                              title="Missão executando não pode ser apagada — cancela antes"
                            >
                              Executando
                            </span>
                          ) : confirmDelete === h.id ? (
                            <>
                              <button
                                type="button"
                                aria-label={`Confirmar exclusão da missão ${h.id}`}
                                onClick={() => del.mutate(h.id)}
                                className="shrink-0 rounded-full bg-[#ff4545] px-3 py-1.5 text-xs font-black text-white"
                              >
                                Apagar
                              </button>
                              <button
                                type="button"
                                aria-label="Cancelar exclusão"
                                onClick={() => setConfirmDelete(null)}
                                className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
                              >
                                Não
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Apagar missão ${h.id} do histórico`}
                              onClick={() => setConfirmDelete(h.id)}
                              className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold text-[var(--dim)]"
                            >
                              Apagar
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {data.historyTotal > data.history.length && (
                    <button
                      type="button"
                      aria-label="Mostrar mais missões do histórico"
                      onClick={() => setHistoryLimit((n) => n + 30)}
                      className="mt-3 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3 text-sm font-bold"
                    >
                      Mostrar mais ({data.history.length} de {data.historyTotal})
                    </button>
                  )}
                </>
              )}
            </section>

            {/* Settings (after onboarding) */}
            {settings.onboarded && (
              <section aria-label="Configuração e contas" className="mt-6">
                <details className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                  <summary className="cursor-pointer text-sm font-black">
                    Configuração e contas
                    <span className="ml-2 font-mono text-[11px] font-normal text-[var(--dim)]">
                      nome · logins · conexão
                    </span>
                  </summary>
                  <div className="pt-4 pb-2">
                    <ConfigPanel
                      idPrefix="config"
                      settings={settings}
                      onSave={(patch) => saveSettings.mutate(patch)}
                      saving={saveSettings.isPending}
                      pingResult={pingResult}
                      pingPending={ping.isPending}
                      onPing={() => ping.mutate()}
                      onRequestLogin={(m) => requestLogin.mutate(m)}
                      loginRequesting={loginRequesting}
                    />
                  </div>
                </details>
              </section>
            )}

            <footer className="mt-8 pb-2 text-center font-mono text-[11px] text-[var(--dim)]">
              Painel Equipe IAs · executor real · v{data.version}
            </footer>
          </>
        )}
      </main>

      {/* Order box */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--bg)]/95 pb-safe backdrop-blur">
        <form onSubmit={submit} className="mx-auto max-w-6xl px-4 py-3">
          {notice && !orderError && (
            <p role="status" className="pb-2 font-mono text-xs break-words text-[#2ee06f]">
              {notice}
            </p>
          )}
          {orderError && (
            <p role="alert" className="pb-2 text-xs font-semibold break-words text-[#ff9a9a]">
              {orderError}
            </p>
          )}
          {followUp && (
            <div className="flex items-center gap-2 pb-2">
              <span className="min-w-0 flex-1 truncate rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold">
                Follow-up da missão #{followUp.id}: {followUp.orderText}
              </span>
              <button
                type="button"
                aria-label="Cancelar follow-up e mandar ordem nova"
                onClick={() => setFollowUp(null)}
                className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
              >
                Ordem nova
              </button>
            </div>
          )}
          <div
            className="flex flex-wrap items-center gap-2 pb-2"
            role="group"
            aria-label="Modo de execução"
          >
            <button
              type="button"
              aria-pressed={mode === "equipe"}
              onClick={() => setMode("equipe")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-black ${
                mode === "equipe"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              EQUIPE REAL
            </button>
            <button
              type="button"
              aria-pressed={mode === "rapido"}
              onClick={() => setMode("rapido")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-black ${
                mode === "rapido"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              RÁPIDO
            </button>
            <span className="w-full text-[11px] leading-snug text-[var(--dim)] sm:w-auto sm:min-w-0 sm:flex-1">
              {mode === "equipe"
                ? "Mestre comanda as 3 IAs nas suas contas logadas"
                : "Mestre executa os papéis direto, sem as contas externas"}
            </span>
          </div>
          <div className="flex items-end gap-2">
            <label htmlFor="ordem" className="sr-only">
              Ordem pra equipe
            </label>
            <textarea
              id="ordem"
              ref={orderRef}
              {...FIELDS.sendOrder.text}
              value={order}
              onChange={(e) => setOrder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(e);
                }
              }}
              rows={2}
              placeholder={
                anyActive
                  ? "Equipe trabalhando... espera fechar pra mandar outra ordem"
                  : followUp
                    ? `O que ajustar na missão #${followUp.id}?`
                    : ownerName
                      ? `Manda a ordem pra equipe, ${ownerName}...`
                      : "Manda a ordem pra equipe..."
              }
              className="min-h-12 min-w-0 flex-1 resize-none rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              aria-label="Mandar ordem pra equipe"
              disabled={send.isPending || anyActive}
              className="flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-[var(--accent)] px-4 text-sm font-black text-[var(--on-accent)] disabled:opacity-40"
            >
              <IconSend />
              <span className="hidden sm:inline">
                {send.isPending
                  ? mode === "rapido"
                    ? "Executando..."
                    : "Mandando..."
                  : followUp
                    ? "MANDAR AJUSTE"
                    : "MANDAR ORDEM"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
