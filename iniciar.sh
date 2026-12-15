#!/bin/sh
# OFFTEC Painel da Equipe - iniciar (Termux/Android e Linux)
# No Termux, primeira vez:  pkg install python
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python nao encontrado. No Termux rode: pkg install python"
  exit 1
fi
echo "Subindo o painel..."
echo "No Chrome DESTE celular, abra:  http://127.0.0.1:8765"
echo "Depois toque em TELA CHEIA, ou instale como app:"
echo "menu do Chrome (3 pontinhos) > Adicionar a tela inicial."
echo "Deixe esta sessao do Termux aberta enquanto usa o painel."
exec python3 servidor.py --rede
