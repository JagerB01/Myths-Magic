import {
    world,
    system
} from "@minecraft/server";

const allScores = [
    "mm:altered_time",
    "mm:revoid_scream",
    "mm:stun_time"
];

world.afterEvents.worldLoad.subscribe(e => {
    if (world.getDynamicProperty("mm:disablealterrealm") !== true && world.getDynamicProperty("mm:disablealterrealm") !== false) {
        world.setDynamicProperty("mm:disablealterrealm", false)
    }
    // Retire legacy ticking areas once. The expedition owns only its named leases.
    if (!world.getDynamicProperty("mm:exp_area_migrated")) {
        const dim = world.getDimension("mm:alterrealm");
        for (let i=1;i<=5;i++) {
            try { dim.runCommand("tickingarea remove mm:alterrealm_"+i); }
            catch { /* No legacy area in new worlds. */ }
        }
        for (const loader of dim.getEntities({type:"mm:loader"})) {
            const {x,z} = loader.location;
            if ((Math.abs(x-166666)<2 && Math.abs(z-166666)<2) ||
                (Math.abs(x-155)<2 && Math.abs(z-155)<2)) loader.remove();
        }
        world.setDynamicProperty("mm:exp_area_migrated",true);
    }
    world.gameRules.showTags = false
    for (const score of allScores) {
        if (!world.scoreboard.getObjective(score)) {
            world.scoreboard.addObjective(score)
        }
    }
});

world.afterEvents.playerSpawn.subscribe(e => {
    let player = e.player;
    if (e.initialSpawn === false) return;
    if (player.getDynamicProperty("mm:altered") == undefined) player.setDynamicProperty("mm:altered", false)
    system.runTimeout(() => {
        if (player.isValid && !player.hasTag("mm:exp_member") && player.getDynamicProperty("mm:altered") == true) {
            const dimToTp = player.getDynamicProperty("mm:alter_dim").toString().replace("minecraft:", "")
            const loc = player.getDynamicProperty("mm:alter_loc")
            player.runCommand("execute in " + dimToTp + " as @s run tp " + `${loc.x} ${loc.y} ${loc.z}`)
            world.scoreboard.getObjective("mm:altered_time").setScore(player, -1)

            player.setDynamicProperty("mm:alter_loc", null)
            player.setDynamicProperty("mm:alter_dim", null)
            player.setDynamicProperty("mm:altered", false)
        }
    }, 50)
    for (const score of allScores) {
        world.scoreboard.getObjective(score).addScore(player, 0);
    }
    player.removeTag("mm:shockweed_cooldown")
    player.removeTag("mm:red_mana_bar")
    world.scoreboard.getObjective("mm:altered_time").setScore(player, -1)
    /* Advancement hook disabled.
    system.runTimeout(() => {
        player.addTag('aly:mm_enabled');
    }, 10);
    */
    // Aly advancements compatibility 
});
