// Texts of the common base. Both languages must have the same keys (tests check it).
export const TEXTS = {
  en: {
    'base.settings': 'Settings', 'base.language': 'Language', 'base.back': 'Background color', 'base.color': 'Accent color', 'base.colorHint': 'Colors with a meaning do not change.',
    'base.default': 'Original', 'base.custom': 'Another color', 'base.updates': 'Tell me when there is a new version',
    'base.updatesHint': 'Asks GitHub once a day at most. It sends nothing about you or your files.',
    'base.check': 'Check now', 'base.checking': 'Checking…', 'base.upToDate': 'You have the latest version.', 'base.checkFailed': "Couldn't check. Try again later.",
    'base.help': 'Bugs and ideas', 'base.helpText': 'They are written on GitHub, where anyone can read them. Leave out private paths, keys and files.', 'base.report': 'Report a bug or suggest something',
    'base.version': (app, v) => `${app} ${v}`, 'base.license': 'Free to use, also at work. Selling it is not allowed.', 'base.seeLicense': 'License',
    'base.found': (v) => `Version ${v} is out`, 'base.foundShort': (v) => `New version ${v}`, 'base.foundButton': 'See it',
    'base.keepTitle': 'To update and keep your data', 'base.keep': (exe) => [`Close the app.`, `Download the new version and unzip it.`, `Put the new ${exe} in the place of the old one.`],
    'base.keepData': (folder) => `Your settings are in the "${folder}" folder, next to the app. Leave it where it is.`,
    'base.download': 'Open the download page', 'base.skip': 'Skip this version', 'base.later': 'Later', 'base.close': 'Close', 'base.openFailed': "Couldn't open the browser.",
  },
  es: {
    'base.settings': 'Ajustes', 'base.language': 'Idioma', 'base.back': 'Color de fondo', 'base.color': 'Color de detalle', 'base.colorHint': 'Los colores con significado no cambian.',
    'base.default': 'Original', 'base.custom': 'Otro color', 'base.updates': 'Avisarme cuando haya una versión nueva',
    'base.updatesHint': 'Pregunta a GitHub una vez al día como mucho. No envía nada sobre ti ni sobre tus archivos.',
    'base.check': 'Comprobar ahora', 'base.checking': 'Comprobando…', 'base.upToDate': 'Tienes la última versión.', 'base.checkFailed': 'No se ha podido comprobar. Prueba más tarde.',
    'base.help': 'Errores e ideas', 'base.helpText': 'Se escriben en GitHub, donde los puede leer cualquiera. No pongas rutas privadas, claves ni archivos.', 'base.report': 'Avisar de un error o proponer algo',
    'base.version': (app, v) => `${app} ${v}`, 'base.license': 'Uso gratuito, también en el trabajo. No se puede vender.', 'base.seeLicense': 'Licencia',
    'base.found': (v) => `Ha salido la versión ${v}`, 'base.foundShort': (v) => `Versión nueva ${v}`, 'base.foundButton': 'Ver',
    'base.keepTitle': 'Para actualizar sin perder tus datos', 'base.keep': (exe) => [`Cierra la app.`, `Descarga la versión nueva y descomprímela.`, `Pon el ${exe} nuevo en el lugar del antiguo.`],
    'base.keepData': (folder) => `Tus ajustes están en la carpeta "${folder}", junto a la app. Déjala donde está.`,
    'base.download': 'Abrir la página de descarga', 'base.skip': 'Saltar esta versión', 'base.later': 'Más tarde', 'base.close': 'Cerrar', 'base.openFailed': 'No se ha podido abrir el navegador.',
  },
};
