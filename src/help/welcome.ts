/**
 * The welcome of a first start: one small dialog that offers the tour. It is
 * shown once per installation; the answer is kept in the settings
 * (`welcomeSeen`). The tour stays available on the help page.
 */
export interface WelcomeMoment {
  /** The stored settings have been read. */
  settingsReady: boolean;
  /** `settings.welcomeSeen`: the welcome was answered before, or the installation is older than the welcome. */
  seen: boolean | undefined;
  /** This start opened the sample estimate by itself: a plain start, not one that opens a file. */
  sampleOpened: boolean;
  /** The phone layout, which has no ribbon to show around. */
  mobile: boolean;
  /** Shown inside another application, which brings its own frame. */
  hosted: boolean;
  /** A second window of the same session. */
  detached: boolean;
  /** Driven by a test or another program instead of a person. */
  automated: boolean;
}

/** Whether this start should greet the user with the welcome. */
export function welcomeDue(moment: WelcomeMoment): boolean {
  return moment.settingsReady && !moment.seen && moment.sampleOpened
    && !moment.mobile && !moment.hosted && !moment.detached && !moment.automated;
}

/** A browser that a program drives (end-to-end tests, crawlers) says so itself. */
export function isAutomatedBrowser(): boolean {
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}
