-- Preserve immutable partnership negotiation audit records when accounts are removed.
-- Keep actor_id as a historical UUID without a foreign key; prevent request deletion.
alter table private.seller_partner_negotiation_events
  drop constraint if exists seller_partner_negotiation_events_actor_id_fkey;
alter table private.seller_partner_negotiation_events
  drop constraint if exists seller_partner_negotiation_events_request_id_fkey;
alter table private.seller_partner_negotiation_events
  add constraint seller_partner_negotiation_events_request_id_fkey
  foreign key (request_id)
  references private.seller_partner_requests(id)
  on delete restrict;

comment on table private.seller_partner_negotiation_events is
  'Journal immuable des propositions, contre-propositions et décisions. actor_id conserve un UUID historique sans FK et request_id interdit la suppression physique de la demande.';
