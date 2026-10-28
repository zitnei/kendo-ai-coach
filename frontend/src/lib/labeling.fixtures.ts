// The same JSON is consumed by backend/tests/test_gt_completeness.py.
import fixtures from '../../../backend/tests/fixtures/completeness.json';
import { checkComplete } from './labeling';

export function verifyCompletenessFixtures() {
  for (const test of fixtures) {
    const actual = checkComplete(test.label);
    if (JSON.stringify(actual) !== JSON.stringify(test.expected)) throw new Error(`completeness fixture failed: ${test.name}`);
  }
}
