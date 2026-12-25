// Turns a staff into the item for its spell and design, keeping its data, enchantments and wear.
import { ItemStack } from "@minecraft/server";
import { getElement, getLore } from "./main.js";
import { isBrSpell, brLevel, brLore, brSpellOn, nameColour } from "./brMagic.js";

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

// "Staff of X" or "Spellbook of X", coloured by level. A name the player chose in an anvil is left alone.
// Returns true if the item changed.
export function nameCaster(item) {
    const given = item.getDynamicProperty("mm:auto_name")
    if (item.nameTag && item.nameTag !== given) return false
    const held = brSpellOn(item)
    const name = held ? `§r${nameColour(held.spell, held.level)}${held.kind === "book" ? "Spellbook" : "Staff"} of ${getLore(held.spell)}` : undefined
    if (item.nameTag === name) return false
    item.nameTag = name
    item.setDynamicProperty("mm:auto_name", name)
    return true
}

// Staffs cannot have Mending. Returns true if it was removed.
export function removeMending(item) {
    const enchantable = item.getComponent("enchantable")
    if (!enchantable?.getEnchantments().some(e => String(e.type?.id ?? e.type).endsWith("mending"))) return false
    enchantable.removeEnchantment("mending")
    return true
}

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

    nameCaster(newItem)
    removeMending(newItem)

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
