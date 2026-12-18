import { useEffect, useState } from 'react';
import type { Role, StaffMember } from '@cafe-pos/shared';
import { api } from '../api.js';
import { ErrorMessage, InfoMessage, T, roleText } from '../i18n.js';
import { Field, Form, useAction } from './forms.js';

/** FR-02 and FR-04: the owner adds staff, and changes their name, role, PIN or turns them off. */
export function StaffScreen({ currentStaffId, onChanged }: { currentStaffId: string; onChanged: () => Promise<void> }) {
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const { error, run } = useAction();

  async function reload() {
    setStaff(await api<StaffMember[]>('GET', '/api/staff'));
  }

  useEffect(() => {
    run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saved() {
    setEditing(null);
    await reload();
    await onChanged();
  }

  return (
    <section className="staff-page">
      <div className="staff-head">
        <h1>
          <T k="staff" />
        </h1>
        {editing !== 'new' && (
          <button className="btn btn-main" onClick={() => setEditing('new')}>
            <T k="addStaff" />
          </button>
        )}
      </div>
      <ErrorMessage error={error} />
      {editing === 'new' && <StaffForm onSaved={saved} onCancel={() => setEditing(null)} />}

      <ul className="staff-list">
        {staff?.map((person) =>
          editing === person.id ? (
            <li key={person.id}>
              <StaffForm person={person} onSaved={saved} onCancel={() => setEditing(null)} />
            </li>
          ) : (
            <li key={person.id} className="staff-row" data-testid="staff-row">
              <span className="person-name">
                {person.name}
                {person.id === currentStaffId && ' ★'}
              </span>
              <T k={roleText(person.role)} />
              <span className={person.active ? 'state state-on' : 'state state-off'}>
                <span aria-hidden="true">{person.active ? '●' : '○'}</span> <T k={person.active ? 'active' : 'inactive'} inline />
              </span>
              <button className="btn btn-plain" onClick={() => setEditing(person.id)} aria-label={`Edit ${person.name}`}>
                <T k="edit" />
              </button>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

function StaffForm({ person, onSaved, onCancel }: { person?: StaffMember; onSaved: () => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(person?.name ?? '');
  const [role, setRole] = useState<Role>(person?.role ?? 'cashier');
  const [pin, setPin] = useState('');
  const { busy, error, run } = useAction();
  const [done, setDone] = useState(false);

  function save(extra: { active?: boolean } = {}) {
    run(async () => {
      if (person) {
        await api('PATCH', `/api/staff/${person.id}`, { name, role, ...(pin ? { pin } : {}), ...extra });
      } else {
        await api('POST', '/api/staff', { name, role, pin });
      }
      setDone(true);
      await onSaved();
    });
  }

  return (
    <div className="staff-form">
      <Form onSubmit={() => save()}>
        <Field label="name" required value={name} onChange={(e) => setName(e.target.value)} />
        <fieldset className="choice">
          <legend>
            <T k="role" />
          </legend>
          {(['cashier', 'owner'] as const).map((r) => (
            <button type="button" key={r} className="btn btn-choice" aria-pressed={role === r} onClick={() => setRole(r)}>
              <span aria-hidden="true">{role === r ? '●' : '○'}</span> <T k={roleText(r)} inline />
            </button>
          ))}
        </fieldset>
        <Field
          label={person ? 'newPin' : 'pin'}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{4,6}"
          required={!person}
          value={pin}
          onChange={(e) => setPin(e.target.value)}
        />
        <ErrorMessage error={error} />
        {done && !error && <InfoMessage k="saved" />}
        <div className="form-actions">
          <button className="btn btn-main" disabled={busy}>
            <T k="save" />
          </button>
          <button type="button" className="btn btn-plain" onClick={onCancel}>
            <T k="cancel" />
          </button>
          {person && (
            <button type="button" className="btn btn-plain" disabled={busy} onClick={() => save({ active: !person.active })}>
              <T k={person.active ? 'turnOff' : 'turnOn'} />
            </button>
          )}
        </div>
      </Form>
    </div>
  );
}
