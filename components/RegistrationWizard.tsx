import React, { useMemo, useState } from 'react';
import { User, signOut } from 'firebase/auth';
import {
  Building2,
  CheckCircle2,
  FileUp,
  GraduationCap,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  Language,
  ParentRegistrationPayload,
  PlatformGlobalConfig,
  RegistrationAttachment,
  RegistrationChildInput,
  RegistrationProfileType,
  RegistrationRequest,
  SchoolRegistrationPayload,
  StudentRegistrationPayload,
  Theme,
} from '../types';
import { auth } from '../src/firebase/client';
import { generateId } from '../src/domain/academicEngine';
import {
  MAX_ATTACHMENT_SIZE_BYTES,
  resubmitRegistrationAdditionalInfo,
  resolveSchoolDocumentChecklist,
  submitRegistrationRequest,
  uploadRegistrationAttachment,
} from '../src/services/registrationService';
import Logo from './Logo';

interface RegistrationWizardProps {
  user: User;
  language: Language;
  theme: Theme;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  globalConfig: PlatformGlobalConfig;
  existingRequestToComplete?: RegistrationRequest | null;
  onSubmitted: (req: RegistrationRequest) => void;
  onCancelComplete?: () => void;
}

const DOC_TYPE_LABELS: Record<string, { fr: string; en: string }> = {
  student_card: {
    fr: 'Carte scolaire de l’année en cours',
    en: 'Current Academic Year Student ID Card',
  },
  enrollment_certificate: {
    fr: 'Certificat de scolarité',
    en: 'Certificate of Enrollment',
  },
  official_id: {
    fr: 'Pièce d’identité officielle',
    en: 'Official Identity Document',
  },
  guardianship_proof: {
    fr: 'Justificatif de filiation ou de tutelle',
    en: 'Proof of Filiation or Legal Guardianship',
  },
  legal_guardian_id: {
    fr: 'Pièce d’identité du responsable légal',
    en: 'Legal Guardian Identity Document',
  },
  official_opening_authorization: {
    fr: 'Autorisation officielle d’ouverture ou agrément',
    en: 'Official Opening Authorization / Accreditation',
  },
  director_identity: {
    fr: 'Identité du responsable légal de l’établissement',
    en: 'School Legal Representative ID',
  },
  legal_existence_proof: {
    fr: 'Justificatif d’existence juridique (statuts, récépissé)',
    en: 'Legal Existence Proof / Registration',
  },
  official_school_code_doc: {
    fr: 'Document mentionnant le code officiel de l’établissement',
    en: 'Official Institution Code Document',
  },
  address_proof: {
    fr: 'Justificatif d’adresse de l’établissement',
    en: 'School Proof of Address',
  },
};

function computeIsMinor(birthDateStr: string): boolean {
  if (!birthDateStr) return false;
  const dob = new Date(birthDateStr);
  if (isNaN(dob.getTime())) return false;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  return age < 18;
}

const RegistrationWizard: React.FC<RegistrationWizardProps> = ({
  user,
  language,
  theme,
  onToggleLanguage,
  onToggleTheme,
  globalConfig,
  existingRequestToComplete,
  onSubmitted,
  onCancelComplete,
}) => {
  const isFr = language === 'fr';
  const isCompletionMode = Boolean(existingRequestToComplete);

  const [requestId] = useState<string>(
    () => existingRequestToComplete?.id || generateId('reg')
  );
  const [step, setStep] = useState<1 | 2 | 3>(
    existingRequestToComplete ? 2 : 1
  );
  const [profileType, setProfileType] = useState<RegistrationProfileType>(
    existingRequestToComplete?.profileType || 'student'
  );

  // Student payload state
  const [studentForm, setStudentForm] = useState<StudentRegistrationPayload>(
    () =>
      existingRequestToComplete?.studentPayload || {
        firstName: '',
        lastName: '',
        birthDate: '',
        isMinor: false,
        email: user.email || '',
        phone: '',
        schoolName: '',
        classOrLevel: '',
        academicYear: '2025-2026',
        affiliationMode: 'autonomous',
        inviteCodeHint: '',
        legalGuardianName: '',
        legalGuardianEmail: '',
        legalGuardianPhone: '',
      }
  );

  // Parent payload state
  const [parentForm, setParentForm] = useState<ParentRegistrationPayload>(
    () =>
      existingRequestToComplete?.parentPayload || {
        firstName: '',
        lastName: '',
        birthDate: '',
        email: user.email || '',
        phone: '',
        address: '',
        familyName: '',
        children: [
          {
            id: generateId('chd'),
            firstName: '',
            lastName: '',
            birthDate: '',
            schoolName: '',
            className: '',
            academicYear: '2025-2026',
            relationshipType: 'parent',
          },
        ],
      }
  );

  // School payload state
  const [schoolForm, setSchoolForm] = useState<SchoolRegistrationPayload>(
    () =>
      existingRequestToComplete?.schoolPayload || {
        officialName: '',
        schoolType: 'high_school',
        educationLevel: '',
        address: '',
        city: '',
        country: 'FR',
        phone: '',
        professionalEmail: user.email || '',
        legalRepresentativeName: '',
        legalRepresentativeRole: isFr ? 'Directeur / Proviseur' : 'Principal / Director',
        estimatedStudentCount: 150,
        officialSchoolCode: '',
        academicYear: '2025-2026',
      }
  );

  const [attachments, setAttachments] = useState<RegistrationAttachment[]>(
    () => existingRequestToComplete?.attachments || []
  );
  const [uploadingDocType, setUploadingDocType] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(
    Boolean(existingRequestToComplete?.termsAccepted)
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const studentIsMinor = useMemo(
    () => computeIsMinor(studentForm.birthDate),
    [studentForm.birthDate]
  );

  const docRequirements = useMemo(() => {
    if (profileType === 'student') {
      return {
        requiredDocTypes: studentIsMinor
          ? ['student_card', 'legal_guardian_id']
          : ['student_card'],
        optionalDocTypes: ['enrollment_certificate', 'official_id'],
      };
    }
    if (profileType === 'parent') {
      return {
        requiredDocTypes: ['official_id', 'student_card'],
        optionalDocTypes: ['enrollment_certificate', 'guardianship_proof'],
      };
    }
    return resolveSchoolDocumentChecklist(
      schoolForm.schoolType,
      schoolForm.country,
      globalConfig.registrationDocumentRules
    );
  }, [profileType, studentIsMinor, schoolForm.schoolType, schoolForm.country, globalConfig.registrationDocumentRules]);

  const handleFileUpload = async (docType: string, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    setErrorMsg(null);

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setErrorMsg(
        isFr
          ? 'Fichier trop volumineux (maximum 10 Mo).'
          : 'File is too large (max 10 MB).'
      );
      return;
    }

    setUploadingDocType(docType);
    try {
      const uploaded = await uploadRegistrationAttachment(
        user.uid,
        requestId,
        docType,
        file
      );
      setAttachments((prev) => [
        ...prev.filter((a) => a.documentType !== docType || profileType === 'parent'),
        uploaded,
      ]);
    } catch (err: any) {
      if (err?.message === 'UNSUPPORTED_FILE_TYPE') {
        setErrorMsg(
          isFr
            ? 'Format non supporté. Utilisez PDF, JPG, PNG ou WebP.'
            : 'Unsupported file format. Please use PDF, JPG, PNG, or WebP.'
        );
      } else {
        setErrorMsg(
          err?.message ||
            (isFr ? 'Erreur lors du téléversement du justificatif.' : 'Error uploading document.')
        );
      }
    } finally {
      setUploadingDocType(null);
    }
  };

  const addChildRow = () => {
    setParentForm((prev) => ({
      ...prev,
      children: [
        ...prev.children,
        {
          id: generateId('chd'),
          firstName: '',
          lastName: '',
          birthDate: '',
          schoolName: '',
          className: '',
          academicYear: '2025-2026',
          relationshipType: 'parent',
        },
      ],
    }));
  };

  const updateChildRow = (
    idx: number,
    patch: Partial<RegistrationChildInput>
  ) => {
    setParentForm((prev) => ({
      ...prev,
      children: prev.children.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const removeChildRow = (idx: number) => {
    setParentForm((prev) => ({
      ...prev,
      children:
        prev.children.length > 1
          ? prev.children.filter((_, i) => i !== idx)
          : prev.children,
    }));
  };

  const validateStep2 = (): boolean => {
    setErrorMsg(null);
    if (profileType === 'student') {
      if (
        !studentForm.firstName.trim() ||
        !studentForm.lastName.trim() ||
        !studentForm.birthDate ||
        !studentForm.phone.trim() ||
        !studentForm.schoolName.trim() ||
        !studentForm.classOrLevel.trim()
      ) {
        setErrorMsg(
          isFr
            ? 'Veuillez remplir tous les champs obligatoires de l’élève.'
            : 'Please complete all required student fields.'
        );
        return false;
      }
      if (
        studentIsMinor &&
        (!studentForm.legalGuardianName?.trim() ||
          !studentForm.legalGuardianEmail?.trim() ||
          !studentForm.legalGuardianPhone?.trim())
      ) {
        setErrorMsg(
          isFr
            ? 'Pour un élève mineur, les coordonnées complètes du responsable légal sont obligatoires.'
            : 'For a minor student, full legal guardian contact details are required.'
        );
        return false;
      }
    } else if (profileType === 'parent') {
      if (
        !parentForm.firstName.trim() ||
        !parentForm.lastName.trim() ||
        !parentForm.birthDate ||
        !parentForm.phone.trim() ||
        !parentForm.address.trim()
      ) {
        setErrorMsg(
          isFr
            ? 'Veuillez remplir vos informations personnelles de responsable légal.'
            : 'Please complete your personal parent/guardian information.'
        );
        return false;
      }
      const invalidChild = parentForm.children.some(
        (c) =>
          !c.firstName.trim() ||
          !c.lastName.trim() ||
          !c.birthDate ||
          !c.schoolName.trim() ||
          !c.className.trim()
      );
      if (invalidChild || parentForm.children.length === 0) {
        setErrorMsg(
          isFr
            ? 'Chaque enfant ajouté doit inclure identité, date de naissance, établissement et classe.'
            : 'Every listed child must include identity, birth date, school, and class.'
        );
        return false;
      }
    } else {
      if (
        !schoolForm.officialName.trim() ||
        !schoolForm.educationLevel.trim() ||
        !schoolForm.address.trim() ||
        !schoolForm.city.trim() ||
        !schoolForm.country.trim() ||
        !schoolForm.phone.trim() ||
        !schoolForm.professionalEmail.trim() ||
        !schoolForm.legalRepresentativeName.trim()
      ) {
        setErrorMsg(
          isFr
            ? 'Veuillez compléter toutes les informations institutionnelles de l’établissement.'
            : 'Please complete all institutional details for the school.'
        );
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!user.emailVerified) {
      setErrorMsg(
        isFr
          ? 'Votre adresse e-mail doit être vérifiée avant de soumettre.'
          : 'Your email address must be verified before submission.'
      );
      return;
    }

    const missingRequired = docRequirements.requiredDocTypes.filter(
      (docType) => !attachments.some((a) => a.documentType === docType)
    );
    if (missingRequired.length > 0) {
      setErrorMsg(
        isFr
          ? `Pièce(s) obligatoire(s) manquante(s) : ${missingRequired
              .map((d) => DOC_TYPE_LABELS[d]?.fr || d)
              .join(', ')}`
          : `Missing required document(s): ${missingRequired
              .map((d) => DOC_TYPE_LABELS[d]?.en || d)
              .join(', ')}`
      );
      return;
    }

    if (!termsAccepted) {
      setErrorMsg(
        isFr
          ? 'Veuillez accepter les conditions d’utilisation TRIMO pour soumettre la demande.'
          : 'Please accept TRIMO Terms of Service to submit your application.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const normalizedStudentPayload =
        profileType === 'student'
          ? { ...studentForm, isMinor: studentIsMinor }
          : null;
      const normalizedParentPayload =
        profileType === 'parent'
          ? {
              ...parentForm,
              familyName:
                parentForm.familyName.trim() || `Famille ${parentForm.lastName.trim()}`,
            }
          : null;
      const normalizedSchoolPayload =
        profileType === 'school' ? schoolForm : null;

      if (existingRequestToComplete) {
        await resubmitRegistrationAdditionalInfo({
          request: existingRequestToComplete,
          applicantUid: user.uid,
          applicantEmail: user.email || '',
          studentPayload: normalizedStudentPayload,
          parentPayload: normalizedParentPayload,
          schoolPayload: normalizedSchoolPayload,
          attachments,
        });
        onSubmitted({
          ...existingRequestToComplete,
          status: 'PENDING',
          studentPayload: normalizedStudentPayload,
          parentPayload: normalizedParentPayload,
          schoolPayload: normalizedSchoolPayload,
          attachments,
        });
      } else {
        const created = await submitRegistrationRequest({
          requestId,
          applicantUid: user.uid,
          applicantEmail: user.email || '',
          profileType,
          studentPayload: normalizedStudentPayload,
          parentPayload: normalizedParentPayload,
          schoolPayload: normalizedSchoolPayload,
          attachments,
        });
        onSubmitted(created);
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          (isFr
            ? 'Erreur lors de la soumission du dossier.'
            : 'Failed to submit registration request.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-6 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Logo className="h-8 w-auto text-blue-700 dark:text-blue-400" />
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                {isCompletionMode
                  ? isFr
                    ? 'Complément de dossier'
                    : 'Application Completion'
                  : isFr
                    ? 'Préinscription sécurisée'
                    : 'Secure Pre-Registration'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {user.email} ·{' '}
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {isFr ? 'E-mail vérifié' : 'Verified email'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onCancelComplete && (
              <button
                type="button"
                onClick={onCancelComplete}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isFr ? 'Retour au suivi' : 'Back to status'}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleLanguage}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              {language.toUpperCase()}
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              {theme === 'dark' ? 'Clair' : 'Sombre'}
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              {isFr ? 'Déconnexion' : 'Sign out'}
            </button>
          </div>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { num: 1, label: isFr ? '1. Profil' : '1. Profile' },
            { num: 2, label: isFr ? '2. Informations' : '2. Details' },
            { num: 3, label: isFr ? '3. Justificatifs & Envoi' : '3. Documents & Submit' },
          ].map((s) => (
            <div
              key={s.num}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                step === s.num
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : step > s.num
                    ? 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400'
              }`}
            >
              {s.label}
            </div>
          ))}
        </div>

        {existingRequestToComplete?.additionalInfoPrompt && (
          <div className="rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm">
            <div className="font-semibold text-amber-800 dark:text-amber-300">
              {isFr
                ? 'Demande de complément de l’administration :'
                : 'Administrative request for additional details:'}
            </div>
            <p className="text-amber-900 dark:text-amber-200 mt-1">
              {existingRequestToComplete.additionalInfoPrompt}
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-400/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6"
        >
          {/* STEP 1: PROFILE CHOICE */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl font-bold">
                  {isFr
                    ? 'Quel espace souhaitez-vous rejoindre ?'
                    : 'Which TRIMO space are you applying for?'}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  {isFr
                    ? 'Tous les nouveaux comptes et établissements font l’objet d’une vérification administrative avant activation.'
                    : 'Every new account or institution undergoes administrative verification before activation.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(
                  [
                    {
                      type: 'student' as const,
                      title: 'TRIMO ÉLÈVE',
                      desc: isFr
                        ? 'Élève autonome ou rattaché à une famille / un établissement.'
                        : 'Autonomous student or affiliated with a parent or school.',
                      icon: GraduationCap,
                    },
                    {
                      type: 'parent' as const,
                      title: 'TRIMO PARENT',
                      desc: isFr
                        ? 'Parent ou tuteur légal inscrivant un ou plusieurs enfants.'
                        : 'Parent or legal guardian registering one or more children.',
                      icon: Users,
                    },
                    {
                      type: 'school' as const,
                      title: 'TRIMO ÉCOLE',
                      desc: isFr
                        ? 'Établissement scolaire, lycée, université ou centre de formation.'
                        : 'Primary/secondary school, university, or training institute.',
                      icon: Building2,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = profileType === item.type;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      disabled={isCompletionMode}
                      onClick={() => setProfileType(item.type)}
                      className={`text-left p-5 rounded-xl border transition-colors flex flex-col gap-3 ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                          active
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-bold text-sm">{item.title}</div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {item.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                >
                  {isFr ? 'Continuer' : 'Continue'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: PROFILE INFORMATION FORM */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">
                  {profileType === 'student'
                    ? isFr
                      ? 'Dossier d’inscription Élève'
                      : 'Student Registration Details'
                    : profileType === 'parent'
                      ? isFr
                        ? 'Dossier d’inscription Parent & Enfants'
                        : 'Parent & Children Details'
                      : isFr
                        ? 'Dossier d’inscription Établissement'
                        : 'Institution Registration Details'}
                </h2>
                <span className="text-xs font-mono text-slate-400">
                  {requestId}
                </span>
              </div>

              {profileType === 'student' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Prénom(s) *' : 'First name(s) *'}
                      </label>
                      <input
                        required
                        value={studentForm.firstName}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, firstName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Nom de famille *' : 'Last name *'}
                      </label>
                      <input
                        required
                        value={studentForm.lastName}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, lastName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Date de naissance *' : 'Date of birth *'}
                      </label>
                      <input
                        type="date"
                        required
                        value={studentForm.birthDate}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, birthDate: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Téléphone *' : 'Phone number *'}
                      </label>
                      <input
                        required
                        value={studentForm.phone}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, phone: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Établissement *' : 'School / University *'}
                      </label>
                      <input
                        required
                        value={studentForm.schoolName}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, schoolName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Classe ou niveau *' : 'Class / Level *'}
                      </label>
                      <input
                        required
                        placeholder={isFr ? 'Ex: Terminale S, Licence 2 Info...' : 'e.g. Grade 12, BSc Year 2...'}
                        value={studentForm.classOrLevel}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, classOrLevel: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Année scolaire *' : 'Academic year *'}
                      </label>
                      <input
                        required
                        value={studentForm.academicYear}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, academicYear: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Statut d’affiliation *' : 'Affiliation mode *'}
                      </label>
                      <select
                        value={studentForm.affiliationMode}
                        onChange={(e) =>
                          setStudentForm({
                            ...studentForm,
                            affiliationMode: e.target.value as StudentRegistrationPayload['affiliationMode'],
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="autonomous">
                          {isFr ? 'Élève autonome' : 'Autonomous student'}
                        </option>
                        <option value="attach_parent">
                          {isFr ? 'Rattaché à un parent existant' : 'Attached to an existing parent'}
                        </option>
                        <option value="attach_school">
                          {isFr ? 'Rattaché à un établissement existant' : 'Attached to an existing school'}
                        </option>
                      </select>
                    </div>
                  </div>

                  {studentForm.affiliationMode !== 'autonomous' && (
                    <div className="text-sm">
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr
                          ? 'Code d’invitation ou référence parent/école (optionnel)'
                          : 'Invitation code or parent/school reference (optional)'}
                      </label>
                      <input
                        value={studentForm.inviteCodeHint || ''}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, inviteCodeHint: e.target.value })
                        }
                        placeholder="TRIMO-XXXX-XXXX"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                      />
                    </div>
                  )}

                  {studentIsMinor && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20 p-4 space-y-3">
                      <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                        {isFr
                          ? 'Élève mineur détecté — Parcours responsable légal obligatoire'
                          : 'Minor student detected — Legal guardian information required'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                        <input
                          required
                          placeholder={isFr ? 'Nom du responsable légal *' : 'Guardian full name *'}
                          value={studentForm.legalGuardianName || ''}
                          onChange={(e) =>
                            setStudentForm({ ...studentForm, legalGuardianName: e.target.value })
                          }
                          className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                        />
                        <input
                          required
                          type="email"
                          placeholder={isFr ? 'E-mail du responsable *' : 'Guardian email *'}
                          value={studentForm.legalGuardianEmail || ''}
                          onChange={(e) =>
                            setStudentForm({ ...studentForm, legalGuardianEmail: e.target.value })
                          }
                          className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                        />
                        <input
                          required
                          placeholder={isFr ? 'Téléphone du responsable *' : 'Guardian phone *'}
                          value={studentForm.legalGuardianPhone || ''}
                          onChange={(e) =>
                            setStudentForm({ ...studentForm, legalGuardianPhone: e.target.value })
                          }
                          className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {profileType === 'parent' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Prénom(s) du parent *' : 'Parent first name(s) *'}
                      </label>
                      <input
                        required
                        value={parentForm.firstName}
                        onChange={(e) =>
                          setParentForm({ ...parentForm, firstName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Nom de famille *' : 'Last name *'}
                      </label>
                      <input
                        required
                        value={parentForm.lastName}
                        onChange={(e) =>
                          setParentForm({ ...parentForm, lastName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Date de naissance *' : 'Date of birth *'}
                      </label>
                      <input
                        type="date"
                        required
                        value={parentForm.birthDate}
                        onChange={(e) =>
                          setParentForm({ ...parentForm, birthDate: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Téléphone *' : 'Phone *'}
                      </label>
                      <input
                        required
                        value={parentForm.phone}
                        onChange={(e) =>
                          setParentForm({ ...parentForm, phone: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        {isFr ? 'Adresse postale complète *' : 'Full home address *'}
                      </label>
                      <input
                        required
                        value={parentForm.address}
                        onChange={(e) =>
                          setParentForm({ ...parentForm, address: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold">
                        {isFr
                          ? `Enfants concernés (${parentForm.children.length})`
                          : `Children (${parentForm.children.length})`}
                      </h3>
                      <button
                        type="button"
                        onClick={addChildRow}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {isFr ? 'Ajouter un enfant' : 'Add child'}
                      </button>
                    </div>

                    {parentForm.children.map((child, idx) => (
                      <div
                        key={child.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/40"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-500">
                            {isFr ? `Enfant #${idx + 1}` : `Child #${idx + 1}`}
                          </span>
                          {parentForm.children.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeChildRow(idx)}
                              className="text-rose-600 hover:text-rose-700 text-xs inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {isFr ? 'Retirer' : 'Remove'}
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                          <input
                            required
                            placeholder={isFr ? 'Prénom *' : 'First name *'}
                            value={child.firstName}
                            onChange={(e) =>
                              updateChildRow(idx, { firstName: e.target.value })
                            }
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            required
                            placeholder={isFr ? 'Nom *' : 'Last name *'}
                            value={child.lastName}
                            onChange={(e) =>
                              updateChildRow(idx, { lastName: e.target.value })
                            }
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            required
                            type="date"
                            value={child.birthDate}
                            onChange={(e) =>
                              updateChildRow(idx, { birthDate: e.target.value })
                            }
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            required
                            placeholder={isFr ? 'Établissement scolaire *' : 'School name *'}
                            value={child.schoolName}
                            onChange={(e) =>
                              updateChildRow(idx, { schoolName: e.target.value })
                            }
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            required
                            placeholder={isFr ? 'Classe *' : 'Class / Grade *'}
                            value={child.className}
                            onChange={(e) =>
                              updateChildRow(idx, { className: e.target.value })
                            }
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <select
                            value={child.relationshipType}
                            onChange={(e) =>
                              updateChildRow(idx, {
                                relationshipType: e.target.value as RegistrationChildInput['relationshipType'],
                              })
                            }
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <option value="parent">{isFr ? 'Parent' : 'Parent'}</option>
                            <option value="legal_guardian">
                              {isFr ? 'Tuteur légal' : 'Legal guardian'}
                            </option>
                            <option value="other">{isFr ? 'Autre' : 'Other'}</option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {profileType === 'school' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Nom officiel de l’établissement *' : 'Official institution name *'}
                    </label>
                    <input
                      required
                      value={schoolForm.officialName}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, officialName: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Type d’établissement *' : 'Institution type *'}
                    </label>
                    <select
                      value={schoolForm.schoolType}
                      onChange={(e) =>
                        setSchoolForm({
                          ...schoolForm,
                          schoolType: e.target.value as SchoolRegistrationPayload['schoolType'],
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="primary">{isFr ? 'École primaire' : 'Primary school'}</option>
                      <option value="middle_school">{isFr ? 'Collège' : 'Middle school'}</option>
                      <option value="high_school">{isFr ? 'Lycée' : 'High school'}</option>
                      <option value="university">{isFr ? 'Université / Grande École' : 'University / College'}</option>
                      <option value="training_institute">{isFr ? 'Institut de formation' : 'Training institute'}</option>
                      <option value="other">{isFr ? 'Autre' : 'Other'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Niveau d’enseignement *' : 'Education level *'}
                    </label>
                    <input
                      required
                      placeholder={isFr ? 'Ex: Secondaire, Licence-Master...' : 'e.g. Secondary, Bachelor-Master'}
                      value={schoolForm.educationLevel}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, educationLevel: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Adresse *' : 'Street address *'}
                    </label>
                    <input
                      required
                      value={schoolForm.address}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, address: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Ville *' : 'City *'}
                    </label>
                    <input
                      required
                      value={schoolForm.city}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, city: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Pays (code ISO ou nom) *' : 'Country (ISO code or name) *'}
                    </label>
                    <input
                      required
                      value={schoolForm.country}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, country: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Téléphone officiel *' : 'Official phone *'}
                    </label>
                    <input
                      required
                      value={schoolForm.phone}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, phone: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'E-mail professionnel *' : 'Professional email *'}
                    </label>
                    <input
                      type="email"
                      required
                      value={schoolForm.professionalEmail}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, professionalEmail: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Responsable légal *' : 'Legal representative *'}
                    </label>
                    <input
                      required
                      value={schoolForm.legalRepresentativeName}
                      onChange={(e) =>
                        setSchoolForm({
                          ...schoolForm,
                          legalRepresentativeName: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Nombre approximatif d’élèves *' : 'Approx. student count *'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={schoolForm.estimatedStudentCount}
                      onChange={(e) =>
                        setSchoolForm({
                          ...schoolForm,
                          estimatedStudentCount: Number(e.target.value) || 1,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Code officiel (optionnel)' : 'Official school code (optional)'}
                    </label>
                    <input
                      value={schoolForm.officialSchoolCode || ''}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, officialSchoolCode: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      {isFr ? 'Année scolaire en cours *' : 'Current academic year *'}
                    </label>
                    <input
                      required
                      value={schoolForm.academicYear}
                      onChange={(e) =>
                        setSchoolForm({ ...schoolForm, academicYear: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-3">
                {!isCompletionMode ? (
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                  >
                    {isFr ? 'Précédent' : 'Previous'}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (validateStep2()) setStep(3);
                  }}
                  className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                >
                  {isFr ? 'Étape suivante : Justificatifs' : 'Next: Supporting Documents'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: ATTACHMENTS & TERMS */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold">
                  {isFr ? 'Pièces justificatives obligatoires et complémentaires' : 'Required & Supporting Documents'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isFr
                    ? 'Vos fichiers sont stockés dans un espace privé chiffré (PDF, JPG, PNG ou WebP, max 10 Mo par fichier).'
                    : 'Files are uploaded to encrypted private storage (PDF, JPG, PNG, or WebP, max 10 MB per file).'}
                </p>
              </div>

              <div className="space-y-3">
                {[
                  ...docRequirements.requiredDocTypes.map((d) => ({ docType: d, required: true })),
                  ...docRequirements.optionalDocTypes.map((d) => ({ docType: d, required: false })),
                ].map(({ docType, required }) => {
                  const uploadedForType = attachments.filter((a) => a.documentType === docType);
                  const label = DOC_TYPE_LABELS[docType]?.[language] || docType;
                  const busy = uploadingDocType === docType;
                  return (
                    <div
                      key={docType}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <span>{label}</span>
                          {required && (
                            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                              * {isFr ? 'Obligatoire' : 'Required'}
                            </span>
                          )}
                        </div>
                        {uploadedForType.length > 0 ? (
                          <div className="space-y-1">
                            {uploadedForType.map((att) => (
                              <div
                                key={att.id}
                                className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate max-w-xs">{att.fileName}</span>
                                <span className="text-slate-400 tabular-nums">
                                  ({Math.round(att.sizeBytes / 1024)} Ko)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                                  }
                                  className="text-rose-500 hover:underline ml-1"
                                >
                                  {isFr ? 'Retirer' : 'Remove'}
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400">
                            {isFr ? 'Aucun fichier joint pour le moment.' : 'No file attached yet.'}
                          </p>
                        )}
                      </div>

                      <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer shrink-0">
                        {busy ? (
                          <Upload className="w-4 h-4 animate-bounce text-blue-600" />
                        ) : (
                          <FileUp className="w-4 h-4 text-blue-600" />
                        )}
                        <span>
                          {busy
                            ? isFr
                              ? 'Téléversement...'
                              : 'Uploading...'
                            : isFr
                              ? 'Joindre un fichier'
                              : 'Attach file'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,image/jpeg,image/png,image/webp"
                          disabled={busy}
                          onChange={(e) => void handleFileUpload(docType, e.target.files)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-1 rounded border-slate-300 text-blue-600"
                />
                <span className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isFr
                    ? 'Je certifie l’exactitude des informations transmises et j’accepte les Conditions Générales d’Utilisation ainsi que la vérification administrative de mon dossier par l’équipe TRIMO.'
                    : 'I certify the accuracy of the submitted details and accept TRIMO Terms of Service and administrative verification of my application.'}
                </span>
              </label>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                >
                  {isFr ? 'Précédent' : 'Previous'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || Boolean(uploadingDocType)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submitting
                    ? isFr
                      ? 'Envoi sécurisé...'
                      : 'Submitting...'
                    : isCompletionMode
                      ? isFr
                        ? 'Renvoyer le dossier complété'
                        : 'Resubmit Updated Application'
                      : isFr
                        ? 'Soumettre ma demande'
                        : 'Submit Registration Request'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default RegistrationWizard;
