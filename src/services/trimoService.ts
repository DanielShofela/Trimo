import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AcademicProfile,
  AccountFamilyLink,
  AccountProfile,
  AccountSchoolLink,
  ConsentStatus,
  EvaluationType,
  FamilySchoolLink,
  FamilyStudentLink,
  Grade,
  Invitation,
  InvitationRole,
  InvitationTargetType,
  Language,
  Period,
  School,
  SchoolClass,
  SchoolMember,
  SchoolPeriodTemplate,
  SchoolRole,
  SchoolSubjectTemplate,
  Simulation,
  Subject,
  Theme,
} from '../../types';
import { generateId, generateInviteCode, hashInviteCode } from '../domain/academicEngine';
import { auth, db } from '../firebase/client';
import { handleFirestoreError, OperationType } from '../firebase/errorHandling';

export interface LocalStorageSnapshot {
  periods: Period[];
  subjects: Subject[];
  grades: Grade[];
  hasData: boolean;
}

export function readLegacyLocalStorage(): LocalStorageSnapshot {
  try {
    const rawPeriods = localStorage.getItem('periods');
    const rawSubjects = localStorage.getItem('subjects');
    const rawGrades = localStorage.getItem('grades');
    const periods: Period[] = rawPeriods ? JSON.parse(rawPeriods) : [];
    const subjects: Subject[] = rawSubjects ? JSON.parse(rawSubjects) : [];
    const grades: Grade[] = rawGrades ? JSON.parse(rawGrades) : [];
    return {
      periods: Array.isArray(periods) ? periods : [],
      subjects: Array.isArray(subjects) ? subjects : [],
      grades: Array.isArray(grades) ? grades : [],
      hasData: periods.length > 0 || subjects.length > 0 || grades.length > 0,
    };
  } catch {
    return { periods: [], subjects: [], grades: [], hasData: false };
  }
}

export async function ensureAccountDocuments(
  user: User,
  defaults: { language: Language; theme: Theme; consentStatus: ConsentStatus }
): Promise<AccountProfile> {
  const accountRef = doc(db, 'accounts', user.uid);
  const piiRef = doc(db, 'accounts', user.uid, 'private', 'pii');

  try {
    const snap = await getDoc(accountRef);
    if (snap.exists()) {
      const data = snap.data() as AccountProfile;
      // Ensure PII doc exists too
      const piiSnap = await getDoc(piiRef);
      if (!piiSnap.exists()) {
        await setDoc(piiRef, {
          email: user.email || 'unknown@trimo.app',
          consentStatus: defaults.consentStatus,
          updatedAt: serverTimestamp(),
        });
      }
      return data;
    }

    const displayName =
      (user.displayName && user.displayName.trim().slice(0, 120)) ||
      (user.email ? user.email.split('@')[0].slice(0, 120) : 'Utilisateur Trimo');

    const newAccount = {
      uid: user.uid,
      displayName,
      preferredLanguage: defaults.language,
      theme: defaults.theme,
      onboardingComplete: localStorage.getItem('onboardingComplete') === 'true',
      hasMigratedLocal: false,
      accountStatus: 'active' as const,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(accountRef, newAccount);
    batch.set(piiRef, {
      email: user.email || 'unknown@trimo.app',
      consentStatus: defaults.consentStatus,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      uid: user.uid,
      displayName,
      preferredLanguage: defaults.language,
      theme: defaults.theme,
      onboardingComplete: newAccount.onboardingComplete,
      hasMigratedLocal: false,
      accountStatus: 'active',
    };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.WRITE, `accounts/${user.uid}`);
  }
}

export function subscribeAccountProfile(
  uid: string,
  onAccount: (acc: AccountProfile | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'accounts', uid),
    (snap) => {
      onAccount(snap.exists() ? (snap.data() as AccountProfile) : null);
    },
    (error) => handleFirestoreError(auth, error, OperationType.GET, `accounts/${uid}`)
  );
}

export async function updateAccountPreferences(
  uid: string,
  patch: Partial<Pick<AccountProfile, 'displayName' | 'preferredLanguage' | 'theme' | 'onboardingComplete' | 'hasMigratedLocal'>>
): Promise<void> {
  const path = `accounts/${uid}`;
  try {
    await updateDoc(doc(db, 'accounts', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, path);
  }
}

export async function updateAccountConsent(uid: string, consentStatus: ConsentStatus): Promise<void> {
  const path = `accounts/${uid}/private/pii`;
  try {
    await updateDoc(doc(db, 'accounts', uid, 'private', 'pii'), {
      consentStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, path);
  }
}

export function subscribeAccountLinks(
  uid: string,
  onSchoolLinks: (links: AccountSchoolLink[]) => void,
  onFamilyLinks: (links: AccountFamilyLink[]) => void,
  onStudentLinks: (links: FamilyStudentLink[]) => void
): Unsubscribe {
  const unsubSchool = onSnapshot(
    query(collection(db, 'accounts', uid, 'schoolLinks'), limit(25)),
    (snap) => {
      onSchoolLinks(snap.docs.map((d) => d.data() as AccountSchoolLink));
    },
    (error) => handleFirestoreError(auth, error, OperationType.LIST, `accounts/${uid}/schoolLinks`)
  );

  const unsubFamily = onSnapshot(
    query(collection(db, 'accounts', uid, 'familyLinks'), limit(25)),
    (snap) => {
      onFamilyLinks(snap.docs.map((d) => d.data() as AccountFamilyLink));
    },
    (error) => handleFirestoreError(auth, error, OperationType.LIST, `accounts/${uid}/familyLinks`)
  );

  const unsubStudentLinks = onSnapshot(
    query(
      collection(db, 'familyStudentLinks'),
      where('parentUid', '==', uid),
      where('status', '==', 'active'),
      limit(50)
    ),
    (snap) => {
      onStudentLinks(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FamilyStudentLink, 'id'>) })));
    },
    (error) => handleFirestoreError(auth, error, OperationType.LIST, 'familyStudentLinks')
  );

  return () => {
    unsubSchool();
    unsubFamily();
    unsubStudentLinks();
  };
}

export async function loadAccessibleAcademicProfiles(
  uid: string,
  studentLinks: FamilyStudentLink[]
): Promise<AcademicProfile[]> {
  try {
    const profileMap = new Map<string, AcademicProfile>();

    // 1. Profiles where user is linked studentAccountUid
    const studentQuery = query(
      collection(db, 'academicProfiles'),
      where('studentAccountUid', '==', uid),
      limit(20)
    );
    const studentSnap = await getDocs(studentQuery);
    studentSnap.docs.forEach((d) => {
      profileMap.set(d.id, { id: d.id, ...(d.data() as Omit<AcademicProfile, 'id'>) });
    });

    // 2. Profiles referenced via active familyStudentLinks (autonomous or affiliated parents)
    const missingIds = studentLinks.map((l) => l.profileId).filter((id) => !profileMap.has(id));
    await Promise.all(
      missingIds.map(async (profileId) => {
        const snap = await getDoc(doc(db, 'academicProfiles', profileId));
        if (snap.exists()) {
          profileMap.set(snap.id, { id: snap.id, ...(snap.data() as Omit<AcademicProfile, 'id'>) });
        }
      })
    );

    return Array.from(profileMap.values());
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.LIST, 'academicProfiles');
  }
}

export async function createAutonomousStudentProfile(
  uid: string,
  firstName: string,
  lastName: string
): Promise<AcademicProfile> {
  const profileId = generateId('prof');
  try {
    const payload = {
      firstName: firstName.trim().slice(0, 80) || 'Élève',
      lastName: lastName.trim().slice(0, 80) || 'Trimo',
      managementOwnerType: 'student' as const,
      managementOwnerId: uid,
      studentAccountUid: uid,
      schoolId: null,
      classId: null,
      className: null,
      status: 'active' as const,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'academicProfiles', profileId), payload);
    return {
      id: profileId,
      firstName: payload.firstName,
      lastName: payload.lastName,
      managementOwnerType: 'student',
      managementOwnerId: uid,
      studentAccountUid: uid,
      schoolId: null,
      classId: null,
      className: null,
      status: 'active',
      createdByUid: uid,
    };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, `academicProfiles/${profileId}`);
  }
}

export async function createFamilyAndChild(
  uid: string,
  parentDisplayName: string,
  familyName: string,
  childFirstName: string,
  childLastName: string,
  existingFamilyId?: string
): Promise<{ familyId: string; profile: AcademicProfile }> {
  const familyId = existingFamilyId || generateId('fam');
  const profileId = generateId('prof');
  const linkId = `${uid}_${profileId}`;

  try {
    const batch = writeBatch(db);

    if (!existingFamilyId) {
      batch.set(doc(db, 'families', familyId), {
        name: familyName.trim().slice(0, 120) || 'Ma Famille',
        primaryParentUid: uid,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'families', familyId, 'members', uid), {
        uid,
        displayName: parentDisplayName.trim().slice(0, 120) || 'Parent',
        role: 'parent_owner',
        status: 'active',
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'accounts', uid, 'familyLinks', familyId), {
        familyId,
        familyName: familyName.trim().slice(0, 160) || 'Ma Famille',
        role: 'parent_owner',
        createdAt: serverTimestamp(),
      });
    }

    const firstName = childFirstName.trim().slice(0, 80) || 'Enfant';
    const lastName = childLastName.trim().slice(0, 80) || 'Trimo';

    batch.set(doc(db, 'academicProfiles', profileId), {
      firstName,
      lastName,
      managementOwnerType: 'family',
      managementOwnerId: familyId,
      studentAccountUid: null,
      schoolId: null,
      classId: null,
      className: null,
      status: 'active',
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'familyStudentLinks', linkId), {
      parentUid: uid,
      profileId,
      familyId,
      schoolId: null,
      accessMode: 'manage',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      familyId,
      profile: {
        id: profileId,
        firstName,
        lastName,
        managementOwnerType: 'family',
        managementOwnerId: familyId,
        studentAccountUid: null,
        schoolId: null,
        classId: null,
        className: null,
        status: 'active',
        createdByUid: uid,
      },
    };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.WRITE, `families/${familyId}`);
  }
}

export async function createSchoolWorkspace(
  uid: string,
  adminDisplayName: string,
  schoolName: string,
  academicYear: string
): Promise<School> {
  const schoolId = generateId('sch');
  try {
    let requireApproval = false;
    try {
      const globalSnap = await getDoc(doc(db, 'platformConfig', 'global'));
      requireApproval = globalSnap.exists() && globalSnap.data()?.requireSchoolApproval === true;
    } catch {
      requireApproval = false;
    }

    const initialStatus = requireApproval ? 'pending_approval' : 'active';
    const cleanName = schoolName.trim().slice(0, 160);
    const cleanYear = academicYear.trim().slice(0, 20) || '2025-2026';
    const batch = writeBatch(db);

    batch.set(doc(db, 'schools', schoolId), {
      name: cleanName,
      academicYear: cleanYear,
      ownerUid: uid,
      status: initialStatus,
      planTier: 'free',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'schools', schoolId, 'members', uid), {
      uid,
      displayName: adminDisplayName.trim().slice(0, 120) || 'Administrateur',
      role: 'school_admin',
      assignedClassIds: [],
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'accounts', uid, 'schoolLinks', schoolId), {
      schoolId,
      schoolName: cleanName,
      role: 'school_admin',
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: schoolId,
      name: cleanName,
      academicYear: cleanYear,
      ownerUid: uid,
      status: initialStatus,
      planTier: 'free',
    };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, `schools/${schoolId}`);
  }
}

// =============================================================================
// ACADEMIC SUBCOLLECTIONS SUBSCRIPTIONS & CRUD
// =============================================================================
export function subscribeAcademicProfileData(
  profileId: string,
  uid: string,
  onPeriods: (items: Period[]) => void,
  onSubjects: (items: Subject[]) => void,
  onGrades: (items: Grade[]) => void,
  onSimulations: (items: Simulation[]) => void
): Unsubscribe {
  const unsubPeriods = onSnapshot(
    query(collection(db, 'academicProfiles', profileId, 'periods'), limit(50)),
    (snap) => {
      onPeriods(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Period, 'id'>) })));
    },
    (error) =>
      handleFirestoreError(auth, error, OperationType.LIST, `academicProfiles/${profileId}/periods`)
  );

  const unsubSubjects = onSnapshot(
    query(collection(db, 'academicProfiles', profileId, 'subjects'), limit(100)),
    (snap) => {
      onSubjects(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) })));
    },
    (error) =>
      handleFirestoreError(auth, error, OperationType.LIST, `academicProfiles/${profileId}/subjects`)
  );

  const unsubGrades = onSnapshot(
    query(collection(db, 'academicProfiles', profileId, 'grades'), limit(500)),
    (snap) => {
      onGrades(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Grade, 'id'>) })));
    },
    (error) =>
      handleFirestoreError(auth, error, OperationType.LIST, `academicProfiles/${profileId}/grades`)
  );

  const unsubSims = onSnapshot(
    query(
      collection(db, 'academicProfiles', profileId, 'simulations'),
      where('ownerUid', '==', uid),
      limit(100)
    ),
    (snap) => {
      onSimulations(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Simulation, 'id'>) })));
    },
    (error) =>
      handleFirestoreError(
        auth,
        error,
        OperationType.LIST,
        `academicProfiles/${profileId}/simulations`
      )
  );

  return () => {
    unsubPeriods();
    unsubSubjects();
    unsubGrades();
    unsubSims();
  };
}

export async function addPeriodDoc(
  profileId: string,
  periodData: Omit<Period, 'id'>,
  originType: 'student' | 'family' | 'school'
): Promise<string> {
  const periodId = generateId('per');
  const path = `academicProfiles/${profileId}/periods/${periodId}`;
  try {
    const payload: Record<string, unknown> = {
      name: periodData.name.trim().slice(0, 100),
      startDate: periodData.startDate,
      endDate: periodData.endDate,
      originType,
      isArchived: Boolean(periodData.isArchived),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof periodData.goal === 'number' && !isNaN(periodData.goal)) {
      payload.goal = periodData.goal;
    }
    if (periodData.schoolPeriodId) {
      payload.schoolPeriodId = periodData.schoolPeriodId;
    }
    await setDoc(doc(db, 'academicProfiles', profileId, 'periods', periodId), payload);
    return periodId;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function updatePeriodDoc(profileId: string, period: Period): Promise<void> {
  const path = `academicProfiles/${profileId}/periods/${period.id}`;
  try {
    await updateDoc(doc(db, 'academicProfiles', profileId, 'periods', period.id), {
      name: period.name.trim().slice(0, 100),
      startDate: period.startDate,
      endDate: period.endDate,
      goal: typeof period.goal === 'number' && !isNaN(period.goal) ? period.goal : null,
      isArchived: Boolean(period.isArchived),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, path);
  }
}

export async function deletePeriodDoc(
  profileId: string,
  periodId: string,
  gradesInPeriod: Grade[]
): Promise<void> {
  const path = `academicProfiles/${profileId}/periods/${periodId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'academicProfiles', profileId, 'periods', periodId));
    gradesInPeriod.forEach((g) => {
      batch.delete(doc(db, 'academicProfiles', profileId, 'grades', g.id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, path);
  }
}

export async function addSubjectDoc(
  profileId: string,
  subjectData: Omit<Subject, 'id'>,
  originType: 'student' | 'family' | 'school'
): Promise<string> {
  const subjectId = generateId('sub');
  const path = `academicProfiles/${profileId}/subjects/${subjectId}`;
  try {
    const payload: Record<string, unknown> = {
      name: subjectData.name.trim().slice(0, 100),
      coefficient: subjectData.coefficient,
      color: /^#[0-9a-fA-F]{6}$/.test(subjectData.color) ? subjectData.color : '#3b82f6',
      goal: subjectData.goal,
      icon: (subjectData.icon || 'Book').slice(0, 40),
      originType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (subjectData.schoolSubjectId) {
      payload.schoolSubjectId = subjectData.schoolSubjectId;
    }
    await setDoc(doc(db, 'academicProfiles', profileId, 'subjects', subjectId), payload);
    return subjectId;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function updateSubjectDoc(profileId: string, subject: Subject): Promise<void> {
  const path = `academicProfiles/${profileId}/subjects/${subject.id}`;
  try {
    await updateDoc(doc(db, 'academicProfiles', profileId, 'subjects', subject.id), {
      name: subject.name.trim().slice(0, 100),
      coefficient: subject.coefficient,
      color: /^#[0-9a-fA-F]{6}$/.test(subject.color) ? subject.color : '#3b82f6',
      goal: subject.goal,
      icon: (subject.icon || 'Book').slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, path);
  }
}

export async function deleteSubjectDoc(
  profileId: string,
  subjectId: string,
  gradesInSubject: Grade[]
): Promise<void> {
  const path = `academicProfiles/${profileId}/subjects/${subjectId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'academicProfiles', profileId, 'subjects', subjectId));
    gradesInSubject.forEach((g) => {
      batch.delete(doc(db, 'academicProfiles', profileId, 'grades', g.id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, path);
  }
}

export async function addGradeDoc(
  profileId: string,
  uid: string,
  gradeData: Omit<Grade, 'id' | 'date'>,
  isOfficial: boolean
): Promise<string> {
  const gradeId = generateId('grd');
  const path = `academicProfiles/${profileId}/grades/${gradeId}`;
  try {
    const payload: Record<string, unknown> = {
      subjectId: gradeData.subjectId,
      periodId: gradeData.periodId,
      maxGrade: gradeData.maxGrade,
      type: gradeData.type,
      date: new Date().toISOString(),
      isOfficial,
      enteredByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (gradeData.name) payload.name = gradeData.name.trim().slice(0, 120);
    if (typeof gradeData.grade === 'number' && !isNaN(gradeData.grade)) payload.grade = gradeData.grade;
    if (gradeData.comment) payload.comment = gradeData.comment.trim().slice(0, 500);
    if (typeof gradeData.bonus === 'number' && !isNaN(gradeData.bonus)) payload.bonus = gradeData.bonus;

    await setDoc(doc(db, 'academicProfiles', profileId, 'grades', gradeId), payload);
    return gradeId;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function updateGradeDoc(profileId: string, uid: string, grade: Grade): Promise<void> {
  const path = `academicProfiles/${profileId}/grades/${grade.id}`;
  try {
    await updateDoc(doc(db, 'academicProfiles', profileId, 'grades', grade.id), {
      subjectId: grade.subjectId,
      periodId: grade.periodId,
      name: grade.name ? grade.name.trim().slice(0, 120) : null,
      grade: typeof grade.grade === 'number' && !isNaN(grade.grade) ? grade.grade : null,
      maxGrade: grade.maxGrade,
      type: grade.type,
      date: grade.date,
      comment: grade.comment ? grade.comment.trim().slice(0, 500) : null,
      bonus: typeof grade.bonus === 'number' && !isNaN(grade.bonus) ? grade.bonus : null,
      enteredByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, path);
  }
}

export async function deleteGradeDoc(profileId: string, gradeId: string): Promise<void> {
  const path = `academicProfiles/${profileId}/grades/${gradeId}`;
  try {
    await deleteDoc(doc(db, 'academicProfiles', profileId, 'grades', gradeId));
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, path);
  }
}

export async function addSimulationDoc(
  profileId: string,
  uid: string,
  sim: { subjectId: string; periodId: string; name: string; maxGrade: number; type: EvaluationType }
): Promise<void> {
  const simId = generateId('sim');
  const path = `academicProfiles/${profileId}/simulations/${simId}`;
  try {
    await setDoc(doc(db, 'academicProfiles', profileId, 'simulations', simId), {
      ownerUid: uid,
      subjectId: sim.subjectId,
      periodId: sim.periodId,
      name: sim.name.trim().slice(0, 120),
      maxGrade: sim.maxGrade,
      type: sim.type,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function deleteSimulationDoc(profileId: string, simId: string): Promise<void> {
  const path = `academicProfiles/${profileId}/simulations/${simId}`;
  try {
    await deleteDoc(doc(db, 'academicProfiles', profileId, 'simulations', simId));
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, path);
  }
}

// =============================================================================
// SCHOOL MANAGEMENT
// =============================================================================
export function subscribeSchoolData(
  schoolId: string,
  onSchool: (school: School | null) => void,
  onMembers: (members: SchoolMember[]) => void,
  onClasses: (classes: SchoolClass[]) => void,
  onPeriods: (periods: SchoolPeriodTemplate[]) => void,
  onSubjects: (subjects: SchoolSubjectTemplate[]) => void,
  onStudents: (students: AcademicProfile[]) => void,
  onFamilyLinks: (links: FamilySchoolLink[]) => void,
  onInvitations: (invites: Invitation[]) => void
): Unsubscribe {
  const unsubSchool = onSnapshot(
    doc(db, 'schools', schoolId),
    (snap) => {
      onSchool(snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<School, 'id'>) }) : null);
    },
    (error) => handleFirestoreError(auth, error, OperationType.GET, `schools/${schoolId}`)
  );

  const unsubMembers = onSnapshot(
    query(collection(db, 'schools', schoolId, 'members'), limit(100)),
    (snap) => onMembers(snap.docs.map((d) => d.data() as SchoolMember)),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, `schools/${schoolId}/members`)
  );

  const unsubClasses = onSnapshot(
    query(collection(db, 'schools', schoolId, 'classes'), limit(100)),
    (snap) => onClasses(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }))),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, `schools/${schoolId}/classes`)
  );

  const unsubPeriods = onSnapshot(
    query(collection(db, 'schools', schoolId, 'periods'), limit(50)),
    (snap) => onPeriods(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolPeriodTemplate, 'id'>) }))),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, `schools/${schoolId}/periods`)
  );

  const unsubSubjects = onSnapshot(
    query(collection(db, 'schools', schoolId, 'subjects'), limit(100)),
    (snap) => onSubjects(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolSubjectTemplate, 'id'>) }))),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, `schools/${schoolId}/subjects`)
  );

  const unsubStudents = onSnapshot(
    query(collection(db, 'academicProfiles'), where('schoolId', '==', schoolId), limit(200)),
    (snap) => onStudents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AcademicProfile, 'id'>) }))),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, 'academicProfiles')
  );

  const unsubFamilyLinks = onSnapshot(
    query(collection(db, 'familySchoolLinks'), where('schoolId', '==', schoolId), limit(200)),
    (snap) => onFamilyLinks(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FamilySchoolLink, 'id'>) }))),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, 'familySchoolLinks')
  );

  const unsubInvites = onSnapshot(
    query(collection(db, 'invitations'), where('schoolId', '==', schoolId), limit(100)),
    (snap) => onInvitations(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Invitation, 'id'>) }))),
    (error) => handleFirestoreError(auth, error, OperationType.LIST, 'invitations')
  );

  return () => {
    unsubSchool();
    unsubMembers();
    unsubClasses();
    unsubPeriods();
    unsubSubjects();
    unsubStudents();
    unsubFamilyLinks();
    unsubInvites();
  };
}

export async function createSchoolClass(
  schoolId: string,
  data: { name: string; level: string; academicYear: string }
): Promise<string> {
  const classId = generateId('cls');
  const path = `schools/${schoolId}/classes/${classId}`;
  try {
    await setDoc(doc(db, 'schools', schoolId, 'classes', classId), {
      name: data.name.trim().slice(0, 100),
      level: data.level.trim().slice(0, 60),
      academicYear: data.academicYear.trim().slice(0, 20),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return classId;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function deleteSchoolClass(schoolId: string, classId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'classes', classId));
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, `schools/${schoolId}/classes/${classId}`);
  }
}

export async function createSchoolPeriodTemplate(
  schoolId: string,
  data: { name: string; startDate: string; endDate: string; goal?: number }
): Promise<string> {
  const periodId = generateId('sper');
  const path = `schools/${schoolId}/periods/${periodId}`;
  try {
    const payload: Record<string, unknown> = {
      name: data.name.trim().slice(0, 100),
      startDate: data.startDate,
      endDate: data.endDate,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof data.goal === 'number' && !isNaN(data.goal)) {
      payload.goal = data.goal;
    }
    await setDoc(doc(db, 'schools', schoolId, 'periods', periodId), payload);
    return periodId;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function deleteSchoolPeriodTemplate(schoolId: string, periodId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'periods', periodId));
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, `schools/${schoolId}/periods/${periodId}`);
  }
}

export async function createSchoolSubjectTemplate(
  schoolId: string,
  data: { name: string; coefficient: number; color: string; goal: number; icon?: string }
): Promise<string> {
  const subjectId = generateId('ssub');
  const path = `schools/${schoolId}/subjects/${subjectId}`;
  try {
    await setDoc(doc(db, 'schools', schoolId, 'subjects', subjectId), {
      name: data.name.trim().slice(0, 100),
      coefficient: data.coefficient,
      color: /^#[0-9a-fA-F]{6}$/.test(data.color) ? data.color : '#2563eb',
      goal: data.goal,
      icon: (data.icon || 'Book').slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return subjectId;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, path);
  }
}

export async function deleteSchoolSubjectTemplate(schoolId: string, subjectId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'subjects', subjectId));
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.DELETE, `schools/${schoolId}/subjects/${subjectId}`);
  }
}

export async function schoolCreateStudentAndFamily(params: {
  uid: string;
  schoolId: string;
  schoolName: string;
  firstName: string;
  lastName: string;
  schoolClass: SchoolClass;
  parentLabel?: string;
  parentEmail?: string;
  studentEmail?: string;
  periodTemplates: SchoolPeriodTemplate[];
  subjectTemplates: SchoolSubjectTemplate[];
}): Promise<{ profileId: string; parentCode?: string; studentCode: string }> {
  const profileId = generateId('prof');
  const fullName = `${params.firstName.trim()} ${params.lastName.trim()}`.slice(0, 160);
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

  try {
    const batch = writeBatch(db);

    batch.set(doc(db, 'academicProfiles', profileId), {
      firstName: params.firstName.trim().slice(0, 80),
      lastName: params.lastName.trim().slice(0, 80),
      managementOwnerType: 'school',
      managementOwnerId: params.schoolId,
      studentAccountUid: null,
      schoolId: params.schoolId,
      classId: params.schoolClass.id,
      className: params.schoolClass.name.slice(0, 100),
      status: 'active',
      createdByUid: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Provision official school period & subject templates onto the new student profile
    params.periodTemplates.forEach((p) => {
      const pId = generateId('per');
      const pPayload: Record<string, unknown> = {
        name: p.name,
        startDate: p.startDate,
        endDate: p.endDate,
        originType: 'school',
        isArchived: false,
        schoolPeriodId: p.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (typeof p.goal === 'number') pPayload.goal = p.goal;
      batch.set(doc(db, 'academicProfiles', profileId, 'periods', pId), pPayload);
    });

    params.subjectTemplates.forEach((s) => {
      const sId = generateId('sub');
      batch.set(doc(db, 'academicProfiles', profileId, 'subjects', sId), {
        name: s.name,
        coefficient: s.coefficient,
        color: s.color,
        goal: s.goal,
        icon: s.icon || 'Book',
        originType: 'school',
        schoolSubjectId: s.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    // Student invite
    const studentCode = generateInviteCode();
    const studentInviteId = await hashInviteCode(studentCode);
    const studentInvitePayload: Record<string, unknown> = {
      targetType: 'school_student',
      schoolId: params.schoolId,
      schoolName: params.schoolName.slice(0, 160),
      profileId,
      profileLabel: fullName,
      roleToGrant: 'student_affiliated',
      status: 'pending',
      usedCount: 0,
      expiresAt,
      createdByUid: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.studentEmail?.trim()) {
      studentInvitePayload.targetEmail = params.studentEmail.trim().toLowerCase();
    }
    batch.set(doc(db, 'invitations', studentInviteId), studentInvitePayload);

    // Optional parent profile/link & invite
    let parentCode: string | undefined;
    if (params.parentLabel && params.parentLabel.trim()) {
      const fsLinkId = `${params.schoolId}_${profileId}`;
      batch.set(doc(db, 'familySchoolLinks', fsLinkId), {
        schoolId: params.schoolId,
        profileId,
        parentLabel: params.parentLabel.trim().slice(0, 120),
        parentUid: null,
        status: 'pending',
        createdByUid: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      parentCode = generateInviteCode();
      const parentInviteId = await hashInviteCode(parentCode);
      const parentInvitePayload: Record<string, unknown> = {
        targetType: 'school_parent',
        schoolId: params.schoolId,
        schoolName: params.schoolName.slice(0, 160),
        profileId,
        profileLabel: `${fullName} (Parent: ${params.parentLabel.trim()})`.slice(0, 160),
        roleToGrant: 'parent_affiliated',
        status: 'pending',
        usedCount: 0,
        expiresAt,
        createdByUid: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.parentEmail?.trim()) {
        parentInvitePayload.targetEmail = params.parentEmail.trim().toLowerCase();
      }
      batch.set(doc(db, 'invitations', parentInviteId), parentInvitePayload);
    }

    await batch.commit();
    return { profileId, parentCode, studentCode };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.WRITE, `schools/${params.schoolId}/students`);
  }
}

export async function syncTemplatesToStudentProfile(
  profileId: string,
  existingPeriods: Period[],
  existingSubjects: Subject[],
  periodTemplates: SchoolPeriodTemplate[],
  subjectTemplates: SchoolSubjectTemplate[]
): Promise<number> {
  try {
    const batch = writeBatch(db);
    let added = 0;

    const existingPeriodRefs = new Set(existingPeriods.map((p) => p.schoolPeriodId).filter(Boolean));
    periodTemplates.forEach((p) => {
      if (!existingPeriodRefs.has(p.id)) {
        const pId = generateId('per');
        const payload: Record<string, unknown> = {
          name: p.name,
          startDate: p.startDate,
          endDate: p.endDate,
          originType: 'school',
          isArchived: false,
          schoolPeriodId: p.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (typeof p.goal === 'number') payload.goal = p.goal;
        batch.set(doc(db, 'academicProfiles', profileId, 'periods', pId), payload);
        added++;
      }
    });

    const existingSubjectRefs = new Set(existingSubjects.map((s) => s.schoolSubjectId).filter(Boolean));
    subjectTemplates.forEach((s) => {
      if (!existingSubjectRefs.has(s.id)) {
        const sId = generateId('sub');
        batch.set(doc(db, 'academicProfiles', profileId, 'subjects', sId), {
          name: s.name,
          coefficient: s.coefficient,
          color: s.color,
          goal: s.goal,
          icon: s.icon || 'Book',
          originType: 'school',
          schoolSubjectId: s.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        added++;
      }
    });

    if (added > 0) {
      await batch.commit();
    }
    return added;
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.WRITE, `academicProfiles/${profileId}`);
  }
}

export async function updateSchoolMemberRole(
  schoolId: string,
  memberUid: string,
  role: SchoolRole,
  assignedClassIds: string[]
): Promise<void> {
  try {
    await updateDoc(doc(db, 'schools', schoolId, 'members', memberUid), {
      role,
      assignedClassIds: assignedClassIds.slice(0, 50),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, `schools/${schoolId}/members/${memberUid}`);
  }
}

// =============================================================================
// INVITATIONS & ATOMIC CLAIMING
// =============================================================================
export async function issueInvitation(params: {
  uid: string;
  targetType: InvitationTargetType;
  roleToGrant: InvitationRole;
  schoolId?: string;
  schoolName?: string;
  familyId?: string;
  profileId?: string;
  profileLabel?: string;
  targetEmail?: string;
}): Promise<{ inviteId: string; code: string }> {
  const code = generateInviteCode();
  const inviteId = await hashInviteCode(code);
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

  try {
    const payload: Record<string, unknown> = {
      targetType: params.targetType,
      roleToGrant: params.roleToGrant,
      status: 'pending',
      usedCount: 0,
      expiresAt,
      createdByUid: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.schoolId) payload.schoolId = params.schoolId;
    if (params.schoolName) payload.schoolName = params.schoolName.slice(0, 160);
    if (params.familyId) payload.familyId = params.familyId;
    if (params.profileId) payload.profileId = params.profileId;
    if (params.profileLabel) payload.profileLabel = params.profileLabel.slice(0, 160);
    if (params.targetEmail?.trim()) payload.targetEmail = params.targetEmail.trim().toLowerCase();

    await setDoc(doc(db, 'invitations', inviteId), payload);
    return { inviteId, code };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.CREATE, `invitations/${inviteId}`);
  }
}

export async function revokeInvitation(inviteId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'invitations', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.UPDATE, `invitations/${inviteId}`);
  }
}

export async function claimInvitationByCode(
  user: User,
  rawCode: string,
  autonomousProfileToTransfer?: AcademicProfile | null
): Promise<{ targetType: InvitationTargetType; profileId?: string; schoolId?: string }> {
  const inviteId = await hashInviteCode(rawCode);
  const inviteRef = doc(db, 'invitations', inviteId);

  try {
    const snap = await getDoc(inviteRef);
    if (!snap.exists()) {
      throw new Error('INVITE_NOT_FOUND');
    }
    const invite = { id: snap.id, ...(snap.data() as Omit<Invitation, 'id'>) };

    if (invite.status !== 'pending' || invite.usedCount > 0) {
      throw new Error('INVITE_ALREADY_USED');
    }
    const expDate = invite.expiresAt?.toDate ? invite.expiresAt.toDate() : new Date(invite.expiresAt);
    if (expDate.getTime() < Date.now()) {
      throw new Error('INVITE_EXPIRED');
    }
    if (invite.targetEmail && user.email?.toLowerCase() !== invite.targetEmail.toLowerCase()) {
      throw new Error('INVITE_EMAIL_MISMATCH');
    }

    const batch = writeBatch(db);

    batch.update(inviteRef, {
      status: 'claimed',
      usedCount: 1,
      claimedByUid: user.uid,
      claimedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (invite.targetType === 'school_parent' && invite.schoolId && invite.profileId) {
      const linkId = `${user.uid}_${invite.profileId}`;
      batch.set(doc(db, 'familyStudentLinks', linkId), {
        parentUid: user.uid,
        profileId: invite.profileId,
        schoolId: invite.schoolId,
        accessMode: 'read_only',
        claimInviteId: inviteId,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const pendingFsRef = doc(db, 'familySchoolLinks', `${invite.schoolId}_${invite.profileId}`);
      const pendingFsSnap = await getDoc(pendingFsRef);
      if (pendingFsSnap.exists() && pendingFsSnap.data().status === 'pending') {
        batch.update(pendingFsRef, {
          parentUid: user.uid,
          claimInviteId: inviteId,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      } else {
        const fsId = `${invite.schoolId}_${user.uid}_${invite.profileId}`;
        batch.set(doc(db, 'familySchoolLinks', fsId), {
          schoolId: invite.schoolId,
          profileId: invite.profileId,
          parentLabel: user.displayName || user.email || 'Parent',
          parentUid: user.uid,
          claimInviteId: inviteId,
          status: 'active',
          createdByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else if (invite.targetType === 'school_student' && invite.schoolId) {
      if (invite.profileId) {
        batch.update(doc(db, 'academicProfiles', invite.profileId), {
          studentAccountUid: user.uid,
          claimInviteId: inviteId,
          updatedAt: serverTimestamp(),
        });
      } else if (
        autonomousProfileToTransfer &&
        autonomousProfileToTransfer.managementOwnerType === 'student' &&
        autonomousProfileToTransfer.managementOwnerId === user.uid
      ) {
        // Archive previous autonomous periods before ownership switches
        const prevPeriodsSnap = await getDocs(
          query(collection(db, 'academicProfiles', autonomousProfileToTransfer.id, 'periods'), limit(50))
        );
        prevPeriodsSnap.docs.forEach((pDoc) => {
          batch.update(pDoc.ref, {
            isArchived: true,
            updatedAt: serverTimestamp(),
          });
        });

        batch.update(doc(db, 'academicProfiles', autonomousProfileToTransfer.id), {
          managementOwnerType: 'school',
          managementOwnerId: invite.schoolId,
          schoolId: invite.schoolId,
          claimInviteId: inviteId,
          updatedAt: serverTimestamp(),
        });
      } else {
        throw new Error('INVITE_NEEDS_AUTONOMOUS_PROFILE');
      }
    } else if (invite.targetType === 'family_student' && invite.familyId) {
      if (invite.profileId) {
        batch.update(doc(db, 'academicProfiles', invite.profileId), {
          studentAccountUid: user.uid,
          claimInviteId: inviteId,
          updatedAt: serverTimestamp(),
        });
      } else if (
        autonomousProfileToTransfer &&
        autonomousProfileToTransfer.managementOwnerType === 'student' &&
        autonomousProfileToTransfer.managementOwnerId === user.uid
      ) {
        const prevPeriodsSnap = await getDocs(
          query(collection(db, 'academicProfiles', autonomousProfileToTransfer.id, 'periods'), limit(50))
        );
        prevPeriodsSnap.docs.forEach((pDoc) => {
          batch.update(pDoc.ref, {
            isArchived: true,
            updatedAt: serverTimestamp(),
          });
        });

        batch.update(doc(db, 'academicProfiles', autonomousProfileToTransfer.id), {
          managementOwnerType: 'family',
          managementOwnerId: invite.familyId,
          schoolId: null,
          claimInviteId: inviteId,
          updatedAt: serverTimestamp(),
        });
      } else {
        throw new Error('INVITE_NEEDS_AUTONOMOUS_PROFILE');
      }
    } else if (invite.targetType === 'school_staff' && invite.schoolId) {
      const role: SchoolRole =
        invite.roleToGrant === 'school_admin' ||
        invite.roleToGrant === 'staff' ||
        invite.roleToGrant === 'teacher'
          ? invite.roleToGrant
          : 'teacher';
      batch.set(doc(db, 'schools', invite.schoolId, 'members', user.uid), {
        uid: user.uid,
        displayName: user.displayName || user.email || 'Membre École',
        role,
        assignedClassIds: [],
        claimInviteId: inviteId,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'accounts', user.uid, 'schoolLinks', invite.schoolId), {
        schoolId: invite.schoolId,
        schoolName: invite.schoolName || 'École',
        role,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return {
      targetType: invite.targetType,
      profileId: invite.profileId || autonomousProfileToTransfer?.id,
      schoolId: invite.schoolId || undefined,
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('INVITE_')) {
      throw error;
    }
    handleFirestoreError(auth, error, OperationType.WRITE, `invitations/${inviteId}`);
  }
}

// =============================================================================
// LOCALSTORAGE MIGRATION (IDEMPOTENT)
// =============================================================================
export async function migrateLocalStorageToProfile(
  uid: string,
  profileId: string,
  originType: 'student' | 'family'
): Promise<{ importedPeriods: number; importedSubjects: number; importedGrades: number }> {
  const snapshot = readLegacyLocalStorage();
  if (!snapshot.hasData) {
    await updateAccountPreferences(uid, { hasMigratedLocal: true });
    return { importedPeriods: 0, importedSubjects: 0, importedGrades: 0 };
  }

  try {
    const batch = writeBatch(db);
    const periodMap = new Map<string, string>();
    const subjectMap = new Map<string, string>();

    snapshot.periods.forEach((p) => {
      const newId = generateId('per');
      periodMap.set(p.id, newId);
      const payload: Record<string, unknown> = {
        name: (p.name || 'Période').slice(0, 100),
        startDate: p.startDate,
        endDate: p.endDate,
        originType,
        isArchived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (typeof p.goal === 'number' && !isNaN(p.goal)) payload.goal = p.goal;
      batch.set(doc(db, 'academicProfiles', profileId, 'periods', newId), payload);
    });

    snapshot.subjects.forEach((s) => {
      const newId = generateId('sub');
      subjectMap.set(s.id, newId);
      batch.set(doc(db, 'academicProfiles', profileId, 'subjects', newId), {
        name: (s.name || 'Matière').slice(0, 100),
        coefficient: Math.max(1, Math.min(10, Number(s.coefficient) || 1)),
        color: /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : '#3b82f6',
        goal: Math.max(0, Math.min(20, Number(s.goal) || 12)),
        icon: (s.icon || 'Book').slice(0, 40),
        originType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    let importedGrades = 0;
    snapshot.grades.forEach((g) => {
      const mappedSubjectId = subjectMap.get(g.subjectId);
      const mappedPeriodId = periodMap.get(g.periodId);
      if (!mappedSubjectId || !mappedPeriodId) return;
      const newId = generateId('grd');
      const payload: Record<string, unknown> = {
        subjectId: mappedSubjectId,
        periodId: mappedPeriodId,
        maxGrade: Math.max(0.01, Number(g.maxGrade) || 20),
        type: g.type || 'Control',
        date: g.date || new Date().toISOString(),
        isOfficial: false,
        enteredByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (g.name) payload.name = g.name.slice(0, 120);
      if (typeof g.grade === 'number' && !isNaN(g.grade)) payload.grade = g.grade;
      if (g.comment) payload.comment = g.comment.slice(0, 500);
      if (typeof g.bonus === 'number' && !isNaN(g.bonus)) payload.bonus = g.bonus;
      batch.set(doc(db, 'academicProfiles', profileId, 'grades', newId), payload);
      importedGrades++;
    });

    batch.update(doc(db, 'accounts', uid), {
      hasMigratedLocal: true,
      onboardingComplete:
        snapshot.periods.length > 0 && snapshot.subjects.length > 0 && importedGrades > 0,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    // Preserve a backup copy before clearing legacy keys
    localStorage.setItem(
      'trimo_migrated_backup',
      JSON.stringify({
        migratedAt: new Date().toISOString(),
        profileId,
        periods: snapshot.periods,
        subjects: snapshot.subjects,
        grades: snapshot.grades,
      })
    );
    localStorage.removeItem('periods');
    localStorage.removeItem('subjects');
    localStorage.removeItem('grades');
    localStorage.removeItem('activePeriodId');

    return {
      importedPeriods: snapshot.periods.length,
      importedSubjects: snapshot.subjects.length,
      importedGrades,
    };
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.WRITE, `academicProfiles/${profileId}`);
  }
}
