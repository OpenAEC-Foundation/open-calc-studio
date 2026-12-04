import '@testing-library/jest-dom/vitest';
import { setCountryDetector } from '@/services/project/newEstimateCountry';

// New estimates guess their country from the time zone and languages of the
// computer (issue #115). Tests must not depend on where they run: no guess,
// unless a test sets one.
setCountryDetector(() => null);
