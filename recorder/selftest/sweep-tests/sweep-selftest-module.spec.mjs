// Stand-in for a tests/maintenance sweeper: prints what utils/cleanup/sweep-engine.ts prints, from the settings
// sweep.mjs passes (QA_SWEEP_DRY_RUN, QA_SWEEP_MIN_AGE_HOURS) and the account it signs in with.
import { test } from '@playwright/test';

test('Sweep leftover runtime records: selftest-module', () => {
  const dry = process.env.QA_SWEEP_DRY_RUN === '1';
  const verb = dry ? 'would' : 'done';
  const hours = process.env.QA_SWEEP_MIN_AGE_HOURS;
  console.log(`SWEEP ${verb} delete user 101 "Automation_abc Alice"`);
  console.log(`SWEEP ${verb} delete user 102 "Automation_abd Bob"`);
  console.log(
    `SWEEP delete user: 9 listed by keyword, 3 with the pattern, 1 newer than ${hours} h, 2 ${dry ? 'to touch' : 'done'}, 0 failed`
  );
  if (!dry) console.log('SWEEP failed archive tag 7 "Automation_abe Tag": Error: 500');
  console.log(
    `SWEEP archive tag: 4 listed by keyword, 1 with the pattern, 0 newer than ${hours} h, ${dry ? 1 : 0} ${dry ? 'to touch' : 'done'}, ${dry ? 0 : 1} failed`
  );
  console.log(
    `account email slot 1 now: ${process.env.QA_ADMIN_SUPER_EMAIL_1 === 'second-admin@example.test' ? 'slot 2' : 'slot 1'}`
  );
  if (!dry) throw new Error('Sweep selftest-module finished with problems');
});
