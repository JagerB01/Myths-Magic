// node tests/buildSpellData.mjs: rewrites the Rune Table recipes, crafted scroll items and their names from brSpells.
import { registerHooks } from "node:module";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
registerHooks({ resolve(name, context, next) {
    if (/brMagic\.js$/.test(name)) return next(name, context);
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(`const s={afterEvents:{playerLeave:{subscribe(){}}}};
        export const world=s,system=s,ItemStack=0,getLore=0,getElement=0,getElementColour=0,getElementIcon=0,levelText=0,debugMessage=0,getDurability=0,beginWardCast=0,runSpell=0;`) };
} });
const { brSpells, craftedScrolls } = await import("../BP/scripts/magicSystem/brMagic.js");
const root = new URL("..", import.meta.url).pathname;
const main = readFileSync(root + "BP/scripts/magicSystem/main.js", "utf8");
const names = {};
for (const [item, id] of Object.entries(craftedScrolls)) {
    const short = id.slice(3), { tier, runes } = brSpells[id];
    names[item] = main.match(new RegExp(`id: "${id}",\\s+lore: "([^"]+)"`))[1] + " Scroll I";
    const key = { A: { item: runes[0].id }, B: { item: `5fs_br:${tier}_scroll` }, C: { item: runes[1].id } };
    if (runes[2]) key.D = { item: runes[2].id };
    writeFileSync(`${root}BP/recipes/rune_table/${short}.json`, JSON.stringify({ format_version: "1.20.80", "minecraft:recipe_shaped": {
        description: { identifier: `mm:rune_table_${short}` }, tags: ["runetable"], key,
        pattern: [runes[2] ? " D " : "   ", "ABC", "   "], result: { item }, unlock: { context: "AlwaysUnlocked" } } }, null, 4) + "\n");
    writeFileSync(`${root}BP/items/spells/crafted/${short}.json`, JSON.stringify({ format_version: "1.21.130", "minecraft:item": {
        description: { identifier: item, menu_category: { category: "equipment" } },
        components: { "minecraft:icon": "mystery_scroll", "minecraft:max_stack_size": 1, "minecraft:rarity": "uncommon" } } }, null, 4) + "\n");
}
for (const file of readdirSync(root + "RP/texts").filter(f => f.endsWith(".lang"))) {
    const path = root + "RP/texts/" + file, eol = readFileSync(path, "utf8").includes("\r\n") ? "\r\n" : "\n";
    const lines = readFileSync(path, "utf8").split(eol).filter(l => !Object.keys(names).some(n => l.startsWith(`item.${n}=`)));
    const at = lines.findIndex(l => l.startsWith("item.mm:scroll=")) + 1;
    lines.splice(at, 0, ...Object.entries(names).map(([n, text]) => `item.${n}=${text}`));
    writeFileSync(path, lines.join(eol));
}
console.log(Object.keys(names).length, "craftable spells");
