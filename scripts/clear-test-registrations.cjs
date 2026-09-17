/**
 * Removes registrations, their rosters and their links.
 *
 * The rule engine is stateful on purpose — S1 (a person appearing on another
 * registration) and S4 (an IP burst) are cross-registration checks — so test
 * data feeds back into later runs and produces confusing results. Clear it
 * before re-running the acceptance suite.
 *
 * DEV/TEST ONLY. This deletes every registration. It is deliberately raw SQL
 * because the API is correctly locked down and there is no authenticated
 * delete path for a script to use.
 *
 * Usage:  node scripts/clear-test-registrations.cjs
 */
const path = require('node:path');
const Database = require(path.join(__dirname, '..', 'node_modules', 'better-sqlite3'));

const db = new Database(path.join(__dirname, '..', '.tmp', 'data.db'));

// Order matters only for tidiness; SQLite does not enforce the FKs here.
const TABLES = [
  'registration_members_registration_lnk',
  'registration_members_person_lnk',
  'registration_members',
  'event_registrations_theme_rank_1_lnk',
  'event_registrations_theme_rank_2_lnk',
  'event_registrations_theme_rank_3_lnk',
  'event_registrations_event_lnk',
  'review_events_registration_lnk',
  'email_log_registration_lnk',
  'review_events',
  'email_log',
  'event_registrations',
];

let total = 0;
const run = db.transaction(() => {
  for (const table of TABLES) {
    try {
      const info = db.prepare(`delete from ${table}`).run();
      if (info.changes > 0) {
        console.log(`  ${table}: removed ${info.changes}`);
        total += info.changes;
      }
    } catch (err) {
      // A table may not exist yet on a fresh database.
      if (!/no such table/i.test(err.message)) throw err;
    }
  }
});

run();
console.log(total > 0 ? `Cleared ${total} row(s).` : 'Nothing to clear.');

db.close();
