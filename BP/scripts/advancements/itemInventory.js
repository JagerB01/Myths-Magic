import { system, world } from "@minecraft/server";
import { grantAdvancement, advancementsEnabled } from "advancements.js"

var gameStart = false;
system.runTimeout(() => {
  gameStart = true   
}, 50)

world.afterEvents.playerInventoryItemChange.subscribe((e) => {
    if(!gameStart) return;
    if(!advancementsEnabled) return;
    const item = e.itemStack;
    if (!item) return;
    const before = e.beforeItemStack;
    if (before) {
        if (item.typeId == before.typeId) {
            if (before.amount > item.amount) return;
        }
    }
    if (!e.player.hasTag("aly:mm_enabled")) return;
    if (item.getComponent("mm:mystery_scroll") && !e.player.hasTag("adv:mm:secrets_secrets")) grantAdvancement(e.player, "mm:secrets_secrets")
    for (const advancement of advancementData) {
        if (advancement.items.includes(item.typeId.replace("mm:", ""))) {
            grantAdvancement(e.player, advancement.id)
        }
    }
})


const advancementData = [
    {
        id: "mm:just_getting_started",
        items: ["spell_book", "dash_spell_book", "launch_spell_book", "retrieval_spell_book", "supersonic_spell_book", "cloudsurf_spell_book", "hurricane_spell_book", "chilling_spell_book", "snowflake_spell_book", "glaciate_spell_book", "snowball_spell_book", "icicle_spell_book", "burst_spell_book", "cauterise_spell_book", "overheat_spell_book", "guardian_spell_book", "cluster_spell_book", "hellfire_spell_book", "bolt_spell_book", "spark_spell_book", "overclock_spell_book", "thunderbolt_spell_book", "terraform_spell_book", "entangle_spell_book", "roots_spell_book", "toxic_spell_book", "quake_spell_book", "meteor_spell_book", "swap_spell_book", "shadow_spell_book", "purify_spell_book", "teleport_spell_book", "siphoning_spell_book", "imprison_spell_book"]
    },
    {
        id: "mm:stylish_spellcasting",
        items: ["ember_mask", "boulder_mask", "breeze_mask", "thunder_mask", "frost_mask"]
    },
    {
        id: "mm:trinket_collector",
        items: ["amulet_core"]
    },
    {
        id: "mm:special_silverwear",
        items: ["azsilva_helmet", "azsilva_chestplate", "azsilva_leggings", "azsilva_boots"]
    },
    {
        id: "mm:super_speed",
        items: ["icarus_boots"]
    },
    {
        id: "mm:take_good_care",
        items: ["pink_plushie"]
    },
    {
        id: "mm:pure_stardust",
        items: ["meteor_ingot"]
    },
    {
        id: "mm:pressure_watcher",
        items: ["unobtanium_clock"]
    }
]