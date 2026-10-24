import { Building2, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';

/**
 * The Users console header.
 *
 * Both actions are real writes: *New organization* opens the organization dialog
 * and *Invite user* opens the invite dialog (which creates `invited` rows).
 */
export function UsersHeader({ onNewOrganization, onInvite }: { onNewOrganization: () => void; onInvite: () => void }) {
  return (
    <PageHeader
      title="Users, Roles & Organizations"
      subtitle="Invite team members, organize them into organizations, and control what each role can access."
      actions={
        <>
          <Button variant="outline" onClick={onNewOrganization}>
            <Building2 size={14} />
            New organization
          </Button>
          <Button onClick={onInvite}>
            <UserPlus size={14} />
            Invite user
          </Button>
        </>
      }
    />
  );
}
