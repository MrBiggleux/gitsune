import { useEffect, useState } from 'react';
import { useIdentityDraft } from '../../hooks/useIdentityDraft';
import { useT } from '../../i18n';
import type { Identity } from '../../lib/types';
import { isComplete, useIdentity, validEmail } from '../../store/identity';
import { Field } from '../ui';

/** Champs nom et adresse d'une identité Git. */
export function IdentityFields({
  value,
  onChange,
  autoFocus,
}: {
  value: Identity;
  onChange: (identity: Identity) => void;
  autoFocus?: boolean;
}) {
  const t = useT();
  const emailOk = validEmail(value.email);
  return (
    <div className="identity-fields">
      <Field label={t('identity.name')}>
        <input
          className="input"
          autoFocus={autoFocus}
          value={value.name ?? ''}
          placeholder={t('identity.namePlaceholder')}
          spellCheck={false}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </Field>
      <Field
        label={t('identity.email')}
        help={emailOk ? t('identity.emailHint') : t('identity.invalidEmail')}
      >
        <input
          className={`input${emailOk ? '' : ' invalid'}`}
          type="email"
          value={value.email ?? ''}
          placeholder={t('identity.emailPlaceholder')}
          spellCheck={false}
          onChange={(e) => onChange({ ...value, email: e.target.value })}
        />
      </Field>
    </div>
  );
}

/** Réglages, section Git : auteur global (`git config --global`). */
export function GlobalIdentitySettings() {
  const t = useT();
  const global = useIdentity((s) => s.global);
  const draft = useIdentityDraft(global);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void useIdentity.getState().loadGlobal();
  }, []);

  const save = async () => {
    setSaving(true);
    if (await useIdentity.getState().saveGlobal(draft.value)) draft.reset();
    setSaving(false);
  };

  return (
    <div className="setting column identity-setting">
      <div>
        <div>{t('identity.globalTitle')}</div>
        <div className="desc">{t('identity.globalDesc')}</div>
      </div>
      {global && !isComplete(global) && !draft.dirty && (
        <div className="identity-warning">{t('identity.missing')}</div>
      )}
      <IdentityFields value={draft.value} onChange={draft.setDraft} />
      <div className="identity-actions">
        <button
          type="button"
          className="btn primary small"
          disabled={!draft.dirty || !draft.valid || saving}
          onClick={() => void save()}
        >
          {t('identity.save')}
        </button>
      </div>
    </div>
  );
}
