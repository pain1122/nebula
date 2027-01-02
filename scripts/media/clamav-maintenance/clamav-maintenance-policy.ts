/** Policy only. This module never starts an updater, validates archives or changes modes. */
export const CLAMAV_UPDATE_MODES = ["automatic", "offline"] as const;
export type ClamavUpdateMode = (typeof CLAMAV_UPDATE_MODES)[number];
export const CLAMAV_DAY_MS = 24 * 60 * 60 * 1000;
export const CLAMAV_OFFLINE_TARGET_MS = 6 * CLAMAV_DAY_MS;
export const CLAMAV_STALE_MS = 7 * CLAMAV_DAY_MS;

export function resolveClamavUpdateMode(
    value: unknown,
    environment: unknown = "development",
): ClamavUpdateMode {
    const nodeEnv =
        typeof environment === "string" ? environment.toLowerCase() : "";
    if (!["development", "test", "production"].includes(nodeEnv)) {
        throw new Error("clamav_environment_invalid");
    }
    if (value === undefined && nodeEnv !== "production") return "automatic";
    if (value === "automatic" || value === "offline") return value;
    throw new Error(
        value === undefined
            ? "clamav_update_mode_required_in_production"
            : "clamav_update_mode_invalid",
    );
}

export type ClamavVersionObservation = {
    engine: string;
    dailyVersion: number;
    dailyBuiltAt: string;
};

/** The caller must establish that the daemon emits ctime in UTC, not host local time. */
export function parseClamavVersionUtc(
    value: string,
): ClamavVersionObservation | null {
    const match =
        /^ClamAV (\d+\.\d+\.\d+)\/(\d+)\/(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) +([1-9]|[12]\d|3[01]) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(
            value,
        );
    if (!match) return null;
    const [, engine, version, weekday, month, day, hour, minute, second, year] =
        match;
    const dailyVersion = Number(version);
    const months = [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "May",
        "Jun",
        "Jul",
        "Aug",
        "Sep",
        "Oct",
        "Nov",
        "Dec",
    ];
    const monthIndex = months.indexOf(month);
    const date = new Date(
        Date.UTC(
            Number(year),
            monthIndex,
            Number(day),
            Number(hour),
            Number(minute),
            Number(second),
        ),
    );
    if (
        !Number.isSafeInteger(dailyVersion) ||
        dailyVersion < 1 ||
        date.getUTCFullYear() !== Number(year) ||
        date.getUTCMonth() !== monthIndex ||
        date.getUTCDate() !== Number(day) ||
        date.getUTCHours() !== Number(hour) ||
        date.getUTCMinutes() !== Number(minute) ||
        date.getUTCSeconds() !== Number(second) ||
        ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getUTCDay()] !==
            weekday
    )
        return null;
    return { engine, dailyVersion, dailyBuiltAt: date.toISOString() };
}

function utcEpoch(value: unknown): number | null {
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
    )
        return null;
    const epoch = Date.parse(value);
    if (!Number.isFinite(epoch)) return null;
    return new Date(epoch).toISOString().replace(".000Z", "Z") ===
        value.replace(".000Z", "Z")
        ? epoch
        : null;
}

export type ClamavFreshness = {
    updateMode: ClamavUpdateMode;
    observedAt: string;
    status: "current" | "stale" | "unknown";
    degraded: boolean;
    dailyBuiltAt: string | null;
    signatureAgeSeconds: number | null;
    warningAt: string | null;
    offlineMaintenance: null | {
        targetAt: string | null;
        due: boolean;
        history: "missing" | "valid" | "invalid";
    };
    issues: string[];
};

/** Current means age only, never integrity/ownership or maintenance acceptance. */
export function evaluateClamavFreshness(input: {
    updateMode: ClamavUpdateMode;
    now: number;
    dailyBuiltAt: unknown;
    lastMaintenanceCompletedAt?: unknown;
}): ClamavFreshness {
    resolveClamavUpdateMode(input.updateMode);
    if (
        !Number.isFinite(input.now) ||
        !Number.isFinite(new Date(input.now).getTime())
    )
        throw new Error("clamav_clock_invalid");
    const built = utcEpoch(input.dailyBuiltAt);
    const validTime = built !== null && built <= input.now;
    const issues: string[] = [];
    if (!validTime)
        issues.push(
            built !== null
                ? "database_timestamp_in_future"
                : "database_timestamp_unknown",
        );
    const age = validTime ? input.now - built : null;
    const status =
        age === null ? "unknown" : age >= CLAMAV_STALE_MS ? "stale" : "current";
    if (status === "stale") issues.push("signature_age_at_least_seven_days");
    let offlineMaintenance: ClamavFreshness["offlineMaintenance"] = null;
    if (input.updateMode === "offline") {
        const supplied = input.lastMaintenanceCompletedAt !== undefined;
        const completed = utcEpoch(input.lastMaintenanceCompletedAt);
        const validCompleted = completed !== null && completed <= input.now;
        const invalidHistory = supplied && !validCompleted;
        if (invalidHistory) issues.push("maintenance_timestamp_invalid");
        const target =
            validTime && !invalidHistory
                ? Math.min(
                      built + CLAMAV_OFFLINE_TARGET_MS,
                      validCompleted
                          ? completed + CLAMAV_OFFLINE_TARGET_MS
                          : Infinity,
                  )
                : null;
        offlineMaintenance = {
            targetAt: target === null ? null : new Date(target).toISOString(),
            due: target === null || input.now >= target,
            history: invalidHistory
                ? "invalid"
                : validCompleted
                  ? "valid"
                  : "missing",
        };
    }
    return {
        updateMode: input.updateMode,
        observedAt: new Date(input.now).toISOString(),
        status,
        degraded:
            status !== "current" ||
            issues.includes("maintenance_timestamp_invalid"),
        dailyBuiltAt: validTime ? new Date(built).toISOString() : null,
        signatureAgeSeconds: age === null ? null : Math.floor(age / 1000),
        warningAt: validTime
            ? new Date(built + CLAMAV_STALE_MS).toISOString()
            : null,
        offlineMaintenance,
        issues,
    };
}
