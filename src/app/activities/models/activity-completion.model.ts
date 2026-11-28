export interface ActivityCompletion {
    id?: string;
    activityId: string;
    setId: string;
    /** Sólo en completaciones históricas: los puntos son de la sección, no de la persona. */
    userId?: string | null;
    completedAt: Date;
    earnedPoints: number;
    /** Año lectivo de los puntos, para poder comparar años sin mezclarlos. */
    year?: number;
}
