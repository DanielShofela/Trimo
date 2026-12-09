export type EvaluationType = 'Control' | 'Homework' | 'Quiz' | 'Project' | 'Oral' | 'Presentation';

export type Language = 'en' | 'fr';
export type Theme = 'light' | 'dark';
export type ConsentStatus = 'pending' | 'granted' | 'denied';

export type WorkspaceSpace = 'student' | 'family' | 'school';
export type ManagementOwnerType = 'student' | 'family' | 'school';
export type SchoolRole = 'school_admin' | 'staff' | 'teacher';
export type FamilyRole = 'parent_owner' | 'co_parent';
export type AccessMode = 'manage' | 'read_only';
export type InvitationTargetType = 'school_parent' | 'school_student' | 'family_student' | 'school_staff';
export type InvitationRole = 'school_admin' | 'staff' | 'teacher' | 'parent_affiliated' | 'student_affiliated';

export type PlatformRole = 'root_owner' | 'platform_admin' | 'platform_support';
export type PlatformPermission =
  | 'view_schools'
  | 'manage_schools'
  | 'view_users'
  | 'manage_users'
  | 'view_statistics'
  | 'manage_support'
  | 'manage_announcements'
  | 'manage_global_settings';

export type AccountStatus = 'active' | 'suspended';
export type SchoolStatus = 'pending_approval' | 'active' | 'suspended' | 'rejected' | 'archived';

export interface Subject {
  id: string;
  name: string;
  coefficient: number;
  color: string;
  goal: number;
  icon?: string;
  originType?: ManagementOwnerType;
  schoolSubjectId?: string | null;
}

export interface Grade {
  id: string;
  subjectId: string;
  periodId: string;
  name?: string;
  grade?: number;
  maxGrade: number;
  type: EvaluationType;
  date: string;
  comment?: string;
  bonus?: number;
  isOfficial?: boolean;
  enteredByUid?: string;
}

export interface Period {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  goal?: number;
  originType?: ManagementOwnerType;
  isArchived?: boolean;
  schoolPeriodId?: string | null;
}

export interface Simulation {
  id: string;
  ownerUid: string;
  subjectId: string;
  periodId: string;
  name: string;
  maxGrade: number;
  type: EvaluationType;
}

export interface AccountProfile {
  uid: string;
  displayName: string;
  preferredLanguage: Language;
  theme: Theme;
  onboardingComplete: boolean;
  hasMigratedLocal: boolean;
  accountStatus?: AccountStatus;
  suspensionReason?: string | null;
  primarySpaceHint?: WorkspaceSpace | null;
  createdAt?: any;
  updatedAt?: any;
}

export interface AccountPrivatePii {
  email: string;
  phone?: string;
  consentStatus: ConsentStatus;
}

export interface AccountSchoolLink {
  schoolId: string;
  schoolName: string;
  role: SchoolRole;
}

export interface AccountFamilyLink {
  familyId: string;
  familyName: string;
  role: FamilyRole;
}

export interface AcademicProfile {
  id: string;
  firstName: string;
  lastName: string;
  managementOwnerType: ManagementOwnerType;
  managementOwnerId: string;
  studentAccountUid?: string | null;
  schoolId?: string | null;
  classId?: string | null;
  className?: string | null;
  status: 'active' | 'archived';
  createdByUid: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface School {
  id: string;
  name: string;
  academicYear: string;
  ownerUid: string;
  status: SchoolStatus;
  statusReason?: string | null;
  reviewedByUid?: string | null;
  planTier?: 'free' | 'standard' | 'enterprise';
  createdAt?: any;
  updatedAt?: any;
}

export interface SchoolMember {
  uid: string;
  displayName: string;
  role: SchoolRole;
  assignedClassIds: string[];
  status: 'active' | 'suspended';
}

export interface SchoolClass {
  id: string;
  name: string;
  level: string;
  academicYear: string;
}

export interface SchoolPeriodTemplate {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  goal?: number;
}

export interface SchoolSubjectTemplate {
  id: string;
  name: string;
  coefficient: number;
  color: string;
  goal: number;
  icon?: string;
}

export interface Family {
  id: string;
  name: string;
  primaryParentUid: string;
  status: 'active' | 'archived';
  createdAt?: any;
}

export interface FamilyStudentLink {
  id: string;
  parentUid: string;
  profileId: string;
  familyId?: string | null;
  schoolId?: string | null;
  accessMode: AccessMode;
  status: 'active' | 'revoked';
  createdAt?: any;
}

export interface FamilySchoolLink {
  id: string;
  schoolId: string;
  profileId: string;
  parentLabel: string;
  parentUid?: string | null;
  status: 'pending' | 'active' | 'revoked';
  createdByUid: string;
  createdAt?: any;
}

export interface Invitation {
  id: string;
  targetType: InvitationTargetType;
  schoolId?: string | null;
  schoolName?: string | null;
  familyId?: string | null;
  profileId?: string | null;
  profileLabel?: string | null;
  roleToGrant: InvitationRole;
  targetEmail?: string | null;
  status: 'pending' | 'claimed' | 'revoked';
  usedCount: number;
  claimedByUid?: string | null;
  expiresAt: any;
  createdByUid: string;
  createdAt?: any;
}

export interface PlatformAdminRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'platform_admin' | 'platform_support';
  permissions: PlatformPermission[];
  scopeNotes?: string | null;
  status: 'active' | 'revoked';
  assignedByUid: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface PlatformGlobalConfig {
  platformName: string;
  tagline: string;
  brandColor: string;
  logoMarkUrl?: string | null;
  availableLanguages: Language[];
  requireSchoolApproval: boolean;
  allowAutonomousRegistration: boolean;
  enableFutureSubscriptionsModule: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  platformVersion: string;
  updatedByUid?: string;
  updatedAt?: any;
}

export interface SystemAnnouncement {
  id: string;
  title: string;
  message: string;
  audience: 'all' | 'schools' | 'parents' | 'students';
  severity: 'info' | 'warning' | 'maintenance';
  active: boolean;
  createdByUid: string;
  createdAt?: any;
  updatedAt?: any;
}

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface SupportTicket {
  id: string;
  authorUid: string;
  authorDisplayName: string;
  authorEmail?: string | null;
  profileContext: 'school' | 'family' | 'student' | 'platform';
  subject: string;
  description: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assignedToUid?: string | null;
  assignedToName?: string | null;
  createdAt?: any;
  updatedAt?: any;
}

export interface SupportMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderRole: 'user' | 'support' | 'admin';
  body: string;
  createdAt?: any;
}

export interface SupportSession {
  id: string;
  actorUid: string;
  actorName: string;
  targetUid: string;
  targetName: string;
  ticketId?: string | null;
  reason: string;
  mode: 'read_only';
  status: 'active' | 'revoked' | 'expired';
  expiresAt: any;
  revokedAt?: any;
  createdAt?: any;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  reason?: string | null;
  result: 'success' | 'denied' | 'error';
  details?: string | null;
  createdAt?: any;
}