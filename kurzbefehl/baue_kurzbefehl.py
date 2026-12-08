"""Baut die iPhone-Kurzbefehl-Datei "An Fundus senden" und signiert sie.
Aufruf (am Mac):  python3 kurzbefehl/baue_kurzbefehl.py
Ergebnis:         An-Fundus-senden.shortcut (signiert, für alle importierbar)
Der persönliche Import-Schlüssel steht NICHT in der Datei, das iPhone fragt ihn beim Import ab."""
import plistlib, subprocess, uuid, pathlib, tempfile

HIER = pathlib.Path(__file__).resolve().parent
URL = "https://teapmymbbgoeiasygibi.supabase.co/functions/v1/fundus-import"
PUBLIC_KEY = "sb_publishable_QIND4ECiG5_I9BaA4-auGQ_rHjQH2M-"  # öffentlicher Schlüssel, darf in der Datei stehen

def uid(): return str(uuid.uuid4()).upper()

def ref(action_uuid, name):
    """Verweis auf das Ergebnis einer früheren Aktion."""
    return {"Value": {"OutputUUID": action_uuid, "OutputName": name, "Type": "ActionOutput"},
            "WFSerializationType": "WFTextTokenAttachment"}

def text_with(action_uuid, name):
    """Text, der nur aus dem Ergebnis einer früheren Aktion besteht."""
    return {"Value": {"string": "￼", "attachmentsByRange": {"{0, 1}": {"OutputUUID": action_uuid, "OutputName": name, "Type": "ActionOutput"}}},
            "WFSerializationType": "WFTextTokenString"}

def plain(s):
    return {"Value": {"string": s, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}

EINGABE = {"Value": {"Type": "ExtensionInput"}, "WFSerializationType": "WFTextTokenAttachment"}

u_token, u_if, u_get, u_shot, u_conv, u_size, u_post, u_val = (uid() for _ in range(8))
group = uid()

actions = [
    # 0: Import-Schlüssel (wird beim Import abgefragt)
    {"WFWorkflowActionIdentifier": "is.workflow.actions.gettext",
     "WFWorkflowActionParameters": {"UUID": u_token, "WFTextActionText": "HIER-IMPORT-SCHLUESSEL"}},
    # 1–4: Wenn Eingabe vorhanden → Eingabe, sonst Bildschirmfoto
    {"WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
     "WFWorkflowActionParameters": {"GroupingIdentifier": group, "WFControlFlowMode": 0, "WFCondition": 100, "WFInput": {"Type": "Variable", "Variable": EINGABE}}},
    {"WFWorkflowActionIdentifier": "is.workflow.actions.getvariable",
     "WFWorkflowActionParameters": {"UUID": u_get, "WFVariable": EINGABE}},
    {"WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
     "WFWorkflowActionParameters": {"GroupingIdentifier": group, "WFControlFlowMode": 1}},
    {"WFWorkflowActionIdentifier": "is.workflow.actions.takescreenshot",
     "WFWorkflowActionParameters": {"UUID": u_shot}},
    {"WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
     "WFWorkflowActionParameters": {"GroupingIdentifier": group, "WFControlFlowMode": 2, "UUID": u_if}},
    # 5: in JPEG umwandeln
    {"WFWorkflowActionIdentifier": "is.workflow.actions.image.convert",
     "WFWorkflowActionParameters": {"UUID": u_conv, "WFImageFormat": "JPEG", "WFImageCompressionQuality": 0.8, "WFImagePreserveMetadata": False,
                                    "WFInput": ref(u_if, "Wenn-Ergebnis")}},
    # 6: verkleinern
    {"WFWorkflowActionIdentifier": "is.workflow.actions.image.resize",
     "WFWorkflowActionParameters": {"UUID": u_size, "WFImageResizeWidth": "1400", "WFImage": ref(u_conv, "Konvertiertes Bild")}},
    # 7: an Fundus schicken
    {"WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl",
     "WFWorkflowActionParameters": {
         "UUID": u_post, "WFURL": URL, "WFHTTPMethod": "POST", "ShowHeaders": True, "WFHTTPBodyType": "Form",
         "WFHTTPHeaders": {"Value": {"WFDictionaryFieldValueItems": [
             {"WFItemType": 0, "WFKey": plain("apikey"), "WFValue": plain(PUBLIC_KEY)},
             {"WFItemType": 0, "WFKey": plain("x-fundus-token"), "WFValue": text_with(u_token, "Text")},
         ]}, "WFSerializationType": "WFDictionaryFieldValue"},
         "WFFormValues": {"Value": {"WFDictionaryFieldValueItems": [
             {"WFItemType": 5, "WFKey": plain("bild"), "WFValue": {"Value": ref(u_size, "Bild mit geänderter Größe"), "WFSerializationType": "WFTokenAttachmentParameterState"}},
         ]}, "WFSerializationType": "WFDictionaryFieldValue"},
     }},
    # 8: Antwort lesen
    {"WFWorkflowActionIdentifier": "is.workflow.actions.getvalueforkey",
     "WFWorkflowActionParameters": {"UUID": u_val, "WFGetDictionaryValueType": "Value", "WFDictionaryKey": "meldung",
                                    "WFInput": ref(u_post, "Inhalt von URL")}},
    # 9: Mitteilung zeigen
    {"WFWorkflowActionIdentifier": "is.workflow.actions.notification",
     "WFWorkflowActionParameters": {"WFNotificationActionTitle": "Fundus", "WFNotificationActionBody": text_with(u_val, "Wörterbuchwert"),
                                    "WFNotificationActionSound": False}},
]

workflow = {
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4292093695, "WFWorkflowIconGlyphNumber": 61440},
    "WFWorkflowTypes": ["ActionExtension"],
    "WFWorkflowInputContentItemClasses": ["WFImageContentItem"],
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowHasShortcutInputVariables": True,
    "WFWorkflowHasOutputFallback": False,
    "WFQuickActionSurfaces": [],
    "WFWorkflowImportQuestions": [{
        "ActionIndex": 0, "Category": "Parameter", "ParameterKey": "WFTextActionText", "DefaultValue": "",
        "Text": "Dein persönlicher Import-Schlüssel. Du findest ihn in der Fundus-App unter Hinzufügen → iPhone-Kurzbefehl einrichten → Kopieren.",
    }],
    "WFWorkflowActions": actions,
}

with tempfile.TemporaryDirectory() as tmp:
    raw = pathlib.Path(tmp) / "An Fundus senden.shortcut"
    with open(raw, "wb") as f:
        plistlib.dump(workflow, f, fmt=plistlib.FMT_BINARY)
    out = HIER.parent / "An-Fundus-senden.shortcut"
    subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(raw), "--output", str(out)], check=True)
    print("fertig:", out, out.stat().st_size, "Bytes")
