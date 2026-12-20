import { system, CommandPermissionLevel, CustomCommandStatus } from "@minecraft/server";
import { retryRecovery } from "../expedition/controller.js";

// Never spawn a permanent tick_world loader or start a second generator.
system.beforeEvents.startup.subscribe(({customCommandRegistry})=>{
    customCommandRegistry.registerCommand({
        name:"mm:reloadalterrealm",
        description:"Retry pending Alterrealm recovery or cleanup.",
        cheatsRequired:true,
        permissionLevel:CommandPermissionLevel.GameDirectors
    },()=>({
        status:CustomCommandStatus.Success,
        message:retryRecovery() ? "Recovery retry scheduled." : "No pending recovery."
    }));
});
