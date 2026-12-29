import * as migration_20260616_012027_initial_schema from './20260616_012027_initial_schema'
import * as migration_20260620_060710_site_settings_branding from './20260620_060710_site_settings_branding'
import * as migration_20260623_022209_media_sizes from './20260623_022209_media_sizes'
import * as migration_20260623_030913_library_media_size from './20260623_030913_library_media_size'
import * as migration_20260702_152108_filament_slots from './20260702_152108_filament_slots'
import * as migration_20260704_023739_colour_notes from './20260704_023739_colour_notes'
import * as migration_20260716_055340_quote_builder_overhaul from './20260716_055340_quote_builder_overhaul'
import * as migration_20260721_062716_nullable_quote_slot_colours from './20260721_062716_nullable_quote_slot_colours'
import * as migration_20260728_054124_footer_nav_groups from './20260728_054124_footer_nav_groups'
import * as migration_20260802_220501_optional_spool_name from './20260802_220501_optional_spool_name'
import * as migration_20260922_055552_pickup_fulfillment from './20260922_055552_pickup_fulfillment'
import * as migration_20261009_145057_payload_3_90_2 from './20261009_145057_payload_3_90_2'
import * as migration_20261127_205400_order_feedback_email from './20261127_205400_order_feedback_email'
import * as migration_20261208_000314_site_settings_google_analytics from './20261208_000314_site_settings_google_analytics'
import * as migration_20261228_010043_workshop_prints from './20261228_010043_workshop_prints'
import * as migration_20261228_060350_private_print_files from './20261228_060350_private_print_files'
import * as migration_20261229_041255_quote_print_projects from './20261229_041255_quote_print_projects'
import * as migration_20261229_045210_gift_orders from './20261229_045210_gift_orders'
import * as migration_20261229_052346_explicit_order_emails from './20261229_052346_explicit_order_emails'

export const migrations = [
  {
    up: migration_20260616_012027_initial_schema.up,
    down: migration_20260616_012027_initial_schema.down,
    name: '20260616_012027_initial_schema',
  },
  {
    up: migration_20260620_060710_site_settings_branding.up,
    down: migration_20260620_060710_site_settings_branding.down,
    name: '20260620_060710_site_settings_branding',
  },
  {
    up: migration_20260623_022209_media_sizes.up,
    down: migration_20260623_022209_media_sizes.down,
    name: '20260623_022209_media_sizes',
  },
  {
    up: migration_20260623_030913_library_media_size.up,
    down: migration_20260623_030913_library_media_size.down,
    name: '20260623_030913_library_media_size',
  },
  {
    up: migration_20260702_152108_filament_slots.up,
    down: migration_20260702_152108_filament_slots.down,
    name: '20260702_152108_filament_slots',
  },
  {
    up: migration_20260704_023739_colour_notes.up,
    down: migration_20260704_023739_colour_notes.down,
    name: '20260704_023739_colour_notes',
  },
  {
    up: migration_20260716_055340_quote_builder_overhaul.up,
    down: migration_20260716_055340_quote_builder_overhaul.down,
    name: '20260716_055340_quote_builder_overhaul',
  },
  {
    up: migration_20260721_062716_nullable_quote_slot_colours.up,
    down: migration_20260721_062716_nullable_quote_slot_colours.down,
    name: '20260721_062716_nullable_quote_slot_colours',
  },
  {
    up: migration_20260728_054124_footer_nav_groups.up,
    down: migration_20260728_054124_footer_nav_groups.down,
    name: '20260728_054124_footer_nav_groups',
  },
  {
    up: migration_20260802_220501_optional_spool_name.up,
    down: migration_20260802_220501_optional_spool_name.down,
    name: '20260802_220501_optional_spool_name',
  },
  {
    up: migration_20260922_055552_pickup_fulfillment.up,
    down: migration_20260922_055552_pickup_fulfillment.down,
    name: '20260922_055552_pickup_fulfillment',
  },
  {
    up: migration_20261009_145057_payload_3_90_2.up,
    down: migration_20261009_145057_payload_3_90_2.down,
    name: '20261009_145057_payload_3_90_2',
  },
  {
    up: migration_20261127_205400_order_feedback_email.up,
    down: migration_20261127_205400_order_feedback_email.down,
    name: '20261127_205400_order_feedback_email',
  },
  {
    up: migration_20261208_000314_site_settings_google_analytics.up,
    down: migration_20261208_000314_site_settings_google_analytics.down,
    name: '20261208_000314_site_settings_google_analytics',
  },
  {
    up: migration_20261228_010043_workshop_prints.up,
    down: migration_20261228_010043_workshop_prints.down,
    name: '20261228_010043_workshop_prints',
  },
  {
    up: migration_20261228_060350_private_print_files.up,
    down: migration_20261228_060350_private_print_files.down,
    name: '20261228_060350_private_print_files',
  },
  {
    up: migration_20261229_041255_quote_print_projects.up,
    down: migration_20261229_041255_quote_print_projects.down,
    name: '20261229_041255_quote_print_projects',
  },
  {
    up: migration_20261229_045210_gift_orders.up,
    down: migration_20261229_045210_gift_orders.down,
    name: '20261229_045210_gift_orders',
  },
  {
    up: migration_20261229_052346_explicit_order_emails.up,
    down: migration_20261229_052346_explicit_order_emails.down,
    name: '20261229_052346_explicit_order_emails',
  },
]
