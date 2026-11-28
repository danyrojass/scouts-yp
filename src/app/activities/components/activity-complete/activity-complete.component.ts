import {Component, computed, inject, OnInit, signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {ActivatedRoute} from '@angular/router';
import {filter, firstValueFrom, take} from 'rxjs';

import {AuthService} from '../../../auth/services/auth.service';
import {ActivityService, CompletionUpdate} from '../../services/activity.service';
import {Activity, ActivityCompletion} from '../../models';
import {User, UserType} from '../../../users/models';
import {SetService} from '../../../sets/services/set.service';
import {Set} from '../../../sets/models';
import {AlertComponent, LoadingSpinnerComponent} from '../../../shared/components';
import {NavigationService} from '../../../shared/services/navigation.service';
import {branchNameForLevel, getSetsForLevel, unitNameForLevel} from '../../../shared/utils/level.util';

interface SectionState {
    selected: boolean;
    points: number;
    existing?: ActivityCompletion;
}

@Component({
    selector: 'app-activity-complete',
    standalone: true,
    imports: [CommonModule, AlertComponent, LoadingSpinnerComponent],
    templateUrl: './activity-complete.component.html',
    styleUrls: [
        './activity-complete.component.css',
        '../../../shared/styles/form-card.css'
    ]
})
export class ActivityCompleteComponent implements OnInit {
    isLoading = signal(true);
    loadingSection = signal(false);
    saving = signal(false);
    errorMessage = signal('');
    successMessage = signal('');
    currentUser = signal<User | null>(null);
    allSets = signal<Set[]>([]);
    activities = signal<Activity[]>([]);
    completions = signal<ActivityCompletion[]>([]);
    availableSets = signal<Set[]>([]);
    selectedActivityId = signal('');
    selectedSetId = signal('');
    completedAt = signal(this.today());
    sectionState = signal<SectionState>({selected: false, points: 0});

    selectedActivity = computed(() =>
        this.activities().find(a => a.id === this.selectedActivityId()) ?? null
    );
    selectedSet = computed(() =>
        this.availableSets().find(s => s.id === this.selectedSetId()) ?? null
    );
    maxPoints = computed(() => this.selectedActivity()?.points ?? 0);
    /** Los puntos los otorga un dirigente; las reglas de Firestore exigen ese rol. */
    canAward = computed(() => this.currentUser()?.type === UserType.DIRIGENTE);
    hasChanges = computed(() => {
        const state = this.sectionState();
        if (!state.existing) return state.selected;
        if (!state.selected) return true;
        return state.points !== state.existing.earnedPoints;
    });

    protected readonly unitNameForLevel = unitNameForLevel;
    protected readonly branchNameForLevel = branchNameForLevel;

    private authService = inject(AuthService);
    private activityService = inject(ActivityService);
    private setService = inject(SetService);
    private navigationService = inject(NavigationService);
    private route = inject(ActivatedRoute);

    async ngOnInit(): Promise<void> {
        try {
            const user = await firstValueFrom(
                this.authService.user$.pipe(
                    filter((u): u is User => u !== null),
                    take(1)
                )
            );
            this.currentUser.set(user);
            if (user.type !== UserType.DIRIGENTE) return;

            const [sets, activities] = await Promise.all([
                user.groupId
                    ? firstValueFrom(this.setService.getSetsByGroup(user.groupId))
                    : Promise.resolve([] as Set[]),
                firstValueFrom(this.activityService.getActivities())
            ]);

            // Un dirigente puede otorgar puntos a cualquier sección activa del grupo.
            this.allSets.set(sets.filter(set => set.active !== false));
            this.activities.set(activities);

            if (user.setId && sets.some(set => set.id === user.setId)) {
                this.selectedSetId.set(user.setId);
            }

            const presetId = this.route.snapshot.queryParamMap.get('activityId');
            if (presetId && activities.some(a => a.id === presetId)) {
                await this.selectActivity(presetId);
            }
        } catch (err) {
            console.error('Error al cargar los datos de completación:', err);
            this.errorMessage.set('No se pudieron cargar los datos');
        } finally {
            this.isLoading.set(false);
        }
    }

    async selectActivity(id: string): Promise<void> {
        this.selectedActivityId.set(id);
        this.successMessage.set('');
        this.errorMessage.set('');

        const activity = this.activities().find(a => a.id === id);
        const candidates = activity ? getSetsForLevel(this.allSets(), activity.level) : [];

        this.availableSets.set(candidates);
        if (!candidates.some(set => set.id === this.selectedSetId())) {
            this.selectedSetId.set(candidates[0]?.id ?? '');
        }

        await this.loadCompletions();
    }

    onActivityChange(event: Event): void {
        void this.selectActivity((event.target as HTMLSelectElement).value);
    }

    selectSet(id: string): void {
        this.selectedSetId.set(id);
        this.rebuildSection();
    }

    onToggle(checked: boolean): void {
        this.sectionState.update(state => ({...state, selected: checked}));
    }

    onPointsInput(event: Event): void {
        const raw = parseInt((event.target as HTMLInputElement).value, 10);
        const max = this.maxPoints();
        const points = Math.min(max, Math.max(0, isNaN(raw) ? 0 : raw));
        this.sectionState.update(state => ({...state, points}));
    }

    async onSave(): Promise<void> {
        const activity = this.selectedActivity();
        const setId = this.selectedSetId();
        if (!activity?.id || !setId || !this.canAward()) return;

        const state = this.sectionState();
        if (!this.hasChanges()) {
            this.successMessage.set('No hay cambios para guardar');
            return;
        }

        const dateValue = this.completedAt();
        const completedAt = dateValue ? new Date(`${dateValue}T12:00:00`) : new Date();
        const toCreate: ActivityCompletion[] = [];
        const toDelete: string[] = [];
        const toUpdate: CompletionUpdate[] = [];

        // Si quedaron registros viejos por integrante, se consolidan en uno solo.
        for (const completion of this.completions()) {
            if (completion.activityId === activity.id && completion.setId === setId
                && completion.id && completion.id !== state.existing?.id) {
                toDelete.push(completion.id);
            }
        }

        if (state.selected) {
            if (state.existing?.id) {
                if (state.points !== state.existing.earnedPoints) {
                    toUpdate.push({
                        id: state.existing.id,
                        earnedPoints: state.points,
                        completedAt
                    });
                }
            } else {
                toCreate.push({
                    activityId: activity.id,
                    setId,
                    completedAt,
                    earnedPoints: state.points
                });
            }
        }

        this.saving.set(true);
        this.errorMessage.set('');
        this.successMessage.set('');

        try {
            await this.activityService.saveCompletions(toCreate, toDelete, toUpdate);
            const changes: string[] = [];
            if (toCreate.length) changes.push('guardada');
            if (toUpdate.length) changes.push('actualizada');
            if (toDelete.length) changes.push(`consolidadas (${toDelete.length})`);
            this.successMessage.set(`Completación de la sección ${changes.join(', ')} correctamente`);
            await this.loadCompletions();
        } catch (err) {
            console.error('Error al guardar completaciones:', err);
            this.errorMessage.set('Ocurrió un error al guardar los puntos de la sección');
        } finally {
            this.saving.set(false);
        }
    }

    onCancel(): void {
        this.navigationService.navigate(['/dashboard']);
    }

    private async loadCompletions(): Promise<void> {
        const activityId = this.selectedActivityId();
        this.sectionState.set({selected: false, points: 0});
        if (!activityId) return;

        this.loadingSection.set(true);
        try {
            const data = await this.activityService.getActivityCompletionsByActivityId(activityId);
            this.completions.set(data);
            this.rebuildSection();
        } catch (err) {
            console.error('Error al cargar completaciones:', err);
            this.errorMessage.set('No se pudieron cargar las completaciones');
        } finally {
            this.loadingSection.set(false);
        }
    }

    private rebuildSection(): void {
        const activityId = this.selectedActivityId();
        const setId = this.selectedSetId();
        if (!activityId || !setId) {
            this.sectionState.set({selected: false, points: 0});
            return;
        }

        const existing = this.completions()
            .filter(c => c.activityId === activityId && c.setId === setId)
            .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime())[0];

        this.sectionState.set({
            selected: !!existing,
            points: existing?.earnedPoints ?? this.maxPoints(),
            existing
        });
    }

    private today(): string {
        const now = new Date();
        const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
        return local.toISOString().split('T')[0];
    }
}
