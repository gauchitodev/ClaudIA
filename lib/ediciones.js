// A message someone edited, as WhatsApp sends it: a note with the id of the message it rewrites and what it says now
// (core/whatsapp/contenido.js). Claudia's memory keeps the text as it was left (lib/memoria-corta.js), and the
// marketplace reads an ad completed by editing it (plugins/_compraventa.js).
import { edicionDe as edicionEn, textoDeContenido } from "#core/whatsapp/contenido";

export { textoDeContenido };

// The edit a message brings, or null: { id, contenido, texto }.
export const edicionDe = (m) => edicionEn(m?.message);
