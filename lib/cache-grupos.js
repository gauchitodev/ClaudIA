import { crearCacheDeGrupos } from "#core/whatsapp/cache-grupos";
import { anotarCierreGrupo } from "../database-functions.js";

// ClaudIA's group metadata cache (crearCacheDeGrupos, core/whatsapp/cache-grupos.js): who is in each group, who is an
// admin there, what the group is called. The only door to it, for the whole bot.
export { CACHE_GRUPOS, esRateLimit } from "#core/whatsapp/cache-grupos";
export const {
  enfriamientoRestante, guardar, guardarVarios, gruposParticipando, enCache, copiasVigentes, ultimaCopia,
  copiaDeEstaConexion, invalidar, aplicarCambioDeGrupo, aplicarCambioDeChat, vaciar, estadisticas, gruposConocidos,
  metadataDe, metadataAlDia, nombreDeGrupo,
} = crearCacheDeGrupos({
  // Whether only the admins write there (announce), as of when the copy was asked for: .inactivos doesn't count that
  // time. The group's notice of it may never reach the bot: it came into a closed group, or back to one, and found out
  // only when it opened, and every day before then looked like silence.
  alGuardar: (chat, metadata, pedidaEn) => anotarCierreGrupo(chat, Boolean(metadata.announce), pedidaEn),
});
