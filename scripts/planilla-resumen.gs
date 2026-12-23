/**
 * Resumen mensual de caja en Google Sheets.
 *
 * Al activarla carga todos los meses desde la primera caja. Después, todos los
 * días a las 6 le pide a gym-panel los meses terminados: el día 1 agrega la
 * fila del que terminó; los demás días no hace nada, salvo que el 1 haya
 * fallado o que hubiera quedado una caja sin cerrar (ahí corrige la fila).
 *
 * Instalación (una sola vez), en una planilla nueva:
 *  1. Extensiones > Apps Script, pegar este archivo entero y guardar.
 *  2. Recargar la planilla. Menú "Resumen CAREF" > "1. Crear la clave".
 *  3. Cargar esa clave en Vercel como RESUMEN_CLAVE y volver a publicar.
 *  4. Menú "Resumen CAREF" > "2. Activar". Trae los meses en el momento.
 */
const DIRECCION = "https://gym-panel-black.vercel.app/api/resumen-mes";
const HOJA = "Resumen mensual";

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Resumen CAREF")
    .addItem("1. Crear la clave", "crearClave")
    .addItem("2. Activar", "activar")
    .addToUi();
}

function crearClave() {
  const clave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  PropertiesService.getScriptProperties().setProperty("CLAVE", clave);
  SpreadsheetApp.getUi().alert("Copiá esta clave en Vercel, como RESUMEN_CLAVE:\n\n" + clave);
}

function activar() {
  cargarMeses();
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("cargarMeses").timeBased().everyDays(1).atHour(6).create();
  SpreadsheetApp.getUi().alert("Listo: el resumen se carga solo cada día 1.");
}

function cargarMeses() {
  const clave = PropertiesService.getScriptProperties().getProperty("CLAVE");
  if (!clave) throw new Error("Falta la clave: usá primero el paso 1 del menú.");
  const r = UrlFetchApp.fetch(DIRECCION, {
    headers: { Authorization: "Bearer " + clave },
    muteHttpExceptions: true,
  });
  // Si falla, Google le avisa por mail al dueño de la planilla, y mañana se reintenta.
  if (r.getResponseCode() !== 200) {
    throw new Error("gym-panel respondió " + r.getResponseCode() + ": " + r.getContentText().slice(0, 100));
  }
  JSON.parse(r.getContentText()).forEach(guardar);
}

function guardar(datos) {
  const libro = SpreadsheetApp.getActive();
  let hoja = libro.getSheetByName(HOJA);
  if (!hoja) {
    hoja = libro.insertSheet(HOJA);
    // "2026-11" como texto: si no, Sheets lo convierte en una fecha.
    hoja.getRange("A:A").setNumberFormat("@");
    hoja.getRange("B:G").setNumberFormat('"$" #,##0');
    hoja.getRange(1, 1, 1, datos.columns.length).setValues([datos.columns]).setFontWeight("bold");
    hoja.setFrozenRows(1);
  }
  const ultima = hoja.getLastRow();
  const meses = hoja.getRange(1, 1, ultima, 1).getDisplayValues().map((f) => f[0]);
  const i = meses.indexOf(datos.values[0]);
  const sinCerrar = datos.columns.indexOf("Cajas sin cerrar") + 1;
  // Ya está y con todas las cajas cerradas: no se toca.
  if (i >= 0 && hoja.getRange(i + 1, sinCerrar).getValue() === 0) return;
  hoja.getRange(i >= 0 ? i + 1 : ultima + 1, 1, 1, datos.values.length).setValues([datos.values]);
}
