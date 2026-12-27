import { world, system, BlockVolume } from "@minecraft/server";
import { DIM, VAULT, cells, contains, region } from "./state.js";

const CENTER = "mm_exp_center", SLICE = "mm_exp_cleanup", STORE = "mm_exp_vault";
const dim = () => world.getDimension(DIM);
export const ground = ["mm:alterstone","mm:altermoss_block","mm:cobbled_alterstone",
    "mm:unobtanium_ore","mm:alterbrush","mm:veiny_alterstone","mm:mossy_alterstone"];

export function release(name = CENTER) {
    const areas = world.tickingAreaManager;
    if (areas.hasTickingArea(name)) areas.removeTickingArea(name);
}

async function load(name, from, to) {
    release(name);
    const options = { dimension:dim(), from, to };
    if (!world.tickingAreaManager.hasCapacity(options)) throw Error("No ticking area capacity");
    await world.tickingAreaManager.createTickingArea(name, options);
    if (!dim().isChunkLoaded(from) || !dim().isChunkLoaded(to)) throw Error("Chunk not ready");
}

// The dungeon reaches up to 85 blocks out. Load as much of that as the game allows while it is placed.
export async function loadCenter(run, sizes = [85,64,24]) {
    const {x,y,z} = run.origin;
    for (const [i,r] of sizes.entries()) {
        try { return await load(CENTER, {x:x-r,y,z:z-r}, {x:x+r,y,z:z+r}); }
        catch (error) { if (i === sizes.length-1) throw error; }
    }
}

// One chunk that holds inventory copies for the tick it takes to write or read them.
export async function loadVault() {
    if (world.tickingAreaManager.hasTickingArea(STORE) && dim().isChunkLoaded({...VAULT,y:64})) return;
    await load(STORE, {...VAULT,y:64}, {...VAULT,y:64});
}
export const releaseVault = () => release(STORE);

export function generate(run) {
    const {x,y,z} = run.origin;
    const d = dim();
    // Same 33 x 51 x 33 bedrock backing as the two overlapping legacy fills.
    for (const bottom of [30,56]) {
        d.fillBlocks(new BlockVolume({x:x-16,y:bottom,z:z-16},
            {x:x+16,y:Math.min(80,bottom+25),z:z+16}), "mm:alterbedrock");
    }
    const {min,max} = world.structureManager.placeJigsawStructure(DIM,d,{x,y,z},
        {ignoreStartHeight:true,includeEntities:true});
    run.box = {min,max};
    run.region = region(run.origin,d.heightRange,run.box);
    world.setDynamicProperty("mm:alterrealm_size",Math.hypot(max.x-min.x,max.y-min.y,max.z-min.z));
}

export function spawnPoint({origin:{x,y,z}}) {
    const d = dim();
    const volume = new BlockVolume({x:x-12,y:y-12,z:z-12},{x:x+12,y:y+12,z:z+12});
    for (const pos of d.getBlocks(volume,{includeTypes:ground}).getBlockLocationIterator()) {
        const feet = d.getBlock(pos).above();
        if ((feet.isAir || feet.typeId === "mm:altermoss_growth") && feet.above().isAir)
            return feet.bottomCenter();
    }
    throw Error("No safe Alterrealm spawn");
}

function residents(d, {min,max}) {
    return d.getEntities({location:min, volume:{x:max.x-min.x+1,y:max.y-min.y+1,z:max.z-min.z+1}})
        .filter(e => contains({min,max},e.location));
}

async function sweep(d, cell) {
    const found = residents(d,cell);
    if (found.some(e => e.typeId === "minecraft:player")) throw Error("Player in cleanup area");
    for (let i=0; i<found.length; i++) {
        const e = found[i];
        if (e.isValid && contains(cell,e.location)) e.remove();
        if (i%32 === 31) await system.waitTicks(1);
    }
}

// Each checkpoint covers a complete loaded cell. Retrying a cell is idempotent.
// Pass two checks already-cleared neighbours for late drops or flowing blocks.
export async function clean(run, checkpoint) {
    release();
    const d = dim(), list = cells(run.region);
    try {
        while (run.cursor < list.length * 2) {
            const cell = list[run.cursor % list.length];
            const {min,max} = cell;
            await load(SLICE,min,max);
            await system.waitTicks(1);
            await sweep(d,cell);
            for (let y=min.y; y<=max.y; y+=32) {
                const volume = new BlockVolume({...min,y},{...max,y:Math.min(y+31,max.y)});
                const dirty = () => d.containsBlock(volume,{excludeTypes:["minecraft:air"]},false);
                if (dirty()) {
                    d.fillBlocks(volume,"minecraft:air");
                    if (dirty()) throw Error("Blocks remain in cell " + run.cursor);
                }
                await system.waitTicks(1);
            }
            await sweep(d,cell);
            await system.waitTicks(1);
            if (residents(d,cell).length) throw Error("Entities remain in cell " + run.cursor);
            run.cursor++;
            checkpoint();
        }
    } finally {
        release(SLICE);
    }
}
