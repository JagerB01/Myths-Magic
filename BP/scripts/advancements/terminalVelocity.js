import { grantAdvancement, advancementsEnabled } from "advancements.js";
import { onGravityWellChallenge } from "../itemBehaviour/meteorArmour.js";

onGravityWellChallenge(player => {
    if (advancementsEnabled && !player.hasTag("adv:mm:terminal_velocity"))
        grantAdvancement(player, "mm:terminal_velocity");
});
