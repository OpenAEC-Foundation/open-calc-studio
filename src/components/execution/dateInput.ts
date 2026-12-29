/** The days a date field takes: a year of two digits, or of five, is a slip. */
export const FIRST_DAY = '1900-01-01';
export const LAST_DAY = '9999-12-31';

/** A date that is typed halfway reads as no date, and "26" for the year as the year 26: neither is a day to store. */
export const unfinishedDate = (input: HTMLInputElement): boolean => input.validity.badInput || (input.value !== '' && input.value < FIRST_DAY);
