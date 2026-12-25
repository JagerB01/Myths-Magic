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
    const colours = ["default", "red", "orange", "yellow", "green", "lime", "cyan", "blue", "light_blue", "purple", "magenta", "pink", "white", "gray", "light_gray", "black", "brown"]
    const Colours = { name: "mm:colour", type: "Enum" };
    registry.registerEnum("mm:colour", colours)
    const Level = { name: "mm:level", type: "Integer" };
    const spellbook = {
        name: "mm:spellbook",
        description: "Creates a spell book.",
        cheatsRequired: true,
        permissionLevel: 1,
        mandatoryParameters: [Colours, Level, Spells]
    }
    registry.registerCommand(spellbook,
        (source, colour, level, spell) => {
            const sourceEntity = source.sourceEntity;
            if (!colours.includes(colour)) {
                sourceEntity.sendMessage("Invalid colour for spellbook")
                return;
            }
            var itemId = ""
            if (colour == undefined || colour == "default") {
                itemId = "mm:spell_book"
            } else {
                itemId = "mm:" + colour + "_spell_book"
            }
            var book = new ItemStack(itemId, 1)
            sourceEntity.sendMessage("Granted " + itemId)

            system.run(() => {
                book = withBrLevel(book, { kind: "book", spell }, level)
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