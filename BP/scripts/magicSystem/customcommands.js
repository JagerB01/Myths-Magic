import {
    world,
    system,
    ItemStack
} from "@minecraft/server";
import { spellList } from "./main.js";
import { convertStaff, staffDesigns } from "./staffItems.js"
import { makeScroll } from "./brMagic.js"
import { withBrLevel } from "./brCrafter.js"

const staffTrims = [
    "default"
]

for (let design of staffDesigns) staffTrims.push(design)


system.beforeEvents.startup.subscribe(event => {
    const registry = event.customCommandRegistry;

    const Spells = { name: "mm:spell", type: "Enum" };
    registry.registerEnum("mm:spell", spellList)
    const Level = { name: "mm:level", type: "Integer" };
    const spellbook = {
        name: "mm:spellbook",
        description: "Creates a spell book.",
        cheatsRequired: true,
        permissionLevel: 1,
        mandatoryParameters: [Spells],
        optionalParameters: [Level]
    }
    registry.registerCommand(spellbook,
        (source, spell, level) => {
            const sourceEntity = source.sourceEntity;

            system.run(() => {
                const book = withBrLevel(new ItemStack("mm:spell_book", 1), { kind: "book", spell }, level ?? 1)
                var held = sourceEntity.getComponent("equippable").getEquipment("Mainhand")
                if (!held) {
                    sourceEntity.getComponent("equippable").setEquipment("Mainhand", book)
                } else {

                    sourceEntity.dimension.spawnItem(book, sourceEntity.location)
                }
            })
        }
    );
    const spellscroll = {
        name: "mm:spellscroll",
        description: "Creates a spell scroll.",
        cheatsRequired: true,
        permissionLevel: 1,
        mandatoryParameters: [Spells],
        optionalParameters: [Level]
    }
    registry.registerCommand(spellscroll,
        (source, spell, level) => {
            const sourceEntity = source.sourceEntity;

            system.run(() => {
                const book = makeScroll(spell, level ?? 1)
                var held = sourceEntity.getComponent("equippable").getEquipment("Mainhand")
                if (!held) {
                    sourceEntity.getComponent("equippable").setEquipment("Mainhand", book)
                } else {

                    sourceEntity.dimension.spawnItem(book, sourceEntity.location)
                }
            })
        }
    );
    const Designs = { name: "mm:design", type: "Enum" };
    registry.registerEnum("mm:design", staffTrims)
    const setstaff = {
        name: "mm:setstaff",
        description: "Hold an empty staff, then apply a spell to it.",
        cheatsRequired: true,
        permissionLevel: 1,
        mandatoryParameters: [Spells],
        optionalParameters: [Designs, Level]
    }
    registry.registerCommand(setstaff,
        (source, spell, design, level) => {
            const sourceEntity = source.sourceEntity;
            var held = sourceEntity.getComponent("equippable").getEquipment("Mainhand")
            if (held && !held.hasTag("mm:staff")) return;
            if (!held) held = new ItemStack("mm:staff", 1)
            system.run(() => {
                if (design && design !== "default") {
                    sourceEntity.getComponent("equippable").setEquipment("Mainhand", convertStaff(held, spell, design, level))

                } else {
                    sourceEntity.getComponent("equippable").setEquipment("Mainhand", convertStaff(held, spell, undefined, level))
                }
            })
        }
    );
    const testallscrolls = {
        name: "mm:testallscrolls",
        description: "Gives all spell scrolls.",
        cheatsRequired: true,
        permissionLevel: 1
    }
    registry.registerCommand(testallscrolls,
        (source) => {
            const sourceEntity = source.sourceEntity;

            system.run(() => {
                for (const spell of spellList) {
                    if (spell == "all") continue;
                    const scroll = makeScroll(spell)
                    sourceEntity.dimension.spawnItem(scroll, sourceEntity.location)
                }
            })
        }
    );

});