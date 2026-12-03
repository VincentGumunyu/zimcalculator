import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TrustedContactsCard } from '@/components/privateArea/TrustedContactsCard';
import type { TrustedContact } from '@/types';

const SAMPLE_CONTACTS: readonly TrustedContact[] = [
  {
    id: 'contact-1',
    schemaVersion: 1,
    displayName: 'Rudo',
    phoneNumber: '+263 77 123 4567',
    relationship: 'Sister',
    isPrimary: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'contact-2',
    schemaVersion: 1,
    displayName: 'Tariro',
    phoneNumber: '+44 7700 900123',
    relationship: 'Friend',
    isPrimary: false,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
];

describe('TrustedContactsCard', () => {
  it('shows loading and empty states honestly', () => {
    const { rerender } = render(
      <TrustedContactsCard
        contacts={[]}
        loading={true}
        persistent={true}
        onSave={vi.fn().mockResolvedValue(true)}
        onRemove={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByTestId('contact-loading')).toBeVisible();

    rerender(
      <TrustedContactsCard
        contacts={[]}
        loading={false}
        persistent={true}
        onSave={vi.fn().mockResolvedValue(true)}
        onRemove={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByTestId('contact-empty')).toBeVisible();
  });

  it('validates missing names, invalid phone numbers, and duplicate phone numbers before saving', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(
      <TrustedContactsCard
        contacts={SAMPLE_CONTACTS}
        persistent={true}
        onSave={onSave}
        onRemove={vi.fn().mockResolvedValue(true)}
      />,
    );

    fireEvent.click(screen.getByTestId('contact-add'));
    fireEvent.click(screen.getByTestId('contact-submit'));
    expect(screen.getByTestId('contact-error')).toHaveTextContent('Enter a name');

    fireEvent.change(screen.getByTestId('contact-name'), { target: { value: 'Chido' } });
    fireEvent.change(screen.getByTestId('contact-number'), { target: { value: '123' } });
    fireEvent.click(screen.getByTestId('contact-submit'));
    expect(screen.getByTestId('contact-error')).toHaveTextContent('Enter a valid phone number');

    // Duplicate formatted differently must be blocked with a clear message.
    fireEvent.change(screen.getByTestId('contact-number'), { target: { value: '+263771234567' } });
    fireEvent.click(screen.getByTestId('contact-submit'));
    expect(screen.getByTestId('contact-error')).toHaveTextContent(
      'This phone number is already saved for Rudo.',
    );
    expect(onSave).not.toHaveBeenCalled();

    // Valid unique number saves cleanly and shows feedback.
    fireEvent.change(screen.getByTestId('contact-number'), { target: { value: '+27 82 555 0199' } });
    fireEvent.change(screen.getByTestId('contact-relationship'), { target: { value: 'Neighbour' } });
    fireEvent.click(screen.getByTestId('contact-submit'));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        {
          displayName: 'Chido',
          phoneNumber: '+27 82 555 0199',
          relationship: 'Neighbour',
          isPrimary: false,
        },
        undefined,
      ),
    );
    expect(screen.getByTestId('contact-notice')).toHaveTextContent('Contact saved');
  });

  it('supports editing an existing contact, selecting for SOS, and confirmed deletion', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    const onRemove = vi.fn().mockResolvedValue(true);
    const onSelect = vi.fn();

    render(
      <TrustedContactsCard
        contacts={SAMPLE_CONTACTS}
        persistent={true}
        selectedContactId="contact-1"
        onSelect={onSelect}
        onSave={onSave}
        onRemove={onRemove}
      />,
    );

    expect(screen.getByTestId('contact-select-contact-1')).toHaveTextContent('Selected');
    fireEvent.click(screen.getByTestId('contact-select-contact-2'));
    expect(onSelect).toHaveBeenCalledWith(SAMPLE_CONTACTS[1]);

    // Edit existing contact without false duplicate error on its own phone number.
    fireEvent.click(screen.getByTestId('contact-edit-contact-1'));
    fireEvent.change(screen.getByTestId('contact-relationship'), { target: { value: 'Older sister' } });
    fireEvent.click(screen.getByTestId('contact-submit'));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        {
          displayName: 'Rudo',
          phoneNumber: '+263 77 123 4567',
          relationship: 'Older sister',
          isPrimary: true,
        },
        'contact-1',
      ),
    );
    expect(screen.getByTestId('contact-notice')).toHaveTextContent('Contact updated.');

    // Cancel delete keeps contact; confirm delete calls onRemove.
    fireEvent.click(screen.getByTestId('contact-remove-contact-2'));
    fireEvent.click(screen.getByTestId('contact-remove-cancel-contact-2'));
    expect(onRemove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('contact-remove-contact-2'));
    fireEvent.click(screen.getByTestId('contact-remove-confirm-contact-2'));
    await waitFor(() => expect(onRemove).toHaveBeenCalledWith('contact-2'));
    expect(screen.getByTestId('contact-notice')).toHaveTextContent('Contact removed');
  });

  it('reports delete failure honestly when storage refuses removal', async () => {
    render(
      <TrustedContactsCard
        contacts={SAMPLE_CONTACTS}
        persistent={true}
        onSave={vi.fn().mockResolvedValue(true)}
        onRemove={vi.fn().mockResolvedValue(false)}
      />,
    );

    fireEvent.click(screen.getByTestId('contact-remove-contact-1'));
    fireEvent.click(screen.getByTestId('contact-remove-confirm-contact-1'));

    await waitFor(() =>
      expect(screen.getByTestId('contact-error')).toHaveTextContent('could not remove that contact'),
    );
  });
});
