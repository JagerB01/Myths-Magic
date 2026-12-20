import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const bytes = path => readFileSync(new URL("../" + path,import.meta.url));
const json = path => JSON.parse(bytes(path).toString().replace(/^\s*\/\/.*$/gm,""));
const parts = ["helmet","chestplate","leggings","boots"];
const atlas = json("RP/textures/item_texture.json").texture_data;
function texture(path,width,height) {
    const set = json("RP/" + path + ".texture_set.json")["minecraft:texture_set"];
    const name = path.split("/").at(-1);
    assert.equal(set.color,name);
    assert.equal(set.metalness_emissive_roughness,name + "_mer");
    for (const suffix of ["","_mer"]) {
        const data = bytes("RP/" + path + suffix + ".png");
        assert.equal(data.readUInt32BE(16),width);
        assert.equal(data.readUInt32BE(20),height);
        assert.equal(data[25],6); // RGBA
    }
}

test("Meteor identifiers, equipment, crafting, glint, sprites and material maps",()=>{
    let total=0;
    for(const [i,part] of parts.entries()){
        const name="meteor_"+part;
        const item=json("BP/items/meteormetal/"+name+".json")["minecraft:item"];
        assert.equal(item.description.identifier,"mm:"+name);
        const c=item.components;
        const wearable=c["minecraft:wearable"];
        total+=wearable.protection;
        assert.equal(wearable.protection,[3,8,6,3][i]);
        assert.equal(wearable.slot,"slot.armor."+["head","chest","legs","feet"][i]);
        assert.equal(c["minecraft:durability"].max_durability,[485,561,565,465][i]);
        assert.equal(c["minecraft:enchantable"].value,12);
        assert.equal(c["minecraft:rarity"],"common");
        assert.ok(c["minecraft:tags"].tags.includes("minecraft:trimmable_armors"));
        assert.deepEqual(c["minecraft:repairable"].repair_items.map(entry=>entry.items),[["mm:meteor_ingot"],["mm:"+name]]);
        const r=json("BP/recipes/"+name+".json")["minecraft:recipe_shaped"];
        assert.deepEqual(r.result,{item:"mm:"+name,count:1});
        assert.equal(r.key["#"].item,"mm:meteor_ingot");
        assert.deepEqual(r.pattern,[["###","# #"],["# #","###","###"],["###","# #","# #"],["# #","# #"]][i]);
        texture(atlas[c["minecraft:icon"]].textures,16,16);
        const a=json("RP/attachables/meteor_armour/azsilva_"+part+".json")["minecraft:attachable"].description;
        assert.equal(a.identifier,item.description.identifier);
        assert.equal(a.textures.default,"textures/attachables/meteor_armour_"+(i===2?2:1));
        assert.equal(a.materials.enchanted,"entity_alphatest_glint");
        texture(a.textures.default,64,32);
    }
    assert.equal(total,20);
});

test("all localized tooltips are multiline and include both bonuses, cap, range, duration and cooldown",()=>{
    for(const lang of readdirSync(new URL("../RP/texts/",import.meta.url)).filter(p=>p.endsWith(".lang"))){
        const text=bytes("RP/texts/"+lang).toString();
        assert.doesNotMatch(text,/Meteor Damage when falling|Meteor Armour's Fall Attack|Meteorite Armour lets/);
        for(const part of parts){
            const lines=text.split(/\r?\n/);
            const title=lines.filter(l=>l.startsWith("item.mm:meteor_"+part+"="));
            assert.equal(title.length,1);
            if(lang==="en_US.lang")assert.equal(title[0].split("=")[1],"Astralith "+part[0].toUpperCase()+part.slice(1));
            const tooltip=lines.filter(l=>l.startsWith("tile.mm:meteor_"+part+".tooltip="));
            assert.equal(tooltip.length,1);
            const bonuses=tooltip[0].replace(/§./g,"").split("~LINEBREAK~");
            assert.equal(bonuses.length,5);
            assert.match(bonuses[1],/\+5 *%/);
            assert.match(bonuses[2],/\+1[.,]5 *%/);
            assert.match(bonuses[3],/5/);
            assert.match(bonuses[4],/6.*2.*10/);
        }
    }
});

test("bounded particle lifetimes, audio registration, no falling-attack loop or terrain edits",()=>{
    const script=bytes("BP/scripts/itemBehaviour/meteorArmour.js").toString();
    const adv=bytes("BP/scripts/advancements/terminalVelocity.js").toString();
    assert.doesNotMatch(script+adv,/runInterval|applyKnockback|hasFullMeteorArmour|meteor_armour_trail|setEquipment|\.teleport|\.setBlock|createExplosion|\.runCommand\(/);
    for(const id of ["ring","fragments","collapse"]){
        const effect=json("RP/particles/item/gravity_"+id+".particle.json").particle_effect;
        assert.equal(effect.description.identifier,"mm:gravity_"+id);
        assert.ok(script.includes(effect.description.identifier));
        assert.ok(bytes("RP/"+effect.description.basic_render_parameters.texture+".png").length);
        assert.ok(effect.components["minecraft:particle_lifetime_expression"].max_lifetime<=0.5);
    }
    const defs=json("RP/sounds/sound_definitions.json").sound_definitions;
    for(const name of ["resonance","collapse"]){
        const path=defs["item.astralith."+name].sounds[0];
        assert.equal(bytes("RP/"+path+".ogg").toString("ascii",0,4),"OggS");
    }
});
