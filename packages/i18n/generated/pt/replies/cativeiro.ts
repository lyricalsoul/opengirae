// written by bun run i18n:build, edit texts/replies/cativeiro.pkl instead
export default {
  "none": "😊 Você não tem nenhuma carta elegível para cativeiro ainda. Use /girar ou troque cartas no @grupogirae!",
  "of": "Cativeiros de **{name}**",
  "active": {
    "one": "`{count}` cativeiro ativo.",
    "other": "`{count}` cativeiros ativos."
  },
  "useUpload": "Use `/upload id`.",
  "notEligible": "😅 Esse card não está elegível para cativeiro ainda. Use /cativeiros para ver quais estão liberados.",
  "howToUpload": "📌 Use `/upload id` respondendo a uma foto ou vídeo de até 20 MB para personalizar seu card!\n\n🎥 Vídeos devem estar nos formatos 9:16 ou 3:4.\n🖼️ Fotos devem estar no formato 3:4.\n\n✨ Para personalizar seu card com um emoji, use `/emojicard id emoji`.",
  "tooBig": "😔 Essa mídia passa de 20 MB e eu não posso aceitar ela... Tente comprimir ou enviar uma versão mais leve?",
  "noMedia": "😔 Não encontrei nenhum vídeo ou foto. Responda a mensagem com a mídia e tente de novo!",
  "received": "📮 Recebemos sua submissão do card {card}! Estamos processando e nossa equipe vai revisar assim que possível.",
  "approved": "🎉 Parabéns! Seu card {card} foi personalizado com sucesso!",
  "rejected": "😔 Hmm, sua submissão para o card {card} não seguiu o formato aceito para ser personalizado.\n\nDê uma olhadinha nas dimensões pedidas em /upload e tente de novo!",
  "emoji": {
    "rarity": "😅 Esse emoji já é usado pela bot para mostrar a raridade das cartas. Escolha outro!",
    "lostCopies": "😔 Você não tem mais cópias suficientes desse card para personalizá-lo. Confira com /cativeiros!",
    "done": "✨ Prontinho! Seu card agora aparece como {card}.",
    "notOwned": "😅 Você não tem esse card.",
    "removed": "🧹 Prontinho! Removi o emoji personalizado de {card}."
  }
} as const
