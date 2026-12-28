// npm run restaurar-config (scripts/restaurar-config.mjs): config.toml back to its defaults, which are
// config.example.toml's, comments included. From the console alone: no command of the bot's does it, nor any hive.
//
// What says which bot this is stays: its number, the owners and the AI keys. Without them it would come back with
// nobody to obey and no AI, and they can't be made up again from the example. The file it had is kept next to the new
// one, whole, keys included: .gitignore leaves those copies out (config.toml.*).
import fs from "fs";
import path from "path";
import toml from "@iarna/toml";

const seConserva = (clave) => clave === "numberBot" || clave === "owners" || clave.endsWith("ApiKey");

// Whether a setting has something in it: "", [] and [""] are how the example leaves one unset.
const dice = (v) => (Array.isArray(v) ? v.some(dice) : v !== undefined && v !== null && v !== "");
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Every setting of a parsed file by its path: { "voz.tono": "+0Hz", … }.
function aplanar(tabla, camino = "") {
  return Object.entries(tabla).reduce((todo, [clave, v]) => {
    const esTabla = v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
    return Object.assign(todo, esTabla ? aplanar(v, `${camino}${clave}.`) : { [`${camino}${clave}`]: v });
  }, {});
}

// A setting out of a file that doesn't parse, which is when one most wants the defaults back: each place it's written
// is read on its own, adding lines while it isn't whole (owners may take several). The last one that says something
// wins: a key pasted at the end with the empty one still above is one of the ways to break the file.
function rescatar(texto, clave) {
  const lineas = texto.split(/\r?\n/);
  let valor;
  lineas.forEach((linea, i) => {
    if (!new RegExp(`^\\s*${clave}\\s*=`).test(linea)) return;
    for (let hasta = i + 1; hasta <= Math.min(i + 30, lineas.length); hasta++) {
      try {
        const leido = toml.parse(lineas.slice(i, hasta).join("\n"));
        if (Object.keys(leido).length === 1 && dice(leido[clave])) valor = leido[clave];
        return;
      } catch {}
    }
  });
  return valor;
}

// What restoring would do, with nothing written: { texto, conservadas, perdidas, vuelven, rota, igual }. texto: the new
// config.toml. conservadas: the settings that stay. perdidas: the ones that should and couldn't be read. vuelven: the
// ones set to something else, which go back to the default. rota: it doesn't parse, so vuelven can't be told. igual:
// it's that already. actual: the file as it is, null when there's none.
export function planDeConfig(ejemplo, actual) {
  const porDefecto = toml.parse(ejemplo);
  const claves = Object.keys(porDefecto).filter(seConserva);
  let puesta = {};
  let rota = false;
  try {
    puesta = toml.parse(actual ?? "");
  } catch {
    rota = true;
    puesta = Object.fromEntries(claves.map((clave) => [clave, rescatar(actual, clave)]));
  }
  const conservadas = claves.filter((clave) => dice(puesta[clave]));
  const perdidas = rota ? claves.filter((clave) => !conservadas.includes(clave) && new RegExp(`^\\s*${clave}\\s*=(?!\\s*(""|\\[\\s*(""\\s*)?\\])\\s*(#.*)?$)`, "m").test(actual)) : [];

  let texto = ejemplo;
  for (const clave of conservadas) texto = texto.replace(new RegExp(`^${clave} = .*$`, "m"), () => `${clave} = ${JSON.stringify(puesta[clave])}`);
  // Read back before anybody writes it: the defaults and what stays, and nothing else.
  const esperado = { ...porDefecto, ...Object.fromEntries(conservadas.map((clave) => [clave, puesta[clave]])) };
  if (!igual(toml.parse(texto), esperado)) throw new Error("no pude pasar el número, los owners o las claves al archivo nuevo");

  const nuevas = aplanar(esperado);
  const vuelven = rota ? [] : Object.entries(aplanar(puesta)).filter(([clave, v]) => dice(v) && !igual(v, nuevas[clave])).map(([clave]) => clave);
  return { texto, conservadas, perdidas, vuelven, rota, igual: texto === actual };
}

const fechaDeArchivo = (d) => {
  const dos = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;
};

const leerSiEsta = (ruta) => {
  try {
    return fs.readFileSync(ruta, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
};

// planDeConfig for the bot in that folder.
export const planEn = (carpeta) => planDeConfig(fs.readFileSync(path.join(carpeta, "config.example.toml"), "utf8"), leerSiEsta(path.join(carpeta, "config.toml")));

// Writes a plan's config.toml in that folder and returns the name of the copy of the one it had, or null if it had
// none. The copy goes first, and the new one is written aside and renamed over: cut halfway, the old one is still
// there. With the permissions it had, or only for its owner when it's new: it holds the keys.
export function escribirConfig(carpeta, texto, ahora = new Date()) {
  const ruta = path.join(carpeta, "config.toml");
  let copia = null;
  let mode = 0o600;
  if (fs.existsSync(ruta)) {
    mode = fs.statSync(ruta).mode & 0o777;
    copia = `config.toml.anterior-${fechaDeArchivo(ahora)}`;
    fs.copyFileSync(ruta, path.join(carpeta, copia), fs.constants.COPYFILE_EXCL);
  }
  fs.writeFileSync(`${ruta}.tmp`, texto, { mode });
  fs.renameSync(`${ruta}.tmp`, ruta);
  return copia;
}
