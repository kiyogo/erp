import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedAccountingRegimes } from '../../shared/finance-periods.mjs';
import { accountingRegimeOptions } from '../src/components/accountingProfileOptions.ts';

test('TT58 follows the current fiscal year, including the optional household regime', () => {
  const profile = { legalForm: 'llc_single', companySize: 'micro', fiscalYearStartMonth: 7, fiscalYearStartDay: 1 };
  const household = { ...profile, legalForm: 'household_business' };
  assert.deepEqual(allowedAccountingRegimes(profile, '2026-06-30'), ['TT99', 'TT133', 'TT132', 'other']);
  assert.deepEqual(allowedAccountingRegimes(profile, '2026-07-01'), ['TT99', 'TT133', 'TT58', 'other']);
  assert.deepEqual(allowedAccountingRegimes(household, '2026-06-30'), ['TT152', 'other']);
  assert.deepEqual(allowedAccountingRegimes(household, '2026-07-01'), ['TT152', 'TT58', 'other']);
  const calendar = { ...household, fiscalYearStartMonth: 1 };
  assert.deepEqual(allowedAccountingRegimes(calendar, '2026-12-31'), ['TT152', 'other']);
  assert.deepEqual(allowedAccountingRegimes(calendar, '2027-01-01'), ['TT152', 'TT58', 'other']);
});

test('profile choices follow the same regime codes for all supported legal forms', () => {
  const groups = [
    [['llc_single', 'llc_multiple', 'private_enterprise', 'joint_stock', 'partnership', 'foreign_invested'], ['TT99', 'TT133', 'other']],
    [['state_owned_enterprise', 'public_company'], ['TT99', 'other']],
    [['cooperative'], ['TT71', 'other']],
    [['public_unit', 'nonprofit_organization', 'foreign_representative_office'], ['other']],
    [['household_business'], ['TT152', 'TT58', 'other']],
    [['branch'], ['TT99', 'TT133', 'TT58', 'other']],
    [['other'], ['TT99', 'TT133', 'TT58', 'TT24', 'TT152', 'other']],
  ];
  for (const [forms, expected] of groups) {
    for (const legalForm of forms) {
      const profile = { legalForm, companySize: 'small', fiscalYearStartMonth: 7, fiscalYearStartDay: 1 };
      assert.deepEqual(allowedAccountingRegimes(profile, '2026-12-20'), expected, legalForm);
      const options = accountingRegimeOptions(profile);
      assert.deepEqual(options.map(option => option.value), allowedAccountingRegimes(profile));
      assert.ok(options.every(option => option.label));
    }
  }
  const coop = { legalForm: 'cooperative', companySize: 'large', fiscalYearStartMonth: 1, fiscalYearStartDay: 1 };
  assert.deepEqual(allowedAccountingRegimes(coop, '2024-12-31'), ['TT24', 'TT133', 'other']);
  assert.deepEqual(allowedAccountingRegimes(coop, '2025-01-01'), ['TT71', 'other']);
});
