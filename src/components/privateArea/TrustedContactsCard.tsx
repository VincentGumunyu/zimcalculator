'use client';

import { useState, type FormEvent } from 'react';
import { Button, linkButtonClasses } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { findDuplicateContact } from '@/features/emergency/contacts';
import { buildTelLink } from '@/features/emergency/message';
import {
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NUMBER_MAX_LENGTH,
  CONTACT_RELATIONSHIP_MAX_LENGTH,
  isDialableNumber,
  type TrustedContactInput,
} from '@/features/emergency/types';
import type { TrustedContact } from '@/types';

/**
 * The people to reach first.
 *
 * Names and numbers are vault records like any others, so they are sealed while
 * the vault is closed. The card says so, because a user deciding whether to save
 * a sister's number deserves to know who can read it afterwards.
 *
 * A number is stored as the user writes it and dialled as digits: the app does
 * not assume every contact shares one country code.
 */

const EMPTY_DRAFT: TrustedContactInput = {
  displayName: '',
  phoneNumber: '',
  relationship: '',
  isPrimary: false,
};

export interface TrustedContactsCardProps {
  readonly contacts: readonly TrustedContact[];
  readonly loading?: boolean;
  readonly persistent: boolean;
  /** Currently selected SOS recipient id, or `null` when none is selected. */
  readonly selectedContactId?: string | null;
  readonly onSelect?: (contact: TrustedContact) => void;
  readonly onSave: (input: TrustedContactInput, id?: string) => Promise<boolean>;
  readonly onRemove: (id: string) => Promise<boolean>;
}

export function TrustedContactsCard({
  contacts,
  loading = false,
  persistent,
  selectedContactId = null,
  onSelect,
  onSave,
  onRemove,
}: TrustedContactsCardProps) {
  const [draft, setDraft] = useState<TrustedContactInput>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  function openAdd(): void {
    setDraft(EMPTY_DRAFT);
    setEditingId(null);
    setError(null);
    setNotice(null);
    setFormOpen(true);
  }

  function openEdit(contact: TrustedContact): void {
    setDraft({
      displayName: contact.displayName,
      phoneNumber: contact.phoneNumber,
      relationship: contact.relationship,
      isPrimary: contact.isPrimary,
    });
    setEditingId(contact.id);
    setError(null);
    setNotice(null);
    setFormOpen(true);
  }

  function closeForm(): void {
    setDraft(EMPTY_DRAFT);
    setEditingId(null);
    setError(null);
    setFormOpen(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }

    const candidate: TrustedContactInput = {
      displayName: draft.displayName.trim(),
      phoneNumber: draft.phoneNumber.trim(),
      relationship: draft.relationship.trim(),
      isPrimary: draft.isPrimary,
    };

    if (candidate.displayName.length === 0) {
      setError('Enter a name for this contact.');
      return;
    }
    if (!isDialableNumber(candidate.phoneNumber)) {
      setError('Enter a valid phone number — 7 to 15 digits, with optional country code.');
      return;
    }
    const duplicate = findDuplicateContact(contacts, candidate.phoneNumber, editingId ?? undefined);
    if (duplicate !== null) {
      setError(`This phone number is already saved for ${duplicate.displayName}.`);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    const saved = await onSave(candidate, editingId ?? undefined);
    setBusy(false);

    if (!saved) {
      setError('This device refused to save this contact, so nothing was changed.');
      return;
    }
    setNotice(editingId === null ? 'Contact saved in your encrypted vault.' : 'Contact updated.');
    closeForm();
  }

  async function confirmRemove(id: string): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    const removed = await onRemove(id);
    setBusy(false);
    setRemovingId(null);
    if (!removed) {
      setError('This device could not remove that contact, so it is still saved.');
      return;
    }
    setNotice('Contact removed from your vault.');
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <CardHeading>Trusted contacts</CardHeading>
        <Button variant="secondary" size="sm" onClick={openAdd} data-testid="contact-add">
          Add contact
        </Button>
      </div>
      <p className="pt-2 text-xs text-app-secondary">
        Saved inside your encrypted vault on this device. Contacts are unreadable while the vault is
        locked.
      </p>
      {persistent ? null : (
        <p role="alert" className="pt-2 text-sm text-app-danger">
          This browser is refusing to save anything, so a contact added now would be lost when you
          close the app.
        </p>
      )}

      {loading ? (
        <p className="pt-3 text-sm text-app-secondary" data-testid="contact-loading">
          Loading saved contacts…
        </p>
      ) : contacts.length === 0 ? (
        <p className="pt-3 text-sm text-app-secondary" data-testid="contact-empty">
          No trusted contacts saved yet. Add someone you trust to select them quickly in an
          emergency.
        </p>
      ) : (
        <ul className="flex flex-col gap-3 pt-3" data-testid="contact-list">
          {contacts.map((contact) => {
            const isSelected = selectedContactId === contact.id;
            return (
              <li
                key={contact.id}
                data-testid={`contact-${contact.id}`}
                className={
                  isSelected
                    ? 'flex flex-col gap-2 rounded-2xl border-2 border-app-primary bg-app-primary-soft p-3'
                    : 'flex flex-col gap-2 rounded-2xl border border-app-border bg-app-surface-muted p-3'
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-app-text">{contact.displayName}</span>
                  {contact.isPrimary ? (
                    <span className="rounded-full bg-app-accent-soft px-2 py-0.5 text-xs font-medium text-app-accent-strong">
                      Primary
                    </span>
                  ) : null}
                  {isSelected ? (
                    <span className="rounded-full bg-app-primary px-2 py-0.5 text-xs font-medium text-app-primary-on">
                      Selected for SOS
                    </span>
                  ) : null}
                </div>
                {contact.relationship.length === 0 ? null : (
                  <span className="text-xs text-app-secondary">{contact.relationship}</span>
                )}
                <span className="text-sm tabular-nums text-app-text">{contact.phoneNumber}</span>
                <div className="flex flex-wrap gap-2">
                  {onSelect === undefined ? null : (
                    <Button
                      variant={isSelected ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => onSelect(contact)}
                      data-testid={`contact-select-${contact.id}`}
                    >
                      {isSelected ? 'Selected' : 'Use for SOS'}
                    </Button>
                  )}
                  <a
                    className={linkButtonClasses}
                    href={buildTelLink(contact.phoneNumber)}
                    aria-label={`Call ${contact.displayName} on ${contact.phoneNumber}`}
                    data-testid={`contact-call-${contact.id}`}
                  >
                    Call
                  </a>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openEdit(contact)}
                    data-testid={`contact-edit-${contact.id}`}
                  >
                    Edit
                  </Button>
                  {removingId === contact.id ? (
                    <>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busy}
                        onClick={() => void confirmRemove(contact.id)}
                        data-testid={`contact-remove-confirm-${contact.id}`}
                      >
                        Confirm delete
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => setRemovingId(null)}
                        data-testid={`contact-remove-cancel-${contact.id}`}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRemovingId(contact.id)}
                      data-testid={`contact-remove-${contact.id}`}
                    >
                      Delete
                    </Button>
                  )}
                </div>
                {removingId === contact.id ? (
                  <p className="text-xs text-app-danger">
                    Remove {contact.displayName} from your encrypted vault? This cannot be undone.
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {formOpen ? (
        <form
          className="mt-3 flex flex-col gap-3 border-t border-app-border pt-3"
          onSubmit={submit}
          data-testid="contact-form"
        >
          <p className="text-sm font-semibold text-app-text">
            {editingId === null ? 'Add trusted contact' : 'Edit trusted contact'}
          </p>
          <ContactField
            id="contact-name"
            label="Name"
            maxLength={CONTACT_NAME_MAX_LENGTH}
            value={draft.displayName}
            onChange={(value) => setDraft({ ...draft, displayName: value })}
          />
          <ContactField
            id="contact-number"
            label="Phone number"
            maxLength={CONTACT_NUMBER_MAX_LENGTH}
            inputMode="tel"
            value={draft.phoneNumber}
            onChange={(value) => setDraft({ ...draft, phoneNumber: value })}
          />
          <ContactField
            id="contact-relationship"
            label="Relationship (optional)"
            maxLength={CONTACT_RELATIONSHIP_MAX_LENGTH}
            value={draft.relationship}
            onChange={(value) => setDraft({ ...draft, relationship: value })}
          />
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-app-text">
            <input
              type="checkbox"
              checked={draft.isPrimary}
              onChange={(event) => setDraft({ ...draft, isPrimary: event.target.checked })}
              data-testid="contact-primary"
              className="h-4 w-4 accent-app-primary"
            />
            Set as primary contact
          </label>
          <p className="text-xs text-app-secondary">
            Enter a local or international number (7 to 15 digits, with optional leading +).
          </p>

          {error === null ? null : (
            <p role="alert" data-testid="contact-error" className="text-sm text-app-danger">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy} data-testid="contact-submit">
              {busy ? 'Saving…' : editingId === null ? 'Save contact' : 'Save changes'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={closeForm}
              data-testid="contact-cancel"
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {!formOpen && error !== null ? (
        <p role="alert" data-testid="contact-error" className="pt-2 text-sm text-app-danger">
          {error}
        </p>
      ) : null}

      <p role="status" className="min-h-5 pt-2 text-sm text-app-secondary" data-testid="contact-notice">
        {notice ?? ''}
      </p>
    </Card>
  );
}

function ContactField({
  id,
  label,
  value,
  maxLength,
  inputMode,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly maxLength: number;
  readonly inputMode?: 'tel';
  readonly onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span className="text-xs font-medium text-app-secondary">{label}</span>
      <input
        id={id}
        data-testid={id}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, maxLength))}
        className="min-h-11 rounded-2xl border border-app-border bg-app-surface-muted px-3 text-base text-app-text"
      />
    </label>
  );
}
