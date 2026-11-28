import {Activity, ActivityCompletion} from '../models';
import {Set as ScoutSet} from '../../sets/models';

export interface ActivitySetStats {
    setId: string;
    /** Actividades completadas por esta sección (sin duplicados). */
    completedActivityIds: Set<string>;
    /** Cantidad de actividades del nivel de la sección. */
    totalActivities: number;
    completedCount: number;
}

export interface ActivityStats {
    /** Actividades completadas por al menos una sección. */
    completedActivityIds: Set<string>;
    completedCount: number;
    totalActivities: number;
    activitiesById: Map<string, Activity>;
    bySet: Map<string, ActivitySetStats>;
    isSectionCompleted(activityId: string, setId: string): boolean;
}

/**
 * Los puntos son de la sección: alcanza con que exista una completación para
 * la actividad y la sección. No importa quién la haya registrado ni cuántos
 * integrantes tenga la sección.
 */
function sectionCompleted(completions: ActivityCompletion[]): boolean {
    return completions.length > 0;
}

export function computeActivityStats(
    activities: Activity[],
    sets: ScoutSet[],
    completions: ActivityCompletion[]
): ActivityStats {
    const activitiesById = new Map(
        activities.filter(a => !!a.id).map(a => [a.id!, a])
    );

    const completionsByPair = new Map<string, ActivityCompletion[]>();
    for (const completion of completions) {
        if (!completion.setId) continue;
        const key = `${completion.activityId}|${completion.setId}`;
        const list = completionsByPair.get(key) ?? [];
        list.push(completion);
        completionsByPair.set(key, list);
    }

    const bySet = new Map<string, ActivitySetStats>();
    const completedActivityIds = new Set<string>();

    for (const set of sets) {
        if (!set.id) continue;

        const setActivities = activities.filter(a => a.level === set.level);
        const completed = new Set<string>();

        for (const activity of setActivities) {
            if (!activity.id) continue;
            const pairCompletions = completionsByPair.get(`${activity.id}|${set.id}`) ?? [];
            if (sectionCompleted(pairCompletions)) {
                completed.add(activity.id);
                completedActivityIds.add(activity.id);
            }
        }

        bySet.set(set.id, {
            setId: set.id,
            completedActivityIds: completed,
            totalActivities: setActivities.length,
            completedCount: completed.size
        });
    }

    return {
        completedActivityIds,
        completedCount: completedActivityIds.size,
        totalActivities: activities.length,
        activitiesById,
        bySet,
        isSectionCompleted: (activityId, setId) =>
            bySet.get(setId)?.completedActivityIds.has(activityId) ?? false
    };
}
