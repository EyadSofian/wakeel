-- ADR-120 §1a: allow customer-owned Google Sheets and Zoho CRM credentials.
-- The existing workspace policy and encryption stay in effect for every provider.
alter table integration_connections
  drop constraint integration_connections_provider_check,
  add constraint integration_connections_provider_check
    check (provider in ('odoo', 'google_sheets', 'zoho_crm'));
