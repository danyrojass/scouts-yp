import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap} from '@angular/router';
import {BehaviorSubject, of} from 'rxjs';

import {ActivityCompleteComponent} from './activity-complete.component';
import {AuthService} from '../../../auth/services/auth.service';
import {ActivityService} from '../../services/activity.service';
import {SetService} from '../../../sets/services/set.service';
import {NavigationService} from '../../../shared/services/navigation.service';
import {Activity, ActivityCompletion} from '../../models';
import {Set} from '../../../sets/models';
import {User, UserLevel, UserType} from '../../../users/models';

describe('ActivityCompleteComponent', () => {
    const now = new Date('2026-11-21T12:00:00Z');
    const leader: User = {
        id: 'u1', name: 'Daniel', email: 'daniel@test.com', dateOfBirth: null,
        type: UserType.DIRIGENTE, level: UserLevel.JEFE,
        groupId: 'g1', setId: 'set-1', createdAt: now
    };
    const sets: Set[] = [
        {id: 'set-1', name: 'Aguara', level: UserLevel.SCOUT, groupId: 'g1', createdAt: now},
        {id: 'set-2', name: 'Yaguá', level: UserLevel.SCOUT, groupId: 'g1', createdAt: now}
    ];
    const activities: Activity[] = [
        {id: 'act-1', name: 'Carrera', key: 'carrera', level: UserLevel.SCOUT, points: 3, createdAt: now},
        {
            id: 'act-2', name: 'Fuego', key: 'fuego', level: UserLevel.LOBATO, points: 2,
            createdAt: new Date(now.getTime() - 86_400_000)
        },
        {
            id: 'act-3', name: 'Rastreo', key: 'rastreo', level: UserLevel.SCOUT, points: 4,
            createdAt: new Date(now.getTime() + 86_400_000)
        }
    ];

    let saveCompletions: jasmine.Spy;
    let completions: ActivityCompletion[];

    async function createComponent(user: User): Promise<ActivityCompleteComponent> {
        const user$ = new BehaviorSubject<User | null>(user);
        saveCompletions = jasmine.createSpy('saveCompletions').and.resolveTo();

        await TestBed.configureTestingModule({
            imports: [ActivityCompleteComponent],
            providers: [
                {provide: AuthService, useValue: {user$, user: () => user}},
                {
                    provide: ActivityService,
                    useValue: {
                        getActivities: () => of(activities),
                        getActivityCompletionsByActivityId: async () => completions,
                        saveCompletions
                    }
                },
                {provide: SetService, useValue: {getSetsByGroup: () => of(sets)}},
                {provide: NavigationService, useValue: {navigate: jasmine.createSpy('navigate')}},
                {
                    provide: ActivatedRoute,
                    useValue: {snapshot: {queryParamMap: convertToParamMap({activityId: 'act-1'})}}
                }
            ]
        }).compileComponents();

        const component = TestBed.createComponent(ActivityCompleteComponent).componentInstance;
        await component.ngOnInit();
        return component;
    }

    beforeEach(() => {
        TestBed.resetTestingModule();
        completions = [];
    });

    it('muestra todas las secciones del nivel al dirigente, no sólo la suya', async () => {
        const component = await createComponent(leader);

        expect(component.canAward()).toBeTrue();
        expect(component.availableSets().map(set => set.id)).toEqual(['set-1', 'set-2']);
    });

    it('guarda una sola completación para la sección, sin atribuirla a un integrante', async () => {
        const component = await createComponent(leader);
        component.selectSet('set-2');
        component.onPointsInput({target: {value: '2'}} as unknown as Event);

        await component.onSave();

        expect(saveCompletions).toHaveBeenCalled();
        const [toCreate, toDelete, toUpdate] = saveCompletions.calls.mostRecent().args;
        expect(toCreate.length).toBe(1);
        expect(toCreate[0]).toEqual(jasmine.objectContaining({
            activityId: 'act-1', setId: 'set-2', earnedPoints: 2
        }));
        expect(toCreate[0].userId).toBeUndefined();
        expect(toDelete).toEqual([]);
        expect(toUpdate).toEqual([]);
    });

    it('reconoce una completación histórica con user_id como propia de la sección', async () => {
        completions = [{
            id: 'legacy-1', activityId: 'act-1', setId: 'set-2',
            userId: 'u1', completedAt: now, earnedPoints: 2
        }];
        const component = await createComponent(leader);
        component.selectSet('set-2');

        expect(component.existingCompletion()?.id).toBe('legacy-1');
        expect(component.sectionPoints()).toBe(2);
    });

    it('permite encontrar una actividad por texto y por rama', async () => {
        const component = await createComponent(leader);

        component.searchTerm.set('fue');
        expect(component.filteredActivities().map(a => a.id)).toEqual(['act-2']);

        component.searchTerm.set('');
        component.activeLevel.set(UserLevel.SCOUT);
        expect(component.filteredActivities().map(a => a.id)).toEqual(['act-3', 'act-1']);
    });

    it('muestra las actividades más recientes primero', async () => {
        const component = await createComponent(leader);

        expect(component.filteredActivities().map(a => a.id)).toEqual(['act-3', 'act-1', 'act-2']);
    });

    it('quita los puntos de la sección al poner 0', async () => {
        completions = [{
            id: 'legacy-1', activityId: 'act-1', setId: 'set-2',
            userId: 'u1', completedAt: now, earnedPoints: 2
        }];
        const component = await createComponent(leader);
        component.selectSet('set-2');
        component.onPointsInput({target: {value: '0'}} as unknown as Event);

        await component.onSave();

        const [, toDelete, toUpdate] = saveCompletions.calls.mostRecent().args;
        expect(toDelete).toEqual(['legacy-1']);
        expect(toUpdate).toEqual([]);
    });

    it('no habilita el otorgamiento de puntos a un beneficiario', async () => {
        const beneficiary: User = {...leader, type: UserType.BENEFICIARIO, setId: 'set-1'};
        const component = await createComponent(beneficiary);

        expect(component.canAward()).toBeFalse();
        expect(component.availableSets()).toEqual([]);
    });
});
