// Turns a staff into the item for its spell and design, keeping its data, enchantments and wear.
import { ItemStack } from "@minecraft/server";
import { getElement } from "./main.js";
import { isBrSpell, brLevel, brLore } from "./brMagic.js";

export const staffDesigns = [
    "magistrate",
    "ancient",
    "arcane",
    "chilling",
    "alter",
    "spine",
    "curse",
    "ware",
    "shifting",
    "walker",
    "howl",
    "commander",
    "twilight",
    "twisted"
]

function getColour(trim) {
    if (trim == "magistrate") return "§4"
    if (trim == "ancient") return "§q"
    if (trim == "arcane") return "§u"
    if (trim == "chilling") return "§b"
    if (trim == "alter") return "§c"
    if (trim == "spine") return "§s"
    if (trim == "curse") return "§6"
    if (trim == "shifting") return "§v"
    if (trim == "walker") return "§e"
    if (trim == "howl") return "§9"
    if (trim == "commander") return "§5"
    if (trim == "twilight") return "§w"
    if (trim == "twisted") return "§d"
    return ""
}

export function convertStaff(item, spell, newTrim, level) {
    var addToEnd = ""
    for (let trim of staffDesigns) if (item.typeId.includes(trim)) addToEnd = "_" + trim
    if (newTrim) addToEnd = "_" + newTrim
    var newId = "mm:staff" + addToEnd
    if (spell) {
        newId = "mm:staff_" + getElement(spell) + addToEnd
    }
    var newItem = new ItemStack(newId, 1)
    for (const propertyId of item.getDynamicPropertyIds()) newItem.setDynamicProperty(propertyId, item.getDynamicProperty(propertyId))

    if (spell !== undefined) {
        newItem.setDynamicProperty("mm:spell", spell)
    } else {
        newItem.setDynamicProperty("mm:spell", null)
    }
    // BR spells carry a level on the staff itself.
    if (isBrSpell(spell)) {
        level = brLevel(level ?? (item.getDynamicProperty("mm:spell") == spell ? item.getDynamicProperty("mm:level") : 1), spell)
    } else {
        level = undefined
    }
    newItem.setDynamicProperty("mm:level", level)
    newItem.setDynamicProperty("mm:br_lore", level ? `${spell}:${level}` : undefined)
    const enchantableOld = item.getComponent("enchantable")
    const enchantableNew = newItem.getComponent("enchantable")
    for (const enchantment of enchantableOld.getEnchantments()) {
        if (enchantableNew.canAddEnchantment(enchantment)) enchantableNew.addEnchantment(enchantment)
    }
    newItem.getComponent("durability").damage = item.getComponent("durability").damage
    if (item.nameTag) newItem.nameTag = item.nameTag

    newItem.lockMode = item.lockMode
    newItem.keepOnDeath = item.keepOnDeath
    const loreArray = [

    ]
    if (level) loreArray.push(...brLore("staff", spell, level))
    if (addToEnd.length > 1) {
        const trim = addToEnd.replace("_", "")
        loreArray.push({ rawtext: [{ text: "\n§r§7" }, { translate: "staff_design.design" }, { text: "\n  " + getColour(trim) }, { translate: "item.mm:" + trim + "_staff_design_smithing_template" }] })
    }
    newItem.setLore(loreArray)
    return newItem

}
