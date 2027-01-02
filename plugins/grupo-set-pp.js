import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["setpp", "removepp"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.onlyAdmin = true;
plugin.menu = { tema: "admins", uso: ".setpp", emoji: "📸", hace: "Cambia la foto del grupo; .removepp la saca." };

plugin.run = async (m, { client, command }) => {
  if (command === "setpp") {
    const q = m.quoted ? m.quoted : m;
    const mime = (q.msg || q).mimetype || q.mediaType || "";
    if (/image/.test(mime)) {
      const img = await q.download();
      if (!img) return client.sendText(m.chat, txt.setppNull, m);
      if (img) return await client.updateProfilePicture(m.chat, img);
    } else return;
  }

  if (command === "removepp") {
    await client.removeProfilePicture(m.chat);
  } else return;
};

export default plugin;
