import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url));
const json = path => JSON.parse(read(path));
const item = path => json("BP/items/" + path + ".json")["minecraft:item"];
const atlas = read("RP/textures/item_texture.json").toString();
const icons = JSON.parse(atlas.replace(/^ *[/][/].*$/gm, "")).texture_data;
const names = ["arcane_heart", "awakening_template"];
const pieces = ["helmet", "chestplate", "leggings", "boots"];

function texture(path, width, height) {
    const png = read("RP/" + path + ".png");
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), height);
}

function textureSet(path, width, height) {
    const set = json("RP/" + path + ".texture_set.json")["minecraft:texture_set"];
    assert.equal(set.color, path.split("/").at(-1));
    assert.equal(set.metalness_emissive_roughness, set.color + "_mer");
    texture(path, width, height);
    texture(path + "_mer", width, height);
}

for (const [i, piece] of pieces.entries()) {
    const base = "azsilva_" + piece;
    const name = "awakened_" + base;
    names.push(name);
    test(piece + " stats, tags, native transform and textures", () => {
        const ordinary = item("azsilva/" + base).components;
        const upgraded = item("azsilva/" + name);
        const c = upgraded.components;
        assert.equal(upgraded.description.identifier, "mm:" + name);
        assert.equal(ordinary["minecraft:wearable"].protection, [2,6,6,2][i]);
        assert.equal(c["minecraft:wearable"].protection, [3,8,6,3][i]);
        assert.equal(c["minecraft:wearable"].slot, ordinary["minecraft:wearable"].slot);
        assert.equal(c["minecraft:rarity"], "common");
        for (const part of [ordinary,c]) {
            assert.equal(part["minecraft:durability"].max_durability, [265,340,325,265][i]);
            assert.equal(part["minecraft:enchantable"].value, 30);
            assert.deepEqual(part["minecraft:repairable"].repair_items[0].items, ["mm:azsilva_ingot"]);
            const tags = part["minecraft:tags"].tags;
            assert.ok(tags.includes("mm:boosted_mana_regen"));
            assert.ok(tags.includes("minecraft:trimmable_armors"));
            assert.equal(tags.includes("mm:arcane_ward"), part === c);
            assert.equal(tags.includes("minecraft:transformable_items"), part === ordinary);
        }
        const transform = json("BP/recipes/azsilva/gear/" + name + ".json")["minecraft:recipe_smithing_transform"];
        assert.deepEqual(transform.tags, ["smithing_table"]);
        assert.equal(transform.template, "mm:awakening_template");
        assert.equal(transform.base, "mm:" + base);
        assert.equal(transform.addition, "mm:arcane_heart");
        assert.equal(transform.result, "mm:" + name);
        assert.equal(c["minecraft:icon"],name);
        textureSet(icons[name].textures,16,16);
        const attach = json("RP/attachables/azsilva/" + name + ".json")["minecraft:attachable"].description;
        assert.equal(attach.identifier, "mm:" + name);
        assert.equal(attach.textures.default, "textures/attachables/awakened_azsilva_" + (i === 2 ? 2 : 1));
        textureSet(attach.textures.default,64,32);
    });
}

test("material recipe, template restrictions and localization", () => {
    const heart = item("arcane_heart");
    const template = item("smithing_templates/awakening_template");
    assert.ok(heart.components["minecraft:tags"].tags.includes("minecraft:transform_materials"));
    assert.ok(template.components["minecraft:tags"].tags.includes("minecraft:transform_templates"));
    for (const material of [heart,template]) texture(icons[material.components["minecraft:icon"]].textures,64,64);
    const recipe = json("BP/recipes/arcane_heart.json")["minecraft:recipe_shaped"];
    assert.deepEqual(recipe.pattern,["TAT","ASA","TAT"]);
    assert.deepEqual(recipe.key,{T:{item:"mm:terragna_residue"},A:{item:"mm:alchatite_ingot"},S:{item:"mm:sparkling_crystal"}});
    assert.deepEqual(recipe.result,{item:"mm:arcane_heart",count:1});
    for (const folder of ["BP/recipes/","BP/loot_tables/"]) {
        for (const file of readdirSync(new URL("../" + folder,import.meta.url),{recursive:true})) {
            if (!file.endsWith(".json")) continue;
            const data = read(folder + file).toString();
            if (data.includes("mm:awakening_template")) {
                assert.equal(folder,"BP/recipes/");
                assert.equal(JSON.parse(data)["minecraft:recipe_smithing_transform"].template,"mm:awakening_template");
            }
        }
    }
    for (const lang of readdirSync(new URL("../RP/texts/",import.meta.url)).filter(l => l.endsWith(".lang"))) {
        const lines = read("RP/texts/" + lang).toString().split(/\r?\n/);
        for (const name of names) assert.equal(lines.filter(line => line.startsWith("item.mm:" + name + "=")).length,1);
    }
});

test("paired manifest versions and supported Script API", () => {
    const bp = json("BP/manifest.json"), rp = json("RP/manifest.json");
    for (const [pack, other] of [[bp,rp],[rp,bp]]) {
        assert.deepEqual(pack.header.version, other.header.version);
        assert.ok(pack.header.name.includes(pack.header.version.join(".")));
        for (const entry of pack.modules) assert.deepEqual(entry.version, pack.header.version);
        assert.deepEqual(pack.dependencies.find(d => d.uuid === other.header.uuid).version, other.header.version);
    }
    assert.equal(bp.dependencies.find(d => d.module_name === "@minecraft/server").version, "2.10.0");
});

test("each awakened tooltip has one line per bonus in every language", () => {
    for (const lang of readdirSync(new URL("../RP/texts/",import.meta.url)).filter(l => l.endsWith(".lang"))) {
        const lines = read("RP/texts/" + lang).toString().split(/\r?\n/);
        for (const piece of pieces) {
            const key = "tile.mm:awakened_azsilva_" + piece + ".tooltip=";
            const matches = lines.filter(line => line.startsWith(key));
            assert.equal(matches.length, 1, lang + " " + key);
            const bonuses = matches[0].slice(key.length).split("~LINEBREAK~");
            assert.equal(bonuses.length, 2);
            assert.match(bonuses[0], /\+25%/);
            assert.match(bonuses[1], /\+5%/);
        }
    }
});
