// written by bun run i18n:build, edit texts/guide/trade.pkl instead
export default {
  "title": "Trocar cards",
  "before": [
    "No grupo, responda a uma mensagem da pessoa com /trade."
  ],
  "steps": [
    "Com o convite aceito, vocês dois apertam 💱 Iniciar troca. O botão abre a conversa de cada um com a Giraê.",
    "Ali, mande /add com o nome ou o ID do card. Para tirar, /remove. Cada lado oferece até {tradeLimit} cards, e a imagem da troca muda para os dois.",
    "Quando gostar da oferta, aperte 🤝 Estou pronto.",
    "Com os dois prontos, voltem ao grupo e apertem ✅ Finalizar troca. Os cards só mudam de dono depois do segundo clique."
  ],
  "tabs": [],
  "after": [
    "Cópias contam no limite: `/add 13675:2` põe dois Louro José e deixa um lugar livre. Se ninguém terminar em {tradeMinutes} minutos, a troca expira. Para desistir antes, mande /clear.",
    "Se for um card por outro, /strade pula a mesa e pede só um clique da outra pessoa. Para dar um card sem pedir nada, use /doar."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/trade",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "Léo, você quer trocar cartas com Bia?\n\nBia, você ainda pode cancelar clicando em recusar!",
        "buttons": [
          "✅ Aceitar",
          "❌ Recusar"
        ]
      }
    ],
    "meaning": "Só quem foi convidado pode aceitar. Os dois podem recusar."
  }
} as const
