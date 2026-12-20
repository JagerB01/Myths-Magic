// Display-only adapter for the supplied Myths & Magic 1.0.9 archive.
import { system, world } from "@minecraft/server";
const last = new Map();
function bounded(value) { return [...String(value ?? "")].slice(0, 128).join(""); }
function displayText(text) {
  if (typeof text === "string") return bounded(text);
  const parts = Array.isArray(text) ? text : text?.rawtext;
  if (!Array.isArray(parts)) return "";
  return parts.slice(0, 3).map(part => typeof part.text === "string"
    ? {text: bounded(part.text)} : {translate: bounded(part.translate)});
}
export function bridgeMagicDisplay(player, kind, text) {
  if (!player?.id) return;
  text = displayText(text);
  const effect = kind === "effect" ? String(text).split(":")[1] : "";
  const key = player.id + "|" + kind + "|" + effect;
  const encoded = JSON.stringify({player: player.id, kind, text});
  const previous = last.get(key);
  if (previous?.encoded === encoded && system.currentTick - previous.tick < 20) return;
  system.sendScriptEvent("msfm:magic_display", encoded);
  last.set(key, {encoded, tick: system.currentTick});
}
world.afterEvents.playerLeave.subscribe(({playerId}) => {
  for (const key of last.keys()) if (key.startsWith(playerId + "|")) last.delete(key);
});

// Numeric state for MineScape, separate from the existing display text protocol.
export function bridgeArcaneWard(player, ward) {
  system.sendScriptEvent("msfm:arcane_ward", JSON.stringify({
    player, current: ward?.current ?? 0, maximum: ward?.maximum ?? 0,
    expires: ward?.expires ?? 0
  }));
}
