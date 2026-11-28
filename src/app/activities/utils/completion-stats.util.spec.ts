import {computeActivityStats} from './completion-stats.util';
import {Activity, ActivityCompletion} from '../models';
import {Set} from '../../sets/models';
import {UserLevel} from '../../users/models';

describe('computeActivityStats', () => {
    const now = new Date('2026-11-21T12:00:00Z');
    const patrol: Set = {id: 'set-1', name: 'Aguara', level: UserLevel.SCOUT, groupId: 'g1', createdAt: now};
    const otherPatrol: Set = {id: 'set-2', name: 'Yaguá', level: UserLevel.SCOUT, groupId: 'g1', createdAt: now};
    const activity: Activity = {
        id: 'act-1', name: 'Carrera', key: 'carrera', level: UserLevel.SCOUT, points: 3, createdAt: now
    };
    const otherActivity: Activity = {
        id: 'act-2', name: 'Carpas', key: 'carpas', level: UserLevel.SCOUT, points: 2, createdAt: now
    };

    function completion(
        activityId: string,
        setId = 'set-1',
        earnedPoints = 3,
        userId?: string
    ): ActivityCompletion {
        return {
            activityId, setId, earnedPoints, completedAt: now,
            ...(userId ? {userId} : {})
        };
    }

    it('cuenta actividades distintas, no registros de completación', () => {
        const stats = computeActivityStats(
            [activity, otherActivity], [patrol, otherPatrol],
            [completion('act-1'), completion('act-1', 'set-2')]
        );

        expect(stats.completedCount).toBe(1);
        expect(stats.bySet.get('set-1')?.completedCount).toBe(1);
        expect(stats.bySet.get('set-2')?.completedCount).toBe(1);
        expect(stats.isSectionCompleted('act-1', 'set-1')).toBeTrue();
        expect(stats.isSectionCompleted('act-2', 'set-1')).toBeFalse();
    });

    it('una sola completación alcanza para la sección, sin importar sus integrantes', () => {
        const stats = computeActivityStats([activity], [patrol], [completion('act-1')]);
        expect(stats.completedCount).toBe(1);
    });

    it('cuenta la completación histórica atribuida a un dirigente', () => {
        const stats = computeActivityStats([activity], [patrol], [completion('act-1', 'set-1', 3, 'dirigente')]);
        expect(stats.completedCount).toBe(1);
    });

    it('no cuenta una sección sin completación', () => {
        const stats = computeActivityStats([activity], [patrol], []);
        expect(stats.completedCount).toBe(0);
    });

    it('mide cada sección sobre las actividades de su nivel', () => {
        const lobatos: Set = {...patrol, id: 'set-3', name: 'Seisena', level: UserLevel.LOBATO};

        const stats = computeActivityStats([activity], [patrol, lobatos], []);

        expect(stats.bySet.get('set-1')?.totalActivities).toBe(1);
        expect(stats.bySet.get('set-3')?.totalActivities).toBe(0);
    });
});
