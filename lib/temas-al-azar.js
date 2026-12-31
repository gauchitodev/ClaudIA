import { mezclar } from "./azar.js";

// The songs .playrdm picks from (plugins/dl-youtube.js), as "artist - title", which is what's searched on YouTube. A
// list of known songs and not a random search: a loose word finds hour-long mixes, tutorials and reactions. To add
// one, put it anywhere; test/temas-al-azar.test.mjs checks the shape and that none is twice.
export const TEMAS = [
  // Uruguay
  "Jaime Roos - Brindis por Pierrot", "Jaime Roos - Durazno y Convención", "Jaime Roos - Cuando juega Uruguay", "Jaime Roos - Amándote", "Jaime Roos - Colombina",
  "Alfredo Zitarrosa - Doña Soledad", "Alfredo Zitarrosa - Stéfanie", "Alfredo Zitarrosa - Zamba por vos", "Alfredo Zitarrosa - Pa'l que se va",
  "Los Olimareños - A Don José", "Los Olimareños - Orejano", "Rubén Rada - Cha-cha muchacha", "Rubén Rada - Muriendo de plena", "Eduardo Mateo - Príncipe azul",
  "Jorge Drexler - Todo se transforma", "Jorge Drexler - Al otro lado del río", "Jorge Drexler - Me haces bien", "Jorge Drexler - Telefonía",
  "No Te Va Gustar - A las nueve", "No Te Va Gustar - Clara", "No Te Va Gustar - Verte reír", "No Te Va Gustar - Cero a la izquierda", "No Te Va Gustar - Chau", "No Te Va Gustar - Ese maldito momento",
  "La Vela Puerca - Zafar", "La Vela Puerca - Va a escampar", "La Vela Puerca - El viejo", "La Vela Puerca - Llenos de magia",
  "El Cuarteto de Nos - Ya no sé qué hacer conmigo", "El Cuarteto de Nos - El hijo de Hernández", "El Cuarteto de Nos - Lo malo de ser bueno", "El Cuarteto de Nos - Yendo a la casa de Damián",
  "Los Iracundos - Puerto Montt", "Los Iracundos - Va cayendo una lágrima", "Los Fatales - Bicho bicho", "Lucas Sugo - Cinco minutos", "Agarrate Catalina - La violencia",
  "Márama - Loquita", "Márama - Nena", "Márama - Bronceado", "Rombai - Locuras contigo", "Rombai - Noche loca", "Toco Para Vos - Solo necesito",

  // Argentine rock and pop
  "Soda Stereo - De música ligera", "Soda Stereo - Persiana americana", "Soda Stereo - Cuando pase el temblor", "Soda Stereo - En la ciudad de la furia", "Gustavo Cerati - Crimen", "Gustavo Cerati - Adiós", "Gustavo Cerati - Puente",
  "Charly García - Demoliendo hoteles", "Charly García - Los dinosaurios", "Serú Girán - Seminare", "Sui Generis - Canción para mi muerte", "Sui Generis - Rasguña las piedras",
  "Almendra - Muchacha ojos de papel", "Luis Alberto Spinetta - Seguir viviendo sin tu amor", "Fito Páez - Mariposa tecknicolor", "Fito Páez - A rodar mi vida", "Fito Páez - El amor después del amor", "Fito Páez - 11 y 6",
  "Andrés Calamaro - Flaca", "Andrés Calamaro - Paloma", "Andrés Calamaro - Crímenes perfectos", "Los Rodríguez - Sin documentos", "Los Rodríguez - Mucho mejor",
  "Los Redondos - Ji ji ji", "Los Redondos - Un ángel para tu soledad", "Los Redondos - La bestia pop", "Los Piojos - Tan solo", "Los Piojos - El farolito",
  "La Renga - El revelde", "La Renga - La balada del diablo y la muerte", "Divididos - Spaghetti del rock", "Divididos - Par mil", "Sumo - Mañana en el Abasto", "Sumo - La rubia tarada",
  "Los Abuelos de la Nada - Mil horas", "Enanitos Verdes - Lamento boliviano", "Enanitos Verdes - La muralla verde", "Los Fabulosos Cadillacs - Matador", "Los Fabulosos Cadillacs - Vasos vacíos",
  "Los Auténticos Decadentes - Loco (tu forma de ser)", "Los Auténticos Decadentes - La guitarra", "Los Auténticos Decadentes - Cómo me voy a olvidar", "Bersuit Vergarabat - Mi caramelo", "Bersuit Vergarabat - Un pacto",
  "Babasónicos - Irresponsables", "Miranda! - Don", "Los Pericos - Runaway", "Los Cafres - Aire", "Los Cafres - Si el amor se cae", "Turf - Pasos al costado", "Attaque 77 - Arrancacorazones",
  "Viejas Locas - Me gustas mucho", "Intoxicados - Una vela", "Ciro y los Persas - Antes y después", "Airbag - Cae el sol", "Abel Pintos - Sin principio ni final", "WOS - Canguro", "Duki - Goteo", "Trueno - Dance crip",

  // Cumbia and cuarteto
  "Gilda - No me arrepiento de este amor", "Gilda - Fuiste", "Gilda - Corazón valiente", "Rodrigo - La mano de Dios", "Rodrigo - Soy cordobés", "Rodrigo - Ocho cuarenta",
  "Los Palmeras - Bombón asesino", "Los Palmeras - Olvídala", "La Mona Jiménez - Quién se ha tomado todo el vino", "La Mona Jiménez - Beso a beso", "Ráfaga - Mentirosa", "Ráfaga - Una cerveza",
  "Antonio Ríos - Nunca me faltes", "Amar Azul - Yo me enamoré", "Pibes Chorros - Llegamos los Pibes Chorros", "La Delio Valdez - Inocente", "Ke Personajes - Un finde",
  "Los Ángeles Azules - Cómo te voy a olvidar", "Los Ángeles Azules - Nunca es suficiente", "Selena - Como la flor", "Selena - Amor prohibido",

  // Folklore and tango
  "Mercedes Sosa - Gracias a la vida", "Mercedes Sosa - Alfonsina y el mar", "Jorge Cafrune - Zamba de mi esperanza", "Horacio Guarany - Si se calla el cantor", "Chaqueño Palavecino - Amor salvaje", "Los Nocheros - Entre la tierra y el cielo", "Soledad - Tren del cielo",
  "Carlos Gardel - Por una cabeza", "Carlos Gardel - El día que me quieras", "Carlos Gardel - Volver", "Julio Sosa - Cambalache", "Roberto Goyeneche - Naranjo en flor", "Astor Piazzolla - Libertango",

  // The rest of Latin America, Spain and Brazil
  "Juanes - La camisa negra", "Juanes - A Dios le pido", "Shakira - Ojos así", "Shakira - Antología", "Maná - Rayando el sol", "Maná - Oye mi amor", "Maná - En el muelle de San Blas",
  "Café Tacvba - Eres", "Caifanes - La célula que explota", "Molotov - Frijolero", "Los Prisioneros - Tren al sur", "Los Prisioneros - Estrechez de corazón", "Hombres G - Devuélveme a mi chica",
  "Joaquín Sabina - 19 días y 500 noches", "Joaquín Sabina - Y nos dieron las diez", "Héroes del Silencio - Entre dos tierras", "Manu Chao - Me gustas tú", "Manu Chao - Clandestino",
  "Marc Anthony - Vivir mi vida", "Juan Luis Guerra - Ojalá que llueva café", "Juan Luis Guerra - Burbujas de amor", "Celia Cruz - La vida es un carnaval", "Rubén Blades - Pedro Navaja", "Héctor Lavoe - El cantante", "Carlos Vives - La gota fría",
  "Daddy Yankee - Gasolina", "Don Omar - Dile", "Don Omar - Danza kuduro", "Wisin y Yandel - Rakata", "Calle 13 - Latinoamérica", "Calle 13 - Atrévete-te-te", "Bomba Estéreo - Soy yo", "Natalia Lafourcade - Hasta la raíz",
  "Luis Miguel - La incondicional", "Luis Miguel - Ahora te puedes marchar", "José José - El triste", "Juan Gabriel - Querida", "Ricky Martin - Livin' la vida loca",
  "Legião Urbana - Tempo perdido", "Jorge Ben Jor - Mas que nada", "Tim Maia - Não quero dinheiro", "Os Paralamas do Sucesso - Lanterna dos afogados", "Michel Teló - Ai se eu te pego", "Skank - Vou deixar",

  // In English
  "Queen - Bohemian Rhapsody", "Queen - Don't Stop Me Now", "The Beatles - Here Comes the Sun", "The Beatles - Hey Jude", "The Rolling Stones - Paint It Black", "The Rolling Stones - Start Me Up",
  "Led Zeppelin - Stairway to Heaven", "Pink Floyd - Wish You Were Here", "Pink Floyd - Another Brick in the Wall", "AC/DC - Thunderstruck", "AC/DC - Back in Black", "Guns N' Roses - Sweet Child o' Mine", "Guns N' Roses - November Rain",
  "Nirvana - Smells Like Teen Spirit", "Metallica - Enter Sandman", "Metallica - Nothing Else Matters", "Iron Maiden - The Trooper", "Black Sabbath - Paranoid", "Deep Purple - Smoke on the Water", "System of a Down - Chop Suey!",
  "Red Hot Chili Peppers - Californication", "Oasis - Wonderwall", "Radiohead - Creep", "Creedence Clearwater Revival - Have You Ever Seen the Rain", "Creedence Clearwater Revival - Fortunate Son", "Eagles - Hotel California",
  "The Police - Every Breath You Take", "U2 - With or Without You", "Bon Jovi - Livin' on a Prayer", "Journey - Don't Stop Believin'", "Toto - Africa", "a-ha - Take On Me", "Dire Straits - Sultans of Swing", "David Bowie - Heroes",
  "The Cure - Friday I'm in Love", "Depeche Mode - Enjoy the Silence", "Michael Jackson - Billie Jean", "Michael Jackson - Beat It", "ABBA - Dancing Queen", "Bee Gees - Stayin' Alive", "Earth, Wind & Fire - September", "Gloria Gaynor - I Will Survive",
  "Bob Marley - Could You Be Loved", "Bob Marley - Three Little Birds", "Eminem - Lose Yourself", "Linkin Park - In the End", "Green Day - Basket Case", "blink-182 - All the Small Things", "Gorillaz - Feel Good Inc.",
  "Arctic Monkeys - Do I Wanna Know?", "The Killers - Mr. Brightside", "Coldplay - Viva la Vida", "Daft Punk - Get Lucky", "Daft Punk - One More Time", "Avicii - Wake Me Up", "Mark Ronson - Uptown Funk",
  "Adele - Rolling in the Deep", "Amy Winehouse - Back to Black", "Dua Lipa - Levitating", "The Weeknd - Blinding Lights", "Rick Astley - Never Gonna Give You Up",
];

// Each chat goes through the whole list, shuffled, before a song comes out twice: picking blind among 200, one asked
// for a few times a day would repeat within days. In memory: a restart shuffles again.
const mazos = new Map();
export function temaAlAzar(chat) {
  let mazo = mazos.get(chat);
  if (!mazo?.length) mazos.set(chat, (mazo = mezclar(TEMAS)));
  return mazo.pop();
}
