// Keyword lexicon for the no-LLM baseline.
//
// Written from the taxonomy definitions only (src/taxonomy.ts), and committed before the synthetic phrase banks
// exist, so that the baseline cannot be tuned on the generator's wording. Do not edit it after the banks land
// without recording why in docs/eval-plan.md.
//
// Matching rules (applied to lower-cased, accent-stripped text):
// - an entry ending with "*" matches any token that starts with it ("repar*" matches "reparation");
// - an entry with a space or a hyphen matches as a phrase;
// - any other entry matches a whole token.

import type { ThemeId } from "../taxonomy.ts";

export type LexiconLanguage = "en" | "fr" | "de" | "es";
export type Lexicon = Record<LexiconLanguage, readonly string[]>;

export const THEME_KEYWORDS: Record<ThemeId, Lexicon> = {
  cleanliness: {
    en: ["clean*", "dirty", "dust*", "stain*", "hair", "hairs", "smell*", "stink*", "filth*", "spotless", "hygien*", "mold*", "mould*", "grime", "grimy", "tidy", "housekeep*"],
    fr: ["propre*", "sale", "sales", "salete", "poussier*", "tache*", "cheveu*", "odeur*", "crasse*", "impeccable", "hygien*", "moisissure*", "menage", "nettoy*"],
    de: ["sauber*", "schmutz*", "dreckig*", "staub*", "fleck*", "haar", "haare", "geruch*", "gestank", "hygien*", "schimmel*", "reinig*", "putz*"],
    es: ["limpi*", "sucio*", "sucia*", "suciedad", "polvo", "mancha*", "pelo", "pelos", "olor*", "mugre*", "impecable", "higien*", "moho"],
  },
  room_comfort: {
    en: ["bed", "beds", "mattress*", "pillow*", "noise", "noisy", "quiet", "loud", "sleep*", "slept", "view", "spacious", "cramped", "comfortable", "uncomfortable", "cosy", "cozy", "soundproof*"],
    fr: ["lit", "lits", "literie", "matelas", "oreiller*", "bruit*", "bruyant*", "calme", "silenc*", "dormi*", "sommeil", "vue", "spacieu*", "exigu*", "confortable*", "inconfortable*", "insonoris*"],
    de: ["bett", "betten", "matratze*", "kissen", "larm*", "laut", "ruhig*", "schlaf*", "geschlafen", "aussicht", "blick", "geraumig", "eng", "bequem*", "unbequem*", "gemutlich*"],
    es: ["cama", "camas", "colchon*", "almohada*", "ruido*", "tranquil*", "silencio*", "dormir", "dormi*", "vista*", "amplio*", "amplia*", "pequen*", "comod*", "incomod*", "acogedor*", "insonoriz*"],
  },
  staff_service: {
    en: ["staff", "reception", "receptionist*", "friendly", "unfriendly", "rude", "helpful", "unhelpful", "polite", "impolite", "service", "concierge", "manager", "employee*", "welcom*"],
    fr: ["personnel", "accueil*", "receptionnist*", "aimable*", "sympathique*", "impoli*", "serviable*", "souriant*", "concierge*", "employe*", "equipe", "service"],
    de: ["personal", "mitarbeiter*", "rezeption*", "freundlich*", "unfreundlich*", "hilfsbereit*", "hoflich*", "unhoflich*", "service", "concierge", "empfang"],
    es: ["personal", "recepcion*", "amable*", "simpatic*", "maleducad*", "grosero*", "atento*", "atenta*", "servicial*", "conserje*", "empleado*", "trato", "servicio"],
  },
  check_in_out: {
    en: ["check-in", "check in", "checkin", "check-out", "check out", "checkout", "queue*", "key card", "keycard", "arrival", "arrived", "luggage", "early check", "late check"],
    fr: ["check-in", "check-out", "enregistrement", "arrivee", "depart", "file d'attente", "attente", "carte magnetique", "cle", "cles", "bagage*"],
    de: ["check-in", "check-out", "einchecken", "eincheck*", "auschecken", "auscheck*", "ankunft", "abreise", "warteschlange", "schlusselkarte*", "schlussel", "gepack*"],
    es: ["check-in", "check-out", "llegada", "salida", "cola", "espera", "tarjeta", "llave*", "equipaje*", "registro"],
  },
  food_beverage: {
    en: ["breakfast*", "buffet", "restaurant*", "bar", "dinner", "lunch", "coffee", "food", "meal*", "room service", "menu", "croissant*", "chef"],
    fr: ["petit-dejeuner*", "petit dejeuner", "petits dejeuners", "buffet", "restaurant*", "bar", "diner", "repas", "cafe", "nourriture", "plat", "plats", "room service", "viennoiser*"],
    de: ["fruhstuck*", "buffet", "restaurant*", "bar", "abendessen", "essen", "kaffee", "speise*", "gericht*", "zimmerservice", "koch"],
    es: ["desayuno*", "buffet", "restaurante*", "bar", "cena", "comida*", "cafe", "plato*", "servicio de habitaciones", "menu", "carta"],
  },
  facilities: {
    en: ["pool", "spa", "sauna", "gym", "fitness", "parking", "car park", "garage", "lift", "lifts", "elevator*", "lobby", "terrace", "rooftop", "lounge"],
    fr: ["piscine", "spa", "sauna", "salle de sport", "fitness", "parking", "ascenseur*", "hall", "terrasse", "rooftop", "salon"],
    de: ["pool", "schwimmbad", "spa", "sauna", "fitness*", "parkplatz*", "parkhaus", "tiefgarage", "aufzug*", "fahrstuhl*", "lobby", "terrasse"],
    es: ["piscina", "spa", "sauna", "gimnasio", "aparcamiento", "parking", "garaje", "ascensor*", "vestibulo", "terraza"],
  },
  connectivity: {
    en: ["wifi", "wi-fi", "internet", "connection", "signal", "tv", "television", "socket*", "plug*", "charger*", "usb", "app", "streaming", "bandwidth"],
    fr: ["wifi", "wi-fi", "internet", "connexion", "reseau", "tele", "television", "prise*", "chargeur*", "usb", "application", "appli"],
    de: ["wlan", "wifi", "wi-fi", "internet", "verbindung", "netz", "fernseher", "tv", "steckdose*", "ladegerat*", "usb", "app"],
    es: ["wifi", "wi-fi", "internet", "conexion", "senal", "tele", "television", "enchufe*", "cargador*", "usb", "aplicacion", "app"],
  },
  maintenance: {
    en: ["broken", "repair*", "fix", "fixed", "leak*", "shower", "air con", "air-con", "aircon", "a/c", "heating", "radiator", "toilet", "flush", "lock", "bulb", "out of order"],
    fr: ["casse*", "panne", "repar*", "fuite*", "douche", "climatisation", "clim", "chauffage", "radiateur", "toilette*", "chasse d'eau", "serrure", "ampoule", "hors service"],
    de: ["kaputt", "defekt*", "repar*", "undicht", "leck", "dusche", "klimaanlage", "heizung", "toilette", "spulung", "schloss", "gluhbirne", "funktionier*"],
    es: ["roto", "rota", "averia*", "averiad*", "repar*", "fuga", "gotea*", "ducha", "aire acondicionado", "calefaccion", "radiador", "inodoro", "cisterna", "cerradura", "bombilla", "no funciona*"],
  },
  value_billing: {
    en: ["price*", "pricey", "expensive", "overpriced", "cheap", "value", "worth", "money", "fee", "fees", "charge*", "bill", "billed", "invoice*", "refund*", "booking", "reservation", "rate"],
    fr: ["prix", "cher", "chere", "couteu*", "rapport qualite", "qualite-prix", "qualite prix", "argent", "frais", "facture*", "factur*", "debit*", "rembours*", "reservation", "tarif*"],
    de: ["preis*", "teuer*", "gunstig*", "preis-leistung*", "geld", "gebuhr*", "rechnung*", "abgebucht", "erstatt*", "buchung*", "reservierung*"],
    es: ["precio*", "caro", "cara", "barato*", "calidad-precio", "calidad precio", "dinero", "cargo*", "factura*", "cobr*", "reembols*", "reserva*", "tarifa*"],
  },
  location: {
    en: ["location", "located", "central", "close to", "walking distance", "station", "metro", "subway", "tram", "bus", "airport", "neighbourhood", "neighborhood", "area", "district", "beach", "old town"],
    fr: ["emplacement", "situe*", "central*", "proche", "a pied", "gare", "metro", "tram", "bus", "aeroport", "quartier", "plage", "centre-ville", "centre ville"],
    de: ["lage", "gelegen", "zentral*", "nahe", "fussweg", "bahnhof", "u-bahn", "s-bahn", "strassenbahn", "bus", "flughafen", "viertel", "gegend", "altstadt"],
    es: ["ubicacion", "ubicado*", "situado*", "centric*", "cerca", "a pie", "estacion", "metro", "tranvia", "autobus", "aeropuerto", "barrio", "zona", "playa", "casco antiguo"],
  },
  safety: {
    en: ["bed bug*", "bedbug*", "cockroach*", "roach*", "mouse", "mice", "rat", "rats", "pest*", "bites", "bitten", "stolen", "theft", "thief", "robbed", "break-in", "intruder*", "unsafe", "fire alarm*", "fire exit*", "smoke detector*", "food poisoning", "assault*", "harass*"],
    fr: ["punaise*", "cafard*", "blatte*", "souris", "rat", "rats", "nuisible*", "piqure*", "vole", "volee", "vol de", "cambriol*", "intrus", "dangereu*", "alarme incendie", "sortie de secours", "detecteur de fumee", "intoxication*", "agress*", "harcel*"],
    de: ["bettwanze*", "kakerlake*", "maus", "mause", "ratte*", "ungeziefer", "stich*", "gestohlen", "diebstahl", "dieb", "einbruch", "eindringling*", "unsicher*", "feueralarm", "notausgang*", "rauchmelder*", "lebensmittelvergiftung", "angegriffen", "belastig*"],
    es: ["chinche*", "cucaracha*", "raton*", "rata", "ratas", "plaga*", "picadura*", "robado*", "robo", "ladron*", "intruso*", "insegur*", "alarma de incendio*", "salida de emergencia", "detector de humo", "intoxicacion*", "agredi*", "acoso"],
  },
};

export const POSITIVE_WORDS: Lexicon = {
  en: ["great", "excellent", "good", "lovely", "perfect", "amazing", "friendly", "comfortable", "clean", "spotless", "helpful", "delicious", "fast", "quick", "easy", "nice", "wonderful", "fantastic", "recommend*", "enjoyed", "love*", "best", "superb", "quiet", "spacious", "convenient", "reliable", "worth"],
  fr: ["excellent*", "super", "parfait*", "genial*", "agreable*", "bon", "bonne", "bons", "bonnes", "bien", "top", "impeccable*", "propre*", "calme", "aimable*", "sympa*", "chaleureu*", "delicieu*", "confortable*", "rapide*", "recommande*", "ador*", "merveilleu*", "spacieu*", "pratique", "magnifique*"],
  de: ["toll*", "super", "ausgezeichnet*", "hervorragend*", "gut", "gute*", "schon*", "sauber*", "ruhig*", "freundlich*", "hilfsbereit*", "lecker*", "bequem*", "schnell*", "empfehl*", "perfekt*", "wunderbar*", "gemutlich*", "gerne", "prima"],
  es: ["excelente*", "genial*", "perfect*", "bueno*", "buena*", "bien", "limpio*", "limpia*", "tranquil*", "amable*", "simpatic*", "delicios*", "comod*", "rapido*", "recomiend*", "encant*", "maravillos*", "estupend*", "fantastic*", "agradable*"],
};

export const NEGATIVE_WORDS: Lexicon = {
  en: ["bad", "terrible", "awful", "horrible", "poor", "dirty", "rude", "slow", "broken", "noisy", "worst", "disappoint*", "unacceptable", "overpriced", "expensive", "filthy", "smell*", "stain*", "leak*", "problem*", "issue*", "complain*", "unfortunately", "uncomfortable", "cramped", "waited", "wait*", "missing", "lost", "stolen", "unsafe"],
  fr: ["mauvais*", "horrible*", "nul", "nulle", "sale", "sales", "bruyant*", "impoli*", "lent", "lente*", "casse*", "panne", "decevant*", "decu*", "inacceptable", "cher", "chere", "odeur*", "tache*", "fuite*", "probleme*", "malheureusement", "inconfortable*", "attente", "attendu", "manquant*", "vole", "dangereu*", "desagreable*"],
  de: ["schlecht*", "schrecklich*", "furchtbar*", "dreckig*", "schmutzig*", "laut", "unfreundlich*", "langsam*", "kaputt", "defekt*", "enttausch*", "inakzeptabel", "teuer*", "gestank", "geruch*", "fleck*", "undicht", "problem*", "leider", "unbequem*", "eng", "gewartet", "warten", "fehlt*", "gestohlen", "unsicher*", "argerlich*"],
  es: ["malo", "mala", "malos", "malas", "terrible*", "horrible*", "pesimo*", "pesima*", "sucio*", "sucia*", "ruidos*", "grosero*", "lento*", "lenta*", "roto", "rota", "averia*", "decepcion*", "inaceptable", "caro", "cara", "olor*", "mancha*", "fuga*", "problema*", "lamentablemente", "desgraciadamente", "incomod*", "espera*", "falta*", "robad*", "insegur*"],
};

/** A negator flips the polarity of polar words in the next three tokens. */
export const NEGATORS: Lexicon = {
  en: ["not", "no", "never", "nothing", "without", "hardly"],
  fr: ["ne", "pas", "jamais", "aucun*", "sans", "rien"],
  de: ["nicht", "kein*", "nie", "niemals", "ohne", "nichts"],
  es: ["no", "nunca", "ningun*", "sin", "nada", "tampoco"],
};

/** Words that raise urgency to high, on top of any negative safety theme. */
export const HIGH_URGENCY_WORDS: Lexicon = {
  en: ["lawyer*", "legal action", "chargeback*", "police", "discriminat*", "racist*", "harass*", "assault*", "threaten*"],
  fr: ["avocat*", "plainte*", "police", "gendarmerie", "discrimin*", "racis*", "harcel*", "agress*", "opposition bancaire"],
  de: ["anwalt*", "rechtlich*", "anzeige", "polizei", "diskriminier*", "rassist*", "belastig*", "angegriff*", "ruckbuchung*"],
  es: ["abogado*", "denuncia*", "policia", "discrimin*", "racis*", "acos*", "agredi*", "contracargo*"],
};

/** Words that raise urgency to medium (unresolved, needs follow-up). */
export const MEDIUM_URGENCY_WORDS: Lexicon = {
  en: ["refund*", "still not", "still waiting", "charged twice", "double charge*", "no response", "no reply"],
  fr: ["rembours*", "toujours pas", "toujours en attente", "debite deux fois", "deux fois", "sans reponse", "aucune reponse"],
  de: ["erstatt*", "immer noch nicht", "zweimal", "doppelt", "keine antwort"],
  es: ["reembols*", "todavia no", "aun no", "dos veces", "sin respuesta"],
};

/** Function words used to guess the language; includes languages the team does not support. */
export const LANGUAGE_STOPWORDS: Record<string, readonly string[]> = {
  en: ["the", "and", "was", "were", "is", "with", "very", "we", "our", "room", "it", "but", "of"],
  fr: ["le", "la", "les", "et", "est", "etait", "nous", "avec", "tres", "chambre", "mais", "du", "des"],
  de: ["der", "die", "das", "und", "war", "wir", "mit", "sehr", "ist", "zimmer", "aber", "nicht", "ein"],
  es: ["el", "la", "los", "las", "y", "era", "fue", "muy", "con", "habitacion", "pero", "del", "nos"],
  it: ["il", "che", "e", "era", "molto", "camera", "con", "non", "della", "abbiamo", "stato"],
  pt: ["o", "os", "e", "muito", "quarto", "com", "nao", "foi", "estava", "uma", "do"],
  nl: ["de", "het", "een", "en", "was", "erg", "kamer", "niet", "wij", "met", "maar"],
  pl: ["i", "w", "nie", "byl", "bylo", "bardzo", "pokoj", "na", "jest", "sie", "ale"],
};
