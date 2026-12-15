#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Ponte do Mestre: le a fila/missao do painel e devolve o trabalho das
IAs pro painel em tempo real (status, log, barra, chat, tabela).

Uso:
  python3 mestre.py fila
  python3 mestre.py missao                  (ordem, estados, prompts)
  python3 mestre.py prompt chatgpt          (so o prompt daquela IA)
  python3 mestre.py resposta chatgpt "texto da resposta..."
  python3 mestre.py pular gemini            (IA travou: segue sem ela)
  python3 mestre.py refazer gemini
  python3 mestre.py sintese                 (prompt de sintese/consenso)
  python3 mestre.py finalizar "resultado final da equipe..."
  python3 mestre.py log chatgpt "criando o roteiro..." 40
  python3 mestre.py status gemini PRONTO 100
  python3 mestre.py chat mestre "Equipe entregou. Resumo: ..."
  python3 mestre.py etapa "Roteiro do video" "ChatGPT + equipe" "8 min" ok
  python3 mestre.py geral "EQUIPE TRABALHANDO"
  python3 mestre.py concluir 1734200000000
"""
import json, sys, urllib.error, urllib.request

BASE = "http://127.0.0.1:8765"


def chamar(caminho, dados=None):
    req = urllib.request.Request(
        BASE + caminho,
        data=json.dumps(dados).encode() if dados is not None else None,
        headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            erro = json.loads(e.read().decode()).get("erro", e.reason)
        except Exception:
            erro = e.reason
        sys.exit(f"Erro do painel ({e.code}): {erro}")
    except urllib.error.URLError:
        sys.exit("Painel offline. Suba o servidor: python3 servidor.py --rede")


def missao_atual():
    m = chamar("/api/fila").get("missao")
    if not m:
        sys.exit("Sem missao ainda. Mande uma ordem pelo chat do painel.")
    return m


def main():
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        return
    cmd, resto = a[0], a[1:]

    def precisa(n, uso):
        if len(resto) < n:
            sys.exit("Uso: python3 mestre.py " + uso)

    if cmd == "fila":
        pend = chamar("/api/fila")["pendentes"]
        if not pend:
            print("Fila vazia.")
        for o in pend:
            print(f"[{o['id']}] {o['em']}  {o['texto']}")
    elif cmd == "missao":
        m = missao_atual()
        print(f"Missao {m['id']} [{m['status']}] desde {m.get('criada_em','')}")
        print(f"Ordem: {m['ordem']}")
        for ag, est in (m.get("estados") or {}).items():
            print(f"  {ag}: {est}")
    elif cmd == "prompt":
        precisa(1, "prompt <ia>")
        m = missao_atual()
        print((m.get("prompts") or {}).get(resto[0])
              or f"Sem prompt pra '{resto[0]}'.")
    elif cmd == "resposta":
        precisa(2, 'resposta <ia> "texto..."')
        r = chamar("/api/resposta", {"agente": resto[0],
                                     "texto": " ".join(resto[1:])})
        print("ok" + (" (duplicada, ignorada)" if r.get("duplicada") else "")
              + f" - missao: {r.get('missao_status')}")
    elif cmd in ("pular", "refazer"):
        precisa(1, f"{cmd} <ia>")
        r = chamar(f"/api/{cmd}", {"agente": resto[0]})
        print(f"ok - missao: {r.get('missao_status')}")
    elif cmd == "sintese":
        m = missao_atual()
        print(m.get("sintese_prompt")
              or "Sintese ainda nao liberada (faltam respostas).")
    elif cmd == "finalizar":
        precisa(1, 'finalizar "resultado final..."')
        chamar("/api/finalizar", {"texto": " ".join(resto)})
        print("ok - missao concluida")
    elif cmd == "log":
        precisa(2, 'log <ia> "texto" [progresso]')
        chamar("/api/atualizar", {"agente": resto[0], "log": resto[1],
               "status": "TRABALHANDO",
               "progresso": int(resto[2]) if len(resto) > 2 else None})
        print("ok")
    elif cmd == "status":
        precisa(2, "status <ia> <STATUS> [progresso]")
        chamar("/api/atualizar", {"agente": resto[0], "status": resto[1],
               "progresso": int(resto[2]) if len(resto) > 2 else None})
        print("ok")
    elif cmd == "chat":
        precisa(2, 'chat <de> "texto"')
        chamar("/api/atualizar", {"de": resto[0], "chat": resto[1]})
        print("ok")
    elif cmd == "etapa":
        precisa(3, 'etapa "nome" "responsavel" "entrega" [ok|run|wait]')
        chamar("/api/atualizar", {"etapa": {"etapa": resto[0],
               "responsavel": resto[1], "entrega": resto[2],
               "status": resto[3] if len(resto) > 3 else "run"}})
        print("ok")
    elif cmd == "geral":
        precisa(1, 'geral "STATUS"')
        chamar("/api/atualizar", {"geral": resto[0]})
        print("ok")
    elif cmd == "concluir":
        precisa(1, "concluir <id-da-ordem>")
        chamar("/api/atualizar", {"concluir_id": int(resto[0]),
               "geral": "MISSAO CUMPRIDA"})
        print("ok")
    else:
        print("Comando desconhecido.\n" + __doc__)


if __name__ == "__main__":
    main()
