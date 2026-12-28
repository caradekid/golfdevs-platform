import { jsonb, index, boolean, check, date, foreignKey, integer, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { DurationPrice, GroupPrice } from '../lib/pricing';
import type { Action } from '../lib/history';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

// Global accounts (Better Auth): they belong to no venue
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  locale: text('locale'), // language for emails and pages; null until the person has used the site
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const passkey = pgTable('passkey', {
  id: text('id').primaryKey(),
  name: text('name'), // the device it was made on
  publicKey: text('public_key').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  credentialID: text('credential_id').notNull().unique(),
  counter: integer('counter').notNull(),
  deviceType: text('device_type').notNull(),
  backedUp: boolean('backed_up').notNull(),
  transports: text('transports'),
  createdAt: createdAt(),
  aaguid: text('aaguid'),
}, (t) => [index('passkey_user_idx').on(t.userId)]);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// OAuth: apps connected over MCP. Better Auth sets the names.
const id = () => text('id').primaryKey();
const when = (name: string) => timestamp(name, { withTimezone: true });
const list = (name: string) => text(name).array();

export const jwks = pgTable('jwks', {
  id: id(), publicKey: text('public_key').notNull(), privateKey: text('private_key').notNull(),
  createdAt: when('created_at').notNull(), expiresAt: when('expires_at'), alg: text('alg'), crv: text('crv'),
});

export const oauthClient = pgTable('oauth_client', {
  id: id(), clientId: text('client_id').notNull().unique(), clientSecret: text('client_secret'), clientDiscoveryId: text('client_discovery_id'),
  disabled: boolean('disabled'), skipConsent: boolean('skip_consent'), enableEndSession: boolean('enable_end_session'), subjectType: text('subject_type'),
  scopes: list('scopes'), clientCredentialsScopes: list('client_credentials_scopes'),
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }), createdAt: when('created_at'), updatedAt: when('updated_at'),
  name: text('name'), uri: text('uri'), icon: text('icon'), contacts: list('contacts'), tos: text('tos'), policy: text('policy'),
  softwareId: text('software_id'), softwareVersion: text('software_version'), softwareStatement: text('software_statement'),
  redirectUris: list('redirect_uris').notNull(), postLogoutRedirectUris: list('post_logout_redirect_uris'),
  backchannelLogoutUri: text('backchannel_logout_uri'), backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
  tokenEndpointAuthMethod: text('token_endpoint_auth_method'), applicationType: text('application_type'), jwks: text('jwks'), jwksUri: text('jwks_uri'),
  grantTypes: list('grant_types'), responseTypes: list('response_types'), requirePKCE: boolean('require_pkce'),
  dpopBoundAccessTokens: boolean('dpop_bound_access_tokens'), referenceId: text('reference_id'), metadata: jsonb('metadata'),
});

export const oauthResource = pgTable('oauth_resource', {
  id: id(), identifier: text('identifier').notNull().unique(), name: text('name').notNull(),
  accessTokenTtl: integer('access_token_ttl'), refreshTokenTtl: integer('refresh_token_ttl'), signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'), allowedScopes: list('allowed_scopes'), customClaims: jsonb('custom_claims'),
  dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required'), disabled: boolean('disabled'),
  createdAt: when('created_at'), updatedAt: when('updated_at'), policyVersion: integer('policy_version'), metadata: jsonb('metadata'),
});

export const oauthClientResource = pgTable('oauth_client_resource', {
  id: id(),
  clientId: text('client_id').notNull().references(() => oauthClient.clientId, { onDelete: 'cascade' }),
  resourceId: text('resource_id').notNull().references(() => oauthResource.identifier, { onDelete: 'cascade' }),
  metadata: jsonb('metadata'), createdAt: when('created_at'),
});

const grantColumns = () => ({
  clientId: text('client_id').notNull().references(() => oauthClient.clientId, { onDelete: 'cascade' }),
  referenceId: text('reference_id'), resources: list('resources'), requestedUserInfoClaims: list('requested_user_info_claims'),
  scopes: list('scopes').notNull(), createdAt: when('created_at').notNull(),
});

export const oauthRefreshToken = pgTable('oauth_refresh_token', {
  id: id(), token: text('token').notNull().unique(), ...grantColumns(),
  sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  authorizationCodeId: text('authorization_code_id'), expiresAt: when('expires_at').notNull(), revoked: when('revoked'),
  rotatedAt: when('rotated_at'), rotationReplayResponse: text('rotation_replay_response'), rotationReplayExpiresAt: when('rotation_replay_expires_at'),
  authTime: when('auth_time'), confirmation: jsonb('confirmation'),
});

export const oauthAccessToken = pgTable('oauth_access_token', {
  id: id(), token: text('token').notNull().unique(), ...grantColumns(),
  sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
  authorizationCodeId: text('authorization_code_id'), refreshId: text('refresh_id').references(() => oauthRefreshToken.id, { onDelete: 'cascade' }),
  expiresAt: when('expires_at').notNull(), revoked: when('revoked'), confirmation: jsonb('confirmation'),
});

export const oauthConsent = pgTable('oauth_consent', {
  id: id(), ...grantColumns(), userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }), updatedAt: when('updated_at').notNull(),
});

export const oauthClientAssertion = pgTable('oauth_client_assertion', { id: id(), expiresAt: when('expires_at').notNull() });

// Recent attempts, to curb abuse. Only a hash of the key is stored.
export const attempt = pgTable('attempt', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull(),
}, (t) => [index('attempt_key').on(t.key, t.at)]);

// Per-venue data: every table has venue_id and RLS
export const venue = pgTable('venue', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull(),
  slotMinutes: smallint('slot_minutes').notNull(),
  maxAdvanceDays: smallint('max_advance_days').notNull().default(14),
  maxActiveBookings: smallint('max_active_bookings').notNull().default(3),
  cancelNoticeHours: smallint('cancel_notice_hours').notNull().default(24),
  address: text('address'),
  // Who runs the venue, shown to players at /v/<slug>/legal
  legalName: text('legal_name'),
  taxId: text('tax_id'),
  legalAddress: text('legal_address'),
  contactEmail: text('contact_email'),
  // The venue's own Stripe account, where its card payments go once Stripe has accepted it
  stripeAccount: text('stripe_account'),
  stripeReady: boolean('stripe_ready').notNull().default(false),
  // Players book without a card and pay when they arrive; nothing is sold online
  payAtVenue: boolean('pay_at_venue').notNull().default(false),
  // Whether the team can connect an AI assistant to this venue. Off until its owner turns it on
  assistant: boolean('assistant').notNull().default(false),
}, (t) => [check('venue_slot', sql`${t.slotMinutes} in (15, 30, 60)`)]);

const venueId = () => uuid('venue_id').notNull().references(() => venue.id, { onDelete: 'cascade' });

/** The venue's logo, shown round next to its name: a small square JPEG in base64. */
export const venueLogo = pgTable('venue_logo', {
  venueId: venueId().primaryKey(),
  data: text('data').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** The picture on a venue's page: a JPEG, already resized by the browser, in base64. */
export const venuePhoto = pgTable('venue_photo', {
  venueId: venueId().primaryKey(),
  data: text('data').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venueMember = pgTable('venue_member', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['owner', 'staff', 'player'] }).notNull(),
}, (t) => [
  unique().on(t.venueId, t.userId),
  check('venue_member_role', sql`${t.role} in ('owner', 'staff', 'player')`),
]);

export const resource = pgTable('resource', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['private', 'shared_seat'] }).notNull(),
  capacity: smallint('capacity').notNull(),
  priceMode: text('price_mode', { enum: ['per_resource', 'per_player'] }).notNull().default('per_resource'),
  sortOrder: smallint('sort_order').notNull(),
  active: boolean('active').notNull().default(true),
}, (t) => [
  unique('resource_venue_id_id').on(t.venueId, t.id),
  check('resource_capacity', sql`${t.capacity} > 0`),
  check('resource_price_mode', sql`${t.priceMode} in ('per_resource', 'per_player')`),
]);

export const openingHours = pgTable('opening_hours', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  weekday: smallint('weekday').notNull(), // 0 = Sunday
  opensMin: smallint('opens_min').notNull(),
  closesMin: smallint('closes_min').notNull(),
}, (t) => [
  unique().on(t.venueId, t.weekday),
  check('opening_hours_range', sql`${t.weekday} between 0 and 6 and ${t.opensMin} >= 0 and ${t.closesMin} <= 1440 and ${t.opensMin} < ${t.closesMin}`),
]);

export const priceRule = pgTable('price_rule', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  resourceId: uuid('resource_id').notNull(),
  weekdays: smallint('weekdays').array(), // null = every day
  fromMin: smallint('from_min').notNull(),
  toMin: smallint('to_min').notNull(),
  centsPerSlot: integer('cents_per_slot'), // fixed price; null if the band uses tables
  durations: jsonb('durations').$type<DurationPrice[]>(),
  groups: jsonb('group_prices').$type<GroupPrice[]>(), // per person per hour
}, (t) => [
  // The rule and its simulator must belong to the same venue
  foreignKey({ columns: [t.venueId, t.resourceId], foreignColumns: [resource.venueId, resource.id] }).onDelete('cascade'),
  check('price_rule_range', sql`${t.fromMin} < ${t.toMin} and ${t.centsPerSlot} >= 0`),
  check('price_rule_kind', sql`(${t.centsPerSlot} is null) = (${t.durations} is not null or ${t.groups} is not null)`),
]);

export const closure = pgTable('closure', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  day: date('day').notNull(),
  reason: text('reason').notNull(),
}, (t) => [unique().on(t.venueId, t.day)]);

// Overlaps are prevented by an exclusion constraint (drizzle/0003_reservas_rls.sql)
// Event or league: one date, or the same time several weeks running
export const event = pgTable('event', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  priceCents: integer('price_cents').notNull(), // per sign-up, covering all dates
  capacity: smallint('capacity').notNull(), // sign-ups (pairs, if they come in twos)
  perSignup: smallint('per_signup').notNull().default(1),
  membersOnly: boolean('members_only').notNull().default(false),
  location: text('location'), // if held away from the venue
  instructor: text('instructor'), // with an instructor, it is a lesson
  startDay: date('start_day').notNull(),
  startMin: smallint('start_min').notNull(),
  endMin: smallint('end_min').notNull(),
  weeks: smallint('weeks').notNull().default(1),
  resourceIds: uuid('resource_ids').array(), // simulators it takes up
  status: text('status', { enum: ['active', 'cancelled'] }).notNull().default('active'),
}, (t) => [
  unique('event_venue_id_id').on(t.venueId, t.id),
  check('event_values', sql`${t.priceCents} >= 0 and ${t.capacity} > 0 and ${t.perSignup} in (1, 2) and ${t.startMin} < ${t.endMin} and ${t.weeks} > 0 and ${t.status} in ('active', 'cancelled')`),
]);

export const eventSignup = pgTable('event_signup', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  eventId: uuid('event_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id),
  partnerName: text('partner_name'),
  status: text('status', { enum: ['pending', 'confirmed', 'cancelled'] }).notNull(),
  holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  unique('event_signup_venue_id_id').on(t.venueId, t.id),
  uniqueIndex('event_signup_one').on(t.eventId, t.userId).where(sql`${t.status} <> 'cancelled'`),
  foreignKey({ columns: [t.venueId, t.eventId], foreignColumns: [event.venueId, event.id] }),
]);

export const booking = pgTable('booking', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  resourceId: uuid('resource_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  players: smallint('players').notNull(),
  priceCents: integer('price_cents').notNull(), // after discount
  discountCents: integer('discount_cents').notNull().default(0),
  discountCodeId: uuid('discount_code_id'),
  membershipId: uuid('membership_id'), // if member benefits applied
  includedMinutes: integer('included_minutes').notNull().default(0), // used from the allowance of the month played
  seriesId: uuid('series_id'), // group or weekly bookings created together
  eventId: uuid('event_id'), // slot taken by an event: not a player's booking
  // pending = slot held during payment; expires only at holdExpiresAt
  status: text('status', { enum: ['pending', 'confirmed', 'cancelled'] }).notNull().default('confirmed'),
  holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
  createdAt: createdAt(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  noShow: boolean('no_show').notNull().default(false), // the team says they did not turn up
  remindedAt: timestamp('reminded_at', { withTimezone: true }), // the email the day before has gone out
}, (t) => [
  foreignKey({ columns: [t.venueId, t.resourceId], foreignColumns: [resource.venueId, resource.id] }),
  unique('booking_venue_id_id').on(t.venueId, t.id),
  foreignKey({ columns: [t.venueId, t.eventId], foreignColumns: [event.venueId, event.id] }),
  check('booking_range', sql`${t.startsAt} < ${t.endsAt}`),
  check('booking_values', sql`${t.players} > 0 and ${t.priceCents} >= 0 and ${t.status} in ('pending', 'confirmed', 'cancelled')`),
]);

// Players who want to hear if a full time frees up
export const waiting = pgTable('waiting', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [unique('waiting_once').on(t.venueId, t.userId, t.startsAt)]);

// What the team has written down about a player: a note and a mobile. Personal data: forget_user and the download include it
export const clientNote = pgTable('client_note', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  note: text('note').notNull(),
  phone: text('phone'), // mobile with country code, written by the team
}, (t) => [unique('client_note_once').on(t.venueId, t.userId)]);

// Tools a venue has connected (src/integrations). The key is stored encrypted
export const integrationLink = pgTable('integration_link', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  provider: text('provider').notNull(),
  secret: text('secret').notNull(),
  vatPercent: smallint('vat_percent').notNull(),
  connectedAt: timestamp('connected_at', { withTimezone: true }).notNull(),
}, (t) => [unique('integration_link_once').on(t.venueId, t.provider)]);

// What was sent to each tool, so that a sale never goes twice
export const integrationSale = pgTable('integration_sale', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  provider: text('provider').notNull(),
  paymentId: uuid('payment_id').notNull().references(() => payment.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['sending', 'sent', 'failed'] }).notNull(),
  reason: text('reason', { enum: ['key', 'refused', 'limit', 'no_answer'] }),
  sentCents: integer('sent_cents').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull(),
}, (t) => [unique('integration_sale_once').on(t.venueId, t.provider, t.paymentId)]);

// Where Stripe keeps a player's cards: one customer in the account that charges. No card data here
export const stripeCustomer = pgTable('stripe_customer', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  account: text('account'), // the venue's Stripe account; null is the platform's
  customer: text('customer').notNull(),
}, (t) => [unique('stripe_customer_once').on(t.venueId, t.userId)]);

// Stripe customers of deleted accounts that Stripe could not forget yet: no link to the person, only what to delete
export const stripeLeftover = pgTable('stripe_leftover', {
  customer: text('customer').primaryKey(),
  account: text('account'),
  createdAt: createdAt(),
});

// A change an assistant has asked for. Nothing happens until someone on the team approves it; after a day it lapses.
// It may name a customer: forget_user deletes it
export const proposal = pgTable('proposal', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  app: text('app').notNull(),
  change: text('change').notNull(),
  args: jsonb('args').$type<Record<string, unknown>>().notNull(),
  details: jsonb('details').$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
});

// Extras that can be added to a booking at payment (clubs, balls…). No stock tracking
export const addon = pgTable('addon', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(),
  active: boolean('active').notNull().default(true),
}, (t) => [unique('addon_venue_id_id').on(t.venueId, t.id), check('addon_price', sql`${t.priceCents} > 0`)]);

// What was added to a booking, with the name and price at purchase time
export const bookingItem = pgTable('booking_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  bookingId: uuid('booking_id').notNull(),
  addonId: uuid('addon_id').notNull(),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(),
}, (t) => [
  unique('booking_item_venue_id_id').on(t.venueId, t.id),
  foreignKey({ columns: [t.venueId, t.bookingId], foreignColumns: [booking.venueId, booking.id] }).onDelete('cascade'),
  foreignKey({ columns: [t.venueId, t.addonId], foreignColumns: [addon.venueId, addon.id] }),
]);

// Packs the venue puts on sale
export const creditPack = pgTable('credit_pack', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(),
  creditCents: integer('credit_cents').notNull(),
  validDays: smallint('valid_days').notNull(),
  resourceIds: uuid('resource_ids').array(), // null = all simulators
  active: boolean('active').notNull().default(true),
}, () => []);

// A player's credit: a bought pack or a gift card. The balance is the sum of its entries
export const credit = pgTable('credit', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  kind: text('kind', { enum: ['pack', 'gift'] }).notNull(),
  name: text('name').notNull(),
  buyerId: text('buyer_id').notNull().references(() => user.id),
  ownerId: text('owner_id').references(() => user.id), // a gift card has no owner until redeemed
  code: text('code'),
  valueCents: integer('value_cents').notNull(),
  resourceIds: uuid('resource_ids').array(),
  validDays: smallint('valid_days').notNull(),
  activatedAt: timestamp('activated_at', { withTimezone: true }), // when paid
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [unique().on(t.venueId, t.code), unique('credit_venue_id_id').on(t.venueId, t.id)]);

// Ledger: append only, never changed or deleted
export const creditEntry = pgTable('credit_entry', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  creditId: uuid('credit_id').notNull(),
  bookingId: uuid('booking_id'),
  deltaCents: integer('delta_cents').notNull(),
  at: createdAt(),
}, (t) => [
  foreignKey({ columns: [t.venueId, t.creditId], foreignColumns: [credit.venueId, credit.id] }).onDelete('cascade'),
]);

export const discountCode = pgTable('discount_code', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  code: text('code').notNull(),
  percent: smallint('percent'),
  amountCents: integer('amount_cents'),
  expiresOn: date('expires_on'), // last day it is valid
  maxUses: integer('max_uses'),
  active: boolean('active').notNull().default(true),
}, (t) => [
  unique().on(t.venueId, t.code),
  check('discount_code_value', sql`num_nonnulls(${t.percent}, ${t.amountCents}) = 1 and coalesce(${t.percent}, 1) between 1 and 100 and coalesce(${t.amountCents}, 1) > 0`),
]);

export const membershipPlan = pgTable('membership_plan', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(), // per month
  includedMinutes: integer('included_minutes').notNull().default(0),
  resourceIds: uuid('resource_ids').array(), // where included hours apply; null = all
  discountPercent: smallint('discount_percent').notNull().default(0),
  guestCentsPerHour: integer('guest_cents_per_hour').notNull().default(0),
  // Time band in which benefits apply (null = always)
  weekdays: smallint('weekdays').array(),
  fromMin: smallint('from_min').notNull().default(0),
  toMin: smallint('to_min').notNull().default(1440),
  visibility: text('visibility', { enum: ['public', 'link', 'staff'] }).notNull().default('public'),
  active: boolean('active').notNull().default(true),
}, (t) => [
  unique('membership_plan_venue_id_id').on(t.venueId, t.id),
  check('membership_plan_values', sql`${t.priceCents} > 0 and ${t.includedMinutes} >= 0 and ${t.discountPercent} between 0 and 100 and ${t.guestCentsPerHour} >= 0 and ${t.fromMin} < ${t.toMin} and ${t.visibility} in ('public', 'link', 'staff')`),
]);

export const membership = pgTable('membership', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  userId: text('user_id').notNull().references(() => user.id),
  planId: uuid('plan_id').notNull(),
  method: text('method', { enum: ['online', 'venue'] }).notNull(),
  status: text('status', { enum: ['pending', 'active'] }).notNull().default('pending'),
  startedAt: timestamp('started_at', { withTimezone: true }), // each month counts from here
  endsAt: timestamp('ends_at', { withTimezone: true }), // once cancellation is requested: end of the last paid month
  stripeSubscription: text('stripe_subscription'), // Stripe charges the card every month
  stripeAccount: text('stripe_account'), // where that subscription lives
}, (t) => [
  unique('membership_venue_id_id').on(t.venueId, t.id),
  foreignKey({ columns: [t.venueId, t.planId], foreignColumns: [membershipPlan.venueId, membershipPlan.id] }),
]);

// One charge per booking, credit purchase or membership fee; if the booking moves, the charge goes with it
export const payment = pgTable('payment', {
  id: uuid('id').primaryKey().defaultRandom(), // also the secret in the payment link
  venueId: venueId(),
  bookingId: uuid('booking_id'),
  creditId: uuid('credit_id'),
  membershipId: uuid('membership_id'),
  signupId: uuid('signup_id'),
  itemId: uuid('item_id'), // an extra sold at the desk, apart from the booking's charge
  periodStart: timestamp('period_start', { withTimezone: true }),
  method: text('method', { enum: ['online', 'venue'] }).notNull(),
  tender: text('tender', { enum: ['cash', 'card'] }), // how it was taken at the desk; null = online or not noted
  status: text('status', { enum: ['pending', 'paid', 'refunded', 'void'] }).notNull(),
  amountCents: integer('amount_cents').notNull(),
  refundedCents: integer('refunded_cents').notNull().default(0),
  // With Stripe: the last payment page opened, the charge made and how much is already refunded there
  stripeAccount: text('stripe_account'), // the venue's account the page was opened in; null = the platform's
  stripeSession: text('stripe_session'),
  stripeIntent: text('stripe_intent'),
  stripeRefundedCents: integer('stripe_refunded_cents').notNull().default(0),
  createdAt: createdAt(),
  paidAt: timestamp('paid_at', { withTimezone: true }),
}, (t) => [
  unique().on(t.bookingId),
  unique().on(t.creditId),
  unique().on(t.signupId),
  unique().on(t.itemId),
  foreignKey({ columns: [t.venueId, t.itemId], foreignColumns: [bookingItem.venueId, bookingItem.id] }).onDelete('cascade'),
  foreignKey({ columns: [t.venueId, t.signupId], foreignColumns: [eventSignup.venueId, eventSignup.id] }).onDelete('cascade'),
  unique().on(t.membershipId, t.periodStart),
  foreignKey({ columns: [t.venueId, t.membershipId], foreignColumns: [membership.venueId, membership.id] }).onDelete('cascade'),
  foreignKey({ columns: [t.venueId, t.bookingId], foreignColumns: [booking.venueId, booking.id] }).onDelete('cascade'),
  foreignKey({ columns: [t.venueId, t.creditId], foreignColumns: [credit.venueId, credit.id] }).onDelete('cascade'),
  check('payment_target', sql`num_nonnulls(${t.bookingId}, ${t.creditId}, ${t.membershipId}, ${t.signupId}, ${t.itemId}) = 1`),
  check('payment_values', sql`${t.method} in ('online', 'venue') and ${t.status} in ('pending', 'paid', 'refunded', 'void') and ${t.amountCents} >= 0 and ${t.refundedCents} between 0 and ${t.amountCents}`),
]);

/**
 * Money ledger: every charge and refund, dated. A database trigger writes it
 * when `payment` changes, so no code path can skip it. The application only reads it.
 * Invoices, when they exist, will be issued from here.
 */
export const moneyEntry = pgTable('money_entry', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  paymentId: uuid('payment_id').notNull().references(() => payment.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['charge', 'refund'] }).notNull(),
  cents: integer('cents').notNull(), // always positive
  method: text('method', { enum: ['online', 'venue'] }).notNull(),
  at: timestamp('at', { withTimezone: true }).notNull(),
}, (t) => [check('money_entry_values', sql`${t.kind} in ('charge', 'refund') and ${t.cents} > 0`)]);

// History: the application can only append and read
export const auditLog = pgTable('audit_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  venueId: venueId(),
  actorId: text('actor_id').notNull().references(() => user.id),
  action: text('action').$type<Action>().notNull(),
  detail: text('detail').notNull(),
  at: createdAt(),
  // Which assistant made the change on the person's behalf, if any. Set by the database (see db/tenant.ts)
  via: text('via').default(sql`nullif(current_setting('app.via', true), '')`),
});
