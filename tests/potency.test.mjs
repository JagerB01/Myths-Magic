import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { potencyLevel, spellDamage, spellTicks, spellSeconds } from "../BP/scripts/magicSystem/potency.js";

const slots = { Head: "helmet", Chest: "chestplate", Legs: "leggings", Feet: "boots" };
const caster = (count, set = "shulker") => {
    const worn = Object.fromEntries(Object.entries(slots).slice(0, count).map(([slot, piece]) => [slot, { typeId: `panascais_end:${set}_${piece}` }]));
    return { typeId: "minecraft:player", getComponent: () => ({ getEquipment: slot => worn[slot] }) };
};

test("each Shulker piece adds 5% spell damage and 10% duration", () => {
    for (let n = 0; n <= 4; n++) {
        assert.equal(potencyLevel(caster(n)), n);
        assert.ok(Math.abs(spellDamage(caster(n), 20) - (20 + n)) < 1e-9);
        assert.equal(spellTicks(caster(n), 100), 100 + n * 10);
        assert.ok(Math.abs(spellSeconds(caster(n), 3) - (3 + n * 0.3)) < 1e-9);
    }
    assert.equal(potencyLevel(caster(4, "ametrine")), 0);
    assert.equal(potencyLevel({ typeId: "mm:guardian_myth" }), 0);
    assert.equal(potencyLevel(undefined), 0);
    assert.equal(spellTicks({ typeId: "minecraft:player", getComponent() { throw new Error("left"); } }, 40), 40);
});

test("Icicles keep pulsing longer for each level and still sink", () => {
    const entity = JSON.parse(readFileSync(new URL("../BP/entities/utility/icicles.json", import.meta.url)))["minecraft:entity"];
    const sink = entity.events["mm:sink"].remove.component_groups;
    for (let n = 1; n <= 4; n++) {
        assert.equal(entity.component_groups[`mm:potency_${n}`]["minecraft:timer"].time, Math.round(85 * (10 + n)) / 100);
        assert.deepEqual(entity.events[`mm:potency_${n}`].add.component_groups, [`mm:potency_${n}`]);
        assert.ok(sink.includes(`mm:potency_${n}`));
    }
});
