import { Grade, Period, Subject } from '../../types';

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${randomPart}`;
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const part1 = Array.from(bytes.slice(0, 4), (b) => alphabet[b % alphabet.length]).join('');
  const part2 = Array.from(bytes.slice(4, 8), (b) => alphabet[b % alphabet.length]).join('');
  return `TRIMO-${part1}-${part2}`;
}

export async function hashInviteCode(rawCode: string): Promise<string> {
  const normalized = rawCode.trim().toUpperCase();
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function normalizeGradeTo20(grade: Pick<Grade, 'grade' | 'bonus' | 'maxGrade'>): number {
  const raw = grade.grade ?? 0;
  const bonus = grade.bonus || 0;
  if (grade.maxGrade <= 0) return 0;
  return (Math.min(raw + bonus, grade.maxGrade) / grade.maxGrade) * 20;
}

export function computeSubjectAverage(grades: Grade[], subjectId: string): number | null {
  const actualGrades = grades.filter(
    (g) => g.subjectId === subjectId && typeof g.grade === 'number'
  );
  if (actualGrades.length === 0) return null;
  const total = actualGrades.reduce((acc, curr) => acc + normalizeGradeTo20(curr), 0);
  return total / actualGrades.length;
}

export function computeOverallAverage(grades: Grade[], subjects: Subject[]): number {
  const actualGrades = grades.filter((g) => typeof g.grade === 'number');
  if (actualGrades.length === 0 || subjects.length === 0) return 0;

  let totalPoints = 0;
  let totalCoefficients = 0;

  subjects.forEach((subject) => {
    const subjectGrades = actualGrades.filter((g) => g.subjectId === subject.id);
    if (subjectGrades.length > 0) {
      const subjectTotal = subjectGrades.reduce((acc, curr) => acc + normalizeGradeTo20(curr), 0);
      const subjectAverage = subjectTotal / subjectGrades.length;
      totalPoints += subjectAverage * subject.coefficient;
      totalCoefficients += subject.coefficient;
    }
  });

  return totalCoefficients > 0 ? totalPoints / totalCoefficients : 0;
}

export function computeCalculatedPeriodGoal(subjects: Subject[]): number {
  if (subjects.length === 0) return 0;
  const totalWeightedGoals = subjects.reduce((acc, s) => acc + s.goal * s.coefficient, 0);
  const totalCoefficients = subjects.reduce((acc, s) => acc + s.coefficient, 0);
  return totalCoefficients > 0 ? totalWeightedGoals / totalCoefficients : 0;
}

export function getSchoolYear(dateStr: string): string {
  const date = new Date(dateStr);
  const year = date.getFullYear();
  const month = date.getMonth();
  return month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

export function computeAnnualAverage(
  periods: Period[],
  activePeriod: Period | null,
  grades: Grade[],
  subjects: Subject[]
): { periodsInSameYear: Period[]; annualAverage: number } {
  if (!activePeriod) {
    return { periodsInSameYear: [], annualAverage: 0 };
  }
  const activeSchoolYear = getSchoolYear(activePeriod.startDate);
  const periodsInYear = periods.filter((p) => getSchoolYear(p.startDate) === activeSchoolYear);

  if (periodsInYear.length <= 1) {
    return { periodsInSameYear: periodsInYear, annualAverage: 0 };
  }

  const periodIdsInYear = periodsInYear.map((p) => p.id);
  const gradesForYear = grades.filter(
    (g) => periodIdsInYear.includes(g.periodId) && typeof g.grade === 'number'
  );

  if (gradesForYear.length === 0 || subjects.length === 0) {
    return { periodsInSameYear: periodsInYear, annualAverage: 0 };
  }

  const annualAverage = computeOverallAverage(gradesForYear, subjects);
  return { periodsInSameYear: periodsInYear, annualAverage };
}

export function computeRequiredGrade(
  grades: Grade[],
  subject: Subject | undefined,
  plannedGradeMax: number
): { score: number | null; status: 'achieved' | 'possible' | 'impossible'; bestPossible?: number } {
  if (!subject) return { score: null, status: 'impossible' };

  const subjectGrades = grades.filter(
    (g) => g.subjectId === subject.id && typeof g.grade === 'number'
  );
  const goal = subject.goal;
  const numGrades = subjectGrades.length;
  const currentTotalPoints = subjectGrades.reduce((acc, curr) => acc + normalizeGradeTo20(curr), 0);

  const requiredTotalPointsForGoal = goal * (numGrades + 1);
  const requiredPointsOnNextGradeNormalized = requiredTotalPointsForGoal - currentTotalPoints;
  const requiredGrade = (requiredPointsOnNextGradeNormalized / 20) * plannedGradeMax;

  if (requiredGrade < 0) {
    return { score: 0, status: 'achieved' };
  }

  if (requiredGrade > plannedGradeMax) {
    const bestPossibleTotalPoints = currentTotalPoints + 20;
    const bestPossible = bestPossibleTotalPoints / (numGrades + 1);
    return { score: requiredGrade, status: 'impossible', bestPossible };
  }

  return { score: requiredGrade, status: 'possible' };
}

export interface RoadmapEntry {
  subject: Subject;
  status: 'no_grades' | 'achieved' | 'below_goal' | 'difficult' | 'in_progress';
  requiredAverage?: number;
}

export function computeRoadmap(
  subjects: Subject[],
  grades: Grade[],
  activePeriod: Period | null
): RoadmapEntry[] {
  if (!activePeriod) return [];

  const now = new Date().getTime();
  const start = new Date(activePeriod.startDate).getTime();
  const end = new Date(activePeriod.endDate).getTime();

  if (now > end || end < start) return [];

  const totalDuration = end - start;
  const elapsedDuration = now - start;
  const progress =
    totalDuration > 0 ? Math.min(Math.max(elapsedDuration / totalDuration, 0), 1) : 1;

  const actualGrades = grades.filter((g) => typeof g.grade === 'number');
  const plannedGrades = grades.filter((g) => typeof g.grade !== 'number');

  return subjects.map((subject) => {
    const subjectGrades = actualGrades.filter((g) => g.subjectId === subject.id);
    const subjectPlannedGrades = plannedGrades.filter((g) => g.subjectId === subject.id);
    const goal = subject.goal;

    if (subjectGrades.length === 0) {
      return { subject, status: 'no_grades', requiredAverage: goal };
    }

    const currentAverage =
      subjectGrades.reduce((acc, curr) => acc + normalizeGradeTo20(curr), 0) / subjectGrades.length;

    if (currentAverage >= goal) {
      return { subject, status: 'achieved' };
    }

    if (progress >= 0.99) {
      return { subject, status: 'below_goal', requiredAverage: currentAverage };
    }

    const numCurrentGrades = subjectGrades.length;
    let numFutureGrades: number;

    if (subjectPlannedGrades.length > 0) {
      numFutureGrades = subjectPlannedGrades.length;
    } else {
      const estimatedTotalGrades =
        progress > 0.01
          ? Math.max(numCurrentGrades + 1, Math.round(numCurrentGrades / progress))
          : numCurrentGrades * 2;
      numFutureGrades = Math.max(1, estimatedTotalGrades - numCurrentGrades);
    }

    const requiredTotalPoints = goal * (numCurrentGrades + numFutureGrades);
    const currentTotalPoints = currentAverage * numCurrentGrades;
    const requiredFuturePoints = requiredTotalPoints - currentTotalPoints;
    const requiredAverage = requiredFuturePoints / numFutureGrades;

    if (requiredAverage > 20) {
      return { subject, status: 'difficult', requiredAverage };
    }

    if (requiredAverage < 0) {
      return { subject, status: 'achieved' };
    }

    return { subject, status: 'in_progress', requiredAverage };
  });
}
