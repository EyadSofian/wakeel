-- ADR-136: which side of the workspace a member may open. It narrows the role and never adds to it.
-- Everyone who is already a member keeps both sides.
alter table memberships
  add column access text not null default 'all' check (access in ('all', 'studio', 'desk')),
  -- Someone must always see the whole workspace.
  add constraint memberships_owner_access_check check (role <> 'owner' or access = 'all');

alter table invitations
  add column access text not null default 'all' check (access in ('all', 'studio', 'desk')),
  add constraint invitations_owner_access_check check (role <> 'owner' or access = 'all');
