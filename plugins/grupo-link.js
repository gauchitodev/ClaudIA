// .enlace / .link: this group's invite link, for anyone in the group. It was the admins' alone, which kept it from
// nobody: .redes shows that same link to whoever asks (plugins/redes.js). Like .redes, it asks WhatsApp for the link
// only where the bot is an admin, and making a new one (.rl, plugins/grupo-restaurar-enlace.js) stays the admins'.
const plugin = {};
plugin.cmd = ["enlace", "link"];
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.menu = { tema: "extras", uso: ".link", emoji: "🔗", hace: "El link de invitación del grupo (también .enlace)." };

plugin.run = async (m, { client }) => {
  try {
    await client.sendText(m.chat, `https://chat.whatsapp.com/${await client.groupInviteCode(m.chat)}`, m);
  } catch (e) {
    await client.sendText(m.chat, `Error en la solicitud a WhatsApp.`);
    console.log(e);
  }
};

export default plugin;
