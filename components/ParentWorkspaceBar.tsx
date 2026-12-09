import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { AcademicProfile, AccountFamilyLink } from '../types';
import {
  claimInvitationByCode,
  createFamilyAndChild,
  issueInvitation,
} from '../src/services/trimoService';
import { Users, Plus, KeyRound, Ticket, Copy, Check, Lock } from 'lucide-react';

interface ParentWorkspaceBarProps {
  user: User;
  familyLinks: AccountFamilyLink[];
  childProfiles: AcademicProfile[];
  activeProfile: AcademicProfile | null;
  onSelectProfile: (profileId: string) => void;
  t: any;
}

const ParentWorkspaceBar: React.FC<ParentWorkspaceBarProps> = ({
  user,
  familyLinks,
  childProfiles,
  activeProfile,
  onSelectProfile,
  t,
}) => {
  const [showAddChild, setShowAddChild] = useState(false);
  const [showClaimSchool, setShowClaimSchool] = useState(false);
  const [childFirst, setChildFirst] = useState('');
  const [childLast, setChildLast] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [generatedChildCode, setGeneratedChildCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const primaryFamily = familyLinks[0];

  const handleAddChild = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await createFamilyAndChild(
        user.uid,
        user.displayName || user.email || 'Parent',
        primaryFamily?.familyName || 'Ma Famille',
        childFirst,
        childLast,
        primaryFamily?.familyId
      );
      setChildFirst('');
      setChildLast('');
      setShowAddChild(false);
      onSelectProfile(res.profile.id);
    } catch (err: any) {
      setError(err?.message || t.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  const handleInviteChild = async () => {
    if (!activeProfile || activeProfile.managementOwnerType !== 'family') return;
    setBusy(true);
    setError(null);
    try {
      const res = await issueInvitation({
        uid: user.uid,
        targetType: 'family_student',
        roleToGrant: 'student_affiliated',
        familyId: activeProfile.managementOwnerId,
        profileId: activeProfile.id,
        profileLabel: `${activeProfile.firstName} ${activeProfile.lastName}`,
      });
      setGeneratedChildCode(res.code);
    } catch (err: any) {
      setError(err?.message || t.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  const handleClaimSchoolParent = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await claimInvitationByCode(user, schoolCode, null);
      setSchoolCode('');
      setShowClaimSchool(false);
      if (res.profileId) onSelectProfile(res.profileId);
    } catch (err: any) {
      setError((t.inviteErrors && t.inviteErrors[err?.message]) || err?.message || t.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 mb-6 space-y-3">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
            <Users size={18} className="text-emerald-600 dark:text-emerald-400" />
            <span>{t.activeChildLabel} :</span>
          </div>
          <select
            value={activeProfile?.id || ''}
            onChange={(e) => { setGeneratedChildCode(null); onSelectProfile(e.target.value); }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-sm font-medium"
          >
            {childProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName} ({p.managementOwnerType === 'school' ? t.spaceSchool : 'Autonome'})
              </option>
            ))}
          </select>
          {activeProfile?.managementOwnerType === 'school' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
              <Lock size={13} />
              {t.readOnlyOfficialBadge}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeProfile?.managementOwnerType === 'family' && !activeProfile.studentAccountUid && (
            <button
              type="button"
              onClick={handleInviteChild}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <KeyRound size={14} />
              {t.inviteChildBtn}
            </button>
          )}
          <button
            type="button"
            onClick={() => { setShowClaimSchool((v) => !v); setShowAddChild(false); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
          >
            <Ticket size={14} />
            {t.claimNewChildInviteBtn}
          </button>
          <button
            type="button"
            onClick={() => { setShowAddChild((v) => !v); setShowClaimSchool(false); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
          >
            <Plus size={14} />
            {t.addChildBtn}
          </button>
        </div>
      </div>

      {generatedChildCode && (
        <div className="flex items-center justify-between bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2 text-xs">
          <span>{t.generatedCodeNotice}</span>
          <div className="flex items-center gap-2">
            <code className="font-mono font-bold text-blue-600 dark:text-blue-400">
              {generatedChildCode}
            </code>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(generatedChildCode);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
            </button>
          </div>
        </div>
      )}

      {showAddChild && (
        <form onSubmit={handleAddChild} className="pt-3 border-t border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            placeholder={t.childFirstNameLabel}
            value={childFirst}
            onChange={(e) => setChildFirst(e.target.value)}
            required
            className="flex-1 p-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm"
          />
          <input
            type="text"
            placeholder={t.childLastNameLabel}
            value={childLast}
            onChange={(e) => setChildLast(e.target.value)}
            required
            className="flex-1 p-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold"
          >
            {t.add}
          </button>
        </form>
      )}

      {showClaimSchool && (
        <form onSubmit={handleClaimSchoolParent} className="pt-3 border-t border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            placeholder={t.inviteCodePlaceholder}
            value={schoolCode}
            onChange={(e) => setSchoolCode(e.target.value)}
            required
            className="flex-1 p-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm font-mono uppercase"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold"
          >
            {t.claimInviteButton}
          </button>
        </form>
      )}

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
};

export default ParentWorkspaceBar;
