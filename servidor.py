#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
OFFTEC - Painel da Equipe de IAs (servidor) v2
Python puro, zero dependencias. Roda no Termux (Android) e no PC.

Uso:
  python3 servidor.py            -> so neste aparelho  (http://127.0.0.1:8765)
  python3 servidor.py --rede     -> rede local Wi-Fi; outro aparelho usa
                                    o link com ?t=TOKEN. Neste aparelho,
                                    http://127.0.0.1:8765 continua valendo
                                    (e o endereco certo pra instalar o app
                                    em tela cheia no proprio celular).

Como funciona (v2 - manual assistido, sem API e sem automatizar site):
  1. Voce manda a ordem no chat do painel (POST /api/ordem).
  2. O servidor monta na hora o prompt certo pra cada IA da equipe
     (ChatGPT, Gemini, DeepSeek; Claude opcional, bastidores).
  3. No painel: COPIAR PROMPT -> ABRIR a IA (sua conta logada) -> colar
     la -> copiar a resposta -> colar de volta no painel
     (POST /api/resposta). Status, logs e barras atualizam ao vivo.
     Cada IA tem estado proprio: pendente / recebida / pulada.
     Se uma IA travar (limite, login), PULAR libera o fluxo e o
     painel registra quem faltou; REFAZER volta a IA pra pendente.
  4. Com as 3 resolvidas (ou liberando a sintese com o que chegou),
     o painel gera o prompt de SINTESE/CONSENSO. Cole o resultado
     final (POST /api/finalizar) e a ordem conclui no chat e placar.

  Tudo e gravado em estado.json a cada etapa (escrita atomica): se o
  Termux for morto pelo Android ou a tela recarregar, a missao retoma
  de onde parou. O Mestre/agente tambem opera tudo pela ponte
  mestre.py. O painel faz polling em GET /api/estado a cada 1,5s.
"""
import json, os, secrets, socket, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

BASE = os.path.dirname(os.path.abspath(__file__))
ESTADO = os.environ.get("OFFTEC_ESTADO") or os.path.join(BASE, "estado.json")
PORTA = int(os.environ.get("OFFTEC_PORTA") or 8765)
TOKEN = os.environ.get("OFFTEC_TOKEN") or ""
LOCK = threading.Lock()
VERSAO = "v2.0"

# Elenco publico: as 3 que respondem a missao. Claude = bastidores opcional.
OBRIGATORIAS = ["chatgpt", "gemini", "deepseek"]
OPCIONAIS = ["claude"]
NOMES = {"chatgpt": "ChatGPT", "gemini": "Gemini",
         "deepseek": "DeepSeek", "claude": "Claude (bastidores)"}

PAPEIS_PROMPT = {
    "chatgpt": ("estrategia, roteiro e revisao critica",
                "Aponte o maior risco/falha da ideia e entregue a versao "
                "mais forte dela, pronta pra usar."),
    "gemini": ("visual, pesquisa e criacao",
               "Traga referencias concretas e a parte visual/criativa, "
               "pronta pra usar."),
    "deepseek": ("codigo e sistemas",
                 "Entregue a parte tecnica em passos curtos e codigo "
                 "minimo funcional, se houver codigo."),
    "claude": ("critica nos bastidores",
               "Seja o critico mais duro: o que pode dar errado e como "
               "corrigir antes de publicar."),
}


def gerar_prompts(ordem):
    prompts = {}
    for ag in OBRIGATORIAS + OPCIONAIS:
        papel, foco = PAPEIS_PROMPT[ag]
        prompts[ag] = (
            "Voce faz parte da equipe de IAs do canal Offensive "
            "Technology, comandada pelo Mestre (Muse AI). As outras "
            "IAs da equipe estao trabalhando na mesma ordem ao mesmo "
            "tempo, cada uma no seu papel; no fim o Mestre junta tudo "
            "em consenso.\n"
            f"Seu papel: {papel}.\n"
            f"ORDEM DO MARCOS: {ordem}\n"
            f"{foco} Seja direto e economico: responda so com a sua "
            "entrega, sem introducao e sem repetir a ordem."
        )
    return prompts


def gerar_sintese(missao):
    partes = []
    for ag in OBRIGATORIAS + OPCIONAIS:
        r = (missao.get("respostas") or {}).get(ag)
        if r:
            partes.append(f"--- {NOMES[ag]} ---\n{r[:4000]}")
    faltaram = [NOMES[a] for a in OBRIGATORIAS
                if a not in (missao.get("respostas") or {})]
    nota = (f"\n(Observacao: {', '.join(faltaram)} nao respondeu nesta "
            "rodada; feche o consenso com o que chegou.)\n"
            if faltaram else "")
    return (
        "Voce e o Mestre (Muse AI) fechando o consenso da equipe de "
        "IAs do canal Offensive Technology.\n"
        f"ORDEM DO MARCOS: {missao['ordem']}\n{nota}\n"
        "RESPOSTAS DA EQUIPE:\n" + "\n\n".join(partes) + "\n\n"
        "Entregue: 1) a conclusao final unica da equipe, pronta pra "
        "usar; 2) se houve discordancia relevante, uma linha dizendo "
        "qual posicao venceu e por que. Direto, sem enrolacao."
    )


def estado_inicial():
    def ag(nome, papel):
        return {"nome": nome, "papel": papel, "status": "AGUARDANDO",
                "progresso": 0, "logs": []}
    return {
        "versao": VERSAO,
        "atualizado_em": time.strftime("%H:%M:%S"),
        "placar": {"ordens": 0, "concluidas": 0, "custo": "R$ 0",
                   "geral": "AGUARDANDO"},
        "agentes": {
            "mestre":   ag("MESTRE", "Muse AI da Meta - comanda a equipe"),
            "chatgpt":  ag("ChatGPT", "Estrategia, missoes e revisao"),
            "gemini":   ag("Gemini", "Visual, pesquisa e criacao"),
            "deepseek": ag("DeepSeek", "Codigo e sistemas"),
            "claude":   ag("Claude", "Bastidores (fora do elenco publico)"),
        },
        "etapas": [
            {"etapa": "Painel visual (hub do video)", "responsavel": "Equipe",
             "entrega": "Preto + laranja, placar, tabela, tela cheia",
             "status": "ok"},
            {"etapa": "Painel funcional v2", "responsavel": "Mestre",
             "entrega": "Ordem -> prompts por IA -> respostas -> sintese",
             "status": "ok"},
            {"etapa": "Publicar no GitHub", "responsavel": "marcos + Mestre",
             "entrega": "Repo publico apos aprovacao do marcos",
             "status": "wait"},
        ],
        "chat": [{"de": "mestre", "em": time.strftime("%H:%M"),
                  "texto": "Equipe conectada. Manda a ordem aqui no chat "
                           "que eu monto o prompt de cada IA na hora."}],
        "fila": [],
        "missao": None,
    }


def carregar():
    if os.path.exists(ESTADO):
        try:
            with open(ESTADO, encoding="utf-8") as f:
                e = json.load(f)
            # Migracao: estado da v1 ganha os campos novos sem perder nada.
            base = estado_inicial()
            for k, v in base.items():
                e.setdefault(k, v)
            for k, v in base["placar"].items():
                e["placar"].setdefault(k, v)
            for k, v in base["agentes"].items():
                e["agentes"].setdefault(k, v)
            e["versao"] = VERSAO
            return e
        except Exception:
            pass
    e = estado_inicial()
    salvar(e)
    return e


def salvar(e):
    e["atualizado_em"] = time.strftime("%H:%M:%S")
    tmp = ESTADO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(e, f, ensure_ascii=False, indent=1)
    os.replace(tmp, ESTADO)


def logar(e, agente, texto):
    a = e["agentes"].get(agente)
    if a is not None and texto:
        a["logs"] = (a["logs"] + [texto])[-8:]


def chat(e, de, texto):
    e["chat"].append({"de": de, "em": time.strftime("%H:%M"),
                      "texto": texto[:4000]})
    e["chat"] = e["chat"][-60:]


def novo_id(e):
    oid = int(time.time() * 1000)
    existentes = {o["id"] for o in e["fila"]}
    while oid in existentes:
        oid += 1
    return oid


def talvez_liberar_sintese(e, forcado=False):
    """Libera a sintese quando as 3 resolveram (recebida/pulada) ou,
    forcado, com pelo menos 1 resposta. Registra quem faltou."""
    missao = e.get("missao")
    if not missao or missao["status"] != "aguardando_respostas":
        return False
    estados = missao.get("estados") or {}
    resolvidas = all(estados.get(a) in ("recebida", "pulada")
                     for a in OBRIGATORIAS)
    tem_resposta = any(a in missao["respostas"] for a in OBRIGATORIAS)
    if not tem_resposta or not (resolvidas or forcado):
        return False
    faltaram = [NOMES[a] for a in OBRIGATORIAS
                if a not in missao["respostas"]]
    missao["status"] = "sintese_pronta"
    missao["sintese_prompt"] = gerar_sintese(missao)
    m = e["agentes"]["mestre"]
    m["status"], m["progresso"] = "SINTESE PRONTA", 80
    logar(e, "mestre", "respostas na mao; sintese liberada"
          + (f" (sem {', '.join(faltaram)})" if faltaram else ""))
    e["placar"]["geral"] = "SINTESE PRONTA"
    chat(e, "mestre",
         "Prompt de sintese liberado na secao MISSAO ATUAL"
         + (f" (fechando sem {', '.join(faltaram)}, que nao respondeu)"
            if faltaram else " com as 3 respostas")
         + ": copie, rode no Mestre (ou em qualquer IA da equipe) e "
           "cole o resultado final pra concluir.")
    return True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _arquivo(self, nome, tipo):
        try:
            with open(os.path.join(BASE, nome), "rb") as f:
                body = f.read()
        except FileNotFoundError:
            return self._json({"erro": f"{nome} nao encontrado"}, 404)
        self.send_response(200)
        self.send_header("Content-Type", tipo)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _corpo(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 200_000:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def _autorizado(self, qs):
        if not TOKEN:
            return True
        if self.client_address[0] in ("127.0.0.1", "::1"):
            return True  # neste aparelho (Termux/PC local) nao pede token
        dado = (qs.get("t") or [""])[0] or self.headers.get("X-Token", "")
        return secrets.compare_digest(dado, TOKEN)

    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if u.path in ("/", "/painel.html", "/index.html"):
            if not self._autorizado(qs):
                body = ("<meta charset=utf-8><body style='font-family:sans-serif;"
                        "background:#0a0a0b;color:#f5f1ec;padding:24px'>"
                        "<h2>Link incompleto</h2><p>Abra o link completo que "
                        "o servidor mostrou no terminal (com <b>?t=...</b>), "
                        "ou rode no proprio celular e abra "
                        "<b>http://127.0.0.1:8765</b>.</p>").encode()
                self.send_response(403)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)
                return
            self._arquivo("painel.html", "text/html; charset=utf-8")
        elif u.path == "/api/estado":
            if not self._autorizado(qs):
                return self._json({"erro": "token invalido"}, 403)
            with LOCK:
                self._json(carregar())
        elif u.path == "/api/fila":
            if not self._autorizado(qs):
                return self._json({"erro": "token invalido"}, 403)
            with LOCK:
                e = carregar()
                self._json({"pendentes":
                            [o for o in e["fila"] if o["status"] == "pendente"],
                            "missao": e.get("missao")})
        elif u.path == "/manifest.json":
            self._json({
                "name": "OFFTEC Equipe de IAs", "short_name": "OFFTEC",
                "start_url": "/", "scope": "/", "display": "fullscreen",
                "orientation": "any",
                "background_color": "#0a0a0b", "theme_color": "#0a0a0b",
                "icons": [
                    {"src": "/icone-192.png", "sizes": "192x192",
                     "type": "image/png", "purpose": "any maskable"},
                    {"src": "/icone-512.png", "sizes": "512x512",
                     "type": "image/png", "purpose": "any maskable"},
                ]})
        elif u.path in ("/icone-192.png", "/icone-512.png"):
            self._arquivo(u.path[1:], "image/png")
        elif u.path == "/sw.js":
            self._arquivo("sw.js", "text/javascript; charset=utf-8")
        else:
            self._json({"erro": "nao encontrado"}, 404)

    def do_POST(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if not self._autorizado(qs):
            return self._json({"erro": "token invalido"}, 403)
        d = self._corpo()
        with LOCK:
            e = carregar()
            missao = e.get("missao")
            if u.path == "/api/ordem":
                texto = str(d.get("texto", "")).strip()[:2000]
                if not texto:
                    return self._json({"erro": "ordem vazia"}, 400)
                oid = novo_id(e)
                e["fila"].append({"id": oid, "texto": texto,
                                  "em": time.strftime("%H:%M:%S"),
                                  "status": "pendente"})
                e["fila"] = e["fila"][-20:]
                chat(e, "marcos", texto)
                e["placar"]["ordens"] += 1
                e["placar"]["geral"] = "EQUIPE TRABALHANDO"
                e["missao"] = {
                    "id": oid, "ordem": texto,
                    "criada_em": time.strftime("%H:%M:%S"),
                    "criada_ts": int(time.time()),
                    "status": "aguardando_respostas",
                    "prompts": gerar_prompts(texto),
                    "respostas": {},
                    "estados": {a: "pendente"
                                for a in OBRIGATORIAS + OPCIONAIS},
                    "sintese_prompt": "", "resultado": "",
                }
                m = e["agentes"]["mestre"]
                m["status"], m["progresso"] = "COMANDANDO", 20
                logar(e, "mestre", "ordem recebida; prompts da equipe prontos")
                for ag in OBRIGATORIAS:
                    a = e["agentes"][ag]
                    a["status"], a["progresso"] = "PROMPT PRONTO", 10
                    logar(e, ag, "prompt pronto no painel - copiar e colar")
                chat(e, "mestre",
                     "Ordem distribuida. Na secao MISSAO ATUAL: copie o "
                     "prompt de cada IA, abra a IA, cole, e traga a "
                     "resposta de volta. Com as 3, eu fecho a sintese.")
                salvar(e)
                return self._json({"ok": True, "id": oid})
            if u.path in ("/api/resposta", "/api/pular", "/api/refazer",
                          "/api/liberar-sintese", "/api/finalizar"):
                if not missao or missao["status"] == "concluida":
                    return self._json({"erro": "sem missao ativa"}, 409)
                missao.setdefault("estados",
                                  {a: "pendente"
                                   for a in OBRIGATORIAS + OPCIONAIS})
            if u.path == "/api/resposta":
                ag = d.get("agente")
                texto = str(d.get("texto", "")).strip()[:20000]
                if ag not in OBRIGATORIAS + OPCIONAIS:
                    return self._json({"erro": "agente invalido"}, 400)
                if not texto:
                    return self._json({"erro": "resposta vazia"}, 400)
                if missao["respostas"].get(ag) == texto:
                    return self._json({"ok": True, "duplicada": True,
                                       "missao_status": missao["status"]})
                atualizacao = ag in missao["respostas"]
                missao["respostas"][ag] = texto
                missao["estados"][ag] = "recebida"
                a = e["agentes"][ag]
                a["status"], a["progresso"] = "PRONTO", 100
                logar(e, ag, ("resposta atualizada" if atualizacao
                              else "resposta entregue")
                      + f" ({len(texto)} caracteres)")
                chat(e, ag, texto)
                faltam = [x for x in OBRIGATORIAS
                          if missao["estados"].get(x) == "pendente"]
                if faltam:
                    logar(e, "mestre", "aguardando: " + ", ".join(faltam))
                elif missao["status"] == "sintese_pronta":
                    # Resposta nova/atualizada depois da sintese: regenera.
                    missao["sintese_prompt"] = gerar_sintese(missao)
                    logar(e, "mestre", "sintese regenerada com a resposta nova")
                talvez_liberar_sintese(e)
                salvar(e)
                return self._json({"ok": True, "faltam": faltam,
                                   "missao_status": missao["status"]})
            if u.path == "/api/pular":
                ag = d.get("agente")
                if ag not in OBRIGATORIAS + OPCIONAIS:
                    return self._json({"erro": "agente invalido"}, 400)
                missao["estados"][ag] = "pulada"
                missao["respostas"].pop(ag, None)
                a = e["agentes"][ag]
                a["status"], a["progresso"] = "PULADA", 0
                logar(e, ag, "pulada nesta missao (limite/login/sem resposta)")
                logar(e, "mestre", f"{NOMES[ag]} pulada; seguindo com as outras")
                talvez_liberar_sintese(e)
                salvar(e)
                return self._json({"ok": True,
                                   "missao_status": missao["status"]})
            if u.path == "/api/refazer":
                ag = d.get("agente")
                if ag not in OBRIGATORIAS + OPCIONAIS:
                    return self._json({"erro": "agente invalido"}, 400)
                missao["estados"][ag] = "pendente"
                missao["respostas"].pop(ag, None)
                a = e["agentes"][ag]
                a["status"], a["progresso"] = "PROMPT PRONTO", 10
                logar(e, ag, "refazendo: aguardando nova resposta")
                if missao["status"] == "sintese_pronta":
                    missao["status"] = "aguardando_respostas"
                    missao["sintese_prompt"] = ""
                    e["placar"]["geral"] = "EQUIPE TRABALHANDO"
                salvar(e)
                return self._json({"ok": True,
                                   "missao_status": missao["status"]})
            if u.path == "/api/liberar-sintese":
                if not talvez_liberar_sintese(e, forcado=True):
                    return self._json(
                        {"erro": "precisa de pelo menos 1 resposta"}, 409)
                salvar(e)
                return self._json({"ok": True,
                                   "missao_status": missao["status"]})
            if u.path == "/api/finalizar":
                texto = str(d.get("texto", "")).strip()[:20000]
                if not texto:
                    return self._json({"erro": "resultado vazio"}, 400)
                missao["resultado"] = texto
                missao["status"] = "concluida"
                for o in e["fila"]:
                    if o["id"] == missao["id"] and o["status"] != "concluida":
                        o["status"] = "concluida"
                        e["placar"]["concluidas"] += 1
                e["placar"]["geral"] = "MISSAO CUMPRIDA"
                m = e["agentes"]["mestre"]
                m["status"], m["progresso"] = "PRONTO", 100
                logar(e, "mestre", "consenso fechado e entregue no chat")
                chat(e, "mestre", texto)
                salvar(e)
                return self._json({"ok": True})
            if u.path == "/api/atualizar":
                ag = d.get("agente")
                if ag in e["agentes"]:
                    a = e["agentes"][ag]
                    if d.get("status"):
                        a["status"] = str(d["status"])[:24]
                    if d.get("progresso") is not None:
                        try:
                            a["progresso"] = max(0, min(100,
                                                        int(d["progresso"])))
                        except (TypeError, ValueError):
                            pass
                    logar(e, ag, str(d.get("log", "")).strip()[:300])
                if d.get("geral"):
                    e["placar"]["geral"] = str(d["geral"])[:24]
                if d.get("chat"):
                    chat(e, str(d.get("de", "mestre"))[:20], str(d["chat"]))
                if d.get("etapa"):
                    et = d["etapa"]
                    e["etapas"].append({
                        "etapa": str(et.get("etapa", ""))[:80],
                        "responsavel": str(et.get("responsavel", ""))[:40],
                        "entrega": str(et.get("entrega", ""))[:120],
                        "status": et.get("status", "run")
                        if et.get("status") in ("ok", "run", "wait") else "run"})
                    e["etapas"] = e["etapas"][-12:]
                if d.get("concluir_id"):
                    achou = False
                    for o in e["fila"]:
                        if o["id"] == d["concluir_id"] and \
                                o["status"] != "concluida":
                            o["status"] = "concluida"
                            e["placar"]["concluidas"] += 1
                            achou = True
                    e["fila"] = e["fila"][-20:]
                    if not achou:
                        return self._json(
                            {"erro": "ordem nao encontrada ou ja concluida"},
                            404)
                salvar(e)
                return self._json({"ok": True})
            return self._json({"erro": "nao encontrado"}, 404)


def ip_local():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


if __name__ == "__main__":
    rede = "--rede" in sys.argv
    host = "0.0.0.0" if rede else "127.0.0.1"
    if rede and not TOKEN:
        TOKEN = secrets.token_hex(4)
    carregar()
    srv = ThreadingHTTPServer((host, PORTA), Handler)
    print("OFFTEC Painel da Equipe no ar.")
    print(f"  Neste aparelho:  http://127.0.0.1:{PORTA}")
    print("  (no celular com Termux, abra esse endereco no Chrome,")
    print("   toque em TELA CHEIA ou instale: menu > Adicionar a tela inicial)")
    if rede:
        print(f"  Outro aparelho no mesmo Wi-Fi: "
              f"http://{ip_local()}:{PORTA}/?t={TOKEN}")
        print("  Nao exponha na internet: e so pra sua rede local.")
    print("  Ctrl+C pra parar.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nParado.")
