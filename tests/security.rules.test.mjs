import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.join(rootDir, 'firebase-blueprint.json'), 'utf8'));

test('1. Global deny-all fallback and verified-user gates exist', () => {
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rulesText, /function isVerifiedUser\(\) \{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;/);
  assert.match(rulesText, /function isActiveAccount\(\)/);
});

test('2. Root Owner is uniquely bound, non-escalatable from client, and protected from deletion/suspension', () => {
  assert.match(rulesText, /function isRootOwner\(\)/);
  assert.match(rulesText, /platformRole == 'root_owner'/);
  assert.match(rulesText, /rootLockPath\(\)/);
  // Delegated admins and support can ONLY be created/updated/deleted by isRootOwner() and never for themselves
  assert.match(rulesText, /match \/platformAdmins\/\{adminUid\}[\s\S]*allow create:[\s\S]*isRootOwner\(\)[\s\S]*adminUid != request\.auth\.uid/);
  assert.match(rulesText, /match \/platformAdmins\/\{adminUid\}[\s\S]*allow delete:[\s\S]*isRootOwner\(\) && adminUid != request\.auth\.uid/);
  // Root owner cannot be suspended via accounts update
  assert.match(rulesText, /uid != get\(rootLockPath\(\)\)\.data\.ownerUid/);
  // rootLock cannot be updated or deleted from client
  assert.match(rulesText, /match \/platformConfig\/\{configId\}[\s\S]*allow update:[\s\S]*configId == 'global'[\s\S]*allow delete: if false;/);
});

test('3. Delegated platform permissions are strictly enforced and exclude root_owner role', () => {
  const expectedPerms = [
    'view_schools',
    'manage_schools',
    'view_users',
    'manage_users',
    'view_statistics',
    'manage_support',
    'manage_announcements',
    'manage_global_settings',
  ];
  for (const perm of expectedPerms) {
    assert.ok(rulesText.includes(`'${perm}'`), `Missing permission check for ${perm}`);
  }
  assert.match(rulesText, /data\.role in \['platform_admin', 'platform_support'\]/);
});

test('4. Audit Logs are strictly append-only (no update or delete even by root_owner)', () => {
  assert.match(
    rulesText,
    /match \/auditLogs\/\{logId\}[\s\S]*allow create:[\s\S]*incoming\(\)\.actorUid == request\.auth\.uid[\s\S]*incoming\(\)\.createdAt == request\.time[\s\S]*allow update, delete: if false;/
  );
});

test('5. Break-glass support grants enforce read_only mode, max 1h expiry, mandatory reason, and zero write escalation', () => {
  assert.match(rulesText, /function hasActiveSupportGrant\(targetUid\)/);
  assert.match(rulesText, /mode == 'read_only'/);
  assert.match(rulesText, /duration\.value\(3600, 's'\)/);
  assert.match(rulesText, /data\.reason\.size\(\) >= 5/);
  // Ensure hasActiveSupportGrant is never called inside canWriteOfficialProfileData
  const writeFnMatch = rulesText.match(/function canWriteOfficialProfileData\(profileId\) \{[\s\S]*?\n    \}/);
  assert.ok(writeFnMatch, 'canWriteOfficialProfileData must exist');
  assert.equal(writeFnMatch[0].includes('hasActiveSupportGrant'), false);
});

test('6. School suspension and pending_approval block official writes without deleting school data', () => {
  assert.match(rulesText, /function isSchoolActive\(schoolId\)/);
  assert.match(rulesText, /function schoolRequiresApproval\(\)/);
  // School admin cannot transition pending_approval/suspended to active
  assert.match(rulesText, /incoming\(\)\.status == existing\(\)\.status \|\| \(existing\(\)\.status == 'active' && incoming\(\)\.status == 'archived'\)/);
  // Official profile writes require active school
  assert.match(rulesText, /isSchoolActive\(get\(profilePath\(profileId\)\)\.data\.schoolId\)/);
});

test('7. Single academic profile & strict PII isolation remain intact', () => {
  assert.ok(blueprint.entities.AcademicProfile, 'AcademicProfile schema missing');
  assert.ok(blueprint.entities.AccountPrivatePii, 'AccountPrivatePii schema missing');
  assert.ok(blueprint.entities.PlatformAdmin, 'PlatformAdmin schema missing');
  assert.ok(blueprint.entities.AuditLog, 'AuditLog schema missing');
  assert.ok(blueprint.entities.SupportSession, 'SupportSession schema missing');
  assert.match(rulesText, /match \/private\/\{docId\}[\s\S]*docId == 'pii'/);
});
