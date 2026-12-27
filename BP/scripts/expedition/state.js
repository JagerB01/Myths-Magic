export const DIM = "mm:alterrealm";
export const BOARD = "mm_expedition";
export const TAG = "mm:exp_member";
export const LEVEL = "mm:exp_unlocked";
export const WINDOW = 600;
export const PLAYING = ["accepting", "active"];
export const live = run => run && (run.phase === "generating" || PLAYING.includes(run.phase));
// Unique spawn column for inventory copies, far from every dungeon (x and z 130 to 180).
export const VAULT = {x:2008, z:2008};

export function validLevel(level, maximum) {
    return Number.isSafeInteger(level) && level >= 0 && level <= maximum && level <= 2147483647;
}

export function canJoin(run, id, level, maximum, tick) {
    return validLevel(level, maximum) && (!run || (run.id === id && run.phase === "accepting" &&
        run.level === level && tick < run.joinUntil && tick < run.expires));
}

export function duration({min, max}) {
    return 2400 + Math.round(Math.hypot(min.x-max.x, min.y-max.y, min.z-max.z) * 20);
}

export function enter(run, tick) {
    if (run.phase === "generating") {
        run.joinUntil = tick + WINDOW;
        run.expires = tick + duration(run.box);
        run.phase = "accepting";
    } else if (run.phase !== "accepting" || tick >= run.joinUntil) {
        throw Error("Joining window closed");
    }
}

export function finish(run, outcome, reason) {
    if (!live(run)) return false;
    if (outcome === "success" && !PLAYING.includes(run.phase)) return false;
    run.outcome = outcome;
    run.reason = reason;
    run.phase = "cleaning";
    for (const member of run.party) {
        member.stage = outcome === "success" ? "return" : "restore";
        member.outcome = outcome;
        member.level = run.level;
    }
    // Bottles can be traded. Charge the thrower's originals first, then the
    // party's remaining originals. Persist allocations before any restoration.
    let debt = 0;
    for (const m of run.party) {
        m.spent = Math.min(m.thrown, m.bottles);
        debt += m.thrown - m.spent;
    }
    for (const m of run.party) {
        const more = Math.min(debt, m.bottles - m.spent);
        m.spent += more;
        debt -= more;
    }
    return true;
}

export function contains({min,max}, pos) {
    return ["x","y","z"].every(k => pos[k] >= min[k] && pos[k] < max[k]+1);
}

// Reserve the jigsaw's full possible envelope before invoking the generator.
// Include the initial bedrock fill, a buffer for building and all vertical fallout.
export function region(origin, height, box) {
    const min = {y:height.min}, max = {y:height.max-1};
    for (const k of ["x","z"]) {
        min[k] = Math.floor((Math.min(origin[k]-16, box ? box.min[k] : origin[k]-85)-32)/16)*16;
        max[k] = Math.floor((Math.max(origin[k]+16, box ? box.max[k] : origin[k]+85)+32)/16)*16+15;
    }
    return {min,max};
}

export function cells({min,max}) {
    const result = [];
    for (let x=min.x; x<=max.x; x+=32) {
        for (let z=min.z; z<=max.z; z+=32) {
            result.push({min:{x,y:min.y,z},max:{x:Math.min(x+31,max.x),y:max.y,z:Math.min(z+31,max.z)}});
        }
    }
    return result;
}
