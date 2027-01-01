// What a bot knows of people: which number goes with which LID, and who its owners are. identidad.js and owners.js ask
// it, and nothing else of where the bot keeps its data. A bot with a database hands over its own functions, with these
// names:
//
//   getUser(id)        someone's row: by LID, theirs; by number, the one the number stands for, which is the one with a
//                      LID if there is one. { lid, jid } at least, and whatever else the bot keeps. null if there's none.
//   lidDeNumero(jid)   the LID kept for a number, the number itself for someone known by it alone, or null.
//   jidDeLid(lid)      the number kept for a LID, or null.
//   numerosDeOwners()  the owners' numbers, as ids ("598…@s.whatsapp.net").
//   esOwner(id)        whether this is an owner's number, or an id kept with one.
//   idsDeOwners()      a Set with the owners' numbers and every id kept with them.
//
// They answer at once, never with a promise: they're asked several times for each message. A bot whose database takes
// its time goes without one, with crearLibreta's, and brings its data in the dispatcher's datosDe, which may wait.
//
// crearLibreta is one in memory, for a bot without a database: it knows what it was told since the bot started
// (anotar).
const FUNCIONES = ["getUser", "lidDeNumero", "jidDeLid", "numerosDeOwners", "esOwner", "idsDeOwners"];

// One without a function stops the bot as it starts, and says which. Found out later, it would be with the first
// message that asks for it.
export function revisarLibreta(libreta) {
  const faltan = FUNCIONES.filter((nombre) => typeof libreta?.[nombre] !== "function");
  if (faltan.length) throw new Error(`A la libreta le falta ${faltan.map((nombre) => `«${nombre}»`).join(", ")}. Lo que tiene que traer: ${FUNCIONES.join(", ")}.`);
  return libreta;
}

const esLid = (id) => String(id || "").endsWith("@lid");
const esNumero = (id) => String(id || "").endsWith("@s.whatsapp.net");

// owners: their numbers, with the country's code ("59899111222"), however they're written.
export function crearLibreta({ owners = [] } = {}) {
  const filas = new Map(); // id -> { lid, jid }: by LID, or by the number for someone known by it alone
  const deNumero = new Map(); // number -> the id of the row it stands for

  // Who wrote a message, by what it brings (m.sender, m.senderJid): one of their ids, or both. A number is one person's
  // at a time, whoever wrote with it last: it leaves the row that had it.
  function anotar({ sender, senderJid } = {}) {
    const numero = [senderJid, sender].find(esNumero) || null;
    const id = esLid(sender) ? sender : numero;
    if (!id) return;
    if (numero) {
      const antes = deNumero.get(numero);
      // Without a LID, the number goes on standing for whoever it's known to be.
      if (antes && (antes === id || !esLid(id))) return;
      if (esLid(antes)) filas.get(antes).jid = null;
      else if (antes) filas.delete(antes);
      const suyo = filas.get(id)?.jid;
      if (suyo) deNumero.delete(suyo);
      deNumero.set(numero, id);
    }
    filas.set(id, { lid: id, jid: numero || filas.get(id)?.jid || null });
  }

  const numerosDeOwners = () => owners.map((n) => String(n).replace(/[^0-9]/g, "")).filter(Boolean).map((digitos) => `${digitos}@s.whatsapp.net`);
  const lidDeNumero = (jid) => deNumero.get(jid) || null;
  const idsDeOwners = () => new Set(numerosDeOwners().flatMap((jid) => [jid, lidDeNumero(jid)]).filter(Boolean));
  return {
    anotar,
    getUser: (id) => filas.get(esNumero(id) ? deNumero.get(id) : id) || null,
    lidDeNumero,
    jidDeLid: (lid) => filas.get(lid)?.jid || null,
    numerosDeOwners,
    esOwner: (id) => idsDeOwners().has(id),
    idsDeOwners,
  };
}
